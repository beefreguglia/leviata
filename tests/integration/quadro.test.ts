import { describe, expect, it } from "vitest";
import { createBoardLink, createBoardNote, deleteBoardLink, deleteBoardNote, moveBoardCards, resetBoardLayout, updateBoardNote } from "@/app/(painel)/quadro/actions";
import { loadBoard } from "@/lib/board-data";
import { LEVIATA_NODE_ID } from "@/lib/board";
import { getViewer } from "@/lib/session";
import { actAs, db, form, setRankPerms } from "../helpers/db";

/** Uma facção, duas fichas ligadas, um registro do diário e uma lore que cita a facção pelo nome. */
async function scenario() {
  const faction = await db.faction.create({ data: { name: "Cartel do Porto", tag: "CDP", relation: "INIMIGA" } });
  const chefe = await db.dossier.create({ data: { name: "Otávio Brandão", nickname: "Coruja", factionId: faction.id } });
  const motorista = await db.dossier.create({ data: { name: "Ivo Saldanha", vehicles: { create: { plate: "LVT 0420" } } } });
  await db.dossierLink.create({ data: { fromId: motorista.id, toId: chefe.id, description: "Motorista de" } });
  const diario = await db.diaryEntry.create({ data: { title: "Carga no porto", content: "O Coruja recebeu caixas à noite.", happenedAt: new Date() } });
  const antigo = await db.diaryEntry.create({ data: { title: "Registro antigo", happenedAt: new Date(Date.now() - 200 * 86_400_000) } });
  const lore = await db.loreArticle.create({ data: { slug: "o-porto", title: "O porto", content: "Quem manda no porto é o cartel do porto." } });
  return { faction, chefe, motorista, diario, antigo, lore };
}

async function board(days = 30) {
  const viewer = await getViewer();
  return loadBoard(viewer!, days);
}

describe("quadro investigativo", () => {
  it("junta facção, fichas, vínculos, diário e lore com as ligações certas", async () => {
    const s = await scenario();
    await actAs("dev-lider");
    const { graph } = await board();
    const ids = new Set(graph.nodes.map((n) => n.id));
    for (const id of [LEVIATA_NODE_ID, `faccao:${s.faction.id}`, `pessoa:${s.chefe.id}`, `pessoa:${s.motorista.id}`, `diario:${s.diario.id}`, `lore:${s.lore.id}`]) {
      expect(ids.has(id), id).toBe(true);
    }
    // fora do período padrão (30 dias)
    expect(ids.has(`diario:${s.antigo.id}`)).toBe(false);
    const has = (from: string, to: string, kind: string) =>
      graph.edges.some((e) => e.kind === kind && ((e.from === from && e.to === to) || (e.from === to && e.to === from)));
    expect(has(LEVIATA_NODE_ID, `faccao:${s.faction.id}`, "relacao")).toBe(true);
    expect(has(`pessoa:${s.chefe.id}`, `faccao:${s.faction.id}`, "integrante")).toBe(true);
    expect(has(`pessoa:${s.motorista.id}`, `pessoa:${s.chefe.id}`, "vinculo")).toBe(true);
    // o diário cita o apelido; a lore cita o nome da facção
    expect(has(`diario:${s.diario.id}`, `pessoa:${s.chefe.id}`, "mencao")).toBe(true);
    expect(has(`lore:${s.lore.id}`, `faccao:${s.faction.id}`, "mencao")).toBe(true);
    // a placa entra na busca
    expect(graph.nodes.find((n) => n.id === `pessoa:${s.motorista.id}`)?.keywords).toContain("LVT 0420");

    const all = await board(0);
    expect(all.graph.nodes.some((n) => n.id === `diario:${s.antigo.id}`)).toBe(true);
  });

  it("facção é o centro: 01/02 nas fichas, o que vende e relações entre facções com tipo e observação", async () => {
    const s = await scenario();
    const outra = await db.faction.create({ data: { name: "Gangue do Morro" } });
    await db.faction.update({ where: { id: s.faction.id }, data: { leader: "Otávio", viceLeader: "Ivo", description: "**Vende:** munição e colete.\n\nOutras coisas" } });
    await db.dossier.update({ where: { id: s.motorista.id }, data: { factionId: s.faction.id } });
    const [aId, bId] = [s.faction.id, outra.id].sort();
    await db.factionTie.create({ data: { aId, bId, kind: "GUERRA", notes: "Disputa pelo porto" } });
    await actAs("dev-lider");
    const { graph } = await board();
    const fac = graph.nodes.find((n) => n.id === `faccao:${s.faction.id}`)!;
    expect(fac.faction).toMatchObject({ leader: "Otávio", viceLeader: "Ivo", sells: "munição e colete" });
    // "Otávio" acha "Otávio Brandão" (01); "Ivo" acha "Ivo Saldanha" (02)
    const memberEdge = (id: string) => graph.edges.find((e) => e.kind === "integrante" && e.from === `pessoa:${id}`)!;
    expect(memberEdge(s.chefe.id).label).toBe("01");
    expect(memberEdge(s.motorista.id).label).toBe("02");
    expect(graph.nodes.find((n) => n.id === `pessoa:${s.chefe.id}`)!.badges![0].label).toBe("01");
    const tie = graph.edges.find((e) => e.kind === "entre")!;
    expect(tie).toMatchObject({ tie: "GUERRA", label: "Guerra", note: "Disputa pelo porto" });
    expect([tie.from, tie.to].sort()).toEqual([`faccao:${aId}`, `faccao:${bId}`]);
  });

  it("só mostra o que o cargo pode ver", async () => {
    const s = await scenario();
    await setRankPerms("Gerente", ["painel.ver", "quadro.ver", "faccoes.ver"]);
    await actAs("dev-gerente");
    const { graph } = await board();
    const kinds = new Set(graph.nodes.map((n) => n.kind));
    expect(kinds.has("faccao")).toBe(true);
    expect(kinds.has("pessoa")).toBe(false);
    expect(kinds.has("diario")).toBe(false);
    expect(kinds.has("lore")).toBe(false);
    expect(graph.nodes.some((n) => n.id === `faccao:${s.faction.id}`)).toBe(true);
  });

  it("pista: cola, liga sozinha ao que cita, edita e sai com os barbantes", async () => {
    const s = await scenario();
    await actAs("dev-lider");
    expect((await createBoardNote({ x: 10, y: 20 }, form({ text: "a" }))).ok).toBe(false);
    expect(await createBoardNote({ x: 10, y: 20 }, form({ text: "Ivo Saldanha visto no porto às 3h" }))).toEqual({ ok: true, message: "Pista colada no quadro" });
    const note = await db.boardNote.findFirstOrThrow();
    const key = `pista:${note.id}`;
    expect(await db.boardPosition.findUniqueOrThrow({ where: { nodeId: key } })).toMatchObject({ x: 10, y: 20 });

    const { graph, positions } = await board();
    expect(positions[key]).toEqual({ x: 10, y: 20 });
    expect(graph.edges.some((e) => e.kind === "mencao" && e.from === key && e.to === `pessoa:${s.motorista.id}`)).toBe(true);

    expect((await updateBoardNote(note.id, form({ text: "Ivo Saldanha visto no aeroporto" }))).ok).toBe(true);
    expect((await createBoardLink(key, form({ toId: `faccao:${s.faction.id}`, label: "Trabalha para" }))).ok).toBe(true);
    expect((await deleteBoardNote(note.id)).ok).toBe(true);
    expect(await db.boardLink.count()).toBe(0);
    expect(await db.boardPosition.count()).toBe(0);
    expect(await db.auditLog.count({ where: { action: { startsWith: "board." } } })).toBe(4);
  });

  it("barbante: valida os cartões, não duplica o par e pode ser cortado", async () => {
    const s = await scenario();
    await actAs("dev-lider");
    const a = `pessoa:${s.chefe.id}`;
    const b = `lore:${s.lore.id}`;
    expect((await createBoardLink(a, form({ toId: "" }))).ok).toBe(false);
    expect((await createBoardLink(a, form({ toId: a }))).ok).toBe(false);
    expect((await createBoardLink("hacker:1", form({ toId: b }))).ok).toBe(false);
    expect(await createBoardLink(a, form({ toId: b, label: "Citado em" }))).toEqual({ ok: true, message: "Barbante ligado" });
    // ligar de novo (mesmo ao contrário) só troca a legenda
    expect(await createBoardLink(b, form({ toId: a, label: "Fonte" }))).toEqual({ ok: true, message: "Barbante atualizado" });
    const link = await db.boardLink.findFirstOrThrow();
    expect(await db.boardLink.count()).toBe(1);
    expect(link.label).toBe("Fonte");

    const { graph } = await board();
    expect(graph.edges.find((e) => e.manualId === link.id)).toMatchObject({ kind: "manual", label: "Fonte" });
    expect((await deleteBoardLink(link.id)).ok).toBe(true);
    expect((await deleteBoardLink(link.id)).ok).toBe(false);
  });

  it("arrumar e reorganizar", async () => {
    const s = await scenario();
    await actAs("dev-lider");
    const id = `faccao:${s.faction.id}`;
    expect((await moveBoardCards([{ id, x: 100, y: -50 }])).ok).toBe(true);
    expect((await moveBoardCards([{ id, x: 120.5, y: -60 }])).ok).toBe(true);
    expect((await moveBoardCards([{ id: "nada", x: 1, y: 1 }])).ok).toBe(false);
    expect((await moveBoardCards([{ id, x: Number.NaN, y: 1 }])).ok).toBe(false);
    expect((await board()).positions[id]).toEqual({ x: 120.5, y: -60 });
    expect(await resetBoardLayout()).toEqual({ ok: true, message: "Quadro reorganizado" });
    expect(await db.boardPosition.count()).toBe(0);
  });

  it("sem quadro.editar só olha", async () => {
    const s = await scenario();
    await setRankPerms("Gerente", ["painel.ver", "quadro.ver", "faccoes.ver"]);
    await actAs("dev-gerente");
    expect((await createBoardNote({ x: 0, y: 0 }, form({ text: "Pista qualquer" }))).ok).toBe(false);
    expect((await moveBoardCards([{ id: `faccao:${s.faction.id}`, x: 1, y: 1 }])).ok).toBe(false);
    expect((await createBoardLink(`faccao:${s.faction.id}`, form({ toId: LEVIATA_NODE_ID }))).ok).toBe(false);
    expect((await resetBoardLayout()).ok).toBe(false);
  });
});

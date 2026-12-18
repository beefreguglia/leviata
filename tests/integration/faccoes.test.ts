import { describe, expect, it } from "vitest";
import { addFactionEvent, createFaction, deleteFaction, deleteFactionEvent, deleteFactionTie, saveFactionTie, updateFaction } from "@/app/(painel)/faccoes/actions";
import { actAs, db, form, setRankPerms } from "../helpers/db";

const ballas = (o: Record<string, string> = {}) => form({ name: "Ballas", tag: "BL", color: "#8e44ad", relation: "TENSA", isActive: "on", ...o });

describe("facções", () => {
  it("cadastra e não deixa nome repetido (sem diferenciar maiúsculas)", async () => {
    await actAs("dev-gerente");
    expect(await createFaction(ballas())).toEqual({ ok: true, message: "Ballas cadastrada" });
    expect(await createFaction(ballas({ name: "BALLAS" }))).toEqual({ ok: false, error: "Já existe a facção Ballas" });
  });

  it("salva o 01 (líder) e o 02 (vice-líder)", async () => {
    await actAs("dev-gerente");
    await createFaction(ballas({ leader: "Big T", viceLeader: "Little D" }));
    const f = await db.faction.findFirstOrThrow();
    expect(f).toMatchObject({ leader: "Big T", viceLeader: "Little D" });
    await updateFaction(f.id, ballas({ leader: "Big T", viceLeader: "" }));
    expect((await db.faction.findUniqueOrThrow({ where: { id: f.id } })).viceLeader).toBeNull();
  });

  it("segunda cor só vale com a caixa marcada", async () => {
    await actAs("dev-gerente");
    await createFaction(ballas({ color2: "#000000", hasColor2: "on" }));
    const f = await db.faction.findFirstOrThrow();
    expect(f.color2).toBe("#000000");
    await updateFaction(f.id, ballas({ color2: "#000000" }));
    expect((await db.faction.findUniqueOrThrow({ where: { id: f.id } })).color2).toBeNull();
    expect((await updateFaction(f.id, ballas({ color2: "vermelho", hasColor2: "on" }))).ok).toBe(false);
  });

  it("mudar a relação registra no histórico automaticamente", async () => {
    await actAs("dev-gerente");
    await createFaction(ballas());
    const f = await db.faction.findFirstOrThrow();
    await updateFaction(f.id, ballas({ relation: "GUERRA" }));
    const ev = await db.factionEvent.findFirstOrThrow({ where: { factionId: f.id } });
    expect(ev).toMatchObject({ kind: "RELACAO", title: "Relação: Tensa → Em guerra" });
    // editar sem mudar a relação não cria outro evento
    await updateFaction(f.id, ballas({ relation: "GUERRA", territory: "Davis" }));
    expect(await db.factionEvent.count({ where: { factionId: f.id } })).toBe(1);
  });

  it("registra e remove eventos do histórico", async () => {
    await actAs("dev-gerente");
    await createFaction(ballas());
    const f = await db.faction.findFirstOrThrow();
    expect((await addFactionEvent(f.id, form({ kind: "CONFLITO", title: "Tiroteio na praça", happenedAt: "2026-11-01" }))).ok).toBe(true);
    const ev = await db.factionEvent.findFirstOrThrow({ include: { author: true } });
    expect(ev.author?.rpName).toBe("Rafa Cardoso");
    expect((await deleteFactionEvent(ev.id)).ok).toBe(true);
    expect(await db.factionEvent.count()).toBe(0);
  });

  it("apagar facção apaga o histórico e redireciona", async () => {
    await actAs("dev-lider");
    await createFaction(ballas());
    const f = await db.faction.findFirstOrThrow();
    await addFactionEvent(f.id, form({ kind: "OUTRO", title: "Algo aconteceu" }));
    await expect(deleteFaction(f.id)).rejects.toMatchObject({ digest: expect.stringContaining(";/faccoes?ok=apagado;") });
    expect(await db.factionEvent.count()).toBe(0);
  });

  it("soldado só lê", async () => {
    await actAs("dev-soldado");
    expect((await createFaction(ballas())).ok).toBe(false);
  });
});

describe("relações entre facções", () => {
  async function pair() {
    const ballas = await db.faction.create({ data: { name: "Ballas Teste" } });
    const vagos = await db.faction.create({ data: { name: "Vagos Teste" } });
    return { ballas, vagos };
  }

  it("registra, muda o tipo e encerra; cada mudança vai para o histórico das duas", async () => {
    const { ballas, vagos } = await pair();
    await actAs("dev-lider");
    expect(await saveFactionTie(vagos.id, form({ otherId: ballas.id, kind: "TENSAO", notes: "Discussão no posto" }))).toEqual({ ok: true, message: "Relação com Ballas Teste registrada" });
    // do outro lado é a mesma relação: só muda o tipo
    expect(await saveFactionTie(ballas.id, form({ otherId: vagos.id, kind: "GUERRA", notes: "Tiroteio no porto" }))).toEqual({ ok: true, message: "Relação com Vagos Teste atualizada" });
    const tie = await db.factionTie.findFirstOrThrow();
    expect(await db.factionTie.count()).toBe(1);
    expect(tie).toMatchObject({ kind: "GUERRA", notes: "Tiroteio no porto" });
    expect([tie.aId, tie.bId].sort()).toEqual([ballas.id, vagos.id].sort());

    const titles = (await db.factionEvent.findMany({ where: { kind: "RELACAO" }, orderBy: { createdAt: "asc" } })).map((e) => e.title);
    expect(titles).toEqual(expect.arrayContaining(["Com Ballas Teste: Tensão", "Com Vagos Teste: Tensão", "Com Vagos Teste: Tensão → Guerra", "Com Ballas Teste: Tensão → Guerra"]));
    // salvar de novo com o mesmo tipo só troca a observação, sem histórico novo
    const before = await db.factionEvent.count();
    expect((await saveFactionTie(ballas.id, form({ otherId: vagos.id, kind: "GUERRA", notes: "Trégua quebrada" }))).ok).toBe(true);
    expect(await db.factionEvent.count()).toBe(before);

    expect(await deleteFactionTie(tie.id)).toEqual({ ok: true, message: "Relação encerrada" });
    expect(await db.factionTie.count()).toBe(0);
    expect(await db.factionEvent.count({ where: { title: { contains: "Guerra encerrada" } } })).toBe(2);
    expect(await db.auditLog.count({ where: { action: { startsWith: "faction.tie" } } })).toBe(4);
  });

  it("valida a outra facção e o tipo; precisa de faccoes.editar", async () => {
    const { ballas, vagos } = await pair();
    await actAs("dev-lider");
    expect((await saveFactionTie(ballas.id, form({ otherId: ballas.id, kind: "GUERRA" }))).ok).toBe(false);
    expect((await saveFactionTie(ballas.id, form({ otherId: "nao-existe", kind: "GUERRA" }))).ok).toBe(false);
    expect((await saveFactionTie(ballas.id, form({ otherId: vagos.id, kind: "AMIZADE" }))).ok).toBe(false);
    expect((await saveFactionTie(ballas.id, form({ otherId: "", kind: "GUERRA" }))).ok).toBe(false);

    await setRankPerms("Gerente", ["painel.ver", "faccoes.ver"]);
    await actAs("dev-gerente");
    expect((await saveFactionTie(ballas.id, form({ otherId: vagos.id, kind: "ALIANCA" }))).ok).toBe(false);
    expect(await db.factionTie.count()).toBe(0);
  });

  it("apagar uma facção leva junto as relações dela", async () => {
    const { ballas, vagos } = await pair();
    await actAs("dev-lider");
    await saveFactionTie(ballas.id, form({ otherId: vagos.id, kind: "NEGOCIO" }));
    await db.faction.delete({ where: { id: vagos.id } });
    expect(await db.factionTie.count()).toBe(0);
  });
});

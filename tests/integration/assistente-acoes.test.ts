import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_ACTIONS, type PendingAction } from "@/lib/ai/action-keys";
import { confirmAssistantAction } from "@/lib/ai/actions";
import { runAssistant } from "@/lib/ai/assistant";
import type { CompleteFn } from "@/lib/ai/providers";
import { toolsFor, TOOLS } from "@/lib/ai/tools";
import { getViewer } from "@/lib/session";
import { actAs, day, db, makeUpload, memberByName, setRankPerms } from "../helpers/db";

type Args = Record<string, unknown>;
const covered = new Set<string>();

async function viewerAs(discordId: string) {
  await actAs(discordId);
  return (await getViewer())!;
}

/** Faz o modelo chamar uma ferramenta e devolve o que voltou para ele + o cartão. */
async function call(discordId: string, name: string, args: Args) {
  const viewer = await viewerAs(discordId);
  let result = "";
  const model: CompleteFn = async (messages) => {
    const last = messages.at(-1)!;
    const endpoint = { id: "t", label: "t" };
    if (last.role === "tool") {
      result = last.content;
      return { message: { role: "assistant", content: "ok" }, endpoint };
    }
    return { message: { role: "assistant", content: null, tool_calls: [{ id: "1", type: "function", function: { name, arguments: JSON.stringify(args) } }] }, endpoint };
  };
  const { pending } = await runAssistant(viewer, [{ role: "user", content: "x" }], model);
  return { result, card: pending[0] as PendingAction | undefined };
}

/** Prepara e confirma como o membro faria no chat. */
async function act(discordId: string, name: string, args: Args = {}, spot?: { x: string; y: string }) {
  const { result, card } = await call(discordId, name, args);
  if (!card) throw new Error(`${name} não preparou: ${result}`);
  const r = await confirmAssistantAction(card.action, { ...card.fields, ...spot }, card.target);
  if (!r.ok) throw new Error(`${name} não confirmou: ${r.error}`);
  covered.add(card.action);
  return { card, r };
}
const lead = (name: string, args?: Args, spot?: { x: string; y: string }) => act("dev-lider", name, args, spot);

afterEach(() => vi.unstubAllGlobals());

describe("assistente: tudo que a tela faz", () => {
  it("toda Server Action do painel está ligada ao assistente", () => {
    const root = "src/app/(painel)";
    const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith("actions.ts"));
    const source = readFileSync("src/lib/ai/actions.ts", "utf8");
    const missing = files.flatMap((f) => [...readFileSync(join(root, f), "utf8").matchAll(/^export async function (\w+)/gm)].map((m) => m[1])).filter((fn) => !new RegExp(`\\.${fn}\\b`).test(source));
    expect(missing).toEqual([]);
  });

  it("nomes de ferramenta não se repetem", () => {
    const names = TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("fac", async () => {
    await lead("cadastrar_membro", { nome: "Zeca Prado", passaporte: "9001", patente: "Recruta" });
    await lead("editar_membro", { alvo: "Zeca Prado", observacoes: "Bom de mira" });
    expect(await memberByName("Zeca Prado")).toMatchObject({ passport: "9001", notes: "Bom de mira", rank: { name: "Recruta" } });
    await lead("mudar_patente", { membro: "Zeca", patente: "Soldado", motivo: "bateu a meta" });

    await lead("criar_patente", { nome: "Aspirante", ordem: 6, dar_permissoes: ["lore.*", "bau.ver"] });
    const edit = await lead("editar_patente", { alvo: "Aspirante", tirar_permissoes: ["lore.apagar"] });
    expect(edit.card.lines.join("\n")).toContain("Lore: apagar");
    expect((await db.rank.findUniqueOrThrow({ where: { name: "Aspirante" } })).permissions.sort()).toEqual(["bau.ver", "lore.criar", "lore.editar", "lore.ver"]);
    await lead("apagar_patente", { alvo: "Aspirante" });
    await lead("criar_setor", { nome: "Cozinha" });
    await lead("editar_setor", { alvo: "Cozinha", descricao: "Comida" });
    await lead("criar_gerencia", { nome: "Gerência da Cozinha", setor: "Cozinha", dar_permissoes: ["mural.criar"] });
    await lead("editar_gerencia", { alvo: "Gerência da Cozinha", ordem: 9 });
    await lead("mudar_setor", { membro: "Zeca", setor: "Cozinha", dar_gerencias: ["Gerência da Cozinha"] });
    expect(await db.member.findFirstOrThrow({ where: { rpName: "Zeca Prado" }, include: { managements: true, sector: true } })).toMatchObject({ sector: { name: "Cozinha" }, managements: [{ name: "Gerência da Cozinha" }] });
    // mudar só o setor não mexe nas gerências
    await lead("mudar_setor", { membro: "Zeca", setor: "" });
    expect(await db.member.count({ where: { rpName: "Zeca Prado", sectorId: null, managements: { some: {} } } })).toBe(1);
    await lead("apagar_gerencia", { alvo: "Gerência da Cozinha" });
    await lead("apagar_setor", { alvo: "Cozinha" });

    await act("dev-soldado", "avisar_ausencia", { inicio: day(2), volta: day(4), motivo: "Viagem" });
    await lead("aprovar_ausencia", { alvo: "Nina" });
    await act("dev-soldado", "cancelar_ausencia", { alvo: "Nina" });
    await act("dev-recruta", "avisar_ausencia", { inicio: day(2), volta: day(4), motivo: "Prova" });
    await lead("recusar_ausencia", { alvo: "Léo" });
    expect((await db.absence.findMany({ orderBy: { createdAt: "asc" } })).map((a) => a.status)).toEqual(["CANCELADA", "RECUSADA"]);

    await lead("aplicar_punicao", { membro: "Nina", tipo: "MULTA", motivo: "Faltou na ação", valor: 500 });
    await lead("punicao_cumprida", { alvo: "Nina" });
    await lead("revogar_punicao", { alvo: "Nina", motivo: "Foi engano" });
    expect(await db.punishment.findFirstOrThrow()).toMatchObject({ fineAmount: 500, status: "REVOGADA" });
    await lead("desligar_membro", { membro: "Zeca", tipo: "SAIU", motivo: "Pediu para sair" });
    await lead("readmitir_membro", { alvo: "Zeca" });
    expect((await memberByName("Zeca Prado")).status).toBe("ATIVO");
    await act("dev-soldado", "atualizar_meu_registro", { nome: "Nina T." });
    expect(await db.member.count({ where: { rpName: "Nina T.", passport: "1187" } })).toBe(1);
  });

  it("operações e propulsão", async () => {
    const img = await makeUpload();
    await lead("criar_perimetro", { nome: "Banco central", imagem: [img] });
    await lead("editar_perimetro", { alvo: "Banco central", nome: "Banco" });
    const made = await lead("agendar_evento", { titulo: "Assalto ao banco", tipo: "ACAO", inicio: `${day(1)}T20:00`, perimetro: "Banco" });
    const ev = await db.event.findFirstOrThrow();
    expect(made.r).toMatchObject({ ok: true, message: "Criado com sucesso", href: `/agenda/${ev.id}` });
    await lead("editar_evento", { alvo: "Assalto", local: "Vinewood" });
    expect(await db.event.findFirstOrThrow()).toMatchObject({ title: "Assalto ao banco", location: "Vinewood", startsAt: ev.startsAt, perimeterId: ev.perimeterId });
    await act("dev-soldado", "marcar_presenca", { evento: "Assalto", resposta: "VOU" });
    await lead("montar_escalacao", { evento: "Assalto", vagas: [{ funcao: "Piloto", membro: "Nina", veiculo: "Sultan" }, { funcao: "Atirador" }] });
    await lead("montar_escalacao", { evento: "Assalto", vagas: [{ funcao: "atirador", membro: "Léo" }] });
    expect((await db.lineupSlot.findMany({ orderBy: { order: "asc" }, include: { member: true } })).map((s) => [s.role, s.member?.rpName, s.vehicle])).toEqual([["Piloto", "Nina Torres", "Sultan"], ["Atirador", "Léo Vieira", null]]);
    await lead("publicar_escalacao", { alvo: "Assalto" });
    await db.event.updateMany({ data: { startsAt: new Date(Date.now() - 3600_000) } });
    await lead("escrever_relatorio", { evento: "Assalto", resultado: "SUCESSO", dinheiro: 90000 });
    await lead("escrever_relatorio", { evento: "Assalto", presos: 1 });
    expect(await db.eventReport.findFirstOrThrow()).toMatchObject({ result: "SUCESSO", money: 90000, arrests: 1 });
    await lead("mudar_status_evento", { evento: "Assalto", status: "AGENDADO" });
    await lead("apagar_evento", { alvo: "Assalto" });
    await lead("apagar_perimetro", { alvo: "Banco" });

    await lead("trocar_imagem_mapa", { imagem: img, largura: 1000, altura: 2000 });
    const spot = { x: "300", y: "400" };
    const pin = await lead("marcar_lugar", { nome: "Galpão", categoria: "BASE" }, spot);
    expect(pin.card.pick).toEqual({ imageId: img, width: 1000, height: 2000 });
    const moved = await lead("editar_lugar", { alvo: "Galpão", descricao: "Porta dos fundos" });
    expect(moved.card.pick).toBeUndefined();
    expect(await db.mapPin.findFirstOrThrow()).toMatchObject({ x: 300, y: 400, category: "BASE", description: "Porta dos fundos" });
    await lead("marcar_lugar", { nome: "Beco", perto_de: "Galpão" });
    expect(await db.mapPin.findFirstOrThrow({ where: { title: "Beco" } })).toMatchObject({ x: 320, y: 400 });
    await lead("apagar_lugar", { alvo: "Beco" });
    await act("dev-soldado", "marcar_rota", { rota: "Containers", paradas: [1, 2, 2] });
    expect((await db.mapRouteProgress.findFirstOrThrow()).done).toEqual([0, 1]);

    await lead("marcar_regiao", { nome: "Praça", call: "Alfa" }, spot);
    await lead("editar_regiao", { alvo: "Praça", call: "Bravo" });
    await lead("marcar_tatico", { nome: "Túnel", tipo: "FUGA" }, spot);
    await lead("editar_tatico", { alvo: "Túnel", notas: "Só de moto" });
    expect(await db.propulsionPin.findMany({ orderBy: { title: "asc" }, select: { title: true, callName: true, kind: true, notes: true, x: true } })).toEqual([
      { title: "Praça", callName: "Bravo", kind: "REGIAO", notes: null, x: 300 },
      { title: "Túnel", callName: null, kind: "FUGA", notes: "Só de moto", x: 300 },
    ]);
    await lead("apagar_regiao", { alvo: "Praça" });
    await lead("apagar_tatico", { alvo: "Túnel" });
    await lead("criar_ficha_piloto", { piloto: "Nina", funcao: "P1" });
    await lead("editar_ficha_piloto", { alvo: "Nina", foco: "Curvas" });
    await lead("dar_feedback_piloto", { piloto: "Nina", texto: "Freou tarde" });
    expect(await db.pilotProfile.findFirstOrThrow({ include: { feedbacks: true } })).toMatchObject({ role: "P1", focus: "Curvas", feedbacks: [{ text: "Freou tarde" }] });
    await lead("apagar_feedback_piloto", { alvo: "Freou tarde" });
    await lead("apagar_ficha_piloto", { alvo: "Nina" });
  });

  it("economia", async () => {
    await lead("criar_item", { nome: "Metal" });
    await lead("criar_item", { nome: "Pistola", ilegal: true });
    await lead("editar_item", { alvo: "Metal", unidade: "kg" });
    expect(await db.item.findUniqueOrThrow({ where: { name: "Metal" } })).toMatchObject({ unit: "kg", isIllegal: false });
    await lead("criar_receita", { produz: "Pistola", insumos: [{ item: "Metal", quantidade: 10 }], minutos: 5 });
    await lead("editar_receita", { alvo: "Pistola", local: "Galpão" });
    expect(await db.recipe.findFirstOrThrow({ include: { inputs: true } })).toMatchObject({ location: "Galpão", minutes: 5, inputs: [{ quantity: 10 }] });
    expect((await call("dev-lider", "calcular_fabricacao", { item: "Pistola", quantidade: 3 })).result).toContain("30× Metal");
    await lead("criar_guia_farm", { titulo: "Mina", local: "Norte", como: "Picareta", item: "Metal" });
    await lead("editar_guia_farm", { alvo: "Mina", como: "+ Leve água" });
    expect((await db.farmGuide.findFirstOrThrow()).howTo).toBe("Picareta\n\nLeve água");
    await lead("apagar_guia_farm", { alvo: "Mina" });

    await setRankPerms("Soldado", ["painel.ver", "assistente.ver", "bau.ver"]);
    await act("dev-soldado", "entregar_farm", { item: "metal", quantidade: 50 });
    await lead("conferir_entrega", { alvo: "Nina" });
    await act("dev-soldado", "entregar_farm", { item: "Metal", quantidade: 7 });
    await act("dev-soldado", "cancelar_minha_entrega", { alvo: "Metal" });
    await lead("movimentar_bau", { tipo: "ENTRADA", o_que: "ITEM", item: "Pistola", quantidade: 5 });
    await lead("movimentar_bau", { tipo: "ENTRADA", o_que: "DINHEIRO_LIMPO", quantidade: 33 });
    const cash = await db.vaultTransaction.findFirstOrThrow({ where: { asset: "DINHEIRO_LIMPO" } });
    await lead("estornar_movimentacao", { alvo: cash.id });
    expect(await db.vaultTransaction.groupBy({ by: ["status"], _count: true, orderBy: { status: "asc" } })).toEqual([{ status: "CONFIRMADA", _count: 2 }, { status: "ESTORNADA", _count: 2 }]);

    await lead("criar_meta", { item: "Metal", quantidade: 200 });
    await lead("mudar_meta", { meta: "Metal geral", quantidade: 150 });
    expect((await db.farmGoal.findFirstOrThrow()).quantity).toBe(150);
    await lead("apagar_meta", { alvo: "Metal" });

    await lead("criar_encomenda", { cliente: "Vagos", item: "Pistola", quantidade: 2, preco_unitario: 1000, prazo: day(5) });
    await lead("editar_encomenda", { alvo: "Vagos", quantidade: 3 });
    await lead("mover_encomenda", { encomenda: "Vagos", status: "PRODUCAO" });
    await lead("mover_encomenda", { encomenda: "Vagos", status: "PRONTA" });
    await lead("entregar_encomenda", { encomenda: "Vagos", tirar_do_bau: true, pagamento: "DINHEIRO_SUJO" });
    expect(await db.order.findFirstOrThrow()).toMatchObject({ status: "ENTREGUE", quantity: 3, unitPrice: 1000, paid: true });
    await lead("criar_encomenda", { cliente: "Outro", item: "Pistola", quantidade: 1 });
    await lead("apagar_encomenda", { alvo: "Outro" });

    await lead("registrar_venda", { comprador: "João", comprador_e_faccao: false, item: "Pistola", quantidade: 1, preco_unitario: 1500, pagamento: "DINHEIRO_SUJO" });
    await lead("cancelar_venda", { venda: "João", motivo: "Devolveu" });
    expect((await db.sale.findFirstOrThrow()).cancelReason).toBe("Devolveu");
    await lead("apagar_receita", { alvo: "Pistola" });
    await lead("criar_item", { nome: "Lixo" });
    await lead("apagar_item", { alvo: "Lixo" });
  });

  it("cidade", async () => {
    const img = await makeUpload();
    await lead("escrever_lore", { titulo: "A origem", texto: "Começou no porto", tags: "porto, início" });
    await lead("editar_lore", { alvo: "A origem", resumo: "Como nasceu" });
    expect(await db.loreArticle.findFirstOrThrow()).toMatchObject({ content: "Começou no porto", summary: "Como nasceu", tags: ["porto", "início"] });
    await lead("apagar_lore", { alvo: "A origem" });

    await lead("criar_faccao", { nome: "Ballas", sigla: "BLS", cor2: "#ff0000", lider_01: "Big" });
    const change = await lead("editar_faccao", { alvo: "bls", relacao: "ALIADA" });
    expect(change.card.lines).toEqual(["Ballas", "Relação: Neutra → Aliada"]);
    expect(await db.faction.findFirstOrThrow()).toMatchObject({ relation: "ALIADA", leader: "Big", color2: "#ff0000", isActive: true });
    await lead("registrar_historico_faccao", { faccao: "Ballas", titulo: "Fechamos acordo", tipo: "ACORDO" });
    await lead("apagar_historico_faccao", { alvo: "Fechamos acordo" });
    await lead("criar_faccao", { nome: "Vagos", sigla: "VGS" });
    await lead("relacionar_faccoes", { faccao: "Vagos", outra: "Ballas", tipo: "GUERRA", observacao: "Disputa pelo porto" });
    expect(await db.factionTie.findFirstOrThrow()).toMatchObject({ kind: "GUERRA", notes: "Disputa pelo porto" });
    const listed = await call("dev-lider", "listar_faccoes", {});
    expect(listed.result).toContain("Ballas: Guerra (Disputa pelo porto)");
    await lead("encerrar_relacao_faccoes", { alvo: "Ballas Vagos" });
    expect(await db.factionTie.count()).toBe(0);

    await act("dev-soldado", "registrar_diario", { titulo: "Tiroteio na praia", tipo: "CONFLITO", faccao: "Ballas" });
    await act("dev-soldado", "editar_diario", { alvo: "Tiroteio", detalhes: "Sem feridos" });
    expect(await db.diaryEntry.findFirstOrThrow()).toMatchObject({ kind: "CONFLITO", content: "Sem feridos", factionId: expect.any(String) });
    expect((await call("dev-recruta", "editar_diario", { alvo: "Tiroteio", detalhes: "x" })).card).toBeUndefined();
    await act("dev-soldado", "apagar_diario", { alvo: "Tiroteio" });

    await lead("criar_ficha", { nome: "Drake Solano", faccao: "Ballas", telefone: "555", imagens: [img] });
    await lead("editar_ficha", { alvo: "Drake", ameaca: "ALTO" });
    expect(await db.dossier.findFirstOrThrow()).toMatchObject({ phone: "555", threat: "ALTO", imageIds: [img], factionId: expect.any(String) });
    await lead("criar_ficha", { nome: "Manu Ferrari" });
    await lead("adicionar_placa", { pessoa: "Drake", placa: "abc123", modelo: "Sultan" });
    expect((await call("dev-lider", "ver_dossie", { busca: "ABC123" })).result).toContain("Drake Solano");
    await lead("remover_placa", { alvo: "ABC123" });
    await lead("vincular_pessoas", { pessoa: "Drake", outra: "Manu", vinculo: "Namorados" });
    await lead("remover_vinculo", { alvo: "Drake Manu" });

    await lead("colar_pista", { texto: "Carro preto na doca", perto_de: "Drake Solano" });
    await lead("editar_pista", { pista: "Carro preto", texto: "Carro azul na doca" });
    await lead("ligar_cartoes", { de: "Drake Solano", para: "Manu Ferrari", legenda: "vistos juntos" });
    await lead("cortar_barbante", { de: "Manu Ferrari", para: "Drake Solano" });
    await lead("mover_cartao", { cartao: "Manu Ferrari", perto_de: "Ballas" });
    await lead("reorganizar_quadro");
    await lead("apagar_pista", { alvo: "Carro azul" });
    expect([await db.boardNote.count(), await db.boardLink.count(), await db.boardPosition.count()]).toEqual([0, 0, 0]);
    await lead("apagar_ficha", { alvo: "Manu Ferrari" });
    await lead("apagar_faccao", { alvo: "Ballas" });
  });

  it("comunicação e gestão", async () => {
    const img = await makeUpload();
    await lead("publicar_aviso", { titulo: "Churrasco", texto: "Sábado", enquete: ["Vou levar", "Não vou"], prioridade: "IMPORTANTE" });
    await lead("editar_aviso", { alvo: "Churrasco", texto: "+ Na praia" });
    expect(await db.notice.findFirstOrThrow({ include: { pollOptions: true } })).toMatchObject({ content: "Sábado\n\nNa praia", priority: "IMPORTANTE", pollOptions: [{ text: "Vou levar" }, { text: "Não vou" }] });
    await lead("fixar_aviso", { aviso: "Churrasco", fixar: true });
    await act("dev-soldado", "votar_enquete", { enquete: "Churrasco", opcao: "Vou levar" });
    expect((await call("dev-soldado", "ver_mural", {})).result).toContain("Vou levar: 1 voto(s) (seu voto)");
    await lead("apagar_aviso", { alvo: "Churrasco" });
    await lead("publicar_flyer", { titulo: "Festa", imagem: [img] });
    await lead("apagar_flyer", { alvo: "Festa" });
    await act("dev-soldado", "adicionar_canal", { plataforma: "TWITCH", canal: "https://twitch.tv/NinaRP" });
    expect((await call("dev-recruta", "remover_canal", { alvo: "ninarp" })).card).toBeUndefined();
    await act("dev-soldado", "remover_canal", { alvo: "ninarp" });
    await lead("atualizar_lives");
    await lead("criar_regra", { titulo: "Rádio", texto: "Sem gritar" });
    await lead("editar_regra", { alvo: "Rádio", publica: true });
    expect(await db.rulePage.findFirstOrThrow({ where: { title: "Rádio" } })).toMatchObject({ content: "Sem gritar", isPublic: true });
    await lead("apagar_regra", { alvo: "Rádio" });
  });

  it("os testes acima passaram por todas as ações", () => {
    expect(ASSISTANT_ACTIONS.filter((a) => !covered.has(a))).toEqual([]);
  });

  it("todas as consultas rodam sem erro, para o líder e para o recruta", async () => {
    for (const who of ["dev-lider", "dev-recruta"]) {
      for (const t of toolsFor(await viewerAs(who)).filter((t) => t.kind === "read" && t.name !== "calcular_fabricacao")) {
        for (const args of [{}, { busca: "a" }]) expect([t.name, (await call(who, t.name, args)).result.startsWith('{"erro"')]).toEqual([t.name, false]);
      }
    }
  });
});

describe("assistente: limites do cargo", () => {
  it("cada cargo só recebe as ferramentas que pode usar e não passa delas", async () => {
    const soldado = await viewerAs("dev-soldado");
    const names = toolsFor(soldado).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["registrar_diario", "marcar_presenca", "ver_agenda"]));
    for (const n of ["mudar_patente", "ver_dossie", "ver_bau", "editar_faccao", "ver_auditoria", "aplicar_punicao"]) {
      expect(names).not.toContain(n);
      expect((await call("dev-soldado", n, {})).result).toContain("não está disponível");
    }
  });

  it("cartão forjado é barrado pela própria ação", async () => {
    const nina = await memberByName("Nina Torres");
    const leader = await db.rank.findUniqueOrThrow({ where: { name: "Líder" } });
    await actAs("dev-soldado");
    for (const action of ASSISTANT_ACTIONS.filter((a) => /\.(apagar|criar|editar)$/.test(a) && !a.startsWith("diario"))) {
      const r = await confirmAssistantAction(action, {}, nina.id);
      expect([action, r.ok]).toEqual([action, false]);
    }
    expect(await confirmAssistantAction("membros.patente", { rankId: leader.id }, nina.id)).toEqual({ ok: false, error: "Sem permissão para esta ação" });
    expect(await confirmAssistantAction("constructor" as never, {})).toEqual({ ok: false, error: "Ação desconhecida" });
  });

  it("consultas mostram só o que a página mostra", async () => {
    await actAs("dev-lider");
    await act("dev-lider", "aplicar_punicao", { membro: "Léo", tipo: "ADVERTENCIA", motivo: "Segredo do Léo" });
    expect((await call("dev-soldado", "ver_punicoes", {})).result).toBe("[]");
    expect((await call("dev-recruta", "ver_punicoes", {})).result).toContain("Segredo do Léo");
    await act("dev-recruta", "avisar_ausencia", { inicio: day(1), volta: day(2), motivo: "Particular" });
    expect((await call("dev-soldado", "ver_ausencias", {})).result).toBe("[]");
    expect((await call("dev-soldado", "cancelar_ausencia", { alvo: "Léo" })).card).toBeUndefined();

    await setRankPerms("Soldado", ["painel.ver", "assistente.ver", "bau.ver"]);
    await act("dev-lider", "movimentar_bau", { tipo: "ENTRADA", o_que: "DINHEIRO_SUJO", quantidade: 777 });
    expect((await call("dev-soldado", "ver_bau", {})).result).not.toContain("777");
    expect((await call("dev-lider", "ver_bau", {})).result).toContain("777");
  });

  it("nome que serve para mais de um vira pergunta, não chute", async () => {
    await db.dossier.createMany({ data: [{ name: "Lorenzo Silva" }, { name: "Lorenzo Corleone" }] });
    const r = await call("dev-lider", "editar_ficha", { alvo: "Lorenzo", ameaca: "ALTO" });
    expect(r.card).toBeUndefined();
    expect(r.result).toContain("Lorenzo Corleone");
    expect(r.result).toContain("Lorenzo Silva");
  });

  it("telefone e ID já preenchidos continuam travados", async () => {
    const r = await call("dev-lider", "editar_membro", { alvo: "Nina", telefone: "(055) 999-999" });
    expect(r.card).toBeUndefined();
    expect(r.result).toContain("só podem ser alterados pelo dev");
  });
});

import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { fmtMinutes, planCraft } from "@/lib/crafting";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { canMoveOrder, money, orderTotal } from "@/lib/finance";
import { weeklyGoals } from "@/lib/goals";
import { ORDER_STATUS, RISK, VAULT_ASSET, VAULT_STATUS } from "@/lib/labels";
import { parseFarmGuideForm, parseItemForm, parseRecipeForm, RISKS } from "@/lib/schemas/content";
import { parseDeliveryForm, parseGoalForm, parseOrderForm, parseSaleForm, parseVaultMoveForm } from "@/lib/schemas/finance";
import { allBalances } from "@/lib/vault";
import type { Viewer } from "@/lib/session";
import { toFormData } from "../action-keys";
import { findFaction, findItem, findMember, findRank } from "../finders";
import { bySearch, crud, cut, fieldsFor, finder, int, onTarget, read, search, write } from "../kit";

const itemArg = z.string().min(1).max(80).describe("Nome do item");
const qty = z.number().int().positive().max(1_000_000_000);

// ---------------- farm ----------------
const listGuides = () => db.farmGuide.findMany({ include: { item: true }, orderBy: { title: "asc" } });
type GuideRow = Awaited<ReturnType<typeof listGuides>>[number];
const gd = fieldsFor<GuideRow>();
const farm = [
  read({
    name: "ver_guias_farm", area: "farm", perm: "farm.ver",
    description: "Guias de farm: onde e como pegar cada matéria-prima, risco e rendimento.",
    schema: search,
    async run(_viewer, { busca }) {
      const found = bySearch(await listGuides(), busca, (g) => `${g.title} ${g.item?.name ?? ""} ${g.location}`);
      return found.slice(0, 30).map((g) => ({
        titulo: g.title, item: g.item?.name, local: g.location, risco: RISK[g.risk].label, por_rodada: g.amountPerRun, minutos: g.minutesPerRun, link: `/farm/${g.id}`,
        ...(found.length <= 2 && { como: cut(g.howTo, 2500), requisitos: g.requirements }),
      }));
    },
  }),
  ...crud<GuideRow>({
    area: "farm", what: "guia de farm", find: finder("Guia de farm", listGuides, (g) => g.title), name: (g) => g.title, validate: parseFarmGuideForm,
    fields: {
      titulo: gd.text("title", "Título", 120, (g) => g.title, { required: true }),
      item: gd.ref("itemId", "Item", findItem, (i) => i.name, (g) => g.itemId, (g) => g.item?.name),
      local: gd.text("location", "Local", 200, (g) => g.location, { required: true }),
      como: gd.long("howTo", "Como farmar", 10000, (g) => g.howTo, { required: true }),
      rende: gd.num("amountPerRun", "Rende por rodada", (g) => g.amountPerRun),
      minutos: gd.num("minutesPerRun", "Minutos por rodada", (g) => g.minutesPerRun),
      risco: gd.choice("risk", "Risco", RISKS, RISK, (g) => g.risk),
      requisitos: gd.text("requirements", "Requisitos", 500, (g) => g.requirements),
      imagens: gd.images("imageIds", "Imagens", (g) => g.imageIds, { max: 8 }),
    },
    create: { name: "criar_guia_farm", action: "farm.criar", perm: "farm.criar", title: "Criar guia de farm" },
    edit: { name: "editar_guia_farm", action: "farm.editar", perm: "farm.editar", title: "Editar guia de farm" },
    remove: { name: "apagar_guia_farm", action: "farm.apagar", perm: "farm.apagar", title: "Apagar guia de farm" },
  }),
];

// ---------------- fabricação ----------------
type ItemRow = Awaited<ReturnType<typeof findItem>>;
const listRecipes = () => db.recipe.findMany({ include: { outputItem: true, inputs: { include: { item: true } } }, orderBy: { outputItem: { name: "asc" } } });
type RecipeRow = Awaited<ReturnType<typeof listRecipes>>[number];
const it = fieldsFor<ItemRow>();
const rc = fieldsFor<RecipeRow>();
const inputsText = (r: RecipeRow) => r.inputs.map((i) => `${int(i.quantity)}× ${i.item.name}`).join(", ");

const crafting = [
  read({
    name: "ver_fabricacao", area: "fabricacao", perm: "fabricacao.ver",
    description: "Itens cadastrados e receitas (insumos, tempo, local).",
    schema: search,
    async run(_viewer, { busca }) {
      const [items, recipes] = await Promise.all([db.item.findMany({ orderBy: { name: "asc" } }), listRecipes()]);
      return {
        receitas: bySearch(recipes, busca, (r) => r.outputItem.name).slice(0, 40).map((r) => ({ produz: `${r.outputQty}× ${r.outputItem.name}`, insumos: inputsText(r), tempo: r.minutes ? fmtMinutes(r.minutes) : undefined, local: r.location, notas: busca ? cut(r.notes, 600) : undefined })),
        itens: bySearch(items, busca, (i) => i.name).slice(0, 120).map((i) => `${i.name} (${i.unit}${i.isIllegal ? ", ilegal" : ""})`),
      };
    },
  }),
  read({
    name: "calcular_fabricacao", area: "fabricacao", perm: "fabricacao.ver",
    description: "Calcula o material e o tempo para fabricar uma quantidade de um item.",
    schema: z.object({ item: itemArg, quantidade: qty }),
    async run(viewer, a) {
      const item = await findItem(viewer, a.item);
      const recipes = await listRecipes();
      if (!recipes.some((r) => r.outputItemId === item.id)) return { erro: `${item.name} não tem receita` };
      const names = new Map((await db.item.findMany()).map((i) => [i.id, i.name]));
      const plan = planCraft(item.id, a.quantidade, recipes);
      return {
        materia_prima: plan.raw.map((r) => `${int(r.quantity)}× ${names.get(r.itemId)}`),
        etapas: plan.steps.map((s) => `${names.get(s.itemId)}: ${s.runs} rodada(s), produz ${int(s.produced)}${s.leftover ? ` (sobram ${int(s.leftover)})` : ""}`),
        tempo_total: plan.totalMinutes == null ? "sem tempo cadastrado" : fmtMinutes(plan.totalMinutes),
      };
    },
  }),
  ...crud<ItemRow>({
    area: "fabricacao", what: "item", find: findItem, name: (i) => i.name, validate: parseItemForm,
    fields: {
      nome: it.text("name", "Nome", 60, (i) => i.name, { required: true }),
      unidade: it.text("unit", "Unidade", 10, (i) => i.unit, { initial: "un" }),
      ilegal: it.bool("isIllegal", "Ilegal", (i) => i.isIllegal),
    },
    create: { name: "criar_item", action: "itens.criar", perm: "fabricacao.criar", title: "Cadastrar item" },
    edit: { name: "editar_item", action: "itens.editar", perm: "fabricacao.editar", title: "Editar item" },
    remove: { name: "apagar_item", action: "itens.apagar", perm: "fabricacao.apagar", title: "Apagar item", warn: "A receita e as metas dele também somem." },
  }),
  ...crud<RecipeRow>({
    area: "fabricacao", what: "receita", find: finder("Receita", listRecipes, (r) => r.outputItem.name), name: (r) => `Receita de ${r.outputItem.name}`, validate: parseRecipeForm,
    hidden: (r) => ({ inputQty: r?.inputs.map((i) => String(i.quantity)) ?? [] }),
    fields: {
      produz: rc.ref("outputItemId", "Produz", findItem, (i) => i.name, (r) => r.outputItemId, (r) => r.outputItem.name, { required: true }),
      quantidade: rc.num("outputQty", "Quantidade por rodada", (r) => r.outputQty, { initial: "1" }),
      insumos: rc.custom<{ item: string; quantidade: number }[]>({
        form: "inputItemId", label: "Insumos", required: true, initial: [],
        schema: z.array(z.object({ item: itemArg, quantidade: qty })).min(1).max(30).describe("A lista COMPLETA de insumos (ao editar, troca a atual)"),
        from: (r) => r.inputs.map((i) => i.itemId),
        before: inputsText,
        resolve: async (viewer, list) => {
          const found = [];
          for (const i of list) found.push({ ...(await findItem(viewer, i.item)), quantity: i.quantidade });
          return { value: found.map((i) => i.id), extra: { inputQty: found.map((i) => String(i.quantity)) }, text: found.map((i) => `${int(i.quantity)}× ${i.name}`).join(", ") };
        },
      }),
      minutos: rc.num("minutes", "Minutos", (r) => r.minutes),
      local: rc.text("location", "Local", 200, (r) => r.location),
      notas: rc.long("notes", "Observações", 2000, (r) => r.notes),
    },
    create: { name: "criar_receita", action: "receitas.criar", perm: "fabricacao.criar", title: "Criar receita" },
    edit: { name: "editar_receita", action: "receitas.editar", perm: "fabricacao.editar", title: "Editar receita" },
    remove: { name: "apagar_receita", action: "receitas.apagar", perm: "fabricacao.apagar", title: "Apagar receita" },
  }),
];

// ---------------- baú ----------------
/** Como na página: saldo e histórico só para quem registra, confere ou estorna. */
const managesVault = (viewer: Viewer) => viewer.can("bau.criar") || viewer.can("bau.editar") || viewer.can("bau.apagar");
const listMoves = (viewer: Viewer) =>
  db.vaultTransaction.findMany({ where: managesVault(viewer) ? {} : { memberId: viewer.member?.id ?? "-" }, include: { item: true, member: true }, orderBy: { createdAt: "desc" }, take: 300 });
type MoveRow = Awaited<ReturnType<typeof listMoves>>[number];
const moveText = (m: MoveRow) => `${m.kind === "ENTRADA" ? "Entrada" : "Saída"}: ${m.asset === "ITEM" ? `${int(m.quantity)}× ${m.item?.name ?? "item"}` : `${money(m.quantity)} (${VAULT_ASSET[m.asset].label.toLowerCase()})`}`;
const moveLabel = (m: MoveRow) => `${m.member?.rpName ?? ""} ${moveText(m)} ${fmtDate(m.createdAt)}`.trim();
const moveLines = (m: MoveRow) => [moveText(m), `${m.member?.rpName ?? "Sem membro"} · ${fmtDateTime(m.createdAt)}`, ...(m.reason ? [m.reason] : [])];
const findMoveWhere = (what: string, ok: (m: MoveRow, v: Viewer) => boolean) => finder(what, async (v: Viewer) => (await listMoves(v)).filter((m) => ok(m, v)), moveLabel);

const vault = [
  read({
    name: "listar_itens", area: "bau", perm: "bau.ver",
    description: "Nomes dos itens cadastrados.",
    schema: z.object({}),
    run: async () => (await db.item.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((i) => i.name),
  }),
  read({
    name: "ver_bau", area: "bau", perm: "bau.ver",
    description: "Movimentações do baú com id; para a gerência também saldos e entregas pendentes.",
    schema: z.object({ busca: z.string().max(80).optional().describe("Item ou membro"), so_pendentes: z.boolean().optional() }),
    async run(viewer, { busca, so_pendentes }) {
      const moves = bySearch((await listMoves(viewer)).filter((m) => !so_pendentes || m.status === "PENDENTE"), busca, moveLabel, true);
      const out = { movimentacoes: moves.slice(0, 20).map((m) => ({ id: m.id, o_que: moveText(m), membro: m.member?.rpName, quando: fmtDateTime(m.createdAt), status: VAULT_STATUS[m.status].label, motivo: cut(m.reason, 100) })), link: "/bau" };
      if (!managesVault(viewer)) return { ...out, aviso: "Este membro só vê as próprias entregas." };
      const [b, items] = await Promise.all([allBalances(), db.item.findMany({ orderBy: { name: "asc" } })]);
      return { saldo: { sujo: money(b.dirty), limpo: money(b.clean), itens: bySearch(items, busca, (i) => i.name).flatMap((i) => (b.items.get(i.id) ? [`${int(b.items.get(i.id)!)}× ${i.name}`] : [])) }, ...out };
    },
  }),
  write({
    name: "entregar_farm", area: "bau", perm: "bau.ver",
    description: "Prepara: a entrega de farm do PRÓPRIO membro no baú (conta na meta).",
    schema: z.object({ item: itemArg, quantidade: qty, observacao: z.string().max(200).optional() }),
    async prepare(viewer, a) {
      const item = await findItem(viewer, a.item);
      const fields = { itemId: item.id, quantity: String(a.quantidade), reason: a.observacao ?? "" };
      parseDeliveryForm(toFormData(fields));
      return { action: "farm.entregar", title: "Entregar farm no baú", lines: [`${int(a.quantidade)}× ${item.name}`, ...(a.observacao ? [a.observacao] : [])], fields };
    },
  }),
  write({
    name: "movimentar_bau", area: "bau", perm: "bau.criar",
    description: "Prepara: registrar entrada ou saída de item ou dinheiro no baú (gerência).",
    schema: z.object({
      tipo: z.enum(["ENTRADA", "SAIDA"]), o_que: z.enum(["ITEM", "DINHEIRO_SUJO", "DINHEIRO_LIMPO"]), item: itemArg.optional(), quantidade: qty.describe("Unidades ou valor em dinheiro"),
      membro: z.string().max(80).optional().describe("De quem veio ou para quem foi"), motivo: z.string().max(300).optional(),
    }),
    async prepare(viewer, a) {
      const item = a.o_que === "ITEM" && a.item ? await findItem(viewer, a.item) : null;
      const member = a.membro ? await findMember(viewer, a.membro) : null;
      const fields = { kind: a.tipo, asset: a.o_que, itemId: item?.id ?? "", quantity: String(a.quantidade), reason: a.motivo ?? "", memberId: member?.id ?? "" };
      parseVaultMoveForm(toFormData(fields));
      return {
        action: "bau.movimentar", title: a.tipo === "ENTRADA" ? "Registrar entrada no baú" : "Registrar saída do baú", fields,
        lines: [item ? `${int(a.quantidade)}× ${item.name}` : `${money(a.quantidade)} · ${VAULT_ASSET[a.o_que].label}`, ...(member ? [`Membro: ${member.rpName}`] : []), ...(a.motivo ? [a.motivo] : [])],
      };
    },
  }),
  onTarget({ name: "conferir_entrega", area: "bau", perm: "bau.editar", action: "bau.conferir", title: "Conferir entrega", description: "Prepara: confirmar uma entrega pendente. Chame uma vez por entrega.", find: findMoveWhere("Entrega pendente", (m) => m.status === "PENDENTE"), lines: moveLines }),
  onTarget({
    name: "estornar_movimentacao", area: "bau", perm: ["bau.editar", "bau.apagar"], action: "bau.estornar", title: "Estornar movimentação", danger: true,
    description: "Prepara: recusar uma entrega pendente ou estornar uma movimentação.",
    find: findMoveWhere("Movimentação", (m, v) => m.status !== "ESTORNADA" && v.can(m.status === "PENDENTE" ? "bau.editar" : "bau.apagar")), lines: moveLines,
  }),
  onTarget({
    name: "cancelar_minha_entrega", area: "bau", perm: "bau.ver", action: "bau.cancelar", title: "Cancelar minha entrega", danger: true,
    description: "Prepara: cancelar uma entrega do PRÓPRIO membro que ainda está pendente.",
    find: findMoveWhere("Entrega sua pendente", (m, v) => m.status === "PENDENTE" && m.memberId === v.member?.id && m.createdById === v.member?.id), lines: moveLines,
  }),
];

// ---------------- metas ----------------
const listGoals = () => db.farmGoal.findMany({ include: { item: true, rank: true }, orderBy: { item: { name: "asc" } } });
const goalName = (g: Awaited<ReturnType<typeof listGoals>>[number]) => `${g.item.name} ${g.rank?.name ?? "geral"}`;
const findGoal = finder("Meta", listGoals, goalName);
const goals = [
  read({
    name: "minhas_metas", area: "metas", perm: "metas.ver",
    description: "Metas de farm da semana do próprio membro (entregue e quanto falta).",
    schema: z.object({}),
    async run(viewer) {
      if (!viewer.member) return { erro: "Sem ficha de membro" };
      const { items, rows, to } = await weeklyGoals(new Date(), viewer.member.id);
      const row = rows[0];
      if (!row) return { aviso: "Você não está com status ativo, então não tem meta nesta semana." };
      return {
        semana_termina: fmtDate(new Date(to.getTime() - 1)), dispensado: row.exempt,
        itens: row.cells.flatMap((c) => (c.applicable ? [{ item: items.find((i) => i.id === c.itemId)?.name, entregue: c.done, meta: c.target, falta: c.missing }] : [])),
        link: "/metas",
      };
    },
  }),
  read({
    name: "ver_metas", area: "metas", perm: "metas.ver",
    description: "Metas cadastradas e o progresso de todos os membros na semana.",
    schema: z.object({ membro: z.string().max(80).optional(), so_devendo: z.boolean().optional() }),
    async run(_viewer, a) {
      const { goals: list, items, rows } = await weeklyGoals();
      const shown = bySearch(rows, a.membro, (r) => r.member.rpName).filter((r) => r.hasGoals && (!a.so_devendo || (!r.complete && !r.exempt)));
      return {
        metas: list.map((g) => ({ meta: goalName(g), quantidade: g.quantity })),
        membros: shown.slice(0, 60).map((r) => ({ nome: r.member.rpName, situacao: r.exempt ? "dispensado" : r.complete ? "completa" : "devendo", progresso: r.cells.flatMap((c) => (c.applicable ? [`${items.find((i) => i.id === c.itemId)?.name} ${c.done}/${c.target}`] : [])).join(", ") })),
      };
    },
  }),
  write({
    name: "criar_meta", area: "metas", perm: "metas.criar",
    description: "Prepara: criar meta semanal de farm por membro, geral ou de uma patente.",
    schema: z.object({ item: itemArg, quantidade: qty, patente: z.string().max(60).optional().describe("Sem patente = todos") }),
    async prepare(viewer, a) {
      const item = await findItem(viewer, a.item);
      const rank = a.patente?.trim() ? await findRank(viewer, a.patente) : null;
      const fields = { itemId: item.id, quantity: String(a.quantidade), rankId: rank?.id ?? "" };
      parseGoalForm(toFormData(fields));
      return { action: "metas.criar", title: "Criar meta semanal", lines: [`${int(a.quantidade)}× ${item.name}`, `Para: ${rank?.name ?? "todos"}`], fields };
    },
  }),
  write({
    name: "mudar_meta", area: "metas", perm: "metas.editar",
    description: "Prepara: mudar a quantidade de uma meta.",
    schema: z.object({ meta: z.string().min(1).max(120).describe('Item e patente ("Metal geral")'), quantidade: qty }),
    async prepare(viewer, a) {
      const g = await findGoal(viewer, a.meta);
      return { action: "metas.editar", title: "Mudar meta", target: g.id, lines: [goalName(g), `${int(g.quantity)} → ${int(a.quantidade)}`], fields: { quantity: String(a.quantidade) } };
    },
  }),
  onTarget({ name: "apagar_meta", area: "metas", perm: "metas.apagar", action: "metas.apagar", title: "Apagar meta", danger: true, description: "Prepara: apagar uma meta.", find: findGoal, lines: (g) => [goalName(g), `${int(g.quantity)} por semana`] }),
];

// ---------------- encomendas ----------------
const listOrders = () => db.order.findMany({ include: { item: true, faction: true, assignedTo: true }, orderBy: { createdAt: "desc" }, take: 300 });
type OrderRow = Awaited<ReturnType<typeof listOrders>>[number];
const orderName = (o: OrderRow) => `${o.customer} ${o.quantity}× ${o.item.name}`;
const findOrder = finder("Encomenda aberta", async () => (await listOrders()).filter((o) => o.status !== "ENTREGUE"), orderName);
const od = fieldsFor<OrderRow>();
const orders = [
  read({
    name: "ver_encomendas", area: "encomendas", perm: "encomendas.ver",
    description: "Encomendas em andamento (com id); com busca, acha também entregues e canceladas.",
    schema: search,
    async run(_viewer, { busca }) {
      const rows = bySearch((await listOrders()).filter((o) => busca || !["ENTREGUE", "CANCELADA"].includes(o.status)), busca, orderName);
      return rows.slice(0, 25).map((o) => ({ id: o.id, cliente: o.customer, faccao: o.faction?.name, pedido: `${int(o.quantity)}× ${o.item.name}`, total: money(orderTotal(o)), pago: o.paid, status: ORDER_STATUS[o.status].label, prazo: o.dueAt ? fmtDate(o.dueAt) : undefined, responsavel: o.assignedTo?.rpName, notas: cut(o.notes, 200) }));
    },
  }),
  ...crud<OrderRow>({
    area: "encomendas", what: "encomenda", find: findOrder, name: orderName, validate: parseOrderForm,
    fields: {
      cliente: od.text("customer", "Cliente", 80, (o) => o.customer, { required: true }),
      faccao: od.ref("factionId", "Facção", findFaction, (f) => f.name, (o) => o.factionId, (o) => o.faction?.name),
      item: od.ref("itemId", "Item", findItem, (i) => i.name, (o) => o.itemId, (o) => o.item.name, { required: true }),
      quantidade: od.num("quantity", "Quantidade", (o) => o.quantity, { required: true }),
      preco_unitario: od.num("unitPrice", "Preço unitário", (o) => o.unitPrice, { money: true, initial: "0" }),
      prazo: od.day("dueAt", "Prazo", (o) => o.dueAt),
      responsavel: od.ref("assignedToId", "Responsável", findMember, (x) => x.rpName, (o) => o.assignedToId, (o) => o.assignedTo?.rpName),
      notas: od.long("notes", "Observações", 1000, (o) => o.notes),
      pago: od.bool("paid", "Já pago", (o) => o.paid),
    },
    create: { name: "criar_encomenda", action: "encomendas.criar", perm: "encomendas.criar", title: "Criar encomenda" },
    edit: { name: "editar_encomenda", action: "encomendas.editar", perm: "encomendas.editar", title: "Editar encomenda" },
    remove: { name: "apagar_encomenda", action: "encomendas.apagar", perm: "encomendas.apagar", title: "Apagar encomenda" },
  }),
  write({
    name: "mover_encomenda", area: "encomendas", perm: "encomendas.editar",
    description: "Prepara: mudar o status da encomenda (para entregar use entregar_encomenda).",
    schema: z.object({ encomenda: z.string().min(1).max(160), status: z.enum(["ABERTA", "PRODUCAO", "PRONTA", "CANCELADA"]) }),
    async prepare(viewer, a) {
      const o = await findOrder(viewer, a.encomenda);
      if (!canMoveOrder(o.status, a.status)) throw new Error(`Não dá para ir de "${ORDER_STATUS[o.status].label}" para "${ORDER_STATUS[a.status].label}"`);
      return { action: "encomendas.mover", title: "Mudar status da encomenda", target: o.id, danger: a.status === "CANCELADA", lines: [orderName(o), `${ORDER_STATUS[o.status].label} → ${ORDER_STATUS[a.status].label}`], fields: { status: a.status } };
    },
  }),
  write({
    name: "entregar_encomenda", area: "encomendas", perm: "encomendas.editar",
    description: "Prepara: entregar uma encomenda pronta. Pergunte se tira do baú e se o pagamento entra no baú, se não disseram.",
    schema: z.object({ encomenda: z.string().min(1).max(160), tirar_do_bau: z.boolean(), pagamento: z.enum(["NAO", "DINHEIRO_SUJO", "DINHEIRO_LIMPO"]).describe("NAO = não lança dinheiro no baú") }),
    async prepare(viewer, a) {
      const o = await findOrder(viewer, a.encomenda);
      if (!canMoveOrder(o.status, "ENTREGUE")) throw new Error("Só encomendas prontas podem ser entregues");
      return {
        action: "encomendas.entregar", title: "Entregar encomenda", target: o.id,
        lines: [orderName(o), a.tirar_do_bau ? "Tira o item do baú" : "Não mexe no estoque do baú", a.pagamento === "NAO" ? "Não lança pagamento" : `Lança ${money(orderTotal(o))} em ${VAULT_ASSET[a.pagamento].label.toLowerCase()}`],
        fields: { takeFromVault: a.tirar_do_bau ? "on" : "", payment: a.pagamento },
      };
    },
  }),
];

// ---------------- vendas ----------------
const listSales = () => db.sale.findMany({ include: { item: true, seller: true }, orderBy: { createdAt: "desc" }, take: 300 });
const saleName = (s: Awaited<ReturnType<typeof listSales>>[number]) => `${s.buyerName} ${s.quantity}× ${s.item.name} ${fmtDate(s.createdAt)}`;
const sales = [
  read({
    name: "ver_vendas", area: "vendas", perm: "vendas.ver",
    description: "Vendas recentes com id (comprador, item, valor, vendedor).",
    schema: search,
    async run(_viewer, { busca }) {
      const rows = bySearch(await listSales(), busca, (s) => `${saleName(s)} ${s.seller?.rpName ?? ""}`, true);
      return rows.slice(0, 25).map((s) => ({ id: s.id, comprador: s.buyerName, item: `${int(s.quantity)}× ${s.item.name}`, total: money(s.quantity * s.unitPrice), vendedor: s.seller?.rpName, quando: fmtDateTime(s.createdAt), cancelada: Boolean(s.cancelledAt), notas: cut(s.notes, 150) }));
    },
  }),
  write({
    name: "registrar_venda", area: "vendas", perm: "vendas.criar",
    description: "Prepara: registrar uma venda. O dinheiro entra no baú e o item sai.",
    schema: z.object({
      comprador: z.string().min(2).max(80), comprador_e_faccao: z.boolean().describe("true se o comprador é uma facção"), id_comprador: z.string().max(10).optional().describe("ID do player"),
      item: itemArg, quantidade: qty, preco_unitario: z.number().int().min(0), pagamento: z.enum(["DINHEIRO_SUJO", "DINHEIRO_LIMPO"]),
      tirar_do_bau: z.boolean().optional().describe("Padrão true"), vendedor: z.string().max(80).optional().describe("Padrão: o próprio membro"), notas: z.string().max(500).optional(),
    }),
    async prepare(viewer, a) {
      const item = await findItem(viewer, a.item);
      const faction = a.comprador_e_faccao ? await findFaction(viewer, a.comprador) : null;
      const seller = a.vendedor ? await findMember(viewer, a.vendedor) : null;
      const fromVault = a.tirar_do_bau ?? true;
      const fields = {
        buyerKind: faction ? "FACCAO" : "PLAYER", factionId: faction?.id ?? "", buyerName: faction ? "" : a.comprador, buyerPassport: a.id_comprador ?? "", itemId: item.id, quantity: String(a.quantidade),
        unitPrice: String(a.preco_unitario), payment: a.pagamento, fromVault: fromVault ? "on" : "", sellerId: seller?.id ?? "", notes: a.notas ?? "",
      };
      parseSaleForm(toFormData(fields));
      return {
        action: "vendas.criar", title: "Registrar venda", fields,
        lines: [`${int(a.quantidade)}× ${item.name} para ${faction?.name ?? a.comprador}`, `${money(a.preco_unitario)} cada · total ${money(a.quantidade * a.preco_unitario)} (${VAULT_ASSET[a.pagamento].label.toLowerCase()})`, fromVault ? "Tira o item do baú" : "Não mexe no estoque do baú", ...(seller ? [`Vendedor: ${seller.rpName}`] : []), ...(a.notas ? [a.notas] : [])],
      };
    },
  }),
  write({
    name: "cancelar_venda", area: "vendas", perm: "vendas.apagar",
    description: "Prepara: cancelar uma venda e desfazer no baú.",
    schema: z.object({ venda: z.string().min(1).max(160).describe("Id da venda ou comprador e item"), motivo: z.string().max(300).optional() }),
    async prepare(viewer, a) {
      const s = await finder("Venda", async () => (await listSales()).filter((x) => !x.cancelledAt), saleName)(viewer, a.venda);
      return { action: "vendas.cancelar", title: "Cancelar venda", target: s.id, danger: true, lines: [saleName(s), `Sai ${money(s.quantity * s.unitPrice)} do baú${s.fromVault ? " e o item volta" : ""}`, ...(a.motivo ? [`Motivo: ${a.motivo}`] : [])], fields: { reason: a.motivo ?? "" } };
    },
  }),
];

export const ECONOMY_TOOLS = [...farm, ...crafting, ...vault, ...goals, ...orders, ...sales];

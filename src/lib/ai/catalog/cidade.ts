import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { BOARD_KIND, LEVIATA_NODE_ID } from "@/lib/board";
import { loadBoard } from "@/lib/board-data";
import { boundsOf, CARD_W, layoutBoard } from "@/lib/board-layout";
import { endOfDayBRT, fmtDate, fmtDateTime, startOfDayBRT, toDateInputBRT, toDateTimeInputBRT } from "@/lib/dates";
import { money } from "@/lib/finance";
import { DIARY_KIND, DOSSIER_STATUS, FACTION_EVENT_KIND, FACTION_RELATION, FACTION_TIE, LORE_CATEGORY, RISK } from "@/lib/labels";
import { DIARY_KINDS, FACTION_EVENT_KINDS, FACTION_RELATIONS, FACTION_TIE_KINDS, LORE_CATEGORIES, parseDiaryForm, parseFactionEventForm, parseFactionForm, parseFactionTieForm, parseLoreForm } from "@/lib/schemas/content";
import { DOSSIER_STATUSES, parseDossierForm, parseDossierLinkForm, parseVehicleForm, THREATS } from "@/lib/schemas/dossier";
import { parseBoardLinkForm, parseBoardNoteForm } from "@/lib/schemas/quadro";
import type { Viewer } from "@/lib/session";
import { toFormData } from "../action-keys";
import { findFaction } from "../finders";
import { br, bySearch, crud, cut, day, fieldsFor, finder, onTarget, pickOne, read, search, write } from "../kit";

// ---------------- lore ----------------
const listLore = () => db.loreArticle.findMany({ orderBy: [{ isPinned: "desc" }, { title: "asc" }] });
type LoreRow = Awaited<ReturnType<typeof listLore>>[number];
const lr = fieldsFor<LoreRow>();
const lore = [
  read({
    name: "ver_lore", area: "lore", perm: "lore.ver",
    description: "Artigos da lore. Com um resultado só, traz o texto.",
    schema: search,
    async run(_viewer, { busca }) {
      const found = bySearch(await listLore(), busca, (a) => `${a.title} ${a.tags.join(" ")} ${LORE_CATEGORY[a.category].label}`);
      return found.slice(0, 30).map((a) => ({ titulo: a.title, categoria: LORE_CATEGORY[a.category].label, resumo: cut(a.summary, 160), link: `/lore/${a.slug}`, ...(found.length === 1 && { texto: cut(a.content, 4500), tags: a.tags }) }));
    },
  }),
  ...crud<LoreRow>({
    area: "lore", what: "artigo da lore", find: finder("Artigo", listLore, (a) => a.title), name: (a) => a.title, validate: parseLoreForm,
    fields: {
      titulo: lr.text("title", "Título", 120, (a) => a.title, { required: true }),
      resumo: lr.text("summary", "Resumo", 280, (a) => a.summary),
      texto: lr.long("content", "Texto", 20000, (a) => a.content, { required: true }),
      categoria: lr.choice("category", "Categoria", LORE_CATEGORIES, LORE_CATEGORY, (a) => a.category),
      aconteceu_em: lr.day("happenedAt", "Aconteceu em", (a) => a.happenedAt),
      tags: lr.text("tags", "Tags", 300, (a) => a.tags.join(", "), { desc: "Tags separadas por vírgula" }),
      fixar: lr.bool("isPinned", "Fixado", (a) => a.isPinned),
      capa: lr.images("coverId", "Capa", (a) => (a.coverId ? [a.coverId] : [])),
    },
    create: { name: "escrever_lore", action: "lore.criar", perm: "lore.criar", title: "Publicar na lore" },
    edit: { name: "editar_lore", action: "lore.editar", perm: "lore.editar", title: "Editar artigo da lore" },
    remove: { name: "apagar_lore", action: "lore.apagar", perm: "lore.apagar", title: "Apagar artigo da lore" },
  }),
];

// ---------------- facções ----------------
type FactionRow = Awaited<ReturnType<typeof findFaction>>;
const fc = fieldsFor<FactionRow>();
const findFactionTie = finder("Relação entre facções", () => db.factionTie.findMany({ include: { a: true, b: true } }), (t) => `${t.a.name} ${t.b.name}`);
const findFactionEvent = finder("Registro", () => db.factionEvent.findMany({ include: { faction: true }, orderBy: { happenedAt: "desc" }, take: 500 }), (e) => `${e.faction.name} ${e.title}`);
const factions = [
  read({
    name: "listar_faccoes", area: "faccoes", perm: "faccoes.ver",
    description: "Facções da cidade: relação com a Leviatã, 01, 02, território e relações com outras facções (aliança, negócios, tensão, guerra). Com busca, traz descrição e histórico.",
    schema: search,
    async run(viewer, { busca }) {
      const all = await db.faction.findMany({
        where: busca ? {} : { isActive: true },
        orderBy: { name: "asc" },
        include: { events: { orderBy: { happenedAt: "desc" }, take: 10 }, tiesA: { include: { b: true } }, tiesB: { include: { a: true } } },
      });
      const found = bySearch(all, busca, (f) => `${f.name} ${f.tag ?? ""}`);
      const full = Boolean(busca) && found.length <= 2;
      const sales = full && viewer.can("vendas.ver") ? await db.sale.findMany({ where: { factionId: { in: found.map((f) => f.id) }, cancelledAt: null }, include: { item: true }, orderBy: { createdAt: "desc" }, take: 10 }) : [];
      return found.slice(0, 40).map((f) => ({
        nome: f.name, sigla: f.tag, relacao: FACTION_RELATION[f.relation].label, lider_01: f.leader, vice_02: f.viceLeader, territorio: f.territory, link: `/faccoes/${f.id}`,
        relacoes_com_faccoes: [...f.tiesA.map((t) => ({ t, other: t.b })), ...f.tiesB.map((t) => ({ t, other: t.a }))].map(({ t, other }) => `${other.name}: ${FACTION_TIE[t.kind].label}${t.notes ? ` (${t.notes})` : ""}`),
        ...(full && {
          tipo: f.kind, ativa: f.isActive, descricao: cut(f.description, 2500),
          historico: f.events.map((e) => ({ id: e.id, quando: fmtDate(e.happenedAt), tipo: FACTION_EVENT_KIND[e.kind].label, titulo: e.title, detalhes: cut(e.description, 200) })),
          vendas: sales.filter((s) => s.factionId === f.id).map((s) => `${fmtDate(s.createdAt)}: ${s.quantity}× ${s.item.name} (${money(s.quantity * s.unitPrice)})`),
        }),
      }));
    },
  }),
  ...crud<FactionRow>({
    area: "faccoes", what: "facção", find: findFaction, name: (f) => f.name, validate: parseFactionForm,
    fields: {
      nome: fc.text("name", "Nome", 60, (f) => f.name, { required: true }),
      sigla: fc.text("tag", "Sigla", 10, (f) => f.tag),
      relacao: fc.choice("relation", "Relação", FACTION_RELATIONS, FACTION_RELATION, (f) => f.relation, { initial: "NEUTRA" }),
      tipo: fc.text("kind", "Tipo", 40, (f) => f.kind, { desc: "Gangue, Máfia, MC, Polícia…" }),
      lider_01: fc.text("leader", "01", 80, (f) => f.leader, { desc: "Líder (01)" }),
      vice_02: fc.text("viceLeader", "02", 80, (f) => f.viceLeader, { desc: "Vice (02)" }),
      territorio: fc.text("territory", "Território", 200, (f) => f.territory),
      descricao: fc.long("description", "Descrição", 10000, (f) => f.description, { desc: "Descrição: o que vende, observações" }),
      cor: fc.text("color", "Cor", 7, (f) => f.color, { desc: "Hexadecimal (#8d8d99)", initial: "#8d8d99" }),
      cor2: fc.text("color2", "Segunda cor", 7, (f) => f.color2, { desc: 'Hexadecimal; "" tira' }),
      ativa: fc.bool("isActive", "Ativa", (f) => f.isActive, { initial: "on" }),
      logo: fc.images("logoId", "Logo", (f) => (f.logoId ? [f.logoId] : [])),
    },
    finish: (_v, f) => ({ ...f, hasColor2: f.color2 ? "on" : "" }),
    create: { name: "criar_faccao", action: "faccoes.criar", perm: "faccoes.criar", title: "Cadastrar facção" },
    edit: { name: "editar_faccao", action: "faccoes.editar", perm: "faccoes.editar", title: "Editar facção" },
    remove: { name: "apagar_faccao", action: "faccoes.apagar", perm: "faccoes.apagar", title: "Apagar facção", warn: "O histórico também some. Fichas e vendas ficam sem facção." },
  }),
  write({
    name: "registrar_historico_faccao", area: "faccoes", perm: "faccoes.editar",
    description: "Prepara: registrar um acontecimento no histórico de uma facção.",
    schema: z.object({ faccao: z.string().min(1).max(60), titulo: z.string().min(3).max(160), tipo: z.enum(FACTION_EVENT_KINDS), detalhes: z.string().max(4000).optional(), dia: day("Padrão: hoje").optional() }),
    async prepare(viewer, a) {
      const f = await findFaction(viewer, a.faccao);
      const fields = { kind: a.tipo, title: a.titulo, description: a.detalhes ?? "", happenedAt: a.dia ?? "" };
      parseFactionEventForm(toFormData(fields));
      return { action: "faccoes.historico", title: "Registrar no histórico da facção", target: f.id, lines: [f.name, `${FACTION_EVENT_KIND[a.tipo].label}: ${a.titulo}`, ...(a.dia ? [br(a.dia)] : []), ...(a.detalhes ? [a.detalhes] : [])], fields };
    },
  }),
  write({
    name: "relacionar_faccoes", area: "faccoes", perm: "faccoes.editar",
    description: "Prepara: registrar ou mudar a relação entre duas facções (não a Leviatã): aliança, negócios, tensão ou guerra.",
    schema: z.object({
      faccao: z.string().min(1).max(60),
      outra: z.string().min(1).max(60),
      tipo: z.enum(FACTION_TIE_KINDS),
      observacao: z.string().max(500).optional().describe("Ex.: disputa pelo porto"),
    }),
    async prepare(viewer, a) {
      const [f, o] = [await findFaction(viewer, a.faccao), await findFaction(viewer, a.outra)];
      if (f.id === o.id) throw new Error("A relação é entre duas facções diferentes");
      const fields = { otherId: o.id, kind: a.tipo, notes: a.observacao ?? "" };
      parseFactionTieForm(toFormData(fields));
      return { action: "faccoes.relacao", title: "Relação entre facções", target: f.id, lines: [`${f.name} × ${o.name}`, FACTION_TIE[a.tipo].label, ...(a.observacao ? [a.observacao] : [])], fields };
    },
  }),
  onTarget({
    name: "encerrar_relacao_faccoes", area: "faccoes", perm: "faccoes.editar", action: "faccoes.relacao.apagar", title: "Encerrar relação entre facções", danger: true,
    description: 'Prepara: encerrar a relação entre duas facções (alvo: "Ballas Vagos").',
    find: findFactionTie,
    lines: (t) => [`${t.a.name} × ${t.b.name}`, FACTION_TIE[t.kind].label],
  }),
  onTarget({
    name: "apagar_historico_faccao", area: "faccoes", perm: "faccoes.editar", action: "faccoes.historico.apagar", title: "Apagar do histórico", danger: true,
    description: "Prepara: apagar um registro do histórico de uma facção (use o id de listar_faccoes).",
    find: findFactionEvent,
    lines: (e) => [e.faction.name, `${fmtDate(e.happenedAt)}: ${e.title}`],
  }),
];

// ---------------- diário ----------------
const listDiary = () => db.diaryEntry.findMany({ include: { faction: true, author: true }, orderBy: { happenedAt: "desc" }, take: 500 });
type DiaryRow = Awaited<ReturnType<typeof listDiary>>[number];
const di = fieldsFor<DiaryRow>();
/** O autor mexe no próprio registro; nos dos outros precisa da permissão (a ação confere de novo). */
const findDiary = (other: "diario.editar" | "diario.apagar") =>
  finder("Registro do diário (que este membro possa mudar)", async (v: Viewer) => (await listDiary()).filter((e) => (e.authorId && e.authorId === v.member?.id ? v.can("diario.criar") : v.can(other))), (e) => e.title);
const diaryCrud = {
  area: "diario", what: "registro do diário da cidade", name: (e: DiaryRow) => `${e.title} · ${fmtDateTime(e.happenedAt)}`, validate: parseDiaryForm,
  fields: {
    titulo: di.text("title", "O que aconteceu", 160, (e) => e.title, { required: true, desc: "O que aconteceu, numa frase" }),
    tipo: di.choice("kind", "Tipo", DIARY_KINDS, DIARY_KIND, (e) => e.kind, { required: true }),
    quando: di.when("happenedAt", "Quando", (e) => e.happenedAt, { desc: "Quando aconteceu; sem isto, agora" }),
    faccao: di.ref("factionId", "Facção", findFaction, (f) => f.name, (e) => e.factionId, (e) => e.faction?.name),
    detalhes: di.long("content", "Detalhes", 4000, (e) => e.content),
  },
} as const;
const diary = [
  read({
    name: "ver_diario", area: "diario", perm: "diario.ver",
    description: "O que foi registrado no diário da cidade num dia, ou a busca por um assunto em qualquer dia.",
    schema: z.object({ dia: day("Dia; se omitido, hoje").optional(), busca: z.string().max(80).optional().describe("Assunto, facção ou pessoa") }),
    async run(_viewer, { dia, busca }) {
      const d = dia ?? (busca ? null : toDateInputBRT(new Date()));
      const rows = d ? await db.diaryEntry.findMany({ where: { happenedAt: { gte: startOfDayBRT(d), lte: endOfDayBRT(d) } }, include: { faction: true, author: true }, orderBy: { happenedAt: "asc" } }) : await listDiary();
      const found = bySearch(rows, busca, (e) => `${e.title} ${e.faction?.name ?? ""} ${e.content ?? ""}`, true).slice(0, 20);
      return { dia: d, registros: found.map((e) => ({ id: e.id, quando: fmtDateTime(e.happenedAt), tipo: DIARY_KIND[e.kind].label, titulo: e.title, faccao: e.faction?.name, detalhes: cut(e.content, 400), por: e.author?.rpName })), link: d ? `/diario?dia=${d}` : "/diario" };
    },
  }),
  ...crud<DiaryRow>({
    ...diaryCrud, find: findDiary("diario.editar"),
    finish: (_v, f) => ({ ...f, happenedAt: f.happenedAt || toDateTimeInputBRT(new Date()) }),
    create: { name: "registrar_diario", action: "diario.registrar", perm: "diario.criar", title: "Registrar no diário" },
    edit: { name: "editar_diario", action: "diario.editar", perm: ["diario.criar", "diario.editar"], title: "Editar registro do diário" },
  }),
  ...crud<DiaryRow>({
    ...diaryCrud, find: findDiary("diario.apagar"),
    remove: { name: "apagar_diario", action: "diario.apagar", perm: ["diario.criar", "diario.apagar"], title: "Apagar do diário" },
  }),
];

// ---------------- dossiê ----------------
const listDossiers = () => db.dossier.findMany({ include: { faction: true, vehicles: true, linksFrom: { include: { to: true } }, linksTo: { include: { from: true } } }, orderBy: { name: "asc" } });
type DossierRow = Awaited<ReturnType<typeof listDossiers>>[number];
const findDossier = finder("Ficha", listDossiers, (d) => d.name);
const ds = fieldsFor<DossierRow>();
const person = z.string().min(1).max(80).describe("Nome da pessoa no dossiê");
const findPlate = finder("Placa", () => db.dossierVehicle.findMany({ include: { dossier: true } }), (v) => `${v.plate} ${v.dossier.name}`);
const findDossierLink = finder("Vínculo", () => db.dossierLink.findMany({ include: { from: true, to: true } }), (l) => `${l.from.name} ${l.to.name}`);
const dossier = [
  read({
    name: "ver_dossie", area: "dossie", perm: "dossie.ver",
    description: "Fichas de pessoas de fora, por nome, apelido, facção, telefone, ID ou placa. Com até 3 resultados, traz tudo.",
    schema: search,
    async run(_viewer, { busca }) {
      const found = bySearch(await listDossiers(), busca, (d) => [d.name, d.nickname, d.faction?.name, d.phone, d.passport, ...d.vehicles.map((v) => v.plate)].filter(Boolean).join(" "));
      return {
        total: found.length,
        fichas: found.slice(0, 80).map((d) =>
          found.length > 3
            ? `${d.name}${d.faction ? ` (${d.faction.name})` : ""}`
            : {
                id: d.id, nome: d.name, apelido: d.nickname, faccao: d.faction?.name, telefone: d.phone, passaporte: d.passport, situacao: DOSSIER_STATUS[d.status].label, ameaca: RISK[d.threat].label, notas: cut(d.notes, 1500), link: `/dossie/${d.id}`,
                placas: d.vehicles.map((v) => [v.plate, v.model, v.color].filter(Boolean).join(" · ")),
                vinculos: [...d.linksFrom.map((l) => `${l.to.name}: ${l.description}`), ...d.linksTo.map((l) => `${l.from.name}: ${l.description}`)],
              },
        ),
      };
    },
  }),
  ...crud<DossierRow>({
    area: "dossie", what: "ficha do dossiê (pessoa de fora)", find: findDossier, name: (d) => d.name, validate: parseDossierForm,
    fields: {
      nome: ds.text("name", "Nome", 80, (d) => d.name, { required: true }),
      apelido: ds.text("nickname", "Apelido", 80, (d) => d.nickname),
      faccao: ds.ref("factionId", "Facção", findFaction, (f) => f.name, (d) => d.factionId, (d) => d.faction?.name),
      telefone: ds.text("phone", "Telefone", 20, (d) => d.phone),
      passaporte: ds.text("passport", "ID", 20, (d) => d.passport),
      situacao: ds.choice("status", "Situação", DOSSIER_STATUSES, DOSSIER_STATUS, (d) => d.status, { initial: "DESCONHECIDO" }),
      ameaca: ds.choice("threat", "Ameaça", THREATS, RISK, (d) => d.threat),
      notas: ds.long("notes", "Anotações", 8000, (d) => d.notes),
      imagens: ds.images("imageIds", "Prints", (d) => d.imageIds, { max: 8 }),
    },
    create: { name: "criar_ficha", action: "dossie.criar", perm: "dossie.criar", title: "Criar ficha no dossiê" },
    edit: { name: "editar_ficha", action: "dossie.editar", perm: "dossie.editar", title: "Editar ficha do dossiê" },
    remove: { name: "apagar_ficha", action: "dossie.apagar", perm: "dossie.apagar", title: "Apagar ficha do dossiê", warn: "Placas e vínculos também somem." },
  }),
  write({
    name: "adicionar_placa", area: "dossie", perm: "dossie.editar",
    description: "Prepara: adicionar a placa de um veículo a uma ficha que já existe.",
    schema: z.object({ pessoa: person, placa: z.string().min(2).max(12), modelo: z.string().max(60).optional(), cor: z.string().max(30).optional() }),
    async prepare(viewer, a) {
      const d = await findDossier(viewer, a.pessoa);
      const fields = { plate: a.placa, model: a.modelo ?? "", color: a.cor ?? "" };
      const v = parseVehicleForm(toFormData(fields));
      return { action: "dossie.placa", title: "Adicionar placa", target: d.id, lines: [d.name, [v.plate, v.model, v.color].filter(Boolean).join(" · ")], fields };
    },
  }),
  onTarget({
    name: "remover_placa", area: "dossie", perm: "dossie.editar", action: "dossie.placa.apagar", title: "Remover placa", danger: true, description: "Prepara: remover uma placa do dossiê.",
    find: findPlate,
    lines: (v) => [v.plate, `Ficha de ${v.dossier.name}`],
  }),
  write({
    name: "vincular_pessoas", area: "dossie", perm: "dossie.editar",
    description: "Prepara: criar um vínculo entre duas fichas do dossiê.",
    schema: z.object({ pessoa: person, outra: person, vinculo: z.string().min(2).max(120).describe("Irmãos, namorada, sócio…") }),
    async prepare(viewer, a) {
      const [from, to] = [await findDossier(viewer, a.pessoa), await findDossier(viewer, a.outra)];
      if (from.id === to.id) throw new Error("Uma ficha não pode ter vínculo com ela mesma");
      const fields = { toId: to.id, description: a.vinculo };
      parseDossierLinkForm(toFormData(fields));
      return { action: "dossie.vinculo", title: "Adicionar vínculo", target: from.id, lines: [`${from.name} ↔ ${to.name}`, a.vinculo], fields };
    },
  }),
  onTarget({
    name: "remover_vinculo", area: "dossie", perm: "dossie.editar", action: "dossie.vinculo.apagar", title: "Remover vínculo", danger: true, description: 'Prepara: remover o vínculo entre duas fichas (alvo: "Fulano Beltrano").',
    find: findDossierLink,
    lines: (l) => [`${l.from.name} ↔ ${l.to.name}`, l.description],
  }),
];

// ---------------- quadro investigativo ----------------
/** O quadro inteiro (sem corte de dias) com tudo que este membro pode ver. */
const board = (viewer: Viewer) => loadBoard(viewer, 0);
type Board = Awaited<ReturnType<typeof board>>;
const findCard = (b: Board, q: string) => pickOne(b.graph.nodes, q, "Cartão", (n) => n.title);
/** Ponto livre ao lado de um cartão, ou à direita de tudo. */
function freeSpot(b: Board, nearId?: string) {
  const layout = layoutBoard(b.graph, b.positions);
  const near = nearId ? layout[nearId] : null;
  if (near) return { x: String(Math.round(near.x + CARD_W + 24)), y: String(Math.round(near.y)) };
  const { maxX } = boundsOf(layout, new Map(b.graph.nodes.map((n) => [n.id, n.kind])));
  return { x: String(Math.round(maxX + CARD_W / 2 + 40)), y: "0" };
}
const findNote = finder("Pista", () => db.boardNote.findMany({ orderBy: { createdAt: "desc" } }), (n) => n.text);
const boardTools = [
  read({
    name: "ver_quadro", area: "quadro", perm: "quadro.ver",
    description: "Cartões do quadro investigativo e as ligações entre eles. Busque por um nome para ver com quem liga.",
    schema: search,
    async run(viewer, { busca }) {
      const { graph } = await board(viewer);
      const title = new Map(graph.nodes.map((n) => [n.id, n.title]));
      const found = bySearch(graph.nodes, busca, (n) => `${n.title} ${n.keywords ?? ""} ${n.kind === "pista" ? (n.text ?? "") : ""}`);
      return {
        total: found.length,
        cartoes: found.slice(0, busca ? 5 : 60).map((n) =>
          busca
            ? { id: n.id, tipo: BOARD_KIND[n.kind].label, titulo: n.title, texto: cut(n.text, 300), ligacoes: graph.edges.filter((e) => e.from === n.id || e.to === n.id).slice(0, 25).map((e) => ({ com: title.get(e.from === n.id ? e.to : e.from), legenda: e.label, barbante_id: e.manualId })) }
            : `${n.title} (${BOARD_KIND[n.kind].label})`,
        ),
      };
    },
  }),
  write({
    name: "colar_pista", area: "quadro", perm: "quadro.editar",
    description: "Prepara: colar uma pista no quadro investigativo.",
    schema: z.object({ texto: z.string().min(3).max(1000), perto_de: z.string().max(120).optional().describe("Cartão que fica ao lado") }),
    async prepare(viewer, a) {
      const b = await board(viewer);
      const near = a.perto_de ? findCard(b, a.perto_de) : null;
      parseBoardNoteForm(toFormData({ text: a.texto }));
      return { action: "quadro.pista", title: "Colar pista no quadro", lines: [a.texto, ...(near ? [`Ao lado de ${near.title}`] : [])], fields: { text: a.texto, ...freeSpot(b, near?.id) } };
    },
  }),
  write({
    name: "editar_pista", area: "quadro", perm: "quadro.editar", description: "Prepara: trocar o texto de uma pista.",
    schema: z.object({ pista: z.string().min(1).max(160).describe("Parte do texto ou id"), texto: z.string().min(3).max(1000) }),
    async prepare(viewer, a) {
      const n = await findNote(viewer, a.pista.replace(/^pista:/, ""));
      return { action: "quadro.pista.editar", title: "Editar pista", target: n.id, lines: [a.texto, `Antes: ${n.text}`], fields: { text: a.texto } };
    },
  }),
  onTarget({ name: "apagar_pista", area: "quadro", perm: "quadro.editar", action: "quadro.pista.apagar", title: "Tirar pista do quadro", danger: true, description: "Prepara: tirar uma pista e os barbantes dela.", find: (v, q) => findNote(v, q.replace(/^pista:/, "")), lines: (n) => [n.text] }),
  write({
    name: "ligar_cartoes", area: "quadro", perm: "quadro.editar", description: "Prepara: puxar um barbante entre dois cartões do quadro (o mesmo par de novo troca a legenda).",
    schema: z.object({ de: z.string().min(1).max(160), para: z.string().min(1).max(160), legenda: z.string().max(80).optional() }),
    async prepare(viewer, a) {
      const b = await board(viewer);
      const [from, to] = [findCard(b, a.de), findCard(b, a.para)];
      if (from.id === to.id) throw new Error("Escolha dois cartões diferentes");
      const fields = { toId: to.id, label: a.legenda ?? "" };
      parseBoardLinkForm(toFormData(fields));
      return { action: "quadro.ligar", title: "Puxar barbante", target: from.id, lines: [`${from.title} ↔ ${to.title}`, ...(a.legenda ? [a.legenda] : [])], fields };
    },
  }),
  write({
    name: "cortar_barbante", area: "quadro", perm: "quadro.editar", description: "Prepara: cortar um barbante puxado à mão entre dois cartões.",
    schema: z.object({ de: z.string().min(1).max(160), para: z.string().min(1).max(160) }),
    async prepare(viewer, a) {
      const b = await board(viewer);
      const [x, y] = [findCard(b, a.de), findCard(b, a.para)];
      const edge = b.graph.edges.find((e) => e.manualId && ((e.from === x.id && e.to === y.id) || (e.from === y.id && e.to === x.id)));
      if (!edge?.manualId) throw new Error("Não há barbante puxado à mão entre esses cartões (as ligações automáticas não dá para cortar)");
      return { action: "quadro.desligar", title: "Cortar barbante", target: edge.manualId, danger: true, lines: [`${x.title} ↔ ${y.title}`, ...(edge.label ? [edge.label] : [])], fields: {} };
    },
  }),
  write({
    name: "mover_cartao", area: "quadro", perm: "quadro.editar", description: "Prepara: mover um cartão do quadro para o lado de outro.",
    schema: z.object({ cartao: z.string().min(1).max(160), perto_de: z.string().min(1).max(160) }),
    async prepare(viewer, a) {
      const b = await board(viewer);
      const [card, near] = [findCard(b, a.cartao), findCard(b, a.perto_de)];
      if (card.id === near.id || card.id === LEVIATA_NODE_ID) throw new Error("Esse cartão não pode ir para lá");
      return { action: "quadro.mover", title: "Mover cartão", target: card.id, lines: [card.title, `Para o lado de ${near.title}`], fields: freeSpot(b, near.id) };
    },
  }),
  write({
    name: "reorganizar_quadro", area: "quadro", perm: "quadro.editar", description: "Prepara: voltar o quadro para a organização automática.",
    schema: z.object({}),
    prepare: async () => ({ action: "quadro.reorganizar", title: "Reorganizar o quadro", danger: true, lines: ["Os cartões arrumados à mão voltam para a posição automática.", "Pistas e barbantes continuam."], fields: {} }),
  }),
];

export const CITY_TOOLS = [...lore, ...factions, ...diary, ...dossier, ...boardTools];

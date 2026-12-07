import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { NOTICE_PRIORITY, STREAM_PLATFORM } from "@/lib/labels";
import { noticeInclude } from "@/lib/polls";
import { NOTICE_PRIORITIES, normalizeStreamHandle, parseFlyerForm, parseNoticeForm, STREAM_HANDLE_HINT, STREAM_PLATFORMS } from "@/lib/schemas/content";
import { parseRuleForm } from "@/lib/schemas/rule";
import type { Viewer } from "@/lib/session";
import { bySearch, crud, cut, fieldsFor, finder, onTarget, pickOne, read, search, write } from "../kit";

// ---------------- mural ----------------
/** Aviso vencido só aparece para quem edita ou apaga, como na página. */
const listNotices = (viewer: Viewer) =>
  db.notice.findMany({
    where: viewer.can("mural.editar") || viewer.can("mural.apagar") ? {} : { OR: [{ expiresAt: null }, { expiresAt: { gte: new Date() } }] },
    include: noticeInclude(viewer.member?.id),
    orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
type NoticeRow = Awaited<ReturnType<typeof listNotices>>[number];
const findNotice = finder("Aviso", listNotices, (n) => n.title);
const nt = fieldsFor<NoticeRow>();
const options = (n: NoticeRow) => n.pollOptions.map((o) => o.text).join("\n");
const noticeFields = {
  titulo: nt.text("title", "Título", 120, (n) => n.title, { required: true }),
  texto: nt.long("content", "Texto", 5000, (n) => n.content),
  prioridade: nt.choice("priority", "Prioridade", NOTICE_PRIORITIES, NOTICE_PRIORITY, (n) => n.priority),
  fixar: nt.bool("isPinned", "Fixado no topo", (n) => n.isPinned),
  vence_em: nt.day("expiresAt", "Vence em", (n) => n.expiresAt),
  enquete: nt.custom<string[]>({
    form: "pollOptions", label: "Enquete", initial: "",
    schema: z.array(z.string().max(80)).max(10).describe("Opções da enquete (2 a 10); [] = sem enquete"),
    from: options, before: (n) => options(n).replaceAll("\n", " / ") || "sem enquete",
    resolve: (_v, list) => ({ value: list.join("\n"), text: list.join(" / ") || "sem enquete" }),
  }),
};
const noticeCrud = { area: "mural", what: "aviso do mural (com enquete opcional)", find: findNotice, name: (n: NoticeRow) => n.title, validate: parseNoticeForm } as const;

const listFlyers = () => db.flyer.findMany({ orderBy: [{ eventDate: "desc" }, { createdAt: "desc" }], take: 100 });
type FlyerRow = Awaited<ReturnType<typeof listFlyers>>[number];
const fl = fieldsFor<FlyerRow>();

const mural = [
  read({
    name: "ver_mural", area: "mural", perm: "mural.ver",
    description: "Avisos da liderança, enquetes (com votos) e flyers.",
    schema: search,
    async run(viewer, { busca }) {
      const now = new Date();
      const notices = bySearch(await listNotices(viewer), busca, (n) => n.title).filter((n) => busca || !n.expiresAt || n.expiresAt >= now);
      const flyers = bySearch(await listFlyers(), busca, (f) => f.title);
      return {
        avisos: notices.slice(0, 8).map((n) => ({
          titulo: n.title, prioridade: NOTICE_PRIORITY[n.priority].label, fixado: n.isPinned, publicado: fmtDate(n.createdAt), vence: n.expiresAt ? fmtDate(n.expiresAt) : undefined, texto: cut(n.content, notices.length === 1 ? 4500 : 400),
          enquete: n.pollOptions.length ? n.pollOptions.map((o) => `${o.text}: ${o._count.votes} voto(s)${n.pollVotes[0]?.optionId === o.id ? " (seu voto)" : ""}`) : undefined,
        })),
        flyers: flyers.slice(0, 10).map((f) => `${f.title}${f.eventDate ? ` (${fmtDate(f.eventDate)})` : ""}`),
      };
    },
  }),
  ...crud<NoticeRow>({
    ...noticeCrud,
    fields: { ...noticeFields, avisar_discord: nt.bool("notifyDiscord", "Enviar no Discord", () => false, { desc: "Só true se o membro pedir para enviar no Discord" }) },
    create: { name: "publicar_aviso", action: "mural.publicar", perm: "mural.criar", title: "Publicar aviso no mural" },
  }),
  ...crud<NoticeRow>({
    ...noticeCrud, fields: noticeFields,
    edit: { name: "editar_aviso", action: "mural.editar", perm: "mural.editar", title: "Editar aviso" },
    remove: { name: "apagar_aviso", action: "mural.apagar", perm: "mural.apagar", title: "Apagar aviso" },
  }),
  write({
    name: "fixar_aviso", area: "mural", perm: "mural.editar", description: "Prepara: fixar ou desafixar um aviso.",
    schema: z.object({ aviso: z.string().min(1).max(120), fixar: z.boolean() }),
    async prepare(viewer, a) {
      const n = await findNotice(viewer, a.aviso);
      if (n.isPinned === a.fixar) throw new Error(a.fixar ? "Esse aviso já está fixado" : "Esse aviso não está fixado");
      return { action: "mural.fixar", title: a.fixar ? "Fixar aviso" : "Desafixar aviso", target: n.id, lines: [n.title], fields: {} };
    },
  }),
  write({
    name: "votar_enquete", area: "mural", perm: "mural.ver", description: "Prepara: o voto do PRÓPRIO membro numa enquete do mural.",
    schema: z.object({ enquete: z.string().min(1).max(120).describe("Título do aviso"), opcao: z.string().min(1).max(80) }),
    async prepare(viewer, a) {
      const n = await findNotice(viewer, a.enquete);
      if (!n.pollOptions.length) throw new Error("Esse aviso não tem enquete");
      const o = pickOne(n.pollOptions, a.opcao, "Opção", (x) => x.text);
      // votar de novo na mesma opção tira o voto
      if (n.pollVotes[0]?.optionId === o.id) throw new Error("Este membro já votou nessa opção");
      return { action: "mural.votar", title: "Votar na enquete", target: n.id, lines: [n.title, `Voto: ${o.text}`], fields: { optionId: o.id } };
    },
  }),
  ...crud<FlyerRow>({
    area: "mural", what: "flyer (precisa de imagem anexada)", find: finder("Flyer", listFlyers, (f) => f.title), name: (f) => f.title, validate: parseFlyerForm,
    fields: {
      titulo: fl.text("title", "Título", 120, (f) => f.title, { required: true }),
      descricao: fl.text("description", "Descrição", 1000, (f) => f.description),
      dia: fl.day("eventDate", "Data do evento", (f) => f.eventDate),
      imagem: fl.images("imageId", "Imagem", (f) => [f.imageId], { required: true }),
    },
    create: { name: "publicar_flyer", action: "flyers.criar", perm: "mural.criar", title: "Publicar flyer" },
    remove: { name: "apagar_flyer", action: "flyers.apagar", perm: "mural.apagar", title: "Apagar flyer" },
  }),
];

// ---------------- lives ----------------
const listChannels = () => db.streamChannel.findMany({ include: { member: true }, orderBy: [{ isLive: "desc" }, { createdAt: "asc" }] });
const findChannel = finder("Canal (que este membro possa remover)", async (v: Viewer) => (await listChannels()).filter((c) => c.memberId === v.member?.id || v.can("lives.apagar")), (c) => `${c.member.rpName} ${STREAM_PLATFORM[c.platform].label} ${c.handle}`);
const lives = [
  read({
    name: "ver_lives", area: "lives", perm: "lives.ver", description: "Canais cadastrados e quem está ao vivo.",
    schema: search,
    async run(_viewer, { busca }) {
      return bySearch(await listChannels(), busca, (c) => `${c.member.rpName} ${c.handle}`).slice(0, 40).map((c) => ({ membro: c.member.rpName, canal: `${STREAM_PLATFORM[c.platform].label}/${c.handle}`, ao_vivo: c.isLive, titulo: c.isLive ? c.title : undefined, espectadores: c.isLive ? c.viewers : undefined }));
    },
  }),
  write({
    name: "adicionar_canal", area: "lives", perm: "lives.criar", description: "Prepara: cadastrar um canal de live do PRÓPRIO membro (até 3).",
    schema: z.object({ plataforma: z.enum(STREAM_PLATFORMS), canal: z.string().min(2).max(200).describe("Link ou nome do canal") }),
    async prepare(_viewer, a) {
      const handle = normalizeStreamHandle(a.plataforma, a.canal);
      if (!handle) throw new Error(`Canal inválido. ${STREAM_HANDLE_HINT[a.plataforma]}`);
      return { action: "lives.adicionar", title: "Adicionar canal", lines: [`${STREAM_PLATFORM[a.plataforma].label}/${handle}`], fields: { platform: a.plataforma, handle } };
    },
  }),
  onTarget({
    name: "remover_canal", area: "lives", perm: "lives.ver", action: "lives.remover", title: "Remover canal", danger: true, description: "Prepara: remover um canal de live (o próprio; o de outros, se o cargo permite).",
    find: findChannel,
    lines: (c) => [`${STREAM_PLATFORM[c.platform].label}/${c.handle}`, c.member.rpName],
  }),
  write({
    name: "atualizar_lives", area: "lives", perm: "lives.editar", description: "Prepara: verificar agora quem está ao vivo.",
    schema: z.object({}),
    prepare: async () => ({ action: "lives.atualizar", title: "Atualizar lives agora", lines: ["Confere todos os canais cadastrados."], fields: {} }),
  }),
];

// ---------------- regras e auditoria ----------------
const listRules = (viewer: Viewer) => db.rulePage.findMany({ where: viewer.can("painel.ver") ? {} : { isPublic: true }, orderBy: { order: "asc" } });
type RuleRow = Awaited<ReturnType<typeof listRules>>[number];
const rl = fieldsFor<RuleRow>();
const management = [
  read({
    name: "ver_regras", area: "regras", perm: ["painel.ver", "assistente.ver"],
    description: "Regras e estatuto da Leviatã. Busque por título ou assunto para ler o texto.",
    schema: search,
    async run(viewer, { busca }) {
      const pages = await listRules(viewer);
      const found = bySearch(pages, busca, (p) => `${p.title} ${p.content}`);
      // assunto que não aparece em nenhuma página: devolve todas para o modelo procurar no texto
      const shown = found.length ? found : pages;
      return shown.map((p) => ({ titulo: p.title, link: `/regras/${p.slug}`, texto: busca ? cut(p.content, Math.floor(5000 / shown.length)) : undefined }));
    },
  }),
  ...crud<RuleRow>({
    area: "regras", what: "página de regras", find: finder("Página de regras", listRules, (p) => p.title), name: (p) => p.title, validate: parseRuleForm,
    fields: {
      titulo: rl.text("title", "Título", 120, (p) => p.title, { required: true }),
      texto: rl.long("content", "Texto", 30000, (p) => p.content, { required: true }),
      ordem: rl.num("order", "Ordem no menu", (p) => p.order, { initial: "0" }),
      publica: rl.bool("isPublic", "Visível para recrutas", (p) => p.isPublic),
    },
    create: { name: "criar_regra", action: "regras.criar", perm: "regras.criar", title: "Criar página de regras" },
    edit: { name: "editar_regra", action: "regras.editar", perm: "regras.editar", title: "Editar página de regras" },
    remove: { name: "apagar_regra", action: "regras.apagar", perm: "regras.apagar", title: "Apagar página de regras", warn: "O histórico de versões também some." },
  }),
  read({
    name: "ver_auditoria", area: "auditoria", perm: "auditoria.ver", description: "O que foi feito no painel e por quem (mais recentes primeiro).",
    schema: z.object({ busca: z.string().max(80).optional().describe("Membro ou assunto") }),
    async run(_viewer, { busca }) {
      const logs = await db.auditLog.findMany({ include: { user: { include: { member: true } } }, orderBy: { createdAt: "desc" }, take: busca ? 1000 : 30 });
      return bySearch(logs, busca, (l) => `${l.user?.member?.rpName ?? l.user?.username ?? ""} ${l.summary}`, true).slice(0, 30).map((l) => `${fmtDateTime(l.createdAt)} · ${l.user?.member?.rpName ?? l.user?.username ?? "sistema"}: ${l.summary}`);
    },
  }),
];

export const COMMS_TOOLS = [...mural, ...lives, ...management];

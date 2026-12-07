import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { activeAbsenceWhere } from "@/lib/absences";
import { botDataFor } from "@/lib/bot-lvt";
import { assertCanChangeContact } from "@/lib/contact-lock";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { money } from "@/lib/finance";
import { ABSENCE_STATUS, MEMBER_STATUS, PUNISHMENT_KIND, PUNISHMENT_STATUS } from "@/lib/labels";
import { EDITABLE_STATUSES, inFactionWhere, isGone } from "@/lib/members";
import { ALL_PERMISSIONS, describePermissions } from "@/lib/permissions";
import { suggestRankColor } from "@/lib/rank-colors";
import { parseAbsenceForm } from "@/lib/schemas/absence";
import { parsePunishmentForm, PUNISHMENT_KINDS } from "@/lib/schemas/finance";
import { memberSchema, parseDismissForm, parseRegistrationForm } from "@/lib/schemas/member";
import { parseManagementForm, parseRankForm, parseSectorForm } from "@/lib/schemas/rank";
import { formToObject } from "@/lib/actions";
import type { Viewer } from "@/lib/session";
import { toFormData, type FormValue } from "../action-keys";
import { findAnyMember, findManagement, findMember, findRank, findSector } from "../finders";
import { br, bySearch, crud, cut, day, fieldsFor, finder, onTarget, read, search, write } from "../kit";

type MemberRow = Awaited<ReturnType<typeof findAnyMember>>;
type RankRow = Awaited<ReturnType<typeof findRank>>;
type SectorRow = Awaited<ReturnType<typeof findSector>>;
type ManagementRow = Awaited<ReturnType<typeof findManagement>>;

const who = z.string().min(1).max(80).describe("Nome do membro");

// ---------------- membros ----------------
const m = fieldsFor<MemberRow>();
const memberBase = {
  nome: m.text("rpName", "Nome", 80, (r) => r.rpName, { required: true, desc: "Nome na cidade" }),
  passaporte: m.text("passport", "ID", 20, (r) => r.passport, { desc: "ID / passaporte" }),
  telefone: m.text("phone", "Telefone", 20, (r) => r.phone),
  status: m.choice("status", "Status", EDITABLE_STATUSES, MEMBER_STATUS, (r) => (isGone(r.status) ? "ATIVO" : r.status)),
  entrou_em: m.day("joinedAt", "Na fac desde", (r) => r.joinedAt),
  aniversario: m.day("birthday", "Aniversário", (r) => r.birthday),
  observacoes: m.long("notes", "Observações", 4000, (r) => r.notes),
};
const validateMember = (fd: FormData) => memberSchema.parse(formToObject(fd));

const findGone = finder("Ex-membro", () => db.member.findMany({ where: { NOT: inFactionWhere } }), (r) => r.rpName);
const members = [
  read({
    name: "buscar_membro", area: "membros", perm: "membros.ver",
    description: "Membros da fac por nome, ID, patente ou setor. Com um resultado só, traz a ficha completa e o histórico.",
    schema: z.object({ busca: z.string().max(60).optional().describe("Nome, ID, patente ou setor; vazio lista todos"), fora_da_fac: z.boolean().optional().describe("true = quem saiu ou foi expulso") }),
    async run(_viewer, { busca, fora_da_fac }) {
      const rows = await db.member.findMany({
        where: fora_da_fac ? { NOT: inFactionWhere } : inFactionWhere,
        include: { rank: true, sector: true, managements: true, absences: { where: activeAbsenceWhere(), take: 1 }, promotions: { include: { fromRank: true, toRank: true }, orderBy: { createdAt: "desc" }, take: 5 } },
        orderBy: [{ rank: { order: "asc" } }, { rpName: "asc" }],
      });
      const found = bySearch(rows, busca, (r) => [r.rpName, r.passport, r.rank?.name, r.sector?.name].filter(Boolean).join(" "));
      return {
        total: found.length,
        membros: found.slice(0, 60).map((r) => ({
          nome: r.rpName, patente: r.rank?.name, setor: r.sector?.name, status: r.absences.length ? "Ausente" : MEMBER_STATUS[r.status].label,
          ...(found.length <= 8 && { id: r.id, passaporte: r.passport, telefone: r.phone, gerencias: r.managements.map((g) => g.name), link: `/membros/${r.id}` }),
          ...(found.length === 1 && {
            na_fac_desde: fmtDate(r.joinedAt), aniversario: r.birthday ? fmtDate(r.birthday) : undefined, observacoes: r.notes, saiu_em: r.leftAt ? fmtDate(r.leftAt) : undefined, motivo_saida: r.leftReason,
            promocoes: r.promotions.map((p) => `${fmtDate(p.createdAt)}: ${p.fromRank?.name ?? "—"} → ${p.toRank?.name ?? "—"}${p.reason ? ` (${p.reason})` : ""}`),
          }),
        })),
      };
    },
  }),
  ...crud<MemberRow>({
    area: "membros", what: "ficha de membro", find: findAnyMember, name: (r) => r.rpName, validate: validateMember,
    fields: { ...memberBase, patente: m.ref("rankId", "Patente", findRank, (r) => r.name, (r) => r.rankId, (r) => r.rank?.name) },
    create: { name: "cadastrar_membro", action: "membros.cadastrar", perm: "membros.criar", title: "Cadastrar membro" },
  }),
  ...crud<MemberRow>({
    area: "membros", what: "ficha de membro", find: findAnyMember, name: (r) => r.rpName, validate: validateMember,
    fields: memberBase,
    finish: (viewer, f, before) => {
      if (before) assertCanChangeContact(viewer.isDev, before, { passport: String(f.passport), phone: String(f.phone) });
    },
    edit: { name: "editar_membro", action: "membros.editar", perm: "membros.editar", title: "Editar ficha", description: 'Prepara: editar a ficha de um membro (não muda patente nem setor). Mande só o que muda; "" limpa.' },
  }),
  write({
    name: "mudar_patente", area: "membros", perm: "membros.patente",
    description: "Prepara: promover ou rebaixar um membro.",
    schema: z.object({ membro: who, patente: z.string().max(60).describe('Nova patente; "" deixa sem patente'), motivo: z.string().max(300).optional() }),
    async prepare(viewer, a) {
      const member = await findMember(viewer, a.membro);
      const rank = a.patente.trim() ? await findRank(viewer, a.patente) : null;
      if (member.rankId === (rank?.id ?? null)) throw new Error(`${member.rpName} já tem essa patente`);
      return {
        action: "membros.patente", title: "Alterar patente", target: member.id,
        lines: [member.rpName, `${member.rank?.name ?? "Sem patente"} → ${rank?.name ?? "Sem patente"}`, ...(a.motivo ? [`Motivo: ${a.motivo}`] : [])],
        fields: { rankId: rank?.id ?? "", reason: a.motivo ?? "" },
      };
    },
  }),
  write({
    name: "mudar_setor", area: "membros", perm: "membros.setor",
    description: "Prepara: mudar o setor de um membro e dar ou tirar gerências.",
    schema: z.object({
      membro: who,
      setor: z.string().max(60).optional().describe('Novo setor; "" tira do setor'),
      dar_gerencias: z.array(z.string()).max(10).optional(),
      tirar_gerencias: z.array(z.string()).max(10).optional(),
    }),
    async prepare(viewer, a) {
      const member = await findMember(viewer, a.membro);
      const sector = a.setor === undefined ? member.sector : a.setor.trim() ? await findSector(viewer, a.setor) : null;
      const give = await Promise.all((a.dar_gerencias ?? []).map((g) => findManagement(viewer, g)));
      const take = await Promise.all((a.tirar_gerencias ?? []).map((g) => findManagement(viewer, g)));
      if ((give.length || take.length) && !viewer.can("gerencias.editar")) throw new Error("Este membro não pode mudar gerências");
      const before = member.managements.map((g) => g.id);
      const after = [...new Set([...before, ...give.map((g) => g.id)])].filter((id) => !take.some((g) => g.id === id));
      const lines = [member.rpName];
      if (sector?.id !== member.sector?.id) lines.push(`Setor: ${member.sector?.name ?? "nenhum"} → ${sector?.name ?? "nenhum"}`);
      const added = give.filter((g) => !before.includes(g.id) && after.includes(g.id));
      const removed = take.filter((g) => before.includes(g.id));
      if (added.length) lines.push(`Dá gerência: ${added.map((g) => g.name).join(", ")}`);
      if (removed.length) lines.push(`Tira gerência: ${removed.map((g) => g.name).join(", ")}`);
      if (lines.length === 1) throw new Error("Nada mudaria: já está assim.");
      const touched = added.length + removed.length > 0;
      return { action: "membros.setor", title: "Setor e gerências", target: member.id, lines, fields: { sectorId: sector?.id ?? "", ...(touched && { managementsField: "1", managementIds: after }) } };
    },
  }),
  write({
    name: "desligar_membro", area: "membros", perm: "membros.apagar",
    description: "Prepara: desligar um membro (saiu por conta própria ou foi expulso). Tira o acesso ao painel.",
    schema: z.object({ membro: who, tipo: z.enum(["SAIU", "EXPULSO"]), motivo: z.string().min(3).max(500) }),
    async prepare(viewer, a) {
      const member = await findMember(viewer, a.membro);
      const fields = { kind: a.tipo, reason: a.motivo };
      parseDismissForm(toFormData(fields));
      return { action: "membros.desligar", title: a.tipo === "EXPULSO" ? "Expulsar membro" : "Desligar membro", target: member.id, danger: true, lines: [member.rpName, `Motivo: ${a.motivo}`, "Perde o acesso ao painel."], fields };
    },
  }),
  onTarget({
    name: "readmitir_membro", area: "membros", perm: "membros.apagar", action: "membros.readmitir", title: "Readmitir membro",
    description: "Prepara: trazer de volta quem saiu ou foi expulso.",
    find: findGone,
    lines: (r) => [r.rpName, "Volta como ativo, com acesso ao painel. Expulsão ativa é anulada."],
  }),
];

// ---------------- hierarquia ----------------
/** "bau.ver", "bau.*" ou "admin" → chaves válidas */
function expandKeys(keys: string[]) {
  return keys.flatMap((raw) => {
    const key = raw.trim().toLowerCase();
    const area = key.split(".")[0];
    const inArea = ALL_PERMISSIONS.filter((p) => p.startsWith(`${area}.`));
    if (key.endsWith(".*") && inArea.length) return inArea;
    if ((ALL_PERMISSIONS as string[]).includes(key)) return [key];
    throw new Error(`A permissão "${raw}" não existe. ${inArea.length ? `Nesta área: ${inArea.join(", ")}` : `Áreas: ${[...new Set(ALL_PERMISSIONS.map((p) => p.split(".")[0]))].join(", ")}`}`);
  });
}

function permissionFields<R extends { permissions: string[] }>() {
  const f = fieldsFor<R>();
  const field = (label: string, apply: (current: string[], keys: string[]) => string[]) =>
    f.custom<string[]>({
      form: "permissions", label, initial: [],
      schema: z.array(z.string()).max(120).describe(`${label}: chaves "area.ver", "area.criar", "area.editar", "area.apagar" ou "area.*"`),
      from: (r) => r.permissions,
      before: () => "",
      resolve: (_v, keys, current: FormValue) => {
        const expanded = expandKeys(keys);
        return { value: apply(current as string[], expanded), text: expanded.includes("admin") ? "ADMINISTRADOR (tudo)" : describePermissions(expanded) };
      },
    });
  return {
    dar_permissoes: field("Dá permissões", (cur, keys) => [...new Set([...cur, ...keys])]),
    tirar_permissoes: field("Tira permissões", (cur, keys) => cur.filter((p) => !keys.includes(p))),
  };
}

const rk = fieldsFor<RankRow>();
const sc = fieldsFor<SectorRow>();
const mg = fieldsFor<ManagementRow>();
const COLOR = "Cor em hexadecimal (#06d4ec)";
const ROLE = "ID do cargo no Discord (só números)";

const hierarchy = [
  read({
    name: "ver_hierarquia", area: "hierarquia", perm: "hierarquia.ver",
    description: "Patentes (ordem 1 = topo), setores e gerências, com quantos membros e as permissões de cada um.",
    schema: search,
    async run(_viewer, { busca }) {
      const count = { _count: { select: { members: { where: inFactionWhere } } } } as const;
      const [ranks, sectors, managements] = await Promise.all([
        db.rank.findMany({ orderBy: { order: "asc" }, include: count }),
        db.sector.findMany({ orderBy: { order: "asc" }, include: count }),
        db.management.findMany({ orderBy: { order: "asc" }, include: { ...count, sector: true, members: { where: inFactionWhere, select: { rpName: true } } } }),
      ]);
      const perms = (p: string[]) => (busca ? describePermissions(p) : undefined);
      return {
        patentes: bySearch(ranks, busca, (r) => r.name).map((r) => ({ nome: r.name, ordem: r.order, cor: r.color, membros: r._count.members, permissoes: perms(r.permissions) })),
        setores: bySearch(sectors, busca, (r) => r.name).map((r) => ({ nome: r.name, descricao: r.description, membros: r._count.members, permissoes: perms(r.permissions) })),
        gerencias: bySearch(managements, busca, (r) => r.name).map((r) => ({ nome: r.name, setor: r.sector?.name, membros: r.members.map((x) => x.rpName), permissoes: perms(r.permissions) })),
        dica: busca ? undefined : "Busque pelo nome para ver as permissões.",
      };
    },
  }),
  ...crud<RankRow>({
    area: "hierarquia", what: "patente", find: findRank, name: (r) => r.name, validate: parseRankForm,
    fields: {
      nome: rk.text("name", "Nome", 60, (r) => r.name, { required: true }),
      ordem: rk.num("order", "Ordem", (r) => r.order, { required: true, desc: "Posição na hierarquia (1 = topo)" }),
      cor: rk.text("color", "Cor", 7, (r) => r.color, { desc: COLOR }),
      cargo_discord: rk.text("discordRoleId", "Cargo do Discord", 30, (r) => r.discordRoleId, { desc: ROLE }),
      ...permissionFields<RankRow>(),
    },
    finish: (_v, f) => ({ ...f, color: f.color || suggestRankColor(Number(f.order)) }),
    create: { name: "criar_patente", action: "patentes.criar", perm: "patentes.criar", title: "Criar patente" },
    edit: { name: "editar_patente", action: "patentes.editar", perm: "patentes.editar", title: "Editar patente" },
    remove: { name: "apagar_patente", action: "patentes.apagar", perm: "patentes.apagar", title: "Apagar patente" },
  }),
  ...crud<SectorRow>({
    area: "hierarquia", what: "setor", find: findSector, name: (r) => r.name, validate: parseSectorForm,
    fields: {
      nome: sc.text("name", "Nome", 40, (r) => r.name, { required: true }),
      descricao: sc.text("description", "O que faz", 60, (r) => r.description),
      cor: sc.text("color", "Cor", 7, (r) => r.color, { desc: COLOR, initial: "#06d4ec" }),
      ordem: sc.num("order", "Ordem", (r) => r.order),
      cargo_discord: sc.text("discordRoleId", "Cargo do Discord", 30, (r) => r.discordRoleId, { desc: ROLE }),
      ...permissionFields<SectorRow>(),
    },
    create: { name: "criar_setor", action: "setores.criar", perm: "setores.criar", title: "Criar setor" },
    edit: { name: "editar_setor", action: "setores.editar", perm: "setores.editar", title: "Editar setor" },
    remove: { name: "apagar_setor", action: "setores.apagar", perm: "setores.apagar", title: "Apagar setor" },
  }),
  ...crud<ManagementRow>({
    area: "hierarquia", what: "gerência", find: findManagement, name: (r) => r.name, validate: parseManagementForm,
    fields: {
      nome: mg.text("name", "Nome", 40, (r) => r.name, { required: true }),
      setor: mg.ref("sectorId", "Setor", findSector, (s) => s.name, (r) => r.sectorId, (r) => r.sector?.name),
      ordem: mg.num("order", "Ordem", (r) => r.order),
      cargo_discord: mg.text("discordRoleId", "Cargo do Discord", 30, (r) => r.discordRoleId, { desc: ROLE }),
      ...permissionFields<ManagementRow>(),
    },
    create: { name: "criar_gerencia", action: "gerencias.criar", perm: "gerencias.criar", title: "Criar gerência" },
    edit: { name: "editar_gerencia", action: "gerencias.editar", perm: "gerencias.editar", title: "Editar gerência" },
    remove: { name: "apagar_gerencia", action: "gerencias.apagar", perm: "gerencias.apagar", title: "Apagar gerência", warn: "Os membros perdem as permissões que ela dava." },
  }),
];

// ---------------- ausências ----------------
const own = (viewer: Viewer) => ({ memberId: viewer.member?.id ?? "-" });
const listAbsences = (viewer: Viewer) =>
  db.absence.findMany({
    where: { endsAt: { gte: new Date() }, status: { in: ["PENDENTE", "APROVADA"] }, ...(viewer.can("ausencias.ver") ? {} : own(viewer)) },
    include: { member: true },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
type AbsenceRow = Awaited<ReturnType<typeof listAbsences>>[number];
const absenceLines = (a: AbsenceRow) => [a.member.rpName, `De ${fmtDate(a.startsAt)} até ${fmtDate(a.endsAt)}`, a.reason];
const findAbsence = finder("Ausência", listAbsences, (a) => a.member.rpName);
const findPendingAbsence = finder("Ausência pendente", async (v) => (await listAbsences(v)).filter((a) => a.status === "PENDENTE"), (a) => a.member.rpName);

const absences = [
  read({
    name: "ver_ausencias", area: "ausencias", perm: ["painel.ver", "ausencias.ver"],
    description: "Ausências atuais, futuras e pendentes (de todos, se o cargo permite; senão só as próprias).",
    schema: z.object({}),
    async run(viewer) {
      return (await listAbsences(viewer)).slice(0, 40).map((a) => ({ id: a.id, membro: a.member.rpName, de: fmtDate(a.startsAt), ate: fmtDate(a.endsAt), motivo: cut(a.reason, 120), status: ABSENCE_STATUS[a.status].label }));
    },
  }),
  write({
    name: "avisar_ausencia", area: "ausencias", perm: "ausencias.criar",
    description: "Prepara: avisar a ausência do próprio membro. Manda aviso no Discord.",
    schema: z.object({ inicio: day("Primeiro dia fora"), volta: day("Dia da volta"), motivo: z.string().min(3).max(500) }),
    async prepare(_viewer, a) {
      const fields = { startsAt: a.inicio, endsAt: a.volta, reason: a.motivo };
      parseAbsenceForm(toFormData(fields));
      return { action: "ausencia.avisar", title: "Avisar ausência", lines: [`De ${br(a.inicio)} até ${br(a.volta)}`, a.motivo], fields };
    },
  }),
  onTarget({ name: "aprovar_ausencia", area: "ausencias", perm: "ausencias.editar", action: "ausencia.aprovar", title: "Aprovar ausência", description: "Prepara: aprovar uma ausência pendente.", find: findPendingAbsence, lines: absenceLines }),
  onTarget({ name: "recusar_ausencia", area: "ausencias", perm: "ausencias.editar", action: "ausencia.recusar", title: "Recusar ausência", description: "Prepara: recusar uma ausência pendente.", danger: true, find: findPendingAbsence, lines: absenceLines }),
  onTarget({
    name: "cancelar_ausencia", area: "ausencias", perm: "painel.ver", action: "ausencia.cancelar", title: "Cancelar ausência",
    description: "Prepara: cancelar uma ausência ou encerrar a que já começou (voltou antes).",
    find: async (viewer, q) => {
      const a = await findAbsence(viewer, q);
      if (a.memberId !== viewer.member?.id && !viewer.can("ausencias.apagar")) throw new Error("Este membro só pode cancelar as próprias ausências");
      return a;
    },
    lines: (a) => [...absenceLines(a), ...(a.startsAt <= new Date() ? ["Já começou: encerra agora."] : [])],
  }),
];

// ---------------- punições ----------------
const listPunishments = (viewer: Viewer) =>
  db.punishment.findMany({ where: viewer.can("punicoes.ver") ? {} : own(viewer), include: { member: true }, orderBy: { createdAt: "desc" }, take: 300 });
type PunishmentRow = Awaited<ReturnType<typeof listPunishments>>[number];
const punishmentLabel = (p: PunishmentRow) => `${p.member.rpName} ${PUNISHMENT_KIND[p.kind].label} ${fmtDate(p.createdAt)}`;
const findOpenPunishment = finder("Punição ativa", async (v) => (await listPunishments(v)).filter((p) => p.status === "ATIVA"), punishmentLabel);
const findRevocable = finder("Punição", async (v) => (await listPunishments(v)).filter((p) => p.status !== "REVOGADA"), punishmentLabel);

const punishments = [
  read({
    name: "ver_punicoes", area: "punicoes", perm: ["painel.ver", "punicoes.ver"],
    description: "Punições aplicadas (de todos, se o cargo permite; senão só as próprias).",
    schema: z.object({ membro: z.string().max(80).optional() }),
    async run(viewer, { membro }) {
      return bySearch(await listPunishments(viewer), membro, (p) => p.member.rpName).slice(0, 25).map((p) => ({
        id: p.id, membro: p.member.rpName, tipo: PUNISHMENT_KIND[p.kind].label, motivo: cut(p.reason, 160), status: p.expiresAt && p.expiresAt < new Date() && p.status === "ATIVA" ? "Vencida" : PUNISHMENT_STATUS[p.status].label,
        multa: p.fineAmount ? money(p.fineAmount) : undefined, aplicada: fmtDateTime(p.createdAt), vence: p.expiresAt ? fmtDate(p.expiresAt) : undefined,
      }));
    },
  }),
  write({
    name: "aplicar_punicao", area: "punicoes", perm: "punicoes.criar",
    description: "Prepara: punir um membro. MULTA exige valor, SUSPENSAO exige dias, REBAIXAMENTO exige nova_patente. EXPULSAO tira o acesso.",
    schema: z.object({
      membro: who, tipo: z.enum(PUNISHMENT_KINDS), motivo: z.string().min(5).max(1000),
      valor: z.number().int().positive().optional().describe("Valor da multa"),
      dias: z.number().int().min(1).max(365).optional().describe("Duração; advertência sem dias vale 30"),
      nova_patente: z.string().max(60).optional(),
    }),
    async prepare(viewer, a) {
      const member = await findMember(viewer, a.membro);
      const rank = a.nova_patente ? await findRank(viewer, a.nova_patente) : null;
      const fields = { memberId: member.id, kind: a.tipo, reason: a.motivo, fineAmount: a.valor ? String(a.valor) : "", days: a.dias ? String(a.dias) : "", toRankId: rank?.id ?? "" };
      parsePunishmentForm(toFormData(fields));
      return {
        action: "punicoes.aplicar", title: "Aplicar punição", danger: true, fields,
        lines: [`${member.rpName} · ${PUNISHMENT_KIND[a.tipo].label}`, `Motivo: ${a.motivo}`, ...(a.valor ? [`Multa: ${money(a.valor)}`] : []), ...(a.dias ? [`Duração: ${a.dias} dia(s)`] : []), ...(rank ? [`Nova patente: ${rank.name}`] : [])],
      };
    },
  }),
  onTarget({ name: "punicao_cumprida", area: "punicoes", perm: "punicoes.editar", action: "punicoes.cumprir", title: "Marcar punição como cumprida", description: "Prepara: marcar uma punição ativa como cumprida (ex.: multa paga).", find: findOpenPunishment, lines: (p) => [punishmentLabel(p), p.reason] }),
  write({
    name: "revogar_punicao", area: "punicoes", perm: "punicoes.apagar",
    description: "Prepara: anular uma punição. Anular expulsão devolve o membro à fac.",
    schema: z.object({ alvo: z.string().min(1).max(120).describe("Id da punição ou nome do membro"), motivo: z.string().min(3).max(500) }),
    async prepare(viewer, a) {
      const p = await findRevocable(viewer, a.alvo);
      return { action: "punicoes.revogar", title: "Revogar punição", target: p.id, danger: true, lines: [punishmentLabel(p), p.reason, `Por que revogar: ${a.motivo}`], fields: { revokeReason: a.motivo } };
    },
  }),
];

// ---------------- o próprio registro ----------------
const registration = [
  write({
    name: "atualizar_meu_registro", area: "registro", perm: "painel.ver",
    description: "Prepara: mudar o nome na cidade, telefone ou ID do PRÓPRIO membro. Telefone e ID já preenchidos só o dev muda.",
    schema: z.object({ nome: z.string().max(60).optional(), telefone: z.string().max(20).optional(), passaporte: z.string().max(10).optional() }),
    async prepare(viewer, a) {
      const me = viewer.member;
      if (!me) throw new Error("Sem ficha de membro");
      const fields = { rpName: a.nome ?? me.rpName, phone: a.telefone ?? me.phone ?? "", passport: a.passaporte ?? me.passport ?? "" };
      assertCanChangeContact(viewer.isDev, me, fields);
      parseRegistrationForm(toFormData(fields));
      return { action: "registro.salvar", title: "Atualizar meu registro", lines: [fields.rpName, `Telefone: ${fields.phone}`, `ID: ${fields.passport}`], fields };
    },
  }),
];

const ranking = [
  read({
    name: "ver_ranking", area: "ranking", perm: "ranking.ver",
    description: "Dados do bot do Discord: destaques da semana e do mês, ranking de vendas e metas da semana.",
    schema: search,
    async run(viewer, { busca }) {
      const bot = await botDataFor(viewer);
      if (!bot) return "O bot do Discord ainda não enviou dados.";
      const { highlights: h, ranking: r, goals: g } = bot;
      return {
        atualizado: fmtDateTime(bot.sentAt),
        destaque_semana: h?.semana && { nome: h.semana.membro.nome, vendas: h.semana.vendas, periodo: h.semana.periodo },
        destaque_mes: h?.mes && { nome: h.mes.membro.nome, nota: h.mes.nota, periodo: h.mes.periodo },
        vendas_semana: r && { periodo: r.semana, vendas: r.vendas, total: r.total ?? undefined, ranking: bySearch(r.ranking, busca, (m) => m.nome, true).slice(0, 30).map((m) => ({ posicao: m.posicao, nome: m.nome, vendas: m.vendas, total: m.total ?? undefined, eu: m.id === viewer.user.discordId || undefined })) },
        metas: g && { completaram: g.completaram, membros: bySearch(g.membros, busca, (m) => m.nome, true).slice(0, 60).map((m) => ({ nome: m.nome, percentual: m.percentual, situacao: m.ausente ? "ausente" : m.completa ? "completa" : "faltando" })) },
      };
    },
  }),
];

export const FAC_TOOLS = [...members, ...hierarchy, ...absences, ...ranking, ...punishments, ...registration];

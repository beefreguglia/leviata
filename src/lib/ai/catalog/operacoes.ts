import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { unavailableMembers } from "@/lib/availability";
import { botDataFor } from "@/lib/bot-lvt";
import { fmtDateTime } from "@/lib/dates";
import { money } from "@/lib/finance";
import { ATTENDANCE, EVENT_KIND, EVENT_RESULT, EVENT_STATUS, PILOT_ROLE, PIN_CATEGORY, TACTICAL_KIND } from "@/lib/labels";
import { getMapConfig } from "@/lib/map-config";
import { MAP_ROUTES } from "@/lib/map-routes";
import { inFactionWhere } from "@/lib/members";
import { EVENT_KINDS, mapConfigSchema, parseEventForm, parseLineupForm, parsePerimeterForm, parsePinForm, parseReportForm, PIN_CATEGORIES } from "@/lib/schemas/ops";
import { parsePilotFeedbackForm, parsePilotProfileForm, parsePropulsionPinForm, PROPULSION_MAPS, TACTICAL_KINDS, type PropulsionMapKey } from "@/lib/schemas/propulsao";
import { existingUploadIds } from "@/lib/uploads";
import type { Viewer } from "@/lib/session";
import { toFormData } from "../action-keys";
import { findFaction, findMember } from "../finders";
import { bySearch, crud, cut, fieldsFor, finder, onTarget, pickOne, read, search, write, type AssistantTool } from "../kit";

const eventArg = z.string().min(1).max(160).describe("Título ou id do evento");

// ---------------- agenda ----------------
/** Futuros primeiro (o mais perto na frente) e depois os passados, do mais novo para o mais velho. */
async function listEvents() {
  const since = new Date(Date.now() - 12 * 3600_000);
  const include = { perimeter: true, slots: { include: { member: true }, orderBy: { order: "asc" } }, report: true } as const;
  const [next, past] = await Promise.all([
    db.event.findMany({ where: { startsAt: { gte: since } }, include, orderBy: { startsAt: "asc" }, take: 100 }),
    db.event.findMany({ where: { startsAt: { lt: since } }, include, orderBy: { startsAt: "desc" }, take: 100 }),
  ]);
  return [...next, ...past];
}
type EventRow = Awaited<ReturnType<typeof listEvents>>[number];
const findEvent = finder("Evento", listEvents, (e) => e.title);
const eventLine = (e: EventRow) => `${e.title} · ${fmtDateTime(e.startsAt)}`;
const findPerimeter = finder("Perímetro", () => db.perimeter.findMany({ orderBy: { name: "asc" } }), (p) => p.name);
type PerimeterRow = Awaited<ReturnType<typeof findPerimeter>>;

const ev = fieldsFor<EventRow>();
const eventFields = {
  titulo: ev.text("title", "Título", 120, (e) => e.title, { required: true }),
  tipo: ev.choice("kind", "Tipo", EVENT_KINDS, EVENT_KIND, (e) => e.kind, { required: true }),
  inicio: ev.when("startsAt", "Começo", (e) => e.startsAt, { required: true }),
  termino: ev.when("endsAt", "Término", (e) => e.endsAt),
  local: ev.text("location", "Local", 200, (e) => e.location),
  descricao: ev.long("description", "Descrição", 5000, (e) => e.description),
  perimetro: ev.ref("perimeterId", "Perímetro", findPerimeter, (p) => p.name, (e) => e.perimeterId, (e) => e.perimeter?.name),
};
const eventCrud = { area: "agenda", what: "evento da agenda (ação, corrida, reunião, treino)", find: findEvent, name: eventLine, validate: parseEventForm } as const;

const agenda = [
  read({
    name: "ver_agenda", area: "agenda", perm: "agenda.ver",
    description: "Próximos eventos e a presença do próprio membro. Com busca, acha também os passados e mostra descrição, presenças, escalação e relatório.",
    schema: search,
    async run(viewer, { busca }) {
      const all = await listEvents();
      const events = busca ? bySearch(all, busca, (e) => e.title).slice(0, 3) : all.filter((e) => e.status === "AGENDADO" && e.startsAt.getTime() > Date.now() - 3 * 3600_000).slice(0, 12);
      const attendances = await db.attendance.findMany({ where: { eventId: { in: events.map((e) => e.id) } }, include: { member: { select: { rpName: true } } } });
      // marcados só no Discord (o bot envia): não dá para responder presença por aqui
      const discord = (await botDataFor(viewer))?.events ?? [];
      const fromDiscord = bySearch(discord, busca, (e) => e.titulo).slice(0, 8).map((e) => ({ titulo: e.titulo, tipo: e.tipo, quando: fmtDateTime(new Date(e.quando)), descricao: cut(e.descricao, 400), confirmados: e.confirmados, origem: "marcado no Discord, presença só por lá" }));
      const own = events.map((e) => {
        const of = attendances.filter((a) => a.eventId === e.id);
        return {
          id: e.id, titulo: e.title, tipo: EVENT_KIND[e.kind].label, status: EVENT_STATUS[e.status].label, quando: fmtDateTime(e.startsAt), local: e.location,
          minha_presenca: of.find((a) => a.memberId === viewer.member?.id)?.status ?? "não respondeu", link: `/agenda/${e.id}`,
          ...(busca && {
            descricao: cut(e.description, 1200), perimetro: e.perimeter?.name,
            presencas: Object.fromEntries((["VOU", "TALVEZ", "NAO_VOU"] as const).map((s) => [ATTENDANCE[s].label, of.filter((a) => a.status === s).map((a) => a.member.rpName)])),
            escalacao: e.slots.map((s) => `${s.role}: ${s.member?.rpName ?? "vaga aberta"}${s.vehicle ? ` (${s.vehicle})` : ""}`),
            relatorio: e.report && { resultado: EVENT_RESULT[e.report.result].label, loot: e.report.loot, dinheiro: e.report.money, baixas: e.report.casualties, presos: e.report.arrests, notas: cut(e.report.notes, 800) },
          }),
        };
      });
      return [...own, ...fromDiscord];
    },
  }),
  ...crud<EventRow>({
    ...eventCrud,
    fields: { ...eventFields, avisar_discord: ev.bool("notifyDiscord", "Avisar no Discord", () => false, { desc: "Só true se o membro pedir para avisar no Discord" }) },
    create: { name: "agendar_evento", action: "agenda.criar", perm: "agenda.criar", title: "Agendar na agenda" },
  }),
  ...crud<EventRow>({
    ...eventCrud,
    fields: eventFields,
    edit: { name: "editar_evento", action: "agenda.editar", perm: "agenda.editar", title: "Editar evento" },
    remove: { name: "apagar_evento", action: "agenda.apagar", perm: "agenda.apagar", title: "Apagar evento", warn: "Presenças, escalação e relatório também somem." },
  }),
  write({
    name: "mudar_status_evento", area: "agenda", perm: "agenda.editar",
    description: "Prepara: concluir, cancelar (avisa no Discord) ou reabrir (AGENDADO) um evento.",
    schema: z.object({ evento: eventArg, status: z.enum(["AGENDADO", "CONCLUIDO", "CANCELADO"]) }),
    async prepare(viewer, a) {
      const e = await findEvent(viewer, a.evento);
      if (e.status === a.status) throw new Error("O evento já está assim");
      return {
        action: "agenda.status", title: "Mudar status do evento", target: e.id, danger: a.status === "CANCELADO", fields: { status: a.status },
        lines: [eventLine(e), `${EVENT_STATUS[e.status].label} → ${EVENT_STATUS[a.status].label}`, ...(a.status === "CANCELADO" ? ["O cancelamento é avisado no Discord."] : [])],
      };
    },
  }),
  write({
    name: "marcar_presenca", area: "agenda", perm: "agenda.ver",
    description: "Prepara: a resposta de presença do PRÓPRIO membro num evento.",
    schema: z.object({ evento: eventArg, resposta: z.enum(["VOU", "TALVEZ", "NAO_VOU"]) }),
    async prepare(viewer, a) {
      const e = await pickOpenEvent(viewer, a.evento);
      return { action: "agenda.presenca", title: "Marcar presença", target: e.id, lines: [eventLine(e), ATTENDANCE[a.resposta].label], fields: { status: a.resposta } };
    },
  }),
  write({
    name: "escrever_relatorio", area: "agenda", perm: "agenda.editar",
    description: "Prepara: o relatório de um evento que já começou (conclui o evento). Num relatório que já existe, mande só o que muda.",
    schema: z.object({
      evento: eventArg, resultado: z.enum(["SUCESSO", "PARCIAL", "FALHA"]).optional().describe("Obrigatório no primeiro relatório"),
      loot: z.string().max(500).optional(), dinheiro: z.number().int().min(0).optional(), baixas: z.number().int().min(0).optional(), presos: z.number().int().min(0).optional(), notas: z.string().max(5000).optional(),
    }),
    async prepare(viewer, a) {
      const e = await findEvent(viewer, a.evento);
      if (e.startsAt > new Date()) throw new Error("O relatório só pode ser feito depois que o evento começar");
      const result = a.resultado ?? e.report?.result;
      if (!result) throw new Error("Pergunte o resultado: sucesso, parcial ou falha");
      const num = (v?: number, old?: number | null) => String(v ?? old ?? "");
      const fields = { result, loot: a.loot ?? e.report?.loot ?? "", money: num(a.dinheiro, e.report?.money), casualties: num(a.baixas, e.report?.casualties), arrests: num(a.presos, e.report?.arrests), notes: a.notas ?? e.report?.notes ?? "" };
      parseReportForm(toFormData(fields));
      return {
        action: "agenda.relatorio", title: e.report ? "Atualizar relatório" : "Salvar relatório", target: e.id, fields,
        lines: [eventLine(e), `Resultado: ${EVENT_RESULT[result].label}`, ...(fields.loot ? [`Loot: ${fields.loot}`] : []), ...(fields.money ? [`Dinheiro: ${money(Number(fields.money))}`] : []), ...(fields.casualties ? [`Baixas: ${fields.casualties}`] : []), ...(fields.arrests ? [`Presos: ${fields.arrests}`] : []), ...(fields.notes ? [fields.notes] : [])],
      };
    },
  }),
];

const pickOpenEvent = async (_viewer: Viewer, q: string) => pickOne((await listEvents()).filter((e) => e.status === "AGENDADO"), q, "Evento aberto", (e) => e.title);

// ---------------- escalações ----------------
const lineups = [
  read({
    name: "ver_escalacoes", area: "escalacoes", perm: "escalacoes.ver",
    description: "Escalação dos próximos eventos (função, membro e veículo) e quem está indisponível no horário.",
    schema: search,
    async run(viewer, { busca }) {
      const open = (await listEvents()).filter((e) => e.status === "AGENDADO" && e.startsAt.getTime() > Date.now() - 6 * 3600_000);
      const events = bySearch(open, busca, (e) => e.title).slice(0, 5);
      const names = viewer.can("escalacoes.editar") ? new Map((await db.member.findMany({ where: inFactionWhere, select: { id: true, rpName: true } })).map((m) => [m.id, m.rpName])) : null;
      return Promise.all(
        events.map(async (e) => ({
          evento: e.title, id: e.id, quando: fmtDateTime(e.startsAt), publicada: Boolean(e.lineupPublishedAt), link: `/agenda/${e.id}`,
          vagas: e.slots.map((s) => ({ funcao: s.role, membro: s.member?.rpName ?? "vaga aberta", veiculo: s.vehicle, observacao: s.notes })),
          indisponiveis: names ? [...(await unavailableMembers(e.startsAt))].flatMap(([id, why]) => (names.has(id) ? [`${names.get(id)} (${why})`] : [])) : undefined,
        })),
      );
    },
  }),
  write({
    name: "montar_escalacao", area: "escalacoes", perm: "escalacoes.editar",
    description: "Prepara: escalar membros num evento. Soma à escalação atual; vaga aberta da mesma função é preenchida.",
    schema: z.object({
      evento: eventArg,
      vagas: z.array(z.object({ funcao: z.string().min(1).max(40), membro: z.string().max(80).optional().describe("Sem membro = vaga aberta"), veiculo: z.string().max(80).optional(), observacao: z.string().max(200).optional() })).max(60).optional(),
      tirar: z.array(z.string()).max(60).optional().describe("Membros que saem da escalação"),
      comecar_do_zero: z.boolean().optional().describe("true apaga a escalação atual antes"),
    }),
    async prepare(viewer, a) {
      const e = await pickOpenEvent(viewer, a.evento);
      type Slot = { role: string; memberId: string; name: string; vehicle: string; notes: string };
      let slots: Slot[] = a.comecar_do_zero ? [] : e.slots.map((s) => ({ role: s.role, memberId: s.memberId ?? "", name: s.member?.rpName ?? "vaga aberta", vehicle: s.vehicle ?? "", notes: s.notes ?? "" }));
      for (const q of a.tirar ?? []) {
        const m = await findMember(viewer, q);
        if (!slots.some((s) => s.memberId === m.id)) throw new Error(`${m.rpName} não está na escalação`);
        slots = slots.filter((s) => s.memberId !== m.id);
      }
      const unavailable = await unavailableMembers(e.startsAt);
      for (const v of a.vagas ?? []) {
        const m = v.membro?.trim() ? await findMember(viewer, v.membro) : null;
        if (m && unavailable.has(m.id)) throw new Error(`${m.rpName} está ${unavailable.get(m.id)} nesse horário`);
        // trocar de função: o membro sai da vaga antiga
        if (m) slots = slots.filter((s) => s.memberId !== m.id);
        const next = { role: v.funcao, memberId: m?.id ?? "", name: m?.rpName ?? "vaga aberta", vehicle: v.veiculo ?? "", notes: v.observacao ?? "" };
        const open = m ? slots.findIndex((s) => !s.memberId && s.role.toLowerCase() === v.funcao.toLowerCase()) : -1;
        if (open >= 0) slots[open] = { ...next, role: slots[open].role, vehicle: next.vehicle || slots[open].vehicle, notes: next.notes || slots[open].notes };
        else slots.push(next);
      }
      if (!a.vagas?.length && !a.tirar?.length && !a.comecar_do_zero) throw new Error("Diga quem entra ou quem sai");
      const fields = { slotRole: slots.map((s) => s.role), slotMember: slots.map((s) => s.memberId), slotVehicle: slots.map((s) => s.vehicle), slotNotes: slots.map((s) => s.notes) };
      parseLineupForm(toFormData(fields));
      return { action: "escalacao.salvar", title: "Salvar escalação", target: e.id, fields, danger: !slots.length, lines: [eventLine(e), ...(slots.length ? slots.map((s) => `${s.role}: ${s.name}${s.vehicle ? ` · ${s.vehicle}` : ""}`) : ["A escalação fica vazia."])] };
    },
  }),
  onTarget({
    name: "publicar_escalacao", area: "escalacoes", perm: "escalacoes.editar", action: "escalacao.publicar", title: "Publicar escalação no Discord",
    description: "Prepara: publicar no Discord a escalação já salva de um evento.",
    find: pickOpenEvent,
    lines: (e) => [eventLine(e), ...e.slots.map((s) => `${s.role}: ${s.member?.rpName ?? "vaga aberta"}`)],
  }),
];

// ---------------- perímetros ----------------
const pe = fieldsFor<PerimeterRow>();
const perimeters = [
  read({
    name: "ver_perimetros", area: "perimetros", perm: "perimetros.ver",
    description: "Perímetros cadastrados (nome e link com a foto).",
    schema: search,
    run: async (_viewer, { busca }) => bySearch(await db.perimeter.findMany({ orderBy: { name: "asc" } }), busca, (p) => p.name).slice(0, 50).map((p) => ({ nome: p.name, link: `/perimetros/${p.id}` })),
  }),
  ...crud<PerimeterRow>({
    area: "perimetros", what: "perímetro (nome + foto vista de cima)", find: findPerimeter, name: (p) => p.name, validate: parsePerimeterForm,
    fields: {
      nome: pe.text("name", "Nome", 100, (p) => p.name, { required: true }),
      imagem: pe.images("imageId", "Foto", (p) => (p.imageId ? [p.imageId] : []), { required: true }),
    },
    create: { name: "criar_perimetro", action: "perimetros.criar", perm: "perimetros.criar", title: "Criar perímetro" },
    edit: { name: "editar_perimetro", action: "perimetros.editar", perm: "perimetros.editar", title: "Editar perímetro" },
    remove: { name: "apagar_perimetro", action: "perimetros.apagar", perm: "perimetros.apagar", title: "Apagar perímetro" },
  }),
];

// ---------------- pontos no mapa ----------------
type Spot = { id: string; title: string; x: number; y: number };
/** Onde fica o marcador: perto de outro que já existe ou no ponto que o membro clicar no cartão. */
const spotSchema = {
  perto_de: z.string().max(80).optional().describe("Marcador que já existe e fica ao lado. Sem isto, o membro clica o ponto no cartão"),
  mudar_lugar: z.boolean().optional().describe("Ao editar: true para o membro clicar um ponto novo"),
};
function spotPicker<R extends Spot>(list: () => Promise<R[]>) {
  return async (_viewer: Viewer, args: Record<string, unknown>, before: R | null) => {
    const map = await getMapConfig();
    if (!map) throw new Error("O mapa da cidade ainda não foi configurado (Operações → Mapa)");
    const near = typeof args.perto_de === "string" && args.perto_de.trim() ? pickOne(await list(), args.perto_de, "Marcador", (p) => p.title) : null;
    if (before && !near && !args.mudar_lugar) return { fields: { x: String(before.x), y: String(before.y) }, lines: [] };
    const at = near ? { x: String(Math.min(near.x + 20, map.width)), y: String(near.y) } : { x: "", y: "" };
    return { fields: at, lines: [near ? `Lugar: ao lado de ${near.title} (clique no mapa para ajustar)` : "Lugar: clique no mapa abaixo"], pick: { imageId: map.imageId, width: map.width, height: map.height } };
  };
}
/** O ponto ainda pode estar vazio no preparo (o membro clica depois): valida o resto. */
const withSpot = (parse: (fd: FormData) => unknown) => (fd: FormData) => {
  for (const k of ["x", "y"]) if (!fd.get(k)) fd.set(k, "0");
  return parse(fd);
};

const listPins = () => db.mapPin.findMany({ include: { faction: true, farmGuide: true }, orderBy: { title: "asc" } });
type PinRow = Awaited<ReturnType<typeof listPins>>[number];
const pin = fieldsFor<PinRow>();
/** Como no formulário do mapa, o guia de farm só aparece para quem vê o Farm. */
const findGuide = async (viewer: Viewer, q: string) => {
  if (!viewer.can("farm.ver")) throw new Error("Este membro não vê os guias de farm");
  return pickOne(await db.farmGuide.findMany({ orderBy: { title: "asc" } }), q, "Guia de farm", (g) => g.title);
};

const map = [
  read({
    name: "ver_mapa", area: "mapa", perm: "mapa.ver",
    description: "Lugares marcados no mapa e as rotas de coleta com o progresso do próprio membro.",
    schema: search,
    async run(viewer, { busca }) {
      const found = bySearch(await listPins(), busca, (p) => `${p.title} ${PIN_CATEGORY[p.category].label} ${p.faction?.name ?? ""}`);
      const progress = viewer.member ? await db.mapRouteProgress.findMany({ where: { memberId: viewer.member.id } }) : [];
      return {
        total: found.length,
        lugares: found.slice(0, 50).map((p) => ({ nome: p.title, categoria: PIN_CATEGORY[p.category].label, faccao: p.faction?.name, descricao: cut(p.description, found.length <= 3 ? 1500 : 100) })),
        rotas: MAP_ROUTES.map((r) => ({ nome: r.name, paradas: r.points.length, feitas: (progress.find((p) => p.routeKey === r.key)?.done ?? []).map((i) => i + 1) })),
        link: "/mapa",
      };
    },
  }),
  ...crud<PinRow>({
    area: "mapa", what: "lugar no mapa", find: finder("Lugar", listPins, (p) => p.title), name: (p) => p.title, validate: withSpot(parsePinForm),
    fields: {
      nome: pin.text("title", "Nome", 80, (p) => p.title, { required: true }),
      categoria: pin.choice("category", "Categoria", PIN_CATEGORIES, PIN_CATEGORY, (p) => p.category, { initial: "OUTRO" }),
      descricao: pin.long("description", "Descrição", 4000, (p) => p.description),
      faccao: pin.ref("factionId", "Facção", findFaction, (f) => f.name, (p) => p.factionId, (p) => p.faction?.name),
      guia_farm: pin.ref("farmGuideId", "Guia de farm", findGuide, (g) => g.title, (p) => p.farmGuideId, () => ""),
      imagens: pin.images("imageIds", "Prints", (p) => p.imageIds, { max: 6 }),
    },
    pickSchema: spotSchema, pick: spotPicker(listPins),
    create: { name: "marcar_lugar", action: "mapa.criar", perm: "mapa.criar", title: "Marcar no mapa" },
    edit: { name: "editar_lugar", action: "mapa.editar", perm: "mapa.editar", title: "Editar lugar do mapa" },
    remove: { name: "apagar_lugar", action: "mapa.apagar", perm: "mapa.apagar", title: "Apagar lugar do mapa" },
  }),
  write({
    name: "trocar_imagem_mapa", area: "mapa", perm: "mapa.editar",
    description: "Prepara: trocar a imagem do mapa da cidade pela que o membro anexou.",
    schema: z.object({ imagem: z.string().describe("Id da imagem anexada"), largura: z.number().int(), altura: z.number().int() }),
    async prepare(_viewer, a) {
      if (!(await existingUploadIds([a.imagem])).length) throw new Error("Peça para o membro anexar a imagem do mapa");
      mapConfigSchema.parse({ imageId: a.imagem, width: a.largura, height: a.altura });
      return { action: "mapa.imagem", title: "Trocar imagem do mapa", danger: true, lines: [`Imagem nova de ${a.largura}×${a.altura}`, "Os lugares já marcados ficam nas mesmas coordenadas."], fields: { imageId: a.imagem, width: String(a.largura), height: String(a.altura) } };
    },
  }),
  write({
    name: "marcar_rota", area: "mapa", perm: "mapa.ver",
    description: "Prepara: o progresso do PRÓPRIO membro numa rota de coleta.",
    schema: z.object({ rota: z.string().max(60), paradas: z.array(z.number().int().min(1)).max(200).describe("Números de todas as paradas feitas; [] zera") }),
    async prepare(_viewer, a) {
      const route = pickOne(MAP_ROUTES.map((r) => ({ ...r, id: r.key })), a.rota, "Rota", (r) => r.name);
      const bad = a.paradas.find((n) => n > route.points.length);
      if (bad) throw new Error(`${route.name} só vai até a parada ${route.points.length}`);
      return { action: "mapa.rota", title: "Progresso da rota", target: route.key, lines: [route.name, a.paradas.length ? `${new Set(a.paradas).size} de ${route.points.length} paradas feitas` : "Volta ao começo"], fields: { done: a.paradas.map((n) => String(n - 1)) } };
    },
  }),
];

// ---------------- propulsão ----------------
function propulsion(key: PropulsionMapKey, n: { create: string; edit: string; remove: string; view: string; what: string }): AssistantTool[] {
  const area = PROPULSION_MAPS[key].perm;
  const list = () => db.propulsionPin.findMany({ where: { map: key }, orderBy: { title: "asc" } });
  type Row = Awaited<ReturnType<typeof list>>[number];
  const f = fieldsFor<Row>();
  return [
    read({
      name: n.view, area, perm: `${area}.ver`, description: `Lista: ${n.what}.`, schema: search,
      async run(_viewer, { busca }) {
        const found = bySearch(await list(), busca, (p) => `${p.title} ${p.callName ?? ""}`);
        return found.slice(0, 60).map((p) => ({ nome: p.title, call: p.callName ?? undefined, tipo: p.kind === "REGIAO" ? undefined : TACTICAL_KIND[p.kind].label, notas: cut(p.notes, found.length <= 3 ? 1500 : 100) }));
      },
    }),
    ...crud<Row>({
      area, what: n.what, find: finder("Marcação", list, (p) => p.title), name: (p) => p.title, validate: withSpot((fd) => parsePropulsionPinForm(key, fd)),
      fields: {
        nome: f.text("title", "Nome", 80, (p) => p.title, { required: true }),
        ...(key === "MODULACAO"
          ? { call: f.text("callName", "Call", 60, (p) => p.callName, { required: true, desc: "Nome usado na rádio" }) }
          : { tipo: f.choice("kind", "Tipo", TACTICAL_KINDS, TACTICAL_KIND, (p) => (p.kind === "REGIAO" ? null : p.kind), { required: true }) }),
        notas: f.long("notes", "Observações", key === "MODULACAO" ? 2000 : 4000, (p) => p.notes),
        imagens: f.images("imageIds", "Fotos", (p) => p.imageIds, { max: 6 }),
      },
      pickSchema: spotSchema, pick: spotPicker(list),
      create: { name: n.create, action: `${area}.criar`, perm: `${area}.criar`, title: `Marcar: ${n.what}` },
      edit: { name: n.edit, action: `${area}.editar`, perm: `${area}.editar`, title: `Editar: ${n.what}` },
      remove: { name: n.remove, action: `${area}.apagar`, perm: `${area}.apagar`, title: `Apagar: ${n.what}` },
    }),
  ];
}

const listPilots = () => db.pilotProfile.findMany({ where: { member: inFactionWhere }, include: { member: true, feedbacks: { include: { author: true }, orderBy: { createdAt: "desc" } } } });
type PilotRow = Awaited<ReturnType<typeof listPilots>>[number];
const findPilot = finder("Ficha de piloto", listPilots, (p) => p.member.rpName);
const pl = fieldsFor<PilotRow>();
const pilotFields = {
  funcao: pl.choice("role", "Função", ["P1", "P2"], PILOT_ROLE, (p) => p.role, { initial: "", clear: true }),
  pontos_fortes: pl.long("strengths", "Pontos fortes", 2000, (p) => p.strengths),
  dificuldades: pl.long("difficulties", "Dificuldades", 2000, (p) => p.difficulties),
  foco: pl.long("focus", "Foco dos treinos", 2000, (p) => p.focus),
};
const findFeedback = finder("Feedback", () => db.pilotFeedback.findMany({ include: { profile: { include: { member: true } } }, orderBy: { createdAt: "desc" }, take: 500 }), (f) => `${f.profile.member.rpName} ${f.text.slice(0, 60)}`);
const pilots = [
  read({
    name: "ver_pilotos", area: "pilotos", perm: "pilotos.ver",
    description: "Fichas dos pilotos: função, pontos fortes, dificuldades, foco e feedbacks.",
    schema: search,
    async run(_viewer, { busca }) {
      const found = bySearch(await listPilots(), busca, (p) => p.member.rpName);
      return found.slice(0, 40).map((p) => ({
        piloto: p.member.rpName, funcao: p.role, link: `/propulsao/pilotos/${p.id}`, total_feedbacks: p.feedbacks.length,
        ...(found.length <= 3 && { pontos_fortes: p.strengths, dificuldades: p.difficulties, foco: p.focus, feedbacks: p.feedbacks.slice(0, 8).map((f) => ({ id: f.id, quando: fmtDateTime(f.createdAt), por: f.author?.rpName, texto: cut(f.text, 400) })) }),
      }));
    },
  }),
  ...crud<PilotRow>({
    area: "pilotos", what: "ficha de piloto", find: findPilot, name: (p) => p.member.rpName, validate: parsePilotProfileForm,
    fields: { piloto: pl.ref("memberId", "Piloto", findMember, (x) => x.rpName, (p) => p.memberId, (p) => p.member.rpName, { required: true }), ...pilotFields },
    create: { name: "criar_ficha_piloto", action: "pilotos.criar", perm: "pilotos.criar", title: "Criar ficha de piloto" },
  }),
  ...crud<PilotRow>({
    area: "pilotos", what: "ficha de piloto", find: findPilot, name: (p) => p.member.rpName, validate: parsePilotProfileForm, fields: pilotFields,
    edit: { name: "editar_ficha_piloto", action: "pilotos.editar", perm: "pilotos.editar", title: "Editar ficha de piloto" },
    remove: { name: "apagar_ficha_piloto", action: "pilotos.apagar", perm: "pilotos.apagar", title: "Apagar ficha de piloto", warn: "Os feedbacks também somem." },
  }),
  write({
    name: "dar_feedback_piloto", area: "pilotos", perm: "pilotos.criar",
    description: "Prepara: registrar feedback na ficha de um piloto.",
    schema: z.object({ piloto: z.string().min(1).max(80), texto: z.string().min(3).max(4000) }),
    async prepare(viewer, a) {
      const p = await findPilot(viewer, a.piloto);
      parsePilotFeedbackForm(toFormData({ text: a.texto }));
      return { action: "pilotos.feedback", title: "Registrar feedback", target: p.id, lines: [p.member.rpName, a.texto], fields: { text: a.texto } };
    },
  }),
  onTarget({
    name: "apagar_feedback_piloto", area: "pilotos", perm: "pilotos.apagar", action: "pilotos.feedback.apagar", title: "Apagar feedback", danger: true,
    description: "Prepara: apagar um feedback (use o id de ver_pilotos).",
    find: findFeedback,
    lines: (f) => [f.profile.member.rpName, f.text],
  }),
];

export const OPS_TOOLS = [
  ...agenda, ...lineups, ...perimeters, ...map,
  ...propulsion("MODULACAO", { view: "ver_modulacao", create: "marcar_regiao", edit: "editar_regiao", remove: "apagar_regiao", what: "região do mapa de modulação" }),
  ...propulsion("TATICO", { view: "ver_mapa_tatico", create: "marcar_tatico", edit: "editar_tatico", remove: "apagar_tatico", what: "marcação do mapa tático" }),
  ...pilots,
];

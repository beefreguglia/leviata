import "server-only";
import { db } from "@/lib/db";
import type { Viewer } from "@/lib/session";
import { toDateInputBRT } from "@/lib/dates";
import { DIARY_KIND, DOSSIER_STATUS, FACTION_EVENT_KIND, FACTION_RELATION, FACTION_TIE, LORE_CATEGORY, PIN_CATEGORY, RISK } from "@/lib/labels";
import type { FactionRelation } from "@/generated/prisma/client";
import {
  findMentions,
  leadershipOf,
  LEVIATA_NODE_ID,
  mergeEdges,
  nodeId,
  plainExcerpt,
  sellsFrom,
  type BoardEdge,
  type BoardGraph,
  type BoardNode,
  type BoardTone,
  type MentionTarget,
} from "@/lib/board";
import type { Layout } from "@/lib/board-layout";

/** Períodos do filtro (dias para trás no diário e no histórico; 0 = tudo). */
export const BOARD_PERIODS = [
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
  { days: 0, label: "Tudo" },
] as const;
export const DEFAULT_PERIOD = 30;

const TONE: Record<FactionRelation, BoardTone> = { ALIADA: "aliada", NEUTRA: "neutra", TENSA: "tensa", INIMIGA: "inimiga", GUERRA: "inimiga" };

/**
 * Monta o quadro com tudo o que a pessoa pode ver: sem `dossie.ver` não aparecem fichas,
 * sem `lore.ver` não aparece a lore, e assim por diante.
 */
export async function loadBoard(viewer: Viewer, days: number): Promise<{ graph: BoardGraph; positions: Layout }> {
  const since = days > 0 ? new Date(Date.now() - days * 86_400_000) : undefined;
  const can = {
    faccoes: viewer.can("faccoes.ver"),
    dossie: viewer.can("dossie.ver"),
    diario: viewer.can("diario.ver"),
    lore: viewer.can("lore.ver"),
    mapa: viewer.can("mapa.ver"),
  };
  const none = Promise.resolve([] as never[]);

  const [factions, ties, dossiers, links, diary, lore, events, pins, notes, manual, saved] = await Promise.all([
    can.faccoes ? db.faction.findMany({ orderBy: { name: "asc" } }) : none,
    can.faccoes ? db.factionTie.findMany() : none,
    can.dossie ? db.dossier.findMany({ include: { vehicles: true }, orderBy: { updatedAt: "desc" }, take: 500 }) : none,
    can.dossie ? db.dossierLink.findMany() : none,
    can.diario
      ? db.diaryEntry.findMany({ where: since ? { happenedAt: { gte: since } } : {}, orderBy: { happenedAt: "desc" }, take: 300 })
      : none,
    can.lore ? db.loreArticle.findMany({ orderBy: { updatedAt: "desc" }, take: 200 }) : none,
    can.faccoes
      ? db.factionEvent.findMany({
          // as mudanças de relação são automáticas e já aparecem no barbante da facção
          where: { kind: { not: "RELACAO" }, ...(since ? { happenedAt: { gte: since } } : {}) },
          orderBy: { happenedAt: "desc" },
          take: 300,
        })
      : none,
    can.mapa && can.faccoes ? db.mapPin.findMany({ where: { factionId: { not: null } }, orderBy: { title: "asc" } }) : none,
    db.boardNote.findMany({ include: { author: true }, orderBy: { createdAt: "asc" } }),
    db.boardLink.findMany(),
    db.boardPosition.findMany(),
  ]);

  const nodes: BoardNode[] = [{ id: LEVIATA_NODE_ID, kind: "leviata", title: "Leviatã", subtitle: "Nossa facção" }];
  const edges: BoardEdge[] = [];

  for (const f of factions) {
    const id = nodeId("faccao", f.id);
    nodes.push({
      id,
      kind: "faccao",
      title: f.name,
      subtitle: [f.kind, f.territory].filter(Boolean).join(" · ") || undefined,
      text: plainExcerpt(f.description),
      badges: [FACTION_RELATION[f.relation], ...(f.isActive ? [] : [{ label: "Inativa", className: "bg-grey-700 text-grey-300" }])],
      href: `/faccoes/${f.id}`,
      faction: { color: f.color, color2: f.color2, tag: f.tag, logoId: f.logoId, leader: f.leader, viceLeader: f.viceLeader, sells: sellsFrom(f.description), tone: TONE[f.relation] },
      keywords: [f.tag, f.leader, f.viceLeader].filter(Boolean).join(" "),
    });
    edges.push({ id: `rel:${f.id}`, from: LEVIATA_NODE_ID, to: id, kind: "relacao", label: FACTION_RELATION[f.relation].label, tone: TONE[f.relation] });
  }
  for (const t of ties) {
    edges.push({
      id: `tie:${t.id}`,
      from: nodeId("faccao", t.aId),
      to: nodeId("faccao", t.bId),
      kind: "entre",
      tie: t.kind,
      label: FACTION_TIE[t.kind].label,
      note: t.notes ?? undefined,
    });
  }
  const factionById = new Map(factions.map((f) => [f.id, f]));

  for (const d of dossiers) {
    const id = nodeId("pessoa", d.id);
    nodes.push({
      id,
      kind: "pessoa",
      title: d.name,
      subtitle: d.nickname ? `“${d.nickname}”` : undefined,
      text: plainExcerpt(d.notes),
      badges: [DOSSIER_STATUS[d.status], RISK[d.threat]],
      href: `/dossie/${d.id}`,
      imageId: d.imageIds[0],
      keywords: [d.nickname, d.phone, d.passport, ...d.vehicles.flatMap((v) => [v.plate, v.model])].filter(Boolean).join(" "),
    });
    const fac = d.factionId ? factionById.get(d.factionId) : undefined;
    if (fac) {
      const role = leadershipOf(d.name, fac.leader, fac.viceLeader);
      edges.push({ id: `int:${d.id}`, from: id, to: nodeId("faccao", fac.id), kind: "integrante", label: role ?? "Integrante" });
      if (role) nodes[nodes.length - 1].badges!.unshift({ label: role, className: "bg-cyan-low text-cyan-light" });
    }
  }
  for (const l of links) {
    edges.push({ id: `vin:${l.id}`, from: nodeId("pessoa", l.fromId), to: nodeId("pessoa", l.toId), kind: "vinculo", label: l.description });
  }

  for (const e of diary) {
    const id = nodeId("diario", e.id);
    nodes.push({
      id,
      kind: "diario",
      title: e.title,
      text: plainExcerpt(e.content),
      badges: [DIARY_KIND[e.kind]],
      date: e.happenedAt.toISOString(),
      href: `/diario?dia=${toDateInputBRT(e.happenedAt)}`,
    });
    if (e.factionId) edges.push({ id: `dia:${e.id}`, from: id, to: nodeId("faccao", e.factionId), kind: "envolvida", label: "Envolvida" });
  }

  for (const ev of events) {
    const id = nodeId("historico", ev.id);
    nodes.push({
      id,
      kind: "historico",
      title: ev.title,
      text: plainExcerpt(ev.description),
      badges: [{ label: FACTION_EVENT_KIND[ev.kind].label, className: "bg-grey-700 text-grey-200" }],
      date: ev.happenedAt.toISOString(),
      href: `/faccoes/${ev.factionId}`,
    });
    edges.push({ id: `his:${ev.id}`, from: id, to: nodeId("faccao", ev.factionId), kind: "envolvida", label: "Histórico" });
  }

  for (const a of lore) {
    nodes.push({
      id: nodeId("lore", a.id),
      kind: "lore",
      title: a.title,
      text: a.summary ?? plainExcerpt(a.content),
      badges: [LORE_CATEGORY[a.category]],
      date: a.happenedAt?.toISOString(),
      href: `/lore/${a.slug}`,
      imageId: a.coverId ?? undefined,
      keywords: a.tags.join(" "),
    });
  }

  for (const p of pins) {
    const id = nodeId("lugar", p.id);
    nodes.push({
      id,
      kind: "lugar",
      title: p.title,
      text: plainExcerpt(p.description),
      badges: [{ label: PIN_CATEGORY[p.category].label, className: "bg-grey-700 text-grey-200" }],
      href: `/mapa?pin=${p.id}`,
      imageId: p.imageIds[0],
    });
    if (p.factionId) edges.push({ id: `lug:${p.id}`, from: id, to: nodeId("faccao", p.factionId), kind: "envolvida", label: "Território" });
  }

  for (const n of notes) {
    nodes.push({
      id: nodeId("pista", n.id),
      kind: "pista",
      title: n.text.length > 80 ? `${n.text.slice(0, 79).trimEnd()}…` : n.text,
      text: n.text,
      subtitle: n.author ? `por ${n.author.rpName}` : undefined,
      date: n.createdAt.toISOString(),
    });
  }

  // menções: o texto cita uma facção (nome ou sigla) ou uma pessoa (nome ou apelido)
  const targets: MentionTarget[] = [
    ...factions.map((f) => ({ id: nodeId("faccao", f.id), terms: [f.name, f.tag] })),
    ...dossiers.map((d) => ({ id: nodeId("pessoa", d.id), terms: [d.name, d.nickname] })),
  ];
  const texts: [string, string][] = [
    ...diary.map((e) => [nodeId("diario", e.id), `${e.title} ${e.content ?? ""}`] as [string, string]),
    ...events.map((ev) => [nodeId("historico", ev.id), `${ev.title} ${ev.description ?? ""}`] as [string, string]),
    ...lore.map((a) => [nodeId("lore", a.id), `${a.title} ${a.summary ?? ""} ${a.tags.join(" ")} ${a.content}`] as [string, string]),
    ...dossiers.map((d) => [nodeId("pessoa", d.id), d.notes ?? ""] as [string, string]),
    ...notes.map((n) => [nodeId("pista", n.id), n.text] as [string, string]),
  ];
  for (const [from, text] of texts) {
    for (const to of findMentions(text, targets)) edges.push({ id: `men:${from}>${to}`, from, to, kind: "mencao", label: "Mencionado" });
  }

  for (const m of manual) edges.push({ id: `man:${m.id}`, from: m.fromId, to: m.toId, kind: "manual", label: m.label ?? undefined, manualId: m.id });

  // facção inativa só fica se alguma coisa ainda liga nela
  let merged = mergeEdges(nodes, edges);
  const linked = new Set(merged.filter((e) => e.kind !== "relacao").flatMap((e) => [e.from, e.to]));
  const inactive = new Set(factions.filter((f) => !f.isActive && !linked.has(nodeId("faccao", f.id))).map((f) => nodeId("faccao", f.id)));
  const visible = nodes.filter((n) => !inactive.has(n.id));
  merged = mergeEdges(visible, edges);

  const ids = new Set(visible.map((n) => n.id));
  const positions: Layout = {};
  for (const p of saved) if (ids.has(p.nodeId)) positions[p.nodeId] = { x: p.x, y: p.y };
  return { graph: { nodes: visible, edges: merged }, positions };
}

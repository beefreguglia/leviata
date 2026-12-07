import "server-only";
import { db } from "@/lib/db";
import { inFactionWhere } from "@/lib/members";
import { finder } from "./kit";

/** Registros que várias áreas citam pelo nome. São as mesmas listas que os formulários já oferecem. */
const memberInclude = { rank: true, sector: true, managements: true } as const;
export const findMember = finder("Membro", () => db.member.findMany({ where: inFactionWhere, include: memberInclude, orderBy: { rpName: "asc" } }), (m) => m.rpName);
/** Inclui quem já saiu (readmitir e histórico). */
export const findAnyMember = finder("Membro", () => db.member.findMany({ include: memberInclude, orderBy: { rpName: "asc" } }), (m) => m.rpName);
export const findRank = finder("Patente", () => db.rank.findMany({ orderBy: { order: "asc" } }), (r) => r.name);
export const findSector = finder("Setor", () => db.sector.findMany({ orderBy: { order: "asc" } }), (s) => s.name);
export const findManagement = finder("Gerência", () => db.management.findMany({ include: { sector: true }, orderBy: { order: "asc" } }), (g) => g.name);
export const findItem = finder("Item", () => db.item.findMany({ orderBy: { name: "asc" } }), (i) => i.name);
/** A sigla também vale ("BLS"), mas só quando é igual. */
export const findFaction = async (viewer: Parameters<typeof byFactionName>[0], query: string) => {
  const byTag = await db.faction.findMany({ where: { tag: { equals: query.trim(), mode: "insensitive" } } });
  return byTag.length === 1 ? byTag[0] : byFactionName(viewer, query);
};
const byFactionName = finder("Facção", () => db.faction.findMany({ orderBy: { name: "asc" } }), (f) => f.name);

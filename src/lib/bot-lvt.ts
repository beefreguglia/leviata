import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { inFactionWhere } from "@/lib/members";
import { botPart } from "@/lib/schemas/bot-lvt";
import type { Viewer } from "@/lib/session";

/** Onde fica o último retrato enviado pelo bot do Discord (tabela Setting). */
export const BOT_LVT_KEY = "bot.lvt";
const MAX_CLOCK_DIFF_S = 300;

/** HMAC-SHA256(chave, timestamp + "." + corpo cru), com no máximo 5 minutos de diferença do relógio. */
export function isFromBot(key: string, timestamp: string | null, signature: string | null, body: Uint8Array, now = Date.now()) {
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > MAX_CLOCK_DIFF_S) return false;
  const received = /^sha256=([0-9a-f]{64})$/i.exec(signature ?? "")?.[1];
  if (!received) return false;
  const expected = createHmac("sha256", key).update(`${timestamp}.`).update(body).digest();
  return timingSafeEqual(Buffer.from(received, "hex"), expected);
}

// só o envelope: o bot pode acrescentar campos e partes sem quebrar o recebimento
export const botPackageSchema = z.object({
  enviado_em: z.iso.datetime({ offset: true }),
  permissoes: z.array(z.string()),
  dados: z.record(z.string(), z.json()),
});

/** Cada envio é o retrato completo: substitui o anterior (menos se chegar um envio mais velho que o salvo). */
export async function saveBotPackage({ enviado_em, permissoes, dados }: z.infer<typeof botPackageSchema>) {
  const saved = await db.setting.findUnique({ where: { key: BOT_LVT_KEY } });
  const last = botPackageSchema.safeParse(saved?.value);
  if (last.success && Date.parse(last.data.enviado_em) > Date.parse(enviado_em)) return;
  const value = { enviado_em, permissoes, dados } as Prisma.InputJsonObject;
  await db.setting.upsert({ where: { key: BOT_LVT_KEY }, create: { key: BOT_LVT_KEY, value }, update: { value } });
}

const EVENT_GRACE_MS = 3 * 3600_000;

/**
 * O que este membro pode ver do último envio. Destaques e ranking: `ranking.ver` (R$ só com
 * `ranking.valores`); metas e agenda seguem as permissões dessas áreas no painel.
 */
export async function botDataFor(viewer: Pick<Viewer, "can">, now = new Date()) {
  const row = await db.setting.findUnique({ where: { key: BOT_LVT_KEY } });
  const saved = botPackageSchema.safeParse(row?.value);
  if (!saved.success) return null;
  const { dados, enviado_em } = saved.data;
  const canRanking = viewer.can("ranking.ver");
  const ranking = canRanking ? botPart(dados, "ranking") : null;
  const events = viewer.can("agenda.ver") ? (botPart(dados, "agenda")?.eventos ?? []) : [];
  return {
    sentAt: new Date(enviado_em),
    highlights: canRanking ? botPart(dados, "destaques") : null,
    ranking:
      ranking && !viewer.can("ranking.valores")
        ? { ...ranking, total: null, ranking: ranking.ranking.map((r) => ({ ...r, total: null })) }
        : ranking,
    goals: canRanking && viewer.can("metas.ver") ? botPart(dados, "metas") : null,
    events: events
      .filter((e) => Date.parse(e.quando) > now.getTime() - EVENT_GRACE_MS)
      .sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando)),
  };
}

/** ID do Discord → ficha no painel (só quem está na fac), para o nome virar link. */
export async function profilesByDiscordId(viewer: Pick<Viewer, "can">) {
  if (!viewer.can("membros.ver")) return new Map<string, string>();
  const members = await db.member.findMany({ where: { ...inFactionWhere, user: { isNot: null } }, select: { id: true, user: { select: { discordId: true } } } });
  return new Map(members.map((m) => [m.user!.discordId, m.id]));
}

import { z } from "zod";

/** Formato dos dados que o bot do Discord envia. Campo a mais é ignorado; parte fora do formato some da tela sem derrubar as outras. */
const id = z.union([z.string(), z.number()]).transform(String);
const person = z.object({
  id,
  nome: z.string(),
  avatar: z.url({ protocol: /^https$/ }).nullish().catch(null),
  cargo: z.string().nullish().catch(null),
});
/** Uma linha estranha não esconde o resto da lista. */
const list = <T extends z.ZodType>(item: T) =>
  z.array(z.unknown()).transform((rows) => rows.flatMap((r) => { const p = item.safeParse(r); return p.success ? [p.data] : []; }));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const week = z.object({ inicio: day, fim: day }).nullish().catch(null);
const total = z.number().nullish().catch(null);

export const BOT_PARTS = {
  destaques: z.object({
    semana: z.object({ periodo: z.string(), vendas: z.number(), membro: person }).nullish(),
    mes: z.object({ periodo: z.string(), nota: z.number(), membro: person }).nullish(),
  }),
  ranking: z.object({ semana: week, vendas: z.number(), total, ranking: list(person.extend({ posicao: z.number(), vendas: z.number(), total })) }),
  metas: z.object({ semana: week, completaram: z.number(), membros: list(person.extend({ percentual: z.number(), completa: z.boolean(), ausente: z.boolean().catch(false) })) }),
  agenda: z.object({
    eventos: list(
      z.object({ id, titulo: z.string(), tipo: z.string().nullish(), quando: z.iso.datetime({ offset: true }), descricao: z.string().nullish(), confirmados: z.number().catch(0) }),
    ),
  }),
} as const;

type Parts = { [K in keyof typeof BOT_PARTS]: z.infer<(typeof BOT_PARTS)[K]> };
export type BotHighlights = Parts["destaques"];
export type BotRanking = Parts["ranking"];
export type BotGoals = Parts["metas"];
export type BotEvent = Parts["agenda"]["eventos"][number];

/** Lê uma parte do envio: null se não veio (sem permissão na chave) ou se o formato mudou. */
export function botPart<K extends keyof Parts>(dados: Record<string, unknown>, key: K): Parts[K] | null {
  const parsed = BOT_PARTS[key].safeParse(dados[key]);
  return parsed.success ? (parsed.data as Parts[K]) : null;
}

/** Partes que vieram mas não dão para ler (vai para o log quando chega). */
export function unreadableParts(dados: Record<string, unknown>) {
  return (Object.keys(BOT_PARTS) as (keyof Parts)[]).filter((k) => dados[k] != null && !botPart(dados, k));
}

/** "2026-11" → "novembro de 2026"; outro texto fica como veio. */
export function monthLabel(periodo: string) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodo);
  return m ? new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${periodo}-15T12:00:00Z`)) : periodo;
}

/** { inicio, fim } → "07/12 a 13/12" */
export function weekLabel(w: { inicio: string; fim: string } | null | undefined) {
  const short = (d: string) => d.slice(5).split("-").reverse().join("/");
  return w ? `${short(w.inicio)} a ${short(w.fim)}` : null;
}

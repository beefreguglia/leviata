import "server-only";
import { z } from "zod";
import type { Permission } from "@/lib/permissions";
import type { Viewer } from "@/lib/session";
import { matchScore, normalize } from "@/lib/search";
import { toDateInputBRT, toDateTimeInputBRT } from "@/lib/dates";
import { existingUploadIds } from "@/lib/uploads";
import { toFormData, type AssistantActionKey, type FormFields, type FormValue, type PendingAction } from "./action-keys";
import type { AssistantArea } from "./guide";

/**
 * Peças para montar as ferramentas do assistente. Consulta (`read`) roda na hora; ação (`write`) só
 * prepara um cartão com os campos do formulário da tela, e o membro confirma.
 */

type Base<S extends z.ZodType> = {
  name: string;
  area: AssistantArea;
  description: string;
  /** basta uma delas (a Server Action confere de novo ao confirmar) */
  perm: Permission | readonly Permission[];
  schema: S;
};
export type Prepared = Omit<PendingAction, "id">;
type ReadTool<S extends z.ZodType = z.ZodType> = Base<S> & { kind: "read"; run: (viewer: Viewer, args: z.infer<S>) => Promise<unknown> };
type WriteTool<S extends z.ZodType = z.ZodType> = Base<S> & { kind: "write"; prepare: (viewer: Viewer, args: z.infer<S>) => Promise<Prepared> };
export type AssistantTool = ReadTool | WriteTool;

export const read = <S extends z.ZodType>(t: Omit<ReadTool<S>, "kind">) => ({ ...t, kind: "read" as const }) as unknown as AssistantTool;
export const write = <S extends z.ZodType>(t: Omit<WriteTool<S>, "kind">) => ({ ...t, kind: "write" as const }) as unknown as AssistantTool;

export const canUse = (viewer: Pick<Viewer, "can">, perm: Permission | readonly Permission[]) =>
  (typeof perm === "string" ? [perm] : perm).some((p) => viewer.can(p));

// ---------------- argumentos ----------------
export const day = (desc: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe(`${desc} (AAAA-MM-DD)`);
export const when = (desc: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).describe(`${desc} (AAAA-MM-DDTHH:mm)`);
export const search = z.object({ busca: z.string().max(80).optional().describe("Nome ou parte; vazio lista tudo") });

/** "2026-11-24T20:30" → "24/11/2026 às 20:30"; "2026-11-24" → "24/11/2026" */
export const br = (v: string) => {
  const [d, t] = v.split("T");
  return `${d.split("-").reverse().join("/")}${t ? ` às ${t}` : ""}`;
};
export const int = (n: number) => n.toLocaleString("pt-BR");
export const cut = (text: string | null | undefined, max = 300) => (text && text.length > max ? `${text.slice(0, max)}… (cortado)` : (text ?? undefined));

/** Filtra uma lista pela busca do modelo, a mais parecida primeiro (sem busca: tudo). `keepOrder` mantém a ordem (ex.: por data). */
export function bySearch<T>(rows: T[], busca: string | undefined, text: (r: T) => string, keepOrder = false) {
  if (!busca?.trim()) return rows;
  const found = rows.map((r) => ({ r, s: matchScore(busca, text(r)) })).filter((x) => x.s >= MIN_SCORE);
  if (!keepOrder) found.sort((a, b) => b.s - a.s);
  return found.map((x) => x.r);
}

// ---------------- achar um registro pelo nome ----------------
/** Abaixo disso só as letras soltas batem ("blls"): arriscado para escolher um registro sozinho. */
const MIN_SCORE = 20;

/** Um só registro pelo id ou pelo nome. Nome que serve para vários vira erro com as opções, para o modelo perguntar. */
export function pickOne<R extends { id: string }>(rows: R[], query: string, what: string, label: (r: R) => string) {
  const q = query.trim();
  const byId = rows.find((r) => r.id === q);
  if (byId) return byId;
  const exact = rows.filter((r) => normalize(label(r)) === normalize(q));
  const found = exact.length ? exact : q ? bySearch(rows, q, label) : [];
  if (found.length === 1) return found[0];
  if (!found.length) throw new Error(`${what} "${query}" não existe. Consulte a lista para ver os nomes certos.`);
  const options = found.slice(0, 8).map((r) => `${label(r)} (id ${r.id})`);
  throw new Error(`"${query}" serve para mais de um: ${options.join("; ")}. Pergunte ao membro qual é e use o id.`);
}

export type Finder<R> = (viewer: Viewer, query: string) => Promise<R>;
export function finder<R extends { id: string }>(what: string, list: (viewer: Viewer) => Promise<R[]>, label: (r: R) => string): Finder<R> {
  return async (viewer, query) => pickOne(await list(viewer), query, what, label);
}

// ---------------- campos de formulário ----------------
type Resolved = { value: FormValue; text: string; extra?: FormFields };
type Field<R> = {
  form: string;
  label: string;
  schema: z.ZodType;
  required?: boolean;
  initial?: FormValue;
  /** valor atual, no formato do formulário */
  from: (r: R) => FormValue;
  /** valor atual por extenso, para o "antes → depois" (vazio = não mostra o antes) */
  before: (r: R) => string;
  resolve: (viewer: Viewer, arg: never, current: FormValue, editing: boolean) => Promise<Resolved> | Resolved;
};
type Opts = { required?: boolean; desc?: string; initial?: string };
type Nullable = string | null | undefined;

/** Criadores de campo para um tipo de registro: cada um sabe ler o valor atual e traduzir o argumento do modelo. */
export function fieldsFor<R>() {
  const make = (f: Field<R>) => f;
  return {
    text: (form: string, label: string, max: number, get: (r: R) => Nullable, o: Opts = {}) =>
      make({
        form, label, required: o.required, initial: o.initial ?? "",
        schema: z.string().max(max).describe(o.desc ?? label),
        from: (r) => get(r) ?? "",
        before: (r) => get(r) ?? "vazio",
        resolve: (_v, a: string) => ({ value: a, text: a.trim() || "vazio" }),
      }),
    /** Texto longo em markdown: "+ …" acrescenta no fim sem reescrever o que já existe. */
    long: (form: string, label: string, max: number, get: (r: R) => Nullable, o: Opts = {}) =>
      make({
        form, label, required: o.required, initial: o.initial ?? "",
        schema: z.string().max(max).describe(`${o.desc ?? label} (markdown). Ao editar, comece com "+ " para acrescentar no fim sem apagar o texto atual`),
        from: (r) => get(r) ?? "",
        before: () => "",
        resolve: (_v, a: string, current, editing) => {
          if (editing && a.startsWith("+ ")) {
            const added = a.slice(2).trim();
            return { value: current ? `${current}\n\n${added}` : added, text: `(acrescenta) ${added}` };
          }
          const value = a.startsWith("+ ") ? a.slice(2) : a;
          return { value, text: `${editing && current ? "(troca o texto atual) " : ""}${value.trim() || "vazio"}` };
        },
      }),
    num: (form: string, label: string, get: (r: R) => number | null | undefined, o: Opts & { money?: boolean } = {}) => {
      const show = (n: number) => `${o.money ? "R$ " : ""}${int(n)}`;
      return make({
        form, label, required: o.required, initial: o.initial ?? "",
        schema: z.number().int().min(0).max(1_000_000_000).describe(o.desc ?? label),
        from: (r) => String(get(r) ?? ""),
        before: (r) => (get(r) == null ? "vazio" : show(get(r)!)),
        resolve: (_v, a: number) => ({ value: String(a), text: show(a) }),
      });
    },
    bool: (form: string, label: string, get: (r: R) => boolean, o: Opts = {}) =>
      make({
        form, label, initial: o.initial ?? "",
        schema: z.boolean().describe(o.desc ?? label),
        from: (r) => (get(r) ? "on" : ""),
        before: (r) => (get(r) ? "sim" : "não"),
        resolve: (_v, a: boolean) => ({ value: a ? "on" : "", text: a ? "sim" : "não" }),
      }),
    choice: <K extends string>(form: string, label: string, values: readonly [K, ...K[]], labels: Partial<Record<K, { label: string }>>, get: (r: R) => K | null, o: Opts & { clear?: boolean } = {}) => {
      const show = (k: K | "" | null) => (k ? (labels[k]?.label ?? k) : "vazio");
      return make({
        form, label, required: o.required, initial: o.initial ?? values[0],
        schema: (o.clear ? z.enum([...values, ""]) : z.enum(values)).describe(o.desc ?? label),
        from: (r) => get(r) ?? "",
        before: (r) => show(get(r)),
        resolve: (_v, a: K | "") => ({ value: a, text: show(a) }),
      });
    },
    day: (form: string, label: string, get: (r: R) => Date | null | undefined, o: Opts = {}) =>
      make({
        form, label, required: o.required, initial: o.initial ?? "",
        schema: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).describe(`${o.desc ?? label} (AAAA-MM-DD)`),
        from: (r) => toDateInputBRT(get(r)),
        before: (r) => (get(r) ? br(toDateInputBRT(get(r))) : "vazio"),
        resolve: (_v, a: string) => ({ value: a, text: a ? br(a) : "vazio" }),
      }),
    when: (form: string, label: string, get: (r: R) => Date | null | undefined, o: Opts = {}) =>
      make({
        form, label, required: o.required, initial: "",
        schema: z.string().regex(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})?$/).describe(`${o.desc ?? label} (AAAA-MM-DDTHH:mm)`),
        from: (r) => toDateTimeInputBRT(get(r)),
        before: (r) => (get(r) ? br(toDateTimeInputBRT(get(r))) : "vazio"),
        resolve: (_v, a: string) => ({ value: a, text: a ? br(a) : "vazio" }),
      }),
    /** Outro registro, pelo nome ("" tira). */
    ref: <T extends { id: string }>(form: string, label: string, find: Finder<T>, name: (t: T) => string, id: (r: R) => Nullable, current: (r: R) => Nullable, o: Opts = {}) =>
      make({
        form, label, required: o.required, initial: o.initial ?? "",
        schema: z.string().max(120).describe(`${o.desc ?? label}: nome ou id${o.required ? "" : '; "" tira'}`),
        from: (r) => id(r) ?? "",
        before: (r) => current(r) ?? "nenhum",
        resolve: async (viewer, a: string) => {
          if (!a.trim()) return { value: "", text: "nenhum" };
          const t = await find(viewer, a);
          return { value: t.id, text: name(t) };
        },
      }),
    /** Imagens anexadas na conversa. Várias: soma às atuais ([] tira todas). Uma: troca. */
    images: (form: string, label: string, get: (r: R) => string[], o: Opts & { max?: number } = {}) => {
      const many = (o.max ?? 1) > 1;
      return make({
        form, label, required: o.required, initial: [],
        schema: z.array(z.string()).max(o.max ?? 1).describe(`${label}: ids das imagens que o membro anexou na conversa${many ? "; somam às atuais" : ""}; [] tira`),
        from: get,
        before: (r) => `${get(r).length} imagem(ns)`,
        resolve: async (_v, a: string[], current) => {
          const ids = await existingUploadIds(a);
          if (ids.length !== a.length) throw new Error("Imagem não encontrada. Peça para o membro anexar a imagem aqui no chat.");
          const value = many && a.length ? [...new Set([...(current as string[]), ...ids])] : ids;
          return { value, text: `${value.length} imagem(ns)` };
        },
      });
    },
    custom: make as <A>(f: Omit<Field<R>, "resolve"> & { resolve: (viewer: Viewer, arg: A, current: FormValue, editing: boolean) => Promise<Resolved> | Resolved }) => Field<R>,
  };
}

// ---------------- criar, editar e apagar ----------------
type Op = { name: string; action: AssistantActionKey; perm: Permission | readonly Permission[]; title: string; description?: string };

type CrudConfig<R extends { id: string }> = {
  area: AssistantArea;
  /** "ficha do dossiê": aparece nas descrições */
  what: string;
  fields: Record<string, Field<R>>;
  find: Finder<R>;
  name: (r: R) => string;
  create?: Op;
  edit?: Op;
  remove?: Op & { warn?: string };
  /** campos escondidos do formulário que dependem do registro atual (null ao criar) */
  hidden?: (r: R | null) => FormFields;
  /** últimos ajustes nos campos e checagens que a tela faz antes de enviar */
  finish?: (viewer: Viewer, fields: FormFields, before: R | null) => Promise<FormFields | void> | FormFields | void;
  /** a mesma validação da tela: o erro volta para o modelo antes de virar cartão */
  validate?: (fd: FormData) => unknown;
  pick?: (viewer: Viewer, args: Record<string, unknown>, before: R | null) => Promise<{ fields: FormFields; lines: string[]; pick?: PendingAction["pick"] }>;
  pickSchema?: Record<string, z.ZodType>;
};

export function crud<R extends { id: string }>(c: CrudConfig<R>): AssistantTool[] {
  const entries = Object.entries(c.fields);

  async function fill(viewer: Viewer, args: Record<string, unknown>, before: R | null) {
    let fields: FormFields = { ...c.hidden?.(before) };
    for (const [, f] of entries) if (!(f.form in fields)) fields[f.form] = before ? f.from(before) : (f.initial ?? "");
    const lines: string[] = [];
    for (const [key, f] of entries) {
      if (args[key] === undefined) continue;
      const current = fields[f.form];
      const r = await f.resolve(viewer, args[key] as never, current, before !== null);
      if (before && JSON.stringify(r.value) === JSON.stringify(current) && !r.extra) continue;
      Object.assign(fields, { [f.form]: r.value }, r.extra);
      const old = before ? f.before(before) : "";
      lines.push(`${f.label}: ${old ? `${old} → ` : ""}${r.text}`);
    }
    const spot = await c.pick?.(viewer, args, before);
    if (spot) {
      fields = { ...fields, ...spot.fields };
      lines.push(...spot.lines);
    }
    if (before && !lines.length) throw new Error("Nada mudaria: os valores já são esses.");
    fields = (await c.finish?.(viewer, fields, before)) ?? fields;
    c.validate?.(toFormData(fields));
    return { fields, lines, pick: spot?.pick };
  }

  const out: AssistantTool[] = [];
  const shape = (all: boolean) => Object.fromEntries(entries.map(([k, f]) => [k, all && f.required ? f.schema : f.schema.optional()]));
  const target = z.string().min(1).max(160).describe("Nome ou id do registro");
  if (c.create) {
    const op = c.create;
    out.push(
      write({
        name: op.name, area: c.area, perm: op.perm,
        description: op.description ?? `Prepara: criar ${c.what}.`,
        schema: z.object({ ...shape(true), ...c.pickSchema }),
        async prepare(viewer, args) {
          return { action: op.action, title: op.title, ...(await fill(viewer, args, null)) };
        },
      }),
    );
  }
  if (c.edit) {
    const op = c.edit;
    out.push(
      write({
        name: op.name, area: c.area, perm: op.perm,
        description: op.description ?? `Prepara: editar ${c.what}. Mande só o que muda; "" limpa o campo.`,
        schema: z.object({ alvo: target, ...shape(false), ...c.pickSchema }),
        async prepare(viewer, args) {
          const before = await c.find(viewer, String(args.alvo));
          const { lines, ...rest } = await fill(viewer, args, before);
          return { action: op.action, title: op.title, target: before.id, lines: [c.name(before), ...lines], ...rest };
        },
      }),
    );
  }
  if (c.remove) {
    const op = c.remove;
    out.push(
      onTarget({
        name: op.name, area: c.area, perm: op.perm, action: op.action, title: op.title, danger: true,
        description: op.description ?? `Prepara: apagar ${c.what}.`,
        find: c.find,
        lines: (r) => [c.name(r), op.warn ?? "Não dá para desfazer."],
      }),
    );
  }
  return out;
}

/** Ação sobre um registro que já existe, sem formulário (aprovar, conferir, apagar…). */
export function onTarget<R extends { id: string }>(o: {
  name: string; area: AssistantArea; perm: Permission | readonly Permission[]; action: AssistantActionKey;
  title: string; description: string; danger?: boolean; find: Finder<R>; lines: (r: R) => string[];
}) {
  return write({
    name: o.name, area: o.area, perm: o.perm, description: o.description,
    schema: z.object({ alvo: z.string().min(1).max(160).describe("Nome ou id do registro") }),
    async prepare(viewer, { alvo }) {
      const r = await o.find(viewer, alvo);
      return { action: o.action, title: o.title, target: r.id, lines: o.lines(r), fields: {}, danger: o.danger };
    },
  });
}

/** Erro de validação do formulário vira frase para o modelo. */
export function errorText(err: unknown) {
  if (err instanceof z.ZodError) return err.issues.map((i) => i.message).join("; ");
  return err instanceof Error ? err.message : "Falha ao executar";
}

/**
 * Quadro investigativo: junta facções, fichas do dossiê, diário, lore, histórico das facções,
 * lugares do mapa e as pistas coladas à mão num grafo de cartões ligados por barbantes.
 * Funções puras (sem banco): o carregamento fica em `board-data.ts`.
 */

export type BoardKind = "leviata" | "faccao" | "pessoa" | "diario" | "lore" | "historico" | "lugar" | "pista";

export type BoardBadge = { label: string; className: string };

export type BoardNode = {
  /** "<tipo>:<id do registro>", ex.: "pessoa:ck123" */
  id: string;
  kind: BoardKind;
  title: string;
  subtitle?: string;
  /** trecho do texto (sem markdown) para o cartão e o painel */
  text?: string;
  badges?: BoardBadge[];
  /** data do acontecimento (ISO) */
  date?: string;
  href?: string;
  imageId?: string;
  /** facção: cores e sigla do ícone, 01, 02 e o que vende */
  faction?: {
    color: string;
    color2: string | null;
    tag: string | null;
    logoId: string | null;
    leader?: string | null;
    viceLeader?: string | null;
    sells?: string | null;
    /** relação com a Leviatã (cor do carimbo) */
    tone?: BoardTone;
  };
  /** palavras extras para a busca (apelido, placas, telefone…) */
  keywords?: string;
};

export type BoardEdgeKind = "relacao" | "entre" | "integrante" | "vinculo" | "envolvida" | "mencao" | "manual";
/** Tipo da relação entre duas facções (espelha o enum FactionTieKind). */
export type BoardTieKind = "ALIANCA" | "NEGOCIO" | "TENSAO" | "GUERRA";
export type BoardTone = "aliada" | "neutra" | "tensa" | "inimiga";

export type BoardEdge = {
  id: string;
  from: string;
  to: string;
  kind: BoardEdgeKind;
  label?: string;
  tone?: BoardTone;
  /** relação entre facções: o tipo */
  tie?: BoardTieKind;
  /** observação da ligação (relação entre facções) */
  note?: string;
  /** id do BoardLink (barbante puxado à mão, pode ser removido) */
  manualId?: string;
};

export type BoardGraph = { nodes: BoardNode[]; edges: BoardEdge[] };

export const BOARD_KIND: Record<BoardKind, { label: string; plural: string }> = {
  leviata: { label: "Leviatã", plural: "Leviatã" },
  faccao: { label: "Facção", plural: "Facções" },
  pessoa: { label: "Pessoa", plural: "Pessoas" },
  diario: { label: "Diário", plural: "Diário" },
  lore: { label: "Lore", plural: "Lore" },
  historico: { label: "Histórico", plural: "Histórico" },
  lugar: { label: "Lugar", plural: "Lugares" },
  pista: { label: "Pista", plural: "Pistas" },
};

/** Tipos que dá para esconder no filtro (a Leviatã fica sempre). */
export const FILTERABLE_KINDS = ["faccao", "pessoa", "diario", "lore", "historico", "lugar", "pista"] as const satisfies BoardKind[];

export const BOARD_EDGE: Record<BoardEdgeKind, string> = {
  relacao: "Relação com a Leviatã",
  entre: "Relação entre facções",
  integrante: "Integrante",
  vinculo: "Vínculo",
  envolvida: "Envolvida",
  mencao: "Mencionado",
  manual: "Barbante",
};

/** Grupos de ligação para o filtro do quadro (cada grupo junta tipos parecidos). */
export const EDGE_GROUPS = {
  relacoes: { label: "Relações", kinds: ["relacao", "entre"] },
  membros: { label: "Membros", kinds: ["integrante", "vinculo"] },
  eventos: { label: "Eventos", kinds: ["envolvida"] },
  mencoes: { label: "Menções", kinds: ["mencao"] },
  barbantes: { label: "Barbantes", kinds: ["manual"] },
} as const satisfies Record<string, { label: string; kinds: BoardEdgeKind[] }>;
export type EdgeGroup = keyof typeof EDGE_GROUPS;
export const EDGE_GROUP_KEYS = Object.keys(EDGE_GROUPS) as EdgeGroup[];

export function edgeGroupOf(kind: BoardEdgeKind): EdgeGroup {
  return EDGE_GROUP_KEYS.find((g) => (EDGE_GROUPS[g].kinds as readonly BoardEdgeKind[]).includes(kind))!;
}

/** "Vende" da descrição da facção (linha que começa com **Vende:**), sem a marcação. */
export function sellsFrom(description: string | null | undefined) {
  const m = description?.match(/\*\*Vende:\*\*\s*([^\n]+)/);
  return m ? m[1].replace(/[*_`]/g, "").replace(/\.$/, "").trim() || null : null;
}

/** A ficha é do 01 ou do 02? Compara o nome (sem acento/maiúscula); "Bianca" acha "Bianca Delucca". */
export function leadershipOf(name: string, leader?: string | null, viceLeader?: string | null): "01" | "02" | null {
  const n = normalizeText(name);
  const is = (who?: string | null) => {
    const w = who ? normalizeText(who) : "";
    return w.length >= 2 && (n === w || n.startsWith(`${w} `));
  };
  return is(leader) ? "01" : is(viceLeader) ? "02" : null;
}

export const LEVIATA_NODE_ID = "leviata:fac";

export function nodeId(kind: BoardKind, id: string) {
  return `${kind}:${id}`;
}

export function kindOf(id: string): BoardKind | null {
  const kind = id.slice(0, id.indexOf(":"));
  return kind in BOARD_KIND ? (kind as BoardKind) : null;
}

/** Minúsculas, sem acento e só letras/números separados por um espaço. */
export function normalizeText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Texto de markdown sem a marcação, cortado para caber num cartão. */
export function plainExcerpt(markdown: string | null | undefined, max = 220) {
  if (!markdown) return undefined;
  const text = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export type MentionTarget = { id: string; terms: (string | null | undefined)[] };

/**
 * Quais alvos (facções, pessoas) aparecem no texto. Compara palavras inteiras, sem acento
 * nem maiúscula: "ballas" acha "Ballas", mas "bal" não. Termos com menos de 3 letras são ignorados
 * (siglas curtas dariam falso positivo demais).
 */
export function findMentions(text: string, targets: MentionTarget[]) {
  const haystack = ` ${normalizeText(text)} `;
  const found: string[] = [];
  for (const target of targets) {
    const hit = target.terms.some((term) => {
      const needle = term ? normalizeText(term) : "";
      return needle.length >= 3 && haystack.includes(` ${needle} `);
    });
    if (hit) found.push(target.id);
  }
  return found;
}

/** Une as ligações: tira as repetidas e as que apontam para cartão que não existe. */
export function mergeEdges(nodes: BoardNode[], edges: BoardEdge[]) {
  const ids = new Set(nodes.map((n) => n.id));
  const seen = new Set<string>();
  const out: BoardEdge[] = [];
  for (const edge of edges) {
    if (edge.from === edge.to || !ids.has(edge.from) || !ids.has(edge.to)) continue;
    const key = [edge.from, edge.to].sort().join("|");
    // a primeira ligação vence: as de estrutura vêm antes das menções; barbante manual sempre entra
    if (seen.has(key) && edge.kind !== "manual") continue;
    seen.add(key);
    out.push(edge);
  }
  return out;
}

/** Ligações de um cartão, com o outro lado já resolvido. */
export function neighborsOf(graph: BoardGraph, id: string) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.edges
    .filter((e) => e.from === id || e.to === id)
    .map((edge) => ({ edge, node: byId.get(edge.from === id ? edge.to : edge.from)! }))
    .filter((n) => n.node);
}

/** Texto de um cartão para a busca do quadro. */
export function searchText(node: BoardNode) {
  return [node.title, node.subtitle, node.keywords, BOARD_KIND[node.kind].label].filter(Boolean).join(" ");
}

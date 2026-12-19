import { LEVIATA_NODE_ID, type BoardEdge, type BoardGraph, type BoardKind } from "@/lib/board";

export type Point = { x: number; y: number };
export type Layout = Record<string, Point>;

/** Tamanho dos cartões no quadro (px, sem zoom). O centro do cartão fica na posição. */
export const CARD_W = 232;
export function cardHeight(kind: BoardKind) {
  return kind === "leviata" ? 96 : kind === "faccao" ? 148 : 112;
}

const KIND_ORDER: BoardKind[] = ["pessoa", "lugar", "historico", "diario", "lore", "pista"];
/** Ligações que dizem "pertence a": decidem em volta de qual facção o cartão fica. */
const STRUCTURAL: BoardEdge["kind"][] = ["integrante", "envolvida", "manual", "vinculo", "mencao"];

/** Facção em volta da qual cada cartão fica (ou nada, se não liga em facção nenhuma). */
function homes(graph: BoardGraph) {
  const kindById = new Map(graph.nodes.map((n) => [n.id, n.kind]));
  const home = new Map<string, string>();
  const ranked = [...graph.edges].sort((a, b) => STRUCTURAL.indexOf(a.kind) - STRUCTURAL.indexOf(b.kind));
  for (const e of ranked) {
    for (const [self, other] of [[e.from, e.to], [e.to, e.from]] as const) {
      if (kindById.get(other) === "faccao" && kindById.get(self) !== "faccao" && kindById.get(self) !== "leviata" && !home.has(self)) {
        home.set(self, other);
      }
    }
  }
  // quem só liga em alguém que tem facção fica perto dessa pessoa (um nível)
  for (const e of ranked) {
    for (const [self, other] of [[e.from, e.to], [e.to, e.from]] as const) {
      const k = kindById.get(self);
      if (!home.has(self) && k !== "faccao" && k !== "leviata" && home.has(other)) home.set(self, home.get(other)!);
    }
  }
  return home;
}

/**
 * Ordem das facções no anel: começa pela mais ligada e vai puxando para o lado quem tem relação
 * com a última colocada, para as linhas de aliança/guerra ficarem curtas e não cruzarem o quadro.
 */
export function ringOrder(ids: string[], ties: BoardEdge[]) {
  const near = new Map<string, Set<string>>(ids.map((id) => [id, new Set()]));
  for (const t of ties) {
    near.get(t.from)?.add(t.to);
    near.get(t.to)?.add(t.from);
  }
  const left = [...ids];
  const out: string[] = [];
  while (left.length) {
    const last = out.at(-1);
    let i = last ? left.findIndex((id) => near.get(last)!.has(id)) : -1;
    if (i < 0) i = 0;
    out.push(...left.splice(i, 1));
  }
  return out;
}

/** Distribui `count` cartões em arcos que saem de `center` na direção `angle`. */
function fan(center: Point, angle: number, count: number, start = 220, step = 150) {
  const out: Point[] = [];
  let ring = 0;
  while (out.length < count) {
    const radius = start + ring * step;
    const span = Math.min(Math.PI * 1.1, (Math.PI * 2) / 3 + ring * 0.25);
    const capacity = Math.max(1, Math.floor((radius * span) / (CARD_W + 28)));
    const n = Math.min(capacity, count - out.length);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5;
      const a = angle + t * span;
      out.push({ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius });
    }
    ring++;
  }
  return out;
}

/** Afasta cartões sobrepostos; os arrumados à mão (`fixed`) não se mexem. */
function relax(layout: Layout, kinds: Map<string, BoardKind>, fixed: Set<string>, iterations = 40) {
  const ids = Object.keys(layout);
  const gapX = 24;
  const gapY = 20;
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = layout[ids[i]];
        const b = layout[ids[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = CARD_W + gapX - Math.abs(dx);
        const overlapY = (cardHeight(kinds.get(ids[i])!) + cardHeight(kinds.get(ids[j])!)) / 2 + gapY - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;
        const aFixed = fixed.has(ids[i]);
        const bFixed = fixed.has(ids[j]);
        if (aFixed && bFixed) continue;
        moved = true;
        // empurra pelo eixo de menor sobreposição
        const alongX = overlapX < overlapY;
        const push = (alongX ? overlapX : overlapY) / (aFixed || bFixed ? 1 : 2);
        const sign = (alongX ? dx : dy) >= 0 ? 1 : -1;
        const axis = alongX ? "x" : "y";
        if (!aFixed) a[axis] -= sign * push;
        if (!bFixed) b[axis] += sign * push;
      }
    }
    if (!moved) break;
  }
}

/**
 * Posição de cada cartão: a Leviatã no centro, as facções em volta e, em leque atrás de cada facção,
 * o que liga nela. O que não liga em facção nenhuma vai para baixo, em grade. Posições salvas
 * (arrumadas à mão) sempre vencem.
 */
export function layoutBoard(graph: BoardGraph, saved: Layout = {}): Layout {
  const layout: Layout = {};
  const kinds = new Map(graph.nodes.map((n) => [n.id, n.kind]));
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }

  layout[LEVIATA_NODE_ID] = { x: 0, y: 0 };
  const factions = ringOrder(
    graph.nodes.filter((n) => n.kind === "faccao").sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)).map((n) => n.id),
    graph.edges.filter((e) => e.kind === "entre"),
  ).map((id) => ({ id }));
  const home = homes(graph);
  const clusters = new Map<string, string[]>(factions.map((f) => [f.id, []]));
  const loose: string[] = [];
  const byKind = (a: string, b: string) => KIND_ORDER.indexOf(kinds.get(a)!) - KIND_ORDER.indexOf(kinds.get(b)!);
  for (const n of graph.nodes) {
    if (n.kind === "faccao" || n.kind === "leviata") continue;
    const h = home.get(n.id);
    if (h && clusters.has(h)) clusters.get(h)!.push(n.id);
    else loose.push(n.id);
  }

  // cada facção ocupa uma fatia do anel proporcional ao tamanho do seu leque
  const weights = factions.map((f) => 1 + Math.sqrt(clusters.get(f.id)!.length));
  const total = weights.reduce((s, w) => s + w, 0) || 1;
  const radius = Math.max(420, (factions.length * (CARD_W + 340)) / (2 * Math.PI));
  let acc = 0;
  factions.forEach((f, i) => {
    const angle = -Math.PI / 2 + ((acc + weights[i] / 2) / total) * Math.PI * 2;
    acc += weights[i];
    const center = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    layout[f.id] = center;
    const members = clusters.get(f.id)!.sort(byKind);
    fan(center, angle, members.length).forEach((p, k) => (layout[members[k]] = p));
  });

  // soltos: grade abaixo de tudo
  const bottom = Math.max(0, ...Object.values(layout).map((p) => p.y)) + 260;
  const cols = Math.max(4, Math.ceil(Math.sqrt(loose.length * 2)));
  loose.sort(byKind).forEach((id, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    layout[id] = { x: (col - (cols - 1) / 2) * (CARD_W + 32), y: bottom + row * 150 };
  });

  const fixed = new Set<string>();
  for (const [id, p] of Object.entries(saved)) {
    if (!kinds.has(id)) continue;
    layout[id] = { x: p.x, y: p.y };
    fixed.add(id);
  }
  fixed.add(LEVIATA_NODE_ID);
  relax(layout, kinds, fixed);
  // posições inteiras: seno/cosseno podem diferir na última casa entre servidor e navegador
  for (const p of Object.values(layout)) {
    p.x = Math.round(p.x);
    p.y = Math.round(p.y);
  }
  return layout;
}

/** Retângulo que envolve todos os cartões (para enquadrar). */
export function boundsOf(layout: Layout, kinds: Map<string, BoardKind>) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [id, p] of Object.entries(layout)) {
    const h = cardHeight(kinds.get(id) ?? "pista") / 2;
    minX = Math.min(minX, p.x - CARD_W / 2);
    maxX = Math.max(maxX, p.x + CARD_W / 2);
    minY = Math.min(minY, p.y - h);
    maxY = Math.max(maxY, p.y + h);
  }
  if (!Number.isFinite(minX)) return { minX: -200, minY: -200, maxX: 200, maxY: 200 };
  return { minX, minY, maxX, maxY };
}

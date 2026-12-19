"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  BookOpenIcon,
  CalendarDaysIcon,
  ExternalLinkIcon,
  FitScreenIcon,
  FlagIcon,
  HistoryIcon,
  LinkIcon,
  MapPinIcon,
  PencilIcon,
  StickyNoteIcon,
  Trash2Icon,
  UnlinkIcon,
  UserIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
  type AppIcon,
} from "@/components/icons";
import { SearchSuggest } from "@/components/forms/search-suggest";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { ConfirmButton } from "@/components/forms/confirm-button";
import { Field, NativeSelect } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LinkButton } from "@/components/ui/link-button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/status-badge";
import { UploadImage } from "@/components/upload-image";
import { BrandMark } from "@/components/layout/logo";
import { FactionAvatar } from "@/app/(painel)/faccoes/faction-avatar";
import { fmtDate } from "@/lib/dates";
import { FACTION_TIE } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import {
  BOARD_EDGE,
  BOARD_KIND,
  EDGE_GROUP_KEYS,
  EDGE_GROUPS,
  edgeGroupOf,
  FILTERABLE_KINDS,
  neighborsOf,
  searchText,
  type BoardEdge,
  type BoardGraph,
  type BoardKind,
  type BoardNode,
  type EdgeGroup,
} from "@/lib/board";
import { boundsOf, CARD_W, cardHeight, layoutBoard, type Layout, type Point } from "@/lib/board-layout";

type Props = {
  graph: BoardGraph;
  positions: Layout;
  canEdit: boolean;
  moveCards: (moves: { id: string; x: number; y: number }[]) => Promise<ActionResult>;
  createNote: (at: Point, fd: FormData) => Promise<ActionResult>;
  updateNote: (id: string, fd: FormData) => Promise<ActionResult>;
  deleteNote: (id: string) => Promise<ActionResult>;
  createLink: (fromId: string, fd: FormData) => Promise<ActionResult>;
  deleteLink: (id: string) => Promise<ActionResult>;
};

type View = { x: number; y: number; k: number };
type Drag =
  | { mode: "pan"; pointer: number; start: Point; origin: View; moved: boolean }
  | { mode: "card"; pointer: number; id: string; start: Point; origin: Point; moved: boolean };

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2;

const KIND_STYLE: Record<BoardKind, { icon: AppIcon; pin: string }> = {
  leviata: { icon: FlagIcon, pin: "bg-primary" },
  faccao: { icon: FlagIcon, pin: "bg-grey-200" },
  pessoa: { icon: UserIcon, pin: "bg-danger-light" },
  diario: { icon: CalendarDaysIcon, pin: "bg-cyan-light" },
  lore: { icon: BookOpenIcon, pin: "bg-grey-300" },
  historico: { icon: HistoryIcon, pin: "bg-warning" },
  lugar: { icon: MapPinIcon, pin: "bg-success" },
  pista: { icon: StickyNoteIcon, pin: "bg-warning-base" },
};

/** Papel de cada tipo de cartão: pasta, polaroide, recorte, ficha pautada, post-it… */
const PAPER: Record<BoardKind, string> = {
  leviata: "rounded-md border-2 border-primary/70 bg-sidebar text-grey-100",
  faccao: "rounded-sm rounded-tl-none bg-manila text-ink",
  pessoa: "rounded-[3px] bg-paper-white text-ink",
  diario: "rounded-[2px] bg-newsprint text-ink",
  historico: "rounded-[2px] bg-newsprint text-ink",
  lore: "rounded-[2px] bg-paper text-ink",
  lugar: "rounded-[2px] bg-paper text-ink",
  pista: "rounded-[2px] bg-sticky text-ink",
};

/** Desenho do papel (pauta, quadriculado) só com as cores do tema. */
const PAPER_PATTERN: Partial<Record<BoardKind, React.CSSProperties>> = {
  lore: {
    backgroundImage:
      "linear-gradient(var(--ink-red), var(--ink-red)), repeating-linear-gradient(to bottom, transparent 0 19px, color-mix(in srgb, var(--ink-blue) 22%, transparent) 19px 20px)",
    backgroundSize: "100% 1px, 100% 100%",
    backgroundPosition: "0 34px, 0 34px",
    backgroundRepeat: "no-repeat, repeat",
  },
  lugar: {
    backgroundImage:
      "linear-gradient(color-mix(in srgb, var(--ink-blue) 14%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--ink-blue) 14%, transparent) 1px, transparent 1px)",
    backgroundSize: "14px 14px",
  },
};

/** Inclinação fixa de cada cartão (preso à mão), de -2° a 2°; o post-it entorta um pouco mais. */
function tiltOf(id: string, kind: BoardKind) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  const deg = ((Math.abs(h) % 9) - 4) * 0.5;
  return kind === "pista" ? deg * 1.5 : kind === "leviata" ? 0 : deg;
}

/** Cor de carimbo (tinta sobre papel) a partir das cores do selo no tema escuro. */
function inkOf(className: string) {
  if (className.includes("danger")) return "var(--ink-red)";
  if (className.includes("success")) return "var(--ink-green)";
  if (className.includes("warning")) return "var(--ink-amber)";
  if (className.includes("cyan") || className.includes("primary")) return "var(--ink-blue)";
  return "var(--ink-soft)";
}

const TONE_INK = { aliada: "var(--ink-green)", neutra: "var(--ink-soft)", tensa: "var(--ink-amber)", inimiga: "var(--ink-red)" } as const;

function Stamp({ label, color, className }: { label: string; color: string; className?: string }) {
  return (
    <span
      className={cn("inline-block rounded-[3px] border-2 border-current px-1.5 font-mono text-[11px] leading-4 font-bold tracking-wider uppercase", className)}
      style={{ color }}
    >
      {label}
    </span>
  );
}

/** Cor do barbante por tipo de ligação (variáveis do tema, nada de hex solto). */
function stringStyle(edge: BoardEdge): { stroke: string; width: number; dash?: string } {
  if (edge.kind === "manual" || edge.kind === "vinculo") return { stroke: "var(--yarn)", width: 3 };
  if (edge.kind === "relacao") {
    const stroke = { aliada: "var(--success-light)", neutra: "var(--grey-400)", tensa: "var(--warning-light)", inimiga: "var(--danger-base)" }[edge.tone ?? "neutra"];
    return { stroke, width: 3.5 };
  }
  // relação entre facções: a mais grossa do quadro, cor e traço pelo tipo
  if (edge.kind === "entre" && edge.tie) return { stroke: FACTION_TIE[edge.tie].stroke, width: 4.5, dash: FACTION_TIE[edge.tie].dash };
  if (edge.kind === "mencao") return { stroke: "var(--twine)", width: 1.5, dash: "6 6" };
  return { stroke: "var(--twine)", width: 2 };
}

/** Barbante "caído": curva que desce um pouco no meio, como fio esticado entre dois alfinetes. */
function stringPath(a: Point, b: Point) {
  const mx = (a.x + b.x) / 2;
  const my = Math.round((a.y + b.y) / 2 + Math.min(80, Math.hypot(b.x - a.x, b.y - a.y) * 0.08));
  return `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`;
}

/** Ponto do alfinete de um cartão (no meio da borda de cima). */
function pinOf(p: Point, kind: BoardKind): Point {
  return { x: p.x, y: p.y - cardHeight(kind) / 2 + 6 };
}

function parseHidden(raw: string | null): Set<BoardKind> {
  return new Set((raw ?? "").split(",").filter((k): k is BoardKind => (FILTERABLE_KINDS as readonly string[]).includes(k)));
}

function parseHiddenEdges(raw: string | null): Set<EdgeGroup> {
  return new Set((raw ?? "").split(",").filter((g): g is EdgeGroup => (EDGE_GROUP_KEYS as string[]).includes(g)));
}

/** "Mapa político": só as facções e as relações entre elas. */
const POLITICAL_HIDDEN: BoardKind[] = FILTERABLE_KINDS.filter((k) => k !== "faccao");

/** Atualiza a query string sem navegar (o quadro não recarrega, mas o link fica compartilhável). */
function setParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url);
}

export function InvestigationBoard({ graph, positions, canEdit, moveCards, createNote, updateNote, deleteNote, createLink, deleteLink }: Props) {
  const params = useSearchParams();
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const pointersRef = useRef(new Map<number, Point>());
  const pinchRef = useRef<{ dist: number; view: View; mid: Point } | null>(null);
  const suppressClickRef = useRef(false);

  const base = useMemo(() => layoutBoard(graph, positions), [graph, positions]);
  const [moved, setMoved] = useState<Layout>({});
  const layout = useMemo(() => ({ ...base, ...moved }), [base, moved]);
  const kinds = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n.kind])), [graph.nodes]);
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const [view, setView] = useState<View>({ x: 0, y: 0, k: 0.6 });
  const [animate, setAnimate] = useState(false);
  const [hidden, setHidden] = useState<Set<BoardKind>>(() => parseHidden(params.get("ocultar")));
  const [hiddenEdges, setHiddenEdges] = useState<Set<EdgeGroup>>(() => parseHiddenEdges(params.get("lig")));
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const no = params.get("no");
    return no && graph.nodes.some((n) => n.id === no) ? no : null;
  });
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<null | { mode: "note"; at: Point } | { mode: "edit-note"; node: BoardNode } | { mode: "link"; from: BoardNode }>(null);

  const visibleNodes = useMemo(() => graph.nodes.filter((n) => !hidden.has(n.kind)), [graph.nodes, hidden]);
  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to) && !hiddenEdges.has(edgeGroupOf(e.kind))),
    [graph.edges, visibleIds, hiddenEdges],
  );

  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;
  const neighbors = useMemo(() => (selected ? neighborsOf({ nodes: visibleNodes, edges: visibleEdges }, selected.id) : []), [selected, visibleNodes, visibleEdges]);
  const lit = useMemo(() => (selected ? new Set([selected.id, ...neighbors.map((n) => n.node.id)]) : null), [selected, neighbors]);

  const counts = useMemo(() => {
    const c = {} as Record<BoardKind, number>;
    for (const n of graph.nodes) c[n.kind] = (c[n.kind] ?? 0) + 1;
    return c;
  }, [graph.nodes]);
  const edgeCounts = useMemo(() => {
    const c = {} as Record<EdgeGroup, number>;
    for (const e of graph.edges) c[edgeGroupOf(e.kind)] = (c[edgeGroupOf(e.kind)] ?? 0) + 1;
    return c;
  }, [graph.edges]);
  /** Membros e eventos de cada facção, para o cartão dela. */
  const factionStats = useMemo(() => {
    const out = new Map<string, { membros: number; eventos: number }>();
    for (const e of graph.edges) {
      if (e.kind !== "integrante" && e.kind !== "envolvida") continue;
      const st = out.get(e.to) ?? { membros: 0, eventos: 0 };
      if (e.kind === "integrante") st.membros++;
      else st.eventos++;
      out.set(e.to, st);
    }
    return out;
  }, [graph.edges]);
  const political = POLITICAL_HIDDEN.every((k) => hidden.has(k) || !counts[k]);

  const withAnimation = useCallback((next: View) => {
    setAnimate(true);
    setView(next);
    window.setTimeout(() => setAnimate(false), 320);
  }, []);

  const fit = useCallback(
    (ids?: string[]) => {
      const el = boardRef.current;
      if (!el) return;
      const pick = ids ?? [...visibleIds];
      const subset: Layout = {};
      for (const id of pick) if (layout[id]) subset[id] = layout[id];
      const b = boundsOf(subset, kinds);
      const w = el.clientWidth;
      const h = el.clientHeight;
      const k = Math.min(1.1, Math.max(0.35, Math.min(w / (b.maxX - b.minX + 120), h / (b.maxY - b.minY + 120))));
      withAnimation({ k, x: w / 2 - ((b.minX + b.maxX) / 2) * k, y: h / 2 - ((b.minY + b.maxY) / 2) * k });
    },
    [layout, kinds, visibleIds, withAnimation],
  );

  /** Centraliza um cartão e mostra o painel dele. */
  const focus = useCallback(
    (id: string) => {
      const el = boardRef.current;
      const p = layout[id];
      setSelectedId(id);
      setParam("no", id);
      if (!el || !p) return;
      const k = Math.max(view.k, 0.85);
      // no desktop o painel ocupa a direita: o cartão fica no meio do que sobra
      const panel = el.clientWidth >= 768 ? 360 : 0;
      const cy = el.clientWidth >= 768 ? el.clientHeight / 2 : el.clientHeight * 0.3;
      withAnimation({ k, x: (el.clientWidth - panel) / 2 - p.x * k, y: cy - p.y * k });
    },
    [layout, view.k, withAnimation],
  );

  const close = useCallback(() => {
    setSelectedId(null);
    setParam("no", null);
  }, []);

  // primeira abertura: centraliza o cartão da URL ou enquadra tudo (precisa do tamanho do quadro)
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    const frame = requestAnimationFrame(() => {
      started.current = true;
      if (selectedId) focus(selectedId);
      else fit();
    });
    return () => cancelAnimationFrame(frame);
  }, [fit, focus, selectedId]);

  // zoom com a roda do mouse, em volta do cursor (precisa de listener não passivo)
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      setView((v) => {
        const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * Math.exp(-e.deltaY * 0.0015)));
        return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const el = boardRef.current;
    if (!el) return;
    const cx = el.clientWidth / 2;
    const cy = el.clientHeight / 2;
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor));
    withAnimation({ k, x: cx - ((cx - view.x) / view.k) * k, y: cy - ((cy - view.y) / view.k) * k });
  };

  const toggleKind = (kind: BoardKind) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      setParam("ocultar", next.size ? [...next].join(",") : null);
      return next;
    });
    if (selected?.kind === kind) close();
  };

  const toggleEdges = (group: EdgeGroup) => {
    setHiddenEdges((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      setParam("lig", next.size ? [...next].join(",") : null);
      return next;
    });
  };

  const togglePolitical = () => {
    const next = new Set<BoardKind>(political ? [] : POLITICAL_HIDDEN);
    setHidden(next);
    setParam("ocultar", next.size ? [...next].join(",") : null);
    if (selected && next.has(selected.kind)) close();
    // dá tempo de os cartões sumirem antes de enquadrar
    requestAnimationFrame(() => fit(graph.nodes.filter((n) => !next.has(n.kind)).map((n) => n.id)));
  };

  // ---- arrastar: fundo move o quadro; cartão move o cartão (quem pode arrumar) ----
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const rect = e.currentTarget.getBoundingClientRect();
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), view, mid: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top } };
      dragRef.current = null;
      return;
    }
    const card = (e.target as HTMLElement).closest<HTMLElement>("[data-node]");
    const id = card?.dataset.node;
    // controles e painel do quadro não arrastam
    if ((e.target as HTMLElement).closest("[data-board-ui]")) return;
    const start = { x: e.clientX, y: e.clientY };
    dragRef.current =
      id && canEdit && layout[id]
        ? { mode: "card", pointer: e.pointerId, id, start, origin: layout[id], moved: false }
        : { mode: "pan", pointer: e.pointerId, start, origin: view, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch.view.k * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist)));
      const { mid, view: v } = pinch;
      setView({ k, x: mid.x - ((mid.x - v.x) / v.k) * k, y: mid.y - ((mid.y - v.y) / v.k) * k });
      return;
    }
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dx = e.clientX - d.start.x;
    const dy = e.clientY - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    // só captura quando vira arrasto: capturar no clique roubaria o clique do cartão
    if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
    d.moved = true;
    if (d.mode === "pan") setView({ ...d.origin, x: d.origin.x + dx, y: d.origin.y + dy });
    else setMoved((m) => ({ ...m, [d.id]: { x: d.origin.x + dx / view.k, y: d.origin.y + dy / view.k } }));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    dragRef.current = null;
    if (d.moved) {
      // o clique que vem depois do arrasto não deve abrir o cartão
      suppressClickRef.current = true;
      window.setTimeout(() => (suppressClickRef.current = false), 0);
      if (d.mode === "card") {
        const p = { x: Math.round(d.origin.x + (e.clientX - d.start.x) / view.k), y: Math.round(d.origin.y + (e.clientY - d.start.y) / view.k) };
        setMoved((m) => ({ ...m, [d.id]: p }));
        moveCards([{ id: d.id, ...p }]).then((r) => !r.ok && toast.error(r.error));
      }
    } else if (d.mode === "pan" && !(e.target as HTMLElement).closest("[data-node]")) {
      close();
    }
  };

  // valores atuais para o clique do cartão sem recriar o callback a cada movimento (os cartões são memo)
  const latest = useRef({ layout, view, focus });
  useEffect(() => {
    latest.current = { layout, view, focus };
  });

  const onCardClick = useCallback(
    (id: string) => {
      if (suppressClickRef.current) return;
      if (selectedId === id) return close();
      setSelectedId(id);
      setParam("no", id);
      // se o cartão ficaria atrás do painel (direita no desktop, metade de baixo no celular), traz para o meio
      const el = boardRef.current;
      const p = latest.current.layout[id];
      const v = latest.current.view;
      if (!el || !p) return;
      const sx = p.x * v.k + v.x;
      const sy = p.y * v.k + v.y;
      const covered = el.clientWidth >= 768 ? sx > el.clientWidth - 380 : sy > el.clientHeight * 0.38;
      if (covered) latest.current.focus(id);
    },
    [selectedId, close],
  );

  const center = (): Point => {
    const el = boardRef.current;
    if (!el) return { x: 0, y: 0 };
    return { x: Math.round((el.clientWidth / 2 - view.x) / view.k), y: Math.round((el.clientHeight / 2 - view.y) / view.k) };
  };

  const suggestions = useMemo(
    () => visibleNodes.map((n) => ({ id: n.id, label: n.title, hint: BOARD_KIND[n.kind].label, keywords: searchText(n) })),
    [visibleNodes],
  );

  // relações e barbantes sempre com o nome; o resto só no cartão aberto
  const labelEdges = visibleEdges.filter(
    (e) => e.label && (e.kind === "manual" || e.kind === "relacao" || e.kind === "entre" || (lit && (e.from === selectedId || e.to === selectedId))),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchSuggest
          value={query}
          onValueChange={setQuery}
          aria-label="Buscar no quadro"
          placeholder="Buscar pessoa, facção, placa, registro…"
          items={suggestions}
          onPick={(item) => {
            focus(item.id);
            setQuery("");
          }}
          className="lg:max-w-sm"
        />
        <div role="group" aria-label="Mostrar no quadro" className="flex flex-wrap gap-1.5">
          {FILTERABLE_KINDS.filter((k) => counts[k]).map((k) => {
            const on = !hidden.has(k);
            const Icon = KIND_STYLE[k].icon;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => toggleKind(k)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  on ? "border-white/15 bg-grey-700 text-grey-100 hover:bg-grey-600" : "border-dashed border-white/15 text-grey-400 hover:text-grey-200",
                )}
              >
                <span aria-hidden className={cn("size-2.5 rounded-full", KIND_STYLE[k].pin, !on && "opacity-40")} />
                <Icon className="size-4" aria-hidden />
                {BOARD_KIND[k].plural}
                <span className="tabular-nums text-grey-400">{counts[k]}</span>
              </button>
            );
          })}
        </div>
        <Button variant={political ? "default" : "secondary"} aria-pressed={political} onClick={togglePolitical} className="lg:ml-auto">
          <FlagIcon /> Mapa político
        </Button>
        {canEdit && (
          <Button onClick={() => setDialog({ mode: "note", at: center() })}>
            <StickyNoteIcon /> Colar pista
          </Button>
        )}
      </div>

      <div role="group" aria-label="Ligações" className="flex flex-wrap items-center gap-1.5">
        <span className="type-label mr-1 text-grey-300">Ligações</span>
        {EDGE_GROUP_KEYS.filter((g) => edgeCounts[g]).map((g) => {
          const on = !hiddenEdges.has(g);
          return (
            <button
              key={g}
              type="button"
              aria-pressed={on}
              onClick={() => toggleEdges(g)}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                on ? "border-white/15 bg-grey-700 text-grey-100 hover:bg-grey-600" : "border-dashed border-white/15 text-grey-400 hover:text-grey-200",
              )}
            >
              {EDGE_GROUPS[g].label}
              <span className="tabular-nums text-grey-400">{edgeCounts[g]}</span>
            </button>
          );
        })}
      </div>

      <div
        ref={boardRef}
        data-testid="board"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="board-surface relative h-[calc(100svh-23rem)] min-h-[26rem] touch-none overflow-hidden rounded-card border-[10px] border-cork-frame select-none"
        style={{ ["--bx" as string]: `${view.x}px`, ["--by" as string]: `${view.y}px`, ["--bk" as string]: view.k }}
      >
        <div
          className={cn("absolute top-0 left-0 origin-top-left", animate && "transition-transform duration-300 ease-out")}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
        >
          <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
            {visibleEdges.map((e) => {
              const a = layout[e.from];
              const b = layout[e.to];
              if (!a || !b) return null;
              const s = stringStyle(e);
              const on = !lit || (lit.has(e.from) && lit.has(e.to) && (e.from === selectedId || e.to === selectedId));
              const d = stringPath(pinOf(a, kinds.get(e.from)!), pinOf(b, kinds.get(e.to)!));
              const w = on && lit ? s.width + 1 : s.width;
              // sombra do fio no cortiça + o fio
              return (
                <g key={e.id} opacity={on ? 1 : 0.15}>
                  <path d={d} fill="none" stroke="black" strokeOpacity={0.4} strokeWidth={w + 1} strokeDasharray={s.dash} strokeLinecap="round" transform="translate(2 4)" />
                  <path d={d} fill="none" stroke={s.stroke} strokeWidth={w} strokeDasharray={s.dash} strokeLinecap="round" />
                </g>
              );
            })}
          </svg>

          {visibleNodes.map((n) => (
            <BoardCard
              key={n.id}
              node={n}
              at={layout[n.id]}
              selected={n.id === selectedId}
              dimmed={!!lit && !lit.has(n.id)}
              draggable={canEdit}
              stats={factionStats.get(n.id)}
              onSelect={onCardClick}
            />
          ))}

          {labelEdges.map((e) => {
            const a = layout[e.from];
            const b = layout[e.to];
            if (!a || !b) return null;
            const pa = pinOf(a, kinds.get(e.from)!);
            const pb = pinOf(b, kinds.get(e.to)!);
            const x = (pa.x + pb.x) / 2;
            const y = (pa.y + pb.y) / 2 + Math.min(80, Math.hypot(pb.x - pa.x, pb.y - pa.y) * 0.08) / 2;
            return (
              <span
                key={`lbl:${e.id}`}
                data-edge-label={e.kind}
                className={cn(
                  "pointer-events-none absolute max-w-48 -translate-x-1/2 -translate-y-1/2 truncate rounded-[2px] border-l-4 bg-paper px-2 py-0.5 font-mono text-xs font-bold text-ink uppercase shadow-[0_2px_4px_rgb(0_0_0/0.5)]",
                  e.kind === "entre" && "px-2.5 py-1 text-sm",
                  lit && !(e.from === selectedId || e.to === selectedId) && "opacity-20",
                )}
                style={{ left: x, top: y, borderLeftColor: stringStyle(e).stroke }}
              >
                {e.label}
              </span>
            );
          })}
        </div>

        {visibleNodes.length <= 1 && (
          <p className="absolute inset-x-4 top-1/2 -translate-y-1/2 text-center text-grey-300">
            Nada para mostrar com esses filtros. Ligue os tipos lá em cima ou aumente o período.
          </p>
        )}

        <div data-board-ui className="absolute bottom-3 left-3 flex flex-col gap-1.5">
          <Button variant="secondary" size="icon" aria-label="Aproximar" onClick={() => zoomBy(1.25)}>
            <ZoomInIcon />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Afastar" onClick={() => zoomBy(0.8)}>
            <ZoomOutIcon />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Enquadrar tudo" onClick={() => fit()}>
            <FitScreenIcon />
          </Button>
        </div>

        <Legend />

        {selected && (
          <NodePanel
            node={selected}
            neighbors={neighbors}
            canEdit={canEdit}
            onClose={close}
            onFocus={focus}
            onEditNote={() => setDialog({ mode: "edit-note", node: selected })}
            onLink={() => setDialog({ mode: "link", from: selected })}
            deleteNote={deleteNote}
            deleteLink={deleteLink}
          />
        )}
      </div>

      <p className="type-small text-grey-300">
        Arraste o fundo para andar pelo quadro e use a roda do mouse (ou dois dedos) para aproximar.
        {canEdit ? " Arraste um cartão para arrumar: a posição fica salva para todos." : ""}
      </p>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-lg">
          {dialog?.mode === "link" ? (
            <>
              <DialogHeader>
                <DialogTitle>Puxar barbante</DialogTitle>
              </DialogHeader>
              <ActionForm action={(fd) => createLink(dialog.from.id, fd)} onSuccess={() => setDialog(null)} className="flex flex-col gap-4">
                <p className="type-small text-grey-300">
                  De <strong className="text-grey-100">{dialog.from.title}</strong> até:
                </p>
                <Field label="Ligar a" htmlFor="board-link-to">
                  <NativeSelect id="board-link-to" name="toId" required defaultValue="">
                    <option value="">Escolha o cartão…</option>
                    {graph.nodes
                      .filter((n) => n.id !== dialog.from.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {`${n.title} · ${BOARD_KIND[n.kind].label}`}
                        </option>
                      ))}
                  </NativeSelect>
                </Field>
                <Field label="Legenda (opcional)" htmlFor="board-link-label">
                  <Input id="board-link-label" name="label" maxLength={80} placeholder="Ex.: vende arma para, visto junto, dívida…" autoComplete="off" />
                </Field>
                <DialogFooter>
                  <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                    Cancelar
                  </Button>
                  <SubmitButton>
                    <LinkIcon /> Ligar
                  </SubmitButton>
                </DialogFooter>
              </ActionForm>
            </>
          ) : dialog ? (
            <>
              <DialogHeader>
                <DialogTitle>{dialog.mode === "note" ? "Colar pista" : "Editar pista"}</DialogTitle>
              </DialogHeader>
              <ActionForm
                action={(fd) => (dialog.mode === "note" ? createNote(dialog.at, fd) : updateNote(dialog.node.id.slice("pista:".length), fd))}
                onSuccess={() => setDialog(null)}
                className="flex flex-col gap-4"
              >
                <Field label="Pista" htmlFor="board-note-text">
                  <Textarea
                    id="board-note-text"
                    name="text"
                    required
                    maxLength={1000}
                    rows={5}
                    defaultValue={dialog.mode === "edit-note" ? dialog.node.text : ""}
                    placeholder="Ex.: carro preto sem placa visto saindo do porto às 3h…"
                  />
                </Field>
                <p className="type-caption text-grey-300">Se a pista citar o nome de uma facção ou pessoa do dossiê, o barbante aparece sozinho.</p>
                <DialogFooter>
                  <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                    Cancelar
                  </Button>
                  <SubmitButton>{dialog.mode === "note" ? "Colar no quadro" : "Salvar pista"}</SubmitButton>
                </DialogFooter>
              </ActionForm>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Cartão preso no quadro: cada tipo é um papel diferente (pasta, polaroide, recorte, post-it…). */
const BoardCard = memo(function BoardCard({
  node,
  at,
  selected,
  dimmed,
  draggable,
  stats,
  onSelect,
}: {
  node: BoardNode;
  at: Point | undefined;
  selected: boolean;
  dimmed: boolean;
  draggable: boolean;
  stats?: { membros: number; eventos: number };
  onSelect: (id: string) => void;
}) {
  if (!at) return null;
  const h = cardHeight(node.kind);
  const style = KIND_STYLE[node.kind];
  const Icon = style.icon;
  const tilt = selected ? 0 : tiltOf(node.id, node.kind);
  return (
    <button
      type="button"
      data-node={node.id}
      aria-label={`${BOARD_KIND[node.kind].label}: ${node.title}`}
      aria-pressed={selected}
      onClick={() => onSelect(node.id)}
      className={cn(
        "absolute flex flex-col overflow-visible p-3 pt-4 text-left shadow-[0_8px_16px_rgb(0_0_0/0.55)] transition-[opacity,box-shadow,transform] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary",
        PAPER[node.kind],
        selected && "z-10 shadow-[0_14px_28px_rgb(0_0_0/0.6)] outline-3 outline-offset-4 outline-primary",
        dimmed && "opacity-25",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
      )}
      style={{ left: at.x - CARD_W / 2, top: at.y - h / 2, width: CARD_W, height: h, transform: `rotate(${tilt}deg)`, ...PAPER_PATTERN[node.kind] }}
    >
      {/* aba da pasta */}
      {node.kind === "faccao" && <span aria-hidden className="absolute -top-3 left-0 h-3 w-24 rounded-t-md bg-manila" />}
      {/* fita adesiva do post-it */}
      {node.kind === "pista" && (
        <span aria-hidden className="absolute -top-2.5 left-1/2 h-5 w-20 -translate-x-1/2 -rotate-2 bg-paper-white/45 shadow-[0_1px_2px_rgb(0_0_0/0.2)]" />
      )}
      {/* alfinete */}
      {node.kind !== "pista" && (
        <span
          aria-hidden
          className={cn("absolute top-0 left-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[1px_3px_3px_rgb(0_0_0/0.55)]", style.pin)}
          style={{
            backgroundImage: "radial-gradient(circle at 35% 30%, rgb(255 255 255 / 0.75), transparent 45%)",
            ...(node.faction ? { backgroundColor: node.faction.color } : {}),
          }}
        />
      )}

      {node.kind === "leviata" ? (
        <span className="flex items-center gap-3">
          <BrandMark className="size-12" alt="" />
          <span className="flex flex-col">
            <span className="font-mono text-[11px] text-grey-300 uppercase">Caso central</span>
            <span className="type-accent text-2xl text-grey-100">Leviatã</span>
          </span>
        </span>
      ) : node.kind === "faccao" && node.faction ? (
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex min-w-0 items-center gap-2.5 pr-16">
            <FactionAvatar
              name={node.title}
              tag={node.faction.tag}
              color={node.faction.color}
              color2={node.faction.color2}
              logoId={node.faction.logoId}
              className="size-10"
            />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-base font-bold">{node.title}</span>
              {node.faction.tag && <span className="truncate font-mono text-[11px] text-ink-soft">[{node.faction.tag}]</span>}
            </span>
          </span>
          {(node.faction.leader || node.faction.viceLeader) && (
            <span className="truncate text-xs">
              {node.faction.leader && (
                <>
                  <b className="font-mono">01</b> {node.faction.leader}
                </>
              )}
              {node.faction.leader && node.faction.viceLeader && " · "}
              {node.faction.viceLeader && (
                <>
                  <b className="font-mono">02</b> {node.faction.viceLeader}
                </>
              )}
            </span>
          )}
          {node.faction.sells && <span className="line-clamp-1 text-xs text-ink-soft">Vende: {node.faction.sells}</span>}
          {stats && (
            <span className="font-mono text-[11px] text-ink-soft tabular-nums">
              {stats.membros} {stats.membros === 1 ? "membro" : "membros"} · {stats.eventos} {stats.eventos === 1 ? "evento" : "eventos"}
            </span>
          )}
          {node.badges?.[0] && (
            <Stamp
              label={node.badges[0].label}
              color={node.faction.tone ? TONE_INK[node.faction.tone] : inkOf(node.badges[0].className)}
              className="absolute top-3 right-2.5 max-w-20 rotate-6 truncate"
            />
          )}
        </span>
      ) : node.kind === "pessoa" ? (
        <span className="flex min-w-0 items-start gap-3">
          {/* foto da polaroide */}
          {node.imageId ? (
            <UploadImage id={node.imageId} alt="" className="size-[76px] shrink-0 rounded-none bg-grey-800" />
          ) : (
            <span aria-hidden className="flex size-[76px] shrink-0 flex-col items-center justify-end overflow-hidden bg-grey-800 text-grey-500">
              <UserIcon className="size-16 translate-y-2" />
            </span>
          )}
          <span className="flex min-w-0 flex-col gap-1">
            <span className="line-clamp-2 font-bold break-words">{node.title}</span>
            {node.subtitle && <span className="truncate font-mono text-[11px] text-ink-soft">{node.subtitle}</span>}
            {node.badges?.[0] && <Stamp label={node.badges[0].label} color={inkOf(node.badges[0].className)} className="self-start" />}
          </span>
        </span>
      ) : (
        <span className="flex min-w-0 flex-col gap-1.5">
          <span
            className={cn(
              "flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wide text-ink-soft uppercase",
              (node.kind === "diario" || node.kind === "historico") && "border-b-2 border-ink pb-1 text-ink",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {node.kind === "diario" ? "Relatório" : node.kind === "historico" ? "Ocorrência" : BOARD_KIND[node.kind].label}
            {node.date && <span className="ml-auto font-normal tabular-nums">{fmtDate(new Date(node.date))}</span>}
          </span>
          <span className={cn("line-clamp-3 text-sm font-semibold break-words", node.kind === "pista" && "font-medium")}>
            {node.kind === "pista" ? node.text : node.title}
          </span>
        </span>
      )}
    </button>
  );
});

function Legend() {
  const sections: { title: string; items: { label: string; stroke: string; dash?: string; width: number }[] }[] = [
    {
      title: "Entre facções",
      items: (Object.keys(FACTION_TIE) as (keyof typeof FACTION_TIE)[]).map((k) => ({ label: FACTION_TIE[k].label, stroke: FACTION_TIE[k].stroke, dash: FACTION_TIE[k].dash, width: 4 })),
    },
    {
      title: "Com a Leviatã",
      items: [
        { label: "Aliada", stroke: "var(--success-light)", width: 3 },
        { label: "Neutra", stroke: "var(--grey-400)", width: 3 },
        { label: "Tensa", stroke: "var(--warning-light)", width: 3 },
        { label: "Inimiga / guerra", stroke: "var(--danger-base)", width: 3 },
      ],
    },
    {
      title: "Outras",
      items: [
        { label: "Membro / evento", stroke: "var(--twine)", width: 2 },
        { label: "Mencionado", stroke: "var(--twine)", dash: "4 4", width: 2 },
        { label: "Barbante / vínculo", stroke: "var(--yarn)", width: 3 },
      ],
    },
  ];
  return (
    <details data-board-ui className="group absolute top-3 left-3 hidden rounded-md bg-grey-900/90 ring-1 ring-white/10 sm:block">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold text-grey-200 focus-visible:outline-2 focus-visible:outline-primary">
        Legenda
        <span aria-hidden className="text-grey-400 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">
        {sections.map((sec) => (
          <div key={sec.title} className="flex flex-col gap-1">
            <span className="type-label text-grey-400">{sec.title}</span>
            {sec.items.map((i) => (
              <span key={i.label} className="flex items-center gap-2 text-xs text-grey-300">
                <svg width="28" height="8" aria-hidden>
                  <line x1="0" y1="4" x2="28" y2="4" stroke={i.stroke} strokeWidth={i.width} strokeDasharray={i.dash} />
                </svg>
                {i.label}
              </span>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}

/** Painel do cartão aberto: detalhes, link para a página de origem e as ligações. */
function NodePanel({
  node,
  neighbors,
  canEdit,
  onClose,
  onFocus,
  onEditNote,
  onLink,
  deleteNote,
  deleteLink,
}: {
  node: BoardNode;
  neighbors: { edge: BoardEdge; node: BoardNode }[];
  canEdit: boolean;
  onClose: () => void;
  onFocus: (id: string) => void;
  onEditNote: () => void;
  onLink: () => void;
  deleteNote: (id: string) => Promise<ActionResult>;
  deleteLink: (id: string) => Promise<ActionResult>;
}) {
  const ORIGIN: Partial<Record<BoardKind, string>> = {
    faccao: "Abrir a facção",
    pessoa: "Abrir no dossiê",
    diario: "Abrir no diário",
    lore: "Ler na lore",
    historico: "Abrir a facção",
    lugar: "Ver no mapa",
  };
  return (
    <aside
      data-board-ui
      data-testid="board-panel"
      aria-label={`Detalhes: ${node.title}`}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute inset-x-3 bottom-3 flex max-h-[62%] flex-col overflow-hidden rounded-card border border-white/10 bg-card shadow-2xl md:inset-x-auto md:top-3 md:right-3 md:max-h-none md:w-[340px]"
    >
      <div className="flex items-start gap-2 border-b border-white/10 p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="type-label text-grey-300">{BOARD_KIND[node.kind].label}</span>
          <h2 className="type-h3 text-balance break-words text-grey-100">{node.kind === "pista" ? "Pista" : node.title}</h2>
          {node.subtitle && <p className="text-sm text-grey-300">{node.subtitle}</p>}
        </div>
        <Button variant="ghost" size="icon" aria-label="Fechar" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="flex flex-col gap-4 overflow-y-auto overscroll-contain p-4">
        {!!node.badges?.length && (
          <div className="flex flex-wrap gap-1.5">
            {node.badges.map((b) => (
              <StatusBadge key={b.label} {...b} />
            ))}
          </div>
        )}
        {node.date && <p className="text-sm text-grey-300 tabular-nums">{fmtDate(new Date(node.date))}</p>}
        {node.imageId && <UploadImage id={node.imageId} alt={node.title} className="aspect-video w-full rounded-md" />}
        {node.text && <p className="text-pretty whitespace-pre-line break-words text-grey-200">{node.text}</p>}
        <div className="flex flex-wrap gap-2">
          {node.href && ORIGIN[node.kind] && (
            <LinkButton href={node.href} variant="secondary">
              <ExternalLinkIcon /> {ORIGIN[node.kind]}
            </LinkButton>
          )}
          {canEdit && (
            <Button variant="secondary" onClick={onLink}>
              <LinkIcon /> Puxar barbante
            </Button>
          )}
          {canEdit && node.kind === "pista" && (
            <>
              <Button variant="secondary" onClick={onEditNote}>
                <PencilIcon /> Editar
              </Button>
              <ConfirmButton
                title="Tirar a pista do quadro?"
                description="Os barbantes ligados nela também saem."
                confirmLabel="Tirar"
                destructive
                action={() => deleteNote(node.id.slice("pista:".length))}
                trigger={
                  <Button variant="secondary" aria-label="Tirar pista">
                    <Trash2Icon />
                  </Button>
                }
              />
            </>
          )}
        </div>

        <section aria-label="Ligações" className="flex flex-col gap-3">
          <h3 className="type-label text-grey-300">
            Ligações <span className="tabular-nums">({neighbors.length})</span>
          </h3>
          {neighbors.length === 0 ? (
            <p className="text-sm text-grey-300">Nenhum barbante ainda.{canEdit ? " Use “Puxar barbante” para ligar este cartão a outro." : ""}</p>
          ) : (
            EDGE_GROUP_KEYS.map((g) => {
              const items = neighbors.filter((n) => edgeGroupOf(n.edge.kind) === g);
              if (!items.length) return null;
              return (
                <div key={g} className="flex flex-col gap-1.5">
                  <h4 className="text-xs font-semibold text-grey-400">
                    {EDGE_GROUPS[g].label} <span className="tabular-nums">({items.length})</span>
                  </h4>
                  <ul aria-label={EDGE_GROUPS[g].label} className="flex flex-col divide-y divide-white/10 rounded-md border border-white/10">
                    {items.map(({ edge, node: other }) => (
                      <li key={edge.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onFocus(other.id)}
                          className="flex min-h-12 min-w-0 flex-1 flex-col justify-center px-3 py-2 text-left hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <span className="truncate text-sm font-semibold text-grey-100">{other.title}</span>
                          <span className="truncate text-xs text-grey-300">
                            {edge.kind === "entre" || edge.kind === "relacao" ? (
                              <span className="font-semibold" style={{ color: edge.kind === "entre" && edge.tie ? FACTION_TIE[edge.tie].stroke : undefined }}>
                                {edge.label}
                              </span>
                            ) : (
                              <>
                                {BOARD_KIND[other.kind].label} · {edge.label ?? BOARD_EDGE[edge.kind]}
                              </>
                            )}
                          </span>
                          {edge.note && <span className="text-xs break-words text-grey-400">{edge.note}</span>}
                        </button>
                        {canEdit && edge.manualId && (
                          <ConfirmButton
                            title="Cortar este barbante?"
                            description={`Desfaz a ligação com “${other.title}”.`}
                            confirmLabel="Cortar"
                            destructive
                            action={() => deleteLink(edge.manualId!)}
                            trigger={
                              <Button variant="ghost" size="icon" aria-label={`Cortar barbante com ${other.title}`} className="mr-1">
                                <UnlinkIcon />
                              </Button>
                            }
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })
          )}
        </section>
      </div>
    </aside>
  );
}

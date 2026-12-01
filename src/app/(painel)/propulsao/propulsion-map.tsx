"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Map as LeafletMap, Marker } from "leaflet";
import { CrosshairIcon, EyeIcon, MapPinIcon, PencilIcon, RadioIcon, Trash2Icon, XIcon } from "@/components/icons";
import { SearchSuggest } from "@/components/forms/search-suggest";
import { matchScore } from "@/lib/search";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { ConfirmButton } from "@/components/forms/confirm-button";
import { UploadImage } from "@/components/upload-image";
import { REGION_COLOR, TACTICAL_KIND } from "@/lib/labels";
import { uploadUrl } from "@/lib/images";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import type { PropulsionKind } from "@/generated/prisma/client";
import { PropulsionPinFields, type PropulsionPinData } from "./pin-fields";

type TacticalKind = keyof typeof TACTICAL_KIND;

type Props = {
  /** MODULACAO = regiões com o nome da call; TATICO = fugas, becos e pistas */
  variant: "MODULACAO" | "TATICO";
  map: { imageId: string; width: number; height: number };
  pins: PropulsionPinData[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  createPin: (fd: FormData) => Promise<ActionResult>;
  updatePin: (id: string, fd: FormData) => Promise<ActionResult>;
  deletePin: (id: string) => Promise<ActionResult>;
};

type DialogState = { mode: "create"; x: number; y: number } | { mode: "edit"; pin: PropulsionPinData } | null;

const colorOf = (kind: PropulsionKind) => (kind === "REGIAO" ? REGION_COLOR : TACTICAL_KIND[kind].color);
const kindLabel = (kind: PropulsionKind) => (kind === "REGIAO" ? "Região" : TACTICAL_KIND[kind].label);

/** Mapa da cidade com as marcações de um dos mapas do setor de Propulsão. */
export function PropulsionMap({ variant, map, pins, canCreate, canEdit, canDelete, createPin, updatePin, deletePin }: Props) {
  const isRadio = variant === "MODULACAO";
  const noun = isRadio ? "região" : "marcação";
  const params = useSearchParams();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const addingRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("pin"));
  const [hidden, setHidden] = useState<Set<TacticalKind>>(new Set());
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  // treino (só modulação): esconde os nomes das calls no mapa; no card, a call aparece só ao revelar
  const [training, setTraining] = useState(isRadio && params.get("treino") === "1");
  const [revealed, setRevealed] = useState(false);

  const visible = useMemo(
    () =>
      pins.filter(
        (p) =>
          (p.kind === "REGIAO" || !hidden.has(p.kind)) &&
          (!query.trim() || matchScore(query, `${p.title} ${training ? "" : (p.callName ?? "")} ${kindLabel(p.kind)} ${p.notes ?? ""}`) > 0),
      ),
    [pins, hidden, query, training],
  );
  const selected = pins.find((p) => p.id === selectedId) ?? null;
  const counts = useMemo(() => {
    const c = new Map<PropulsionKind, number>();
    for (const p of pins) c.set(p.kind, (c.get(p.kind) ?? 0) + 1);
    return c;
  }, [pins]);

  const toLatLng = (x: number, y: number) => [map.height - y, x] as [number, number];

  const select = (id: string | null) => {
    setSelectedId(id);
    setRevealed(false);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("pin", id);
    else url.searchParams.delete("pin");
    window.history.replaceState(null, "", url);
  };
  const toggleTraining = () => {
    const on = !training;
    setTraining(on);
    setRevealed(false);
    setQuery("");
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("treino", "1");
    else url.searchParams.delete("treino");
    window.history.replaceState(null, "", url);
  };

  // cria o mapa uma vez (mesma imagem e escala do Mapa da cidade)
  useEffect(() => {
    let disposed = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (disposed || !containerRef.current || mapRef.current) return;
      const bounds = L.latLngBounds([0, 0], [map.height, map.width]);
      const m = L.map(containerRef.current, {
        crs: L.CRS.Simple,
        minZoom: -6,
        maxZoom: 4,
        zoomSnap: 0.25,
        maxBounds: bounds,
        maxBoundsViscosity: 1,
        attributionControl: false,
      });
      L.imageOverlay(uploadUrl(map.imageId), bounds).addTo(m);
      const fitMinZoom = () => {
        const fit = m.getBoundsZoom(bounds);
        m.setMinZoom(fit);
        m.setMaxZoom(fit + 3);
        if (m.getZoom() < fit) m.setZoom(fit);
      };
      m.fitBounds(bounds);
      fitMinZoom();
      m.on("resize", fitMinZoom);
      m.on("click", (e) => {
        if (!addingRef.current) return;
        const x = e.latlng.lng;
        const y = map.height - e.latlng.lat;
        if (x < 0 || y < 0 || x > map.width || y > map.height) return;
        setAdding(false);
        setDialog({ mode: "create", x, y });
      });
      mapRef.current = m;
      setReady(true);
      setTimeout(() => m.invalidateSize(), 0);
    })();
    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markersRef.current = [];
    };
  }, [map.imageId, map.width, map.height]);

  // marcadores (refaz quando a lista, o filtro, a seleção ou o modo treino mudam)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      const m = mapRef.current;
      if (cancelled || !m) return;
      for (const mk of markersRef.current) mk.remove();
      markersRef.current = [];
      for (const p of visible) {
        const icon = L.divIcon({
          className: cn("leviata-pin", p.id === selectedId && "is-selected"),
          html: `<span style="--c:${colorOf(p.kind)}"></span>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });
        const label = isRadio && !training ? (p.callName ?? p.title) : p.title;
        const mk = L.marker(toLatLng(p.x, p.y), { icon, title: isRadio && training ? "Região" : label, keyboard: true, riseOnHover: true })
          .addTo(m)
          .on("click", () => select(p.id));
        if (isRadio && !training) {
          // texto do usuário: vai como textContent, nunca como HTML
          const el = document.createElement("span");
          el.textContent = label;
          mk.bindTooltip(el, { permanent: true, direction: "top", offset: [0, -8], className: "leviata-call" });
        }
        markersRef.current.push(mk);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toLatLng/select dependem só de map.height
  }, [visible, selectedId, training, ready, map.height]);

  useEffect(() => {
    addingRef.current = adding;
    containerRef.current?.classList.toggle("is-adding", adding);
  }, [adding]);

  // centraliza no selecionado
  useEffect(() => {
    if (!selected || !mapRef.current) return;
    mapRef.current.flyTo(toLatLng(selected.x, selected.y), Math.max(mapRef.current.getZoom(), mapRef.current.getMinZoom() + 1), { duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, ready]);

  const toggleKind = (k: TacticalKind) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  /** No treino, sorteia uma região diferente da atual. */
  const randomRegion = () => {
    const pool = pins.filter((p) => p.id !== selectedId);
    if (pool.length) select(pool[Math.floor(Math.random() * pool.length)].id);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <aside className="flex min-h-0 flex-col gap-3 lg:h-[calc(100svh-15rem)]">
        {isRadio && pins.length > 0 && (
          <div className="flex gap-2">
            <Button variant={training ? "default" : "secondary"} aria-pressed={training} onClick={toggleTraining} className="flex-1">
              <RadioIcon /> {training ? "Sair do treino" : "Modo treino"}
            </Button>
            {training && (
              <Button variant="secondary" onClick={randomRegion}>
                Sortear
              </Button>
            )}
          </div>
        )}

        {selected ? (
          <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-card glass-card p-5" data-testid="pin-panel">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-grey-200">
                  <span className="size-2.5 rounded-full" style={{ background: colorOf(selected.kind) }} aria-hidden />
                  {kindLabel(selected.kind)}
                </span>
                <h2 className="text-lg font-bold break-words text-balance text-grey-100">{selected.title}</h2>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Fechar" onClick={() => select(null)}>
                <XIcon />
              </Button>
            </div>

            {selected.imageIds.length > 0 && (
              <div className={cn("grid gap-2", selected.imageIds.length > 1 && "grid-cols-2")}>
                {selected.imageIds.map((id, i) => (
                  <a key={id} href={uploadUrl(id)} target="_blank" rel="noreferrer" className="overflow-hidden rounded-md bg-input" aria-label={`Abrir foto ${i + 1}`}>
                    <UploadImage id={id} alt={`Foto ${i + 1} de ${selected.title}`} className="aspect-video w-full" />
                  </a>
                ))}
              </div>
            )}

            {isRadio && (
              <div className="flex flex-col gap-1 rounded-md bg-grey-800 p-4" data-testid="call-name">
                <span className="type-label text-muted-foreground">Call na rádio</span>
                {training && !revealed ? (
                  <Button variant="secondary" onClick={() => setRevealed(true)}>
                    <EyeIcon /> Revelar call
                  </Button>
                ) : (
                  <p className="text-xl font-bold break-words text-cyan-light">{selected.callName}</p>
                )}
              </div>
            )}

            {selected.notes && <p className="text-sm break-words whitespace-pre-wrap text-pretty text-grey-300">{selected.notes}</p>}

            {(canEdit || canDelete) && (
              <div className="mt-auto flex gap-2 pt-2">
                {canEdit && (
                  <Button variant="secondary" onClick={() => setDialog({ mode: "edit", pin: selected })}>
                    <PencilIcon /> Editar
                  </Button>
                )}
                {canDelete && (
                  <ConfirmButton
                    title={`Remover "${selected.title}" do mapa?`}
                    confirmLabel="Remover"
                    destructive
                    action={async () => {
                      const r = await deletePin(selected.id);
                      if (r.ok) select(null);
                      return r;
                    }}
                    trigger={
                      <Button variant="ghost" aria-label={`Remover ${selected.title}`}>
                        <Trash2Icon /> Remover
                      </Button>
                    }
                  />
                )}
              </div>
            )}
          </section>
        ) : (
          <>
            <SearchSuggest
              value={query}
              onValueChange={setQuery}
              aria-label={isRadio ? "Buscar região ou call" : "Buscar marcação"}
              placeholder={isRadio ? (training ? "Buscar região…" : "Buscar região ou call…") : "Buscar fuga, beco, pista…"}
              items={pins.map((p) => ({
                id: p.id,
                label: p.title,
                hint: isRadio ? (training ? undefined : (p.callName ?? undefined)) : kindLabel(p.kind),
                keywords: `${training ? "" : (p.callName ?? "")} ${p.notes ?? ""}`,
              }))}
              onPick={(item) => select(item.id)}
            />
            {!isRadio && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipos">
                {(Object.keys(TACTICAL_KIND) as TacticalKind[])
                  .filter((k) => counts.get(k))
                  .map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={!hidden.has(k)}
                      onClick={() => toggleKind(k)}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors",
                        hidden.has(k) ? "bg-grey-800 text-grey-500" : "bg-grey-700 text-grey-100 hover:bg-grey-600",
                      )}
                    >
                      <span className="size-2 rounded-full" style={{ background: TACTICAL_KIND[k].color, opacity: hidden.has(k) ? 0.3 : 1 }} aria-hidden />
                      {TACTICAL_KIND[k].label} <span className="font-normal opacity-70">{counts.get(k)}</span>
                    </button>
                  ))}
              </div>
            )}
            {training && <p className="text-sm text-pretty text-muted-foreground">Clique numa região (ou em Sortear), veja a foto e diga a call. Depois confira em “Revelar call”.</p>}
            <ul className="min-h-0 flex-1 overflow-y-auto rounded-card glass-card [&>*+*]:border-t [&>*+*]:border-white/10" aria-label={isRadio ? "Regiões" : "Marcações"}>
              {visible.length === 0 && (
                <li className="px-5 py-4 text-sm text-muted-foreground">
                  {pins.length ? `Nenhuma ${noun} com esse filtro.` : isRadio ? "Nenhuma região marcada ainda." : "Nada marcado ainda."}
                </li>
              )}
              {visible.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => select(p.id)} className="flex min-h-12 w-full items-center gap-3 px-5 py-3 text-left hover:bg-white/5">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorOf(p.kind) }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-base text-grey-100">{p.title}</span>
                    <span className="max-w-[40%] truncate text-xs text-muted-foreground">{isRadio ? (training ? "" : p.callName) : kindLabel(p.kind)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {canCreate && (
          <Button variant={adding ? "secondary" : "default"} onClick={() => setAdding((a) => !a)} aria-pressed={adding}>
            {adding ? <XIcon /> : <CrosshairIcon />}
            {adding ? "Cancelar marcação" : isRadio ? "Marcar região" : "Marcar ponto"}
          </Button>
        )}
      </aside>

      {/* isolate: as camadas do Leaflet ficam presas aqui e não passam por cima dos diálogos */}
      <div className="relative isolate overflow-hidden rounded-card bg-grey-950">
        {adding && (
          <p className="absolute top-4 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground shadow-lg">
            <MapPinIcon className="size-4" /> Clique no mapa onde fica
          </p>
        )}
        <div
          ref={containerRef}
          className="h-[60svh] w-full lg:h-[calc(100svh-15rem)]"
          data-testid="map"
          role="application"
          aria-label={isRadio ? "Mapa de modulação" : "Mapa tático"}
        />
      </div>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "edit" ? `Editar ${noun}` : isRadio ? "Marcar região" : "Marcar ponto"}</DialogTitle>
          </DialogHeader>
          {dialog && (
            <ActionForm
              action={dialog.mode === "edit" ? updatePin.bind(null, dialog.pin.id) : createPin}
              onSuccess={() => setDialog(null)}
              className="flex flex-col gap-4"
            >
              <PropulsionPinFields
                variant={variant}
                pin={dialog.mode === "edit" ? dialog.pin : undefined}
                x={dialog.mode === "edit" ? dialog.pin.x : dialog.x}
                y={dialog.mode === "edit" ? dialog.pin.y : dialog.y}
              />
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                  Cancelar
                </Button>
                <SubmitButton>{dialog.mode === "edit" ? "Salvar" : "Marcar"}</SubmitButton>
              </DialogFooter>
            </ActionForm>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

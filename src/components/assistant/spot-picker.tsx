"use client";

/* eslint-disable @next/next/no-img-element -- imagem privada do mapa, servida pelo painel */
import { useState } from "react";
import { MapPinIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { uploadUrl } from "@/lib/images";

type Spot = { x: number; y: number };

/** Mapa pequeno no cartão do assistente: clique (ou setas do teclado) para escolher o ponto. */
export function SpotPicker({ map, value, onChange }: { map: { imageId: string; width: number; height: number }; value: Spot | null; onChange: (s: Spot) => void }) {
  const [zoom, setZoom] = useState(2);
  const clamp = (x: number, y: number) => onChange({ x: Math.min(Math.max(Math.round(x), 0), map.width), y: Math.min(Math.max(Math.round(y), 0), map.height) });

  return (
    <div className="flex flex-col gap-2">
      <div className="h-64 overflow-auto rounded-md bg-input">
        <div
          role="application"
          tabIndex={0}
          aria-label="Escolher o ponto no mapa: clique ou use as setas"
          data-testid="spot-picker"
          className="relative cursor-crosshair outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          style={{ width: `${zoom * 100}%`, aspectRatio: `${map.width} / ${map.height}` }}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            clamp(((e.clientX - box.left) / box.width) * map.width, ((e.clientY - box.top) / box.height) * map.height);
          }}
          onKeyDown={(e) => {
            const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
            if (!move) return;
            e.preventDefault();
            const from = value ?? { x: map.width / 2, y: map.height / 2 };
            clamp(from.x + (move[0] * map.width) / 100, from.y + (move[1] * map.height) / 100);
          }}
        >
          <img src={uploadUrl(map.imageId)} alt="" draggable={false} className="size-full select-none" />
          {value && (
            <MapPinIcon
              className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-full text-cyan-light drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
              style={{ left: `${(value.x / map.width) * 100}%`, top: `${(value.y / map.height) * 100}%` }}
            />
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{value ? "Ponto escolhido. Clique de novo para mudar." : "Clique no lugar certo do mapa."}</span>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="secondary" aria-label="Afastar o mapa" disabled={zoom <= 1} onClick={() => setZoom((z) => z / 2)}>
            −
          </Button>
          <Button type="button" size="sm" variant="secondary" aria-label="Aproximar o mapa" disabled={zoom >= 16} onClick={() => setZoom((z) => z * 2)}>
            +
          </Button>
        </div>
      </div>
    </div>
  );
}

import { Suspense } from "react";
import { ImageIcon, MapIcon } from "@/components/icons";
import { db } from "@/lib/db";
import { requireViewer } from "@/lib/session";
import { getMapConfig } from "@/lib/map-config";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/grouped-list";
import { LinkButton } from "@/components/ui/link-button";
import { Skeleton } from "@/components/ui/skeleton";
import { PROPULSION_MAPS, type PropulsionMapKey } from "@/lib/schemas/propulsao";
import { PropulsionMap } from "./propulsion-map";
import { createPropulsionPin, deletePropulsionPin, updatePropulsionPin } from "./actions";

const COPY: Record<PropulsionMapKey, { title: string; description: string }> = {
  MODULACAO: {
    title: "Mapa de modulação",
    description: "Cada região com a foto do local e o nome da call que usamos na rádio. Use o modo treino para praticar com os P2.",
  },
  TATICO: {
    title: "Mapa tático",
    description: "Pontos de fuga, becos e pistas de corrida da cidade, com as observações do setor.",
  },
};

/** Página de um dos mapas do setor de Propulsão (mesma imagem do Mapa da cidade). */
export async function PropulsionMapPage({ variant }: { variant: PropulsionMapKey }) {
  const key = PROPULSION_MAPS[variant].perm;
  const viewer = await requireViewer(`${key}.ver`);
  const [config, pins] = await Promise.all([
    getMapConfig(),
    db.propulsionPin.findMany({
      where: { map: variant },
      select: { id: true, title: true, kind: true, callName: true, notes: true, x: true, y: true, imageIds: true },
      orderBy: { title: "asc" },
    }),
  ]);

  return (
    <>
      <PageHeader title={COPY[variant].title} description={COPY[variant].description} />
      {!config ? (
        <EmptyState
          icon={viewer.can("mapa.editar") ? ImageIcon : MapIcon}
          title="O mapa da cidade ainda não foi configurado"
          description="Os mapas da Propulsão usam a mesma imagem do Mapa da cidade. Envie a imagem lá primeiro."
          action={viewer.can("mapa.ver") && <LinkButton href="/mapa" variant="secondary">Ir para o Mapa</LinkButton>}
        />
      ) : (
        <Suspense fallback={<Skeleton className="h-[60svh] rounded-card" />}>
          <PropulsionMap
            variant={variant}
            map={config}
            pins={pins}
            canCreate={viewer.can(`${key}.criar`)}
            canEdit={viewer.can(`${key}.editar`)}
            canDelete={viewer.can(`${key}.apagar`)}
            createPin={createPropulsionPin.bind(null, variant)}
            updatePin={updatePropulsionPin.bind(null, variant)}
            deletePin={deletePropulsionPin.bind(null, variant)}
          />
        </Suspense>
      )}
    </>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { RotateCcwIcon } from "@/components/icons";
import { requireViewer } from "@/lib/session";
import { BOARD_PERIODS, DEFAULT_PERIOD, loadBoard } from "@/lib/board-data";
import { PageHeader } from "@/components/layout/page-header";
import { ConfirmButton } from "@/components/forms/confirm-button";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { Skeleton } from "@/components/ui/skeleton";
import { InvestigationBoard } from "./investigation-board";
import {
  createBoardLink,
  createBoardNote,
  deleteBoardLink,
  deleteBoardNote,
  moveBoardCards,
  resetBoardLayout,
  updateBoardNote,
} from "./actions";

export const metadata: Metadata = { title: "Quadro investigativo" };

export default async function QuadroPage({
  searchParams,
}: PageProps<"/quadro">) {
  const viewer = await requireViewer("quadro.ver");
  const sp = await searchParams;
  const days =
    BOARD_PERIODS.find((p) => String(p.days) === sp.dias)?.days ??
    DEFAULT_PERIOD;
  const { graph, positions } = await loadBoard(viewer, days);
  const canEdit = viewer.can("quadro.editar");

  return (
    <>
      <PageHeader
        title="Quadro investigativo"
        description="Facções, pessoas do dossiê, diário, lore, histórico e pistas no mesmo quadro, ligados por barbantes. Clique num cartão para ver as ligações."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <nav
              aria-label="Período do diário e do histórico"
              className="flex gap-1 rounded-md bg-grey-800 p-1"
            >
              {BOARD_PERIODS.map((p) => (
                <LinkButton
                  key={p.days}
                  href={
                    p.days === DEFAULT_PERIOD
                      ? "/quadro"
                      : `/quadro?dias=${p.days}`
                  }
                  variant={p.days === days ? "default" : "ghost"}
                  aria-current={p.days === days ? "page" : undefined}
                >
                  {p.label}
                </LinkButton>
              ))}
            </nav>
            {canEdit && Object.keys(positions).length > 0 && (
              <ConfirmButton
                title="Reorganizar o quadro?"
                description="Os cartões arrumados à mão voltam para a organização automática. Pistas e barbantes continuam."
                confirmLabel="Reorganizar"
                action={resetBoardLayout}
                trigger={
                  <Button variant="secondary">
                    <RotateCcwIcon /> Reorganizar
                  </Button>
                }
              />
            )}
          </div>
        }
      />
      <Suspense
        fallback={
          <Skeleton className="h-[calc(100svh-23rem)] min-h-[26rem] rounded-card" />
        }
      >
        <InvestigationBoard
          key={days}
          graph={graph}
          positions={positions}
          canEdit={canEdit}
          moveCards={moveBoardCards}
          createNote={createBoardNote}
          updateNote={updateBoardNote}
          deleteNote={deleteBoardNote}
          createLink={createBoardLink}
          deleteLink={deleteBoardLink}
        />
      </Suspense>
    </>
  );
}

import Link from "next/link";
import { ChevronRightIcon, PlusIcon, UsersIcon } from "@/components/icons";
import { db } from "@/lib/db";
import { requireViewer } from "@/lib/session";
import { inFactionWhere } from "@/lib/members";
import { activeAbsenceWhere } from "@/lib/absences";
import { PILOT_ROLE, presenceOf } from "@/lib/labels";
import { fmtAgo } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, GroupedList } from "@/components/layout/grouped-list";
import { FormDialog } from "@/components/forms/form-dialog";
import { PresenceAvatar } from "@/components/presence-avatar";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { PilotFields } from "./pilot-fields";
import { createPilotProfile } from "./actions";

export const metadata = { title: "Desenvolvimento dos pilotos" };

/** Setor dono destas fichas (o nome vem da estrutura da Leviatã). */
const SECTOR = "Propulsão";

const FILTERS = [
  { key: "", label: "Todos" },
  { key: "P1", label: "P1" },
  { key: "P2", label: "P2" },
  { key: "sem", label: "Sem função" },
] as const;

export default async function PilotosPage({ searchParams }: PageProps<"/propulsao/pilotos">) {
  const viewer = await requireViewer("pilotos.ver");
  const canCreate = viewer.can("pilotos.criar");
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.funcao)?.key ?? "";

  const memberInclude = { user: true, absences: { where: activeAbsenceWhere(), take: 1 } } as const;
  const [profiles, sectorMembers, candidates] = await Promise.all([
    db.pilotProfile.findMany({
      where: { member: inFactionWhere },
      include: {
        member: { include: memberInclude },
        feedbacks: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        _count: { select: { feedbacks: true } },
      },
      orderBy: { member: { rpName: "asc" } },
    }),
    db.member.findMany({
      where: { ...inFactionWhere, sector: { name: { equals: SECTOR, mode: "insensitive" } }, pilotProfile: null },
      include: memberInclude,
      orderBy: { rpName: "asc" },
    }),
    canCreate ? db.member.findMany({ where: { ...inFactionWhere, pilotProfile: null }, select: { id: true, rpName: true }, orderBy: { rpName: "asc" } }) : Promise.resolve([]),
  ]);

  const shown = profiles.filter((p) => (filter === "" ? true : filter === "sem" ? !p.role : p.role === filter));

  return (
    <>
      <PageHeader
        title="Desenvolvimento dos pilotos"
        description="Ficha de cada piloto do setor: função (P1/P2), pontos fortes, dificuldades, foco dos treinos e os feedbacks."
        actions={
          canCreate && (
            <FormDialog
              title="Nova ficha de piloto"
              action={createPilotProfile}
              submitLabel="Criar ficha"
              trigger={
                <Button disabled={candidates.length === 0}>
                  <PlusIcon /> Nova ficha
                </Button>
              }
            >
              <PilotFields members={candidates} />
            </FormDialog>
          )
        }
      />

      <div className="flex flex-col gap-10">
        {profiles.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title="Nenhuma ficha de piloto ainda"
            description={canCreate ? "Crie a ficha de cada piloto para acompanhar a evolução e registrar os feedbacks." : "A gerência do setor ainda não criou as fichas."}
          />
        ) : (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="type-h2 text-grey-300">Pilotos · {profiles.length}</h2>
              <nav className="flex flex-wrap gap-1.5" aria-label="Filtrar por função">
                {FILTERS.map((f) => (
                  <Link
                    key={f.key}
                    href={f.key ? `?funcao=${f.key}` : "?"}
                    aria-current={filter === f.key ? "page" : undefined}
                    className={cn(
                      "inline-flex h-8 items-center rounded-full px-3 text-xs font-bold transition-colors",
                      filter === f.key ? "bg-primary text-primary-foreground" : "bg-grey-700 text-grey-100 hover:bg-grey-600",
                    )}
                  >
                    {f.label}
                  </Link>
                ))}
              </nav>
            </div>
            <ul className="glass-card overflow-hidden rounded-card [&>*+*]:border-t [&>*+*]:border-white/10" aria-label="Pilotos">
              {shown.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">Nenhum piloto com esse filtro.</li>}
              {shown.map((p) => (
                <li key={p.id}>
                  <Link href={`/propulsao/pilotos/${p.id}`} className="group flex min-h-16 items-center gap-4 px-5 py-3 hover:bg-white/5" data-testid="pilot-row">
                    <PresenceAvatar name={p.member.rpName} src={p.member.user?.avatarUrl} presence={presenceOf(p.member.status, p.member.absences.length > 0)} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-base font-bold text-grey-100">{p.member.rpName}</span>
                      <span className="truncate text-sm text-muted-foreground">{p.focus ? `Foco: ${p.focus}` : "Sem foco de treino definido"}</span>
                    </div>
                    <div className="hidden shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground sm:flex">
                      <span className="tabular-nums">{p._count.feedbacks} feedback{p._count.feedbacks === 1 ? "" : "s"}</span>
                      {p.feedbacks[0] && <span>último {fmtAgo(p.feedbacks[0].createdAt)}</span>}
                    </div>
                    {p.role ? <StatusBadge label={PILOT_ROLE[p.role].label} className={PILOT_ROLE[p.role].className} /> : <StatusBadge label="Sem função" className="bg-grey-700 text-grey-300 group-hover:bg-grey-600" />}
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {sectorMembers.length > 0 && (
          <GroupedList header={`Do setor, sem ficha · ${sectorMembers.length}`} footer={`Membros do setor ${SECTOR} que ainda não têm ficha de piloto.`}>
            {sectorMembers.map((m) => (
              <div key={m.id} className="flex min-h-14 items-center gap-4 px-5 py-3">
                <PresenceAvatar name={m.rpName} src={m.user?.avatarUrl} presence={presenceOf(m.status, m.absences.length > 0)} size="sm" />
                <span className="min-w-0 flex-1 truncate text-base text-grey-100">{m.rpName}</span>
                {canCreate && (
                  <FormDialog
                    title={`Ficha de ${m.rpName}`}
                    action={createPilotProfile}
                    submitLabel="Criar ficha"
                    trigger={
                      <Button size="sm" variant="secondary" aria-label={`Criar ficha de ${m.rpName}`}>
                        <PlusIcon /> Criar ficha
                      </Button>
                    }
                  >
                    <input type="hidden" name="memberId" value={m.id} />
                    <PilotFields />
                  </FormDialog>
                )}
              </div>
            ))}
          </GroupedList>
        )}
      </div>
    </>
  );
}

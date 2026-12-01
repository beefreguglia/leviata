import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardListIcon, PencilIcon, PlusIcon, Trash2Icon } from "@/components/icons";
import { db } from "@/lib/db";
import { requireViewer } from "@/lib/session";
import { activeAbsenceWhere } from "@/lib/absences";
import { PILOT_ROLE, presenceOf } from "@/lib/labels";
import { fmtAgo, fmtDateTime } from "@/lib/dates";
import { GroupedList } from "@/components/layout/grouped-list";
import { FormDialog } from "@/components/forms/form-dialog";
import { ConfirmButton } from "@/components/forms/confirm-button";
import { Field } from "@/components/forms/fields";
import { PresenceAvatar } from "@/components/presence-avatar";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FadeIn } from "@/components/motion";
import { PilotFields } from "../pilot-fields";
import { addPilotFeedback, deletePilotFeedback, deletePilotProfile, updatePilotProfile } from "../actions";

export const metadata = { title: "Ficha do piloto" };

export default async function PilotoPage({ params }: PageProps<"/propulsao/pilotos/[id]">) {
  const viewer = await requireViewer("pilotos.ver");
  const canCreate = viewer.can("pilotos.criar");
  const canEdit = viewer.can("pilotos.editar");
  const canDelete = viewer.can("pilotos.apagar");
  const { id } = await params;
  const profile = await db.pilotProfile.findUnique({
    where: { id },
    include: {
      member: { include: { user: true, sector: true, absences: { where: activeAbsenceWhere(), take: 1 } } },
      feedbacks: { orderBy: { createdAt: "desc" }, include: { author: { select: { rpName: true } } } },
    },
  });
  if (!profile) notFound();
  const { member } = profile;
  const role = profile.role ? PILOT_ROLE[profile.role] : null;

  const blocks = [
    { label: "Pontos fortes", value: profile.strengths, empty: "Ainda não registrados." },
    { label: "Dificuldades", value: profile.difficulties, empty: "Ainda não registradas." },
    { label: "Foco dos treinos", value: profile.focus, empty: "Sem foco definido." },
  ];

  return (
    <FadeIn className="mx-auto flex max-w-3xl flex-col gap-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <PresenceAvatar name={member.rpName} src={member.user?.avatarUrl} presence={presenceOf(member.status, member.absences.length > 0)} size="lg" ringClassName="ring-background" />
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="type-h1 break-words text-balance text-grey-100">{member.rpName}</h1>
            <div className="flex flex-wrap items-center gap-1.5">
              {role ? <StatusBadge label={`${role.label} · ${role.description}`} className={role.className} /> : <StatusBadge label="Sem função" className="bg-grey-700 text-grey-300" />}
              {member.sector && <span className="text-sm text-muted-foreground">Setor {member.sector.name}</span>}
            </div>
            <p className="text-sm text-muted-foreground">
              Ficha atualizada {fmtAgo(profile.updatedAt)}
              {viewer.can("membros.ver") && (
                <>
                  {" · "}
                  <Link href={`/membros/${member.id}`} className="text-cyan-light hover:underline">
                    ver ficha de membro
                  </Link>
                </>
              )}
            </p>
          </div>
        </div>
        {(canEdit || canDelete) && (
          <div className="flex gap-2">
            {canEdit && (
              <FormDialog
                title={`Editar ficha de ${member.rpName}`}
                action={updatePilotProfile.bind(null, id)}
                trigger={
                  <Button variant="secondary">
                    <PencilIcon /> Editar
                  </Button>
                }
              >
                <PilotFields profile={profile} />
              </FormDialog>
            )}
            {canDelete && (
              <ConfirmButton
                title={`Apagar a ficha de piloto de ${member.rpName}?`}
                description="Os feedbacks desta ficha também serão apagados. A ficha de membro continua."
                confirmLabel="Apagar"
                destructive
                action={deletePilotProfile.bind(null, id)}
                trigger={
                  <Button variant="ghost" size="icon" aria-label={`Apagar ficha de ${member.rpName}`}>
                    <Trash2Icon />
                  </Button>
                }
              />
            )}
          </div>
        )}
      </header>

      <GroupedList header="Ficha">
        {blocks.map((b) => (
          <div key={b.label} className="flex flex-col gap-1 px-5 py-4">
            <span className="type-label text-muted-foreground">{b.label}</span>
            {b.value ? (
              <p className="text-base break-words whitespace-pre-wrap text-pretty text-grey-100">{b.value}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{b.empty}</p>
            )}
          </div>
        ))}
      </GroupedList>

      <GroupedList
        header={`Feedbacks · ${profile.feedbacks.length}`}
        action={
          canCreate && (
            <FormDialog
              title={`Feedback para ${member.rpName}`}
              description="Como foi o treino ou a corrida, o que melhorou e o que ainda precisa treinar."
              action={addPilotFeedback.bind(null, id)}
              submitLabel="Registrar"
              trigger={
                <Button size="sm" variant="secondary">
                  <PlusIcon /> Feedback
                </Button>
              }
            >
              <Field label="Feedback" htmlFor="fb-text">
                <Textarea id="fb-text" name="text" rows={5} required placeholder="Ex.: Na corrida de sexta segurou bem a fuga pelo porto, mas errou a call do viaduto…" />
              </Field>
            </FormDialog>
          )
        }
      >
        {profile.feedbacks.length === 0 ? (
          <div className="flex items-center gap-3 px-5 py-6 text-sm text-muted-foreground">
            <ClipboardListIcon className="size-5" aria-hidden /> Nenhum feedback registrado ainda.
          </div>
        ) : (
          profile.feedbacks.map((f) => (
            <article key={f.id} className="flex flex-col gap-2 px-5 py-4" data-testid="pilot-feedback">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  <time dateTime={f.createdAt.toISOString()} title={fmtDateTime(f.createdAt)}>
                    {fmtAgo(f.createdAt)}
                  </time>
                  {f.author && ` · por ${f.author.rpName}`}
                </p>
                {canDelete && (
                  <ConfirmButton
                    title="Apagar este feedback?"
                    confirmLabel="Apagar"
                    destructive
                    action={deletePilotFeedback.bind(null, f.id)}
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label="Apagar feedback">
                        <Trash2Icon />
                      </Button>
                    }
                  />
                )}
              </div>
              <p className="text-base break-words whitespace-pre-wrap text-pretty text-grey-100">{f.text}</p>
            </article>
          ))
        )}
      </GroupedList>
    </FadeIn>
  );
}

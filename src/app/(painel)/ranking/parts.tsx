import Link from "next/link";
import { CheckIcon, TrophyIcon } from "@/components/icons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GroupedList } from "@/components/layout/grouped-list";
import { money } from "@/lib/finance";
import { monthLabel, weekLabel, type BotGoals, type BotHighlights, type BotRanking } from "@/lib/schemas/bot-lvt";
import { cn } from "@/lib/utils";

/** ID do Discord → ficha no painel. */
type Profiles = Map<string, string>;
type Person = { id: string; nome: string; avatar?: string | null; cargo?: string | null };

const int = (n: number) => n.toLocaleString("pt-BR");
const sales = (n: number) => `${int(n)} ${n === 1 ? "venda" : "vendas"}`;

function PersonAvatar({ person, className }: { person: Person; className?: string }) {
  return (
    <Avatar className={cn("size-10", className)}>
      {person.avatar && <AvatarImage src={person.avatar} alt="" />}
      <AvatarFallback className="text-xs">{person.nome.slice(0, 2).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

/** Linha que leva à ficha quando a pessoa já tem cadastro no painel. */
function PersonRow({ person, profiles, className, ...props }: { person: Person; profiles: Profiles; className: string; children: React.ReactNode; "data-testid"?: string }) {
  const profile = profiles.get(person.id);
  return profile ? <Link href={`/membros/${profile}`} className={cn(className, "hover:bg-white/5")} {...props} /> : <div className={className} {...props} />;
}

function Highlight({ label, period, person, detail, profiles }: { label: string; period: string; person: Person; detail: string; profiles: Profiles }) {
  return (
    <PersonRow person={person} profiles={profiles} data-testid="highlight" className="glass-card flex min-w-0 items-center gap-4 rounded-card p-5 sm:p-6">
      <PersonAvatar person={person} className="size-16" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-1.5 type-label text-cyan-light">
          <TrophyIcon className="size-4 shrink-0" aria-hidden /> {label}
        </span>
        <span className="truncate text-lg font-bold text-grey-100">{person.nome}</span>
        <span className="text-sm text-muted-foreground">
          {detail} · {period}
        </span>
      </span>
    </PersonRow>
  );
}

export function Highlights({ data, profiles }: { data: BotHighlights | null; profiles: Profiles }) {
  if (!data?.semana && !data?.mes) return null;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      {data.semana && <Highlight label="Destaque da semana" period={data.semana.periodo} person={data.semana.membro} detail={sales(data.semana.vendas)} profiles={profiles} />}
      {data.mes && <Highlight label="Destaque do mês" period={monthLabel(data.mes.periodo)} person={data.mes.membro} detail={`nota ${int(data.mes.nota)}`} profiles={profiles} />}
    </div>
  );
}

/** Ranking de vendas. Com `limit`, mostra os primeiros e, se ficou de fora, a linha de quem está vendo. */
export function SalesRanking({ data, profiles, myId, limit, action }: { data: BotRanking; profiles: Profiles; myId: string; limit?: number; action?: React.ReactNode }) {
  const rows = data.ranking.filter((r, i) => !limit || i < limit || r.id === myId);
  const period = weekLabel(data.semana);
  return (
    <GroupedList
      header="Vendas da semana"
      action={action}
      footer={[period && `Semana de ${period}`, sales(data.vendas), data.total != null && money(data.total)].filter(Boolean).join(" · ")}
    >
      {rows.length === 0 ? (
        <p className="px-5 py-5 text-base text-muted-foreground">Nenhuma venda nesta semana ainda.</p>
      ) : (
        rows.map((r) => (
          <PersonRow key={r.id} person={r} profiles={profiles} data-testid="ranking-row" className={cn("flex min-h-14 items-center gap-3 px-5 py-3", r.id === myId && "bg-cyan-low/50")}>
            <span className={cn("w-8 shrink-0 text-center type-h3 tabular-nums", r.posicao <= 3 ? "text-cyan-light" : "text-muted-foreground")}>{r.posicao}º</span>
            <PersonAvatar person={r} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-base text-grey-100">
                {r.nome}
                {r.id === myId && <span className="text-sm text-cyan-light"> · você</span>}
              </span>
              {r.cargo && <span className="truncate text-sm text-muted-foreground">{r.cargo}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end text-base tabular-nums text-grey-100">
              {sales(r.vendas)}
              {r.total != null && <span className="text-sm text-muted-foreground">{money(r.total)}</span>}
            </span>
          </PersonRow>
        ))
      )}
    </GroupedList>
  );
}

export function DiscordGoals({ data, profiles, myId }: { data: BotGoals; profiles: Profiles; myId: string }) {
  const rows = [...data.membros].sort((a, b) => Number(a.ausente) - Number(b.ausente) || b.percentual - a.percentual || a.nome.localeCompare(b.nome, "pt-BR"));
  const period = weekLabel(data.semana);
  return (
    <GroupedList header={`Metas do Discord · ${int(data.completaram)} ${data.completaram === 1 ? "completou" : "completaram"}`} footer={`${period ? `Semana de ${period}. ` : ""}Contadas pelo bot, separadas das metas de farm do painel.`}>
      {rows.length === 0 ? (
        <p className="px-5 py-5 text-base text-muted-foreground">Ninguém com meta nesta semana.</p>
      ) : (
        rows.map((m) => (
          <PersonRow key={m.id} person={m} profiles={profiles} data-testid="discord-goal" className={cn("flex min-h-14 items-center gap-3 px-5 py-3", m.id === myId && "bg-cyan-low/50")}>
            <PersonAvatar person={m} />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="flex items-center justify-between gap-3 text-base">
                <span className="truncate text-grey-100">{m.nome}</span>
                <span className={cn("flex shrink-0 items-center gap-1 text-sm tabular-nums", m.completa ? "text-success" : "text-muted-foreground")}>
                  {m.ausente ? "ausente" : `${int(m.percentual)}%`}
                  {m.completa && !m.ausente && <CheckIcon className="size-4" aria-label="completa" />}
                </span>
              </span>
              {!m.ausente && (
                <span className="block h-2 overflow-hidden rounded-full bg-grey-700" aria-hidden="true">
                  <span className={cn("block h-full rounded-full", m.completa ? "bg-success" : "bg-primary")} style={{ width: `${Math.min(Math.max(m.percentual, 0), 100)}%` }} />
                </span>
              )}
            </span>
          </PersonRow>
        ))
      )}
    </GroupedList>
  );
}

import Link from "next/link";
import { CarIcon, IdCardIcon, PhoneIcon, PlusIcon } from "@/components/icons";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireViewer } from "@/lib/session";
import { DOSSIER_STATUS, FACTION_RELATION, RISK } from "@/lib/labels";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/grouped-list";
import { FormDialog } from "@/components/forms/form-dialog";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { SearchSuggest } from "@/components/forms/search-suggest";
import { tokensWhere } from "@/lib/search";
import { UploadImage } from "@/components/upload-image";
import { cn } from "@/lib/utils";
import { FactionAvatar, factionBackground } from "@/app/(painel)/faccoes/faction-avatar";
import { DossierFields } from "./dossier-fields";
import { createDossier } from "./actions";

export const metadata = { title: "Dossiê" };

export default async function DossiePage({ searchParams }: PageProps<"/dossie">) {
  const viewer = await requireViewer("dossie.ver");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  // cada palavra precisa aparecer em algum campo (pedaço basta, em qualquer ordem)
  const where: Prisma.DossierWhereInput = tokensWhere<Prisma.DossierWhereInput>(q, (t) => {
    const contains = { contains: t, mode: "insensitive" as const };
    return [{ name: contains }, { nickname: contains }, { passport: contains }, { phone: contains }, { vehicles: { some: { plate: contains } } }];
  });
  const [dossiers, factions, suggestions] = await Promise.all([
    db.dossier.findMany({ where, include: { faction: true, vehicles: true }, orderBy: { name: "asc" }, take: 500 }),
    db.faction.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.dossier.findMany({ select: { id: true, name: true, nickname: true, passport: true, phone: true, vehicles: { select: { plate: true } } }, orderBy: { name: "asc" } }),
  ]);

  // agrupado por facção (em ordem alfabética), quem não tem facção por último
  type Row = (typeof dossiers)[number];
  const groups = new Map<string, { faction: Row["faction"]; items: Row[] }>();
  for (const d of dossiers) {
    const key = d.factionId ?? NO_FACTION;
    if (!groups.has(key)) groups.set(key, { faction: d.faction, items: [] });
    groups.get(key)!.items.push(d);
  }
  const ordered = [...groups.entries()].sort(([a, ga], [b, gb]) =>
    a === NO_FACTION ? 1 : b === NO_FACTION ? -1 : ga.faction!.name.localeCompare(gb.faction!.name, "pt-BR"),
  );
  const fac = typeof sp.fac === "string" && groups.has(sp.fac) ? sp.fac : null;
  const shown = fac ? ordered.filter(([key]) => key === fac) : ordered;
  const filterHref = (key: string | null) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (key) params.set("fac", key);
    const qs = params.toString();
    return qs ? `/dossie?${qs}` : "/dossie";
  };

  return (
    <>
      <PageHeader
        title="Dossiê"
        description="Pessoas da cidade, placas e vínculos. Acesso restrito à investigação."
        actions={
          viewer.can("dossie.criar") && (
          <FormDialog
            title="Nova ficha"
            size="lg"
            action={createDossier}
            submitLabel="Criar ficha"
            trigger={
              <Button>
                <PlusIcon /> Nova ficha
              </Button>
            }
          >
            <DossierFields factions={factions} />
          </FormDialog>
          )
        }
      />

      <form role="search" className="mb-4 flex gap-2">
        {fac && <input type="hidden" name="fac" value={fac} />}
        <SearchSuggest
          name="q"
          defaultValue={q}
          aria-label="Buscar no dossiê"
          placeholder="Buscar por nome, apelido, ID, telefone ou placa…"
          className="flex-1"
          items={suggestions.map((d) => ({
            id: d.id,
            label: d.name,
            hint: [d.nickname && `"${d.nickname}"`, d.passport && `ID ${d.passport}`, d.phone].filter(Boolean).join(" · "),
            keywords: d.vehicles.map((v) => v.plate).join(" "),
            href: `/dossie/${d.id}`,
          }))}
        />
        <Button type="submit" variant="secondary" size="lg">
          Buscar
        </Button>
      </form>

      {ordered.length > 1 && (
        <nav aria-label="Filtrar por facção" className="mb-8 flex flex-wrap gap-1.5">
          <FilterChip href={filterHref(null)} active={!fac} label="Todas" count={dossiers.length} />
          {ordered.map(([key, g]) => (
            <FilterChip
              key={key}
              href={filterHref(key)}
              active={fac === key}
              label={g.faction?.name ?? "Sem facção"}
              count={g.items.length}
              color={g.faction ? factionBackground(g.faction.color, g.faction.color2) : undefined}
            />
          ))}
        </nav>
      )}

      {dossiers.length === 0 ? (
        <EmptyState
          icon={IdCardIcon}
          title={q ? "Nada encontrado" : "Nenhuma ficha ainda"}
          description={q ? `Nenhuma ficha corresponde a “${q}”.` : "Crie a primeira no botão “Nova ficha”."}
        />
      ) : (
        <div className="flex flex-col gap-10">
          {shown.map(([key, g]) => (
            <section key={key} aria-labelledby={`fac-${key}`} className="flex flex-col gap-4">
              <header className="flex flex-wrap items-center gap-3">
                {g.faction ? (
                  <FactionAvatar name={g.faction.name} tag={g.faction.tag} color={g.faction.color} color2={g.faction.color2} logoId={g.faction.logoId} className="size-9 text-xs" />
                ) : (
                  <span aria-hidden className="flex size-9 items-center justify-center rounded-md bg-grey-700 text-grey-300">
                    <IdCardIcon className="size-5" />
                  </span>
                )}
                <h2 id={`fac-${key}`} className="type-h2 text-balance text-grey-100">
                  {g.faction ? (
                    <Link href={`/faccoes/${g.faction.id}`} className="hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
                      {g.faction.name}
                    </Link>
                  ) : (
                    "Sem facção"
                  )}
                </h2>
                {g.faction && <StatusBadge {...FACTION_RELATION[g.faction.relation]} />}
                <span className="text-sm text-grey-300 tabular-nums">
                  {g.items.length} {g.items.length === 1 ? "ficha" : "fichas"}
                </span>
              </header>
              <ul className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {g.items.map((d) => (
                  <li key={d.id}>
                    <DossierCard dossier={d} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

const NO_FACTION = "sem";

function FilterChip({ href, active, label, count, color }: { href: string; active: boolean; label: string; count: number; color?: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        active ? "border-primary bg-cyan-low text-cyan-light" : "border-white/15 bg-grey-800 text-grey-200 hover:bg-grey-700",
      )}
    >
      {color && <span aria-hidden className="size-2.5 rounded-full" style={{ background: color }} />}
      <span className="max-w-48 truncate">{label}</span>
      <span className="tabular-nums text-grey-400">{count}</span>
    </Link>
  );
}

type CardDossier = {
  id: string;
  name: string;
  nickname: string | null;
  phone: string | null;
  passport: string | null;
  status: keyof typeof DOSSIER_STATUS;
  threat: keyof typeof RISK;
  imageIds: string[];
  faction: { name: string; color: string; color2: string | null } | null;
  vehicles: { plate: string }[];
};

/** Cartão de uma pessoa: borda na cor da facção, foto, telefone, ID e placas. */
function DossierCard({ dossier: d }: { dossier: CardDossier }) {
  const color = d.faction?.color;
  const initials = d.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <Link
      href={`/dossie/${d.id}`}
      data-testid="dossier-row"
      style={color ? ({ "--fac": color } as React.CSSProperties) : undefined}
      className={cn(
        "group relative flex h-full flex-col gap-4 overflow-hidden rounded-card bg-sidebar p-5 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        color ? "border-2 border-[var(--fac)] hover:shadow-[0_0_28px_-8px_var(--fac)]" : "border-2 border-dashed border-white/15 hover:border-white/30",
      )}
    >
      {/* faixa no topo: mostra as duas cores das facções bicolores */}
      {d.faction && <span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: factionBackground(d.faction.color, d.faction.color2).replace("135deg", "90deg") }} />}
      <div className="flex min-w-0 items-start gap-4">
        {d.imageIds[0] ? (
          <UploadImage id={d.imageIds[0]} alt="" className="size-16 shrink-0 rounded-md" />
        ) : (
          <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-md bg-grey-700 text-lg font-bold text-grey-200">
            {initials}
          </span>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <span className="line-clamp-2 text-lg font-bold break-words text-grey-100">{d.name}</span>
          {d.nickname && <span className="truncate text-sm text-grey-300">“{d.nickname}”</span>}
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-grey-200">
            {d.faction ? (
              <>
                <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: factionBackground(d.faction.color, d.faction.color2) }} />
                <span className="truncate">{d.faction.name}</span>
              </>
            ) : (
              <span className="text-grey-400">Sem facção</span>
            )}
          </span>
        </div>
      </div>

      <dl className="grid gap-2 text-sm">
        <div className="flex items-center gap-2">
          <dt className="sr-only">Telefone</dt>
          <PhoneIcon aria-hidden className="size-4 shrink-0 text-grey-400" />
          <dd className={cn("truncate", d.phone ? "type-code text-grey-100 tabular-nums" : "text-grey-400")}>{d.phone ?? "Sem telefone"}</dd>
        </div>
        {d.passport && (
          <div className="flex items-center gap-2">
            <dt className="sr-only">ID</dt>
            <IdCardIcon aria-hidden className="size-4 shrink-0 text-grey-400" />
            <dd className="type-code truncate text-grey-200 tabular-nums">ID {d.passport}</dd>
          </div>
        )}
        {d.vehicles.length > 0 && (
          <div className="flex items-center gap-2">
            <dt className="sr-only">Placas</dt>
            <CarIcon aria-hidden className="size-4 shrink-0 text-grey-400" />
            <dd className="type-code truncate text-grey-200">{d.vehicles.map((v) => v.plate).join(", ")}</dd>
          </div>
        )}
      </dl>

      <div className="mt-auto flex flex-wrap gap-1.5">
        <StatusBadge {...DOSSIER_STATUS[d.status]} />
        <StatusBadge {...RISK[d.threat]} />
      </div>
    </Link>
  );
}

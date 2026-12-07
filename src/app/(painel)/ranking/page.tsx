import { TrophyIcon } from "@/components/icons";
import { EmptyState } from "@/components/layout/grouped-list";
import { PageHeader } from "@/components/layout/page-header";
import { FadeIn } from "@/components/motion";
import { botDataFor, profilesByDiscordId } from "@/lib/bot-lvt";
import { fmtAgo } from "@/lib/dates";
import { requireViewer } from "@/lib/session";
import { DiscordGoals, Highlights, SalesRanking } from "./parts";

export const metadata = { title: "Ranking" };

export default async function RankingPage() {
  const viewer = await requireViewer("ranking.ver");
  const [data, profiles] = await Promise.all([botDataFor(viewer), profilesByDiscordId(viewer)]);
  const myId = viewer.user.discordId;
  const hasData = data && (data.ranking || data.goals || data.highlights?.semana || data.highlights?.mes);

  return (
    <>
      <PageHeader title="Ranking" description={hasData ? `Destaques, vendas e metas contados pelo bot do Discord. Atualizado ${fmtAgo(data.sentAt)}.` : "Destaques, vendas e metas contados pelo bot do Discord."} />
      {!hasData ? (
        <EmptyState icon={TrophyIcon} title="Nada por aqui ainda" description="Os dados aparecem assim que o bot do Discord fizer o próximo envio." />
      ) : (
        <FadeIn className="flex flex-col gap-10">
          <Highlights data={data.highlights} profiles={profiles} />
          <div className="grid items-start gap-10 xl:grid-cols-2 [&>*]:min-w-0">
            {data.ranking && <SalesRanking data={data.ranking} profiles={profiles} myId={myId} />}
            {data.goals && <DiscordGoals data={data.goals} profiles={profiles} myId={myId} />}
          </div>
        </FadeIn>
      )}
    </>
  );
}

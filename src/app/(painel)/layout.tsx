import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { getViewer } from "@/lib/session";
import { isGone } from "@/lib/members";
import { AppSidebar } from "@/components/app-sidebar";
import { AssistantChat } from "@/components/assistant/assistant-chat";
import { aiConfigured } from "@/lib/ai/providers";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { ContentScroll } from "@/components/layout/scroll-area";
import { FlashToast } from "@/components/flash-toast";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

export default async function PainelLayout({ children }: LayoutProps<"/">) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!viewer.member || isGone(viewer.member.status)) redirect("/sem-acesso");

  // lembra se o menu estava aberto ou recolhido
  const sidebarState = (await cookies()).get("sidebar_state")?.value;
  const user = {
    name: viewer.member.rpName,
    rank: viewer.member.rank?.name ?? null,
    rankColor: viewer.member.rank?.color ?? null,
    avatarUrl: viewer.user.avatarUrl,
    memberId: viewer.member.id,
  };

  // sugestões do chat de acordo com o que o membro pode fazer
  const suggestions = [
    viewer.can("metas.ver") && "Quanto falta da minha meta de farm?",
    viewer.can("agenda.ver") && "O que tem na agenda essa semana?",
    viewer.can("diario.criar") && "Registra no diário: perseguição da polícia na ponte agora há pouco",
    viewer.can("dossie.criar") && "Cria uma ficha no dossiê",
    viewer.can("membros.patente") && "Quero promover um membro",
    viewer.can("ausencias.criar") && "Quero avisar que vou ficar fora de sexta a domingo",
    "O que eu consigo fazer no painel?",
  ].filter((s): s is string => Boolean(s)).slice(0, 5);

  return (
    // altura travada na tela: o header fica fixo e só o conteúdo do card rola
    <SidebarProvider defaultOpen={sidebarState !== "false"} className="h-svh overflow-hidden">
      {/* teclado: primeiro Tab da página pula o menu direto para o conteúdo */}
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-md bg-primary font-bold text-primary-foreground focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:px-4 focus:py-2"
      >
        Pular para o conteúdo
      </a>
      <AppSidebar user={user} permissions={viewer.permissions} signOutAction={signOutAction} />
      {/* com o menu aberto, o card do conteúdo ganha a borda ciano da marca */}
      <SidebarInset className="min-h-0 overflow-hidden border border-transparent transition-[border-color,box-shadow] duration-300 md:peer-data-[state=expanded]:border-cyan-mid/50 md:peer-data-[state=expanded]:shadow-[0_0_28px_-10px_rgba(6,212,236,0.45)]">
        <header className="z-10 flex h-16 shrink-0 items-center gap-2 border-b border-border bg-background px-4 md:px-6">
          <SidebarTrigger className="-ml-1 size-10" aria-label="Abrir menu" />
          <Separator orientation="vertical" className="mr-2 bg-cyan-mid/70 data-vertical:h-4 data-vertical:self-auto" />
          <Breadcrumbs />
        </header>
        <Suspense>
          <FlashToast />
        </Suspense>
        <ContentScroll>
          <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 md:px-8 md:pt-8">{children}</div>
        </ContentScroll>
        {viewer.can("assistente.ver") && <AssistantChat enabled={aiConfigured()} suggestions={suggestions} />}
      </SidebarInset>
    </SidebarProvider>
  );
}

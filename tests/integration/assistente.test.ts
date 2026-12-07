import { describe, expect, it } from "vitest";
import { consumeQuota, fakeCompletion, QuotaError, runAssistant, systemPrompt } from "@/lib/ai/assistant";
import { toolsFor } from "@/lib/ai/tools";
import { confirmAssistantAction } from "@/lib/ai/actions";
import type { CompleteFn } from "@/lib/ai/providers";
import { getViewer } from "@/lib/session";
import { actAs, db, setRankPerms } from "../helpers/db";

async function viewerAs(discordId: string) {
  await actAs(discordId);
  const v = await getViewer();
  if (!v) throw new Error("sem viewer");
  return v;
}

/** Modelo roteirizado: devolve as respostas na ordem e guarda o que recebeu. */
function scripted(...replies: Awaited<ReturnType<CompleteFn>>["message"][]) {
  const seen: Parameters<CompleteFn>[] = [];
  const fn: CompleteFn = async (messages, tools) => {
    seen.push([structuredClone(messages), tools]);
    return { message: replies.shift() ?? { role: "assistant", content: "fim" }, endpoint: { id: "t", label: "Teste" } };
  };
  return { fn, seen };
}
const toolCall = (name: string, args: object) => ({
  role: "assistant" as const,
  content: null,
  tool_calls: [{ id: `c-${name}`, type: "function" as const, function: { name, arguments: JSON.stringify(args) } }],
});

describe("assistente", () => {
  it("as ferramentas e o guia seguem as permissões do membro", async () => {
    await setRankPerms("Recruta", ["painel.ver", "assistente.ver", "agenda.ver"]);
    const recruta = await viewerAs("dev-recruta");
    // agenda + o que qualquer membro do painel faz com as próprias coisas
    expect(toolsFor(recruta).map((t) => t.name)).toEqual(["ver_ausencias", "cancelar_ausencia", "ver_punicoes", "atualizar_meu_registro", "ver_agenda", "marcar_presenca", "ver_regras"]);
    const prompt = systemPrompt(recruta, "/agenda");
    expect(prompt).toContain("Agenda (/agenda)");
    expect(prompt).not.toContain("Baú");
    expect(prompt).toContain("página /agenda");

    const gerente = await viewerAs("dev-gerente");
    const names = toolsFor(gerente).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["registrar_diario", "entregar_farm", "publicar_aviso", "agendar_evento"]));
  });

  it("consulta roda na hora; ação só vira cartão e nada é salvo", async () => {
    const v = await viewerAs("dev-soldado");
    const { fn, seen } = scripted(
      toolCall("ver_diario", {}),
      toolCall("registrar_diario", { titulo: "Perseguição na ponte", tipo: "POLICIA", detalhes: "Escapamos" }),
      { role: "assistant", content: "Preparei, confirme abaixo." },
    );
    const r = await runAssistant(v, [{ role: "user", content: "registra no diário" }], fn);
    expect(r.reply).toBe("Preparei, confirme abaixo.");
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0]).toMatchObject({ action: "diario.registrar", fields: { title: "Perseguição na ponte", kind: "POLICIA", content: "Escapamos" } });
    expect(await db.diaryEntry.count()).toBe(0);
    // o resultado da consulta voltou para o modelo
    expect(seen[1][0].at(-1)).toMatchObject({ role: "tool" });

    // confirmar = a mesma ação do formulário
    expect(await confirmAssistantAction(r.pending[0].action, r.pending[0].fields)).toEqual({ ok: true, message: "Registrado no diário" });
    expect(await db.diaryEntry.findFirstOrThrow()).toMatchObject({ title: "Perseguição na ponte", kind: "POLICIA" });
  });

  it("ferramenta fora da permissão ou com argumento errado volta como erro para o modelo", async () => {
    const v = await viewerAs("dev-soldado");
    const { fn, seen } = scripted(toolCall("publicar_aviso", { titulo: "Oi", texto: "x" }), toolCall("registrar_diario", { titulo: "x" }), {
      role: "assistant",
      content: "ok",
    });
    const r = await runAssistant(v, [{ role: "user", content: "publica um aviso" }], fn);
    expect(r.pending).toHaveLength(0);
    expect(seen[1][0].at(-1)?.content).toContain("não está disponível");
    expect(seen[2][0].at(-1)?.content).toContain("Argumentos inválidos");
  });

  it("manda só as ferramentas das áreas do assunto e abre as outras quando o modelo pede", async () => {
    const v = await viewerAs("dev-lider");
    const { fn, seen } = scripted(toolCall("abrir_areas", { areas: ["vendas", "inventada"] }), { role: "assistant", content: "ok" });
    await runAssistant(v, [{ role: "user", content: "cria um perímetro" }], fn);
    const names = seen.map(([, tools]) => tools.map((t) => t.function.name));
    expect(names[0]).toEqual(["abrir_areas", "ver_perimetros", "criar_perimetro", "editar_perimetro", "apagar_perimetro"]);
    expect(names[1]).toEqual(expect.arrayContaining(["criar_perimetro", "registrar_venda"]));
  });

  it("conta ao modelo os anexos e o que aconteceu com os cartões", async () => {
    const v = await viewerAs("dev-lider");
    const { fn, seen } = scripted({ role: "assistant", content: "ok" });
    await runAssistant(v, [{ role: "user", content: "usa essa foto", attachments: [{ id: "up1", name: "a.png", width: 10, height: 20 }] }], fn, null, [{ title: "Criar ficha: Drake", status: "confirmado" }]);
    expect(seen[0][0][0].content).toContain("Criar ficha: Drake: confirmado");
    expect(seen[0][0][1].content).toContain("id up1, 10x20");
  });

  it("se a cota acaba no meio, os cartões já preparados continuam valendo", async () => {
    const v = await viewerAs("dev-soldado");
    const { fn } = scripted(toolCall("registrar_diario", { titulo: "Perseguição", tipo: "POLICIA", detalhes: null }));
    let n = 0;
    const r = await runAssistant(v, [{ role: "user", content: "diário" }], async (...a) => {
      if (n++) throw new Error("sem cota");
      return fn(...a);
    });
    expect(r.pending).toHaveLength(1);
    expect(r.reply).toContain("confirme");
  });

  it("confirmar sem permissão é barrado pela própria ação", async () => {
    await setRankPerms("Recruta", ["painel.ver", "assistente.ver"]);
    await actAs("dev-recruta");
    const r = await confirmAssistantAction("diario.registrar", { title: "Forjado", kind: "OUTRO", happenedAt: "2026-01-01T10:00" });
    expect(r.ok).toBe(false);
    expect(await db.diaryEntry.count()).toBe(0);
  });

  it("modelo de teste prepara o diário", async () => {
    const v = await viewerAs("dev-soldado");
    const r = await runAssistant(v, [{ role: "user", content: "anota no diário" }], fakeCompletion);
    expect(r.pending[0]?.action).toBe("diario.registrar");
  });

  it("limite diário por usuário", async () => {
    const v = await viewerAs("dev-soldado");
    expect(await consumeQuota(v.user.id, 2)).toBe(1);
    expect(await consumeQuota(v.user.id, 2)).toBe(0);
    await expect(consumeQuota(v.user.id, 2)).rejects.toBeInstanceOf(QuotaError);
  });
});

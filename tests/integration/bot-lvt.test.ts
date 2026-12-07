import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/lvt/route";
import { BOT_LVT_KEY, botDataFor, profilesByDiscordId } from "@/lib/bot-lvt";
import { TOOLS } from "@/lib/ai/tools";
import { getViewer } from "@/lib/session";
import { actAs, db, memberByName, setRankPerms } from "../helpers/db";

const KEY = "lvt_chave-de-teste";
const nowS = () => Math.floor(Date.now() / 1000);
const saved = async () => (await db.setting.findUnique({ where: { key: BOT_LVT_KEY } }))?.value;

const pack = (over: object = {}) => ({
  api: "LVT",
  versao: "LVT · 2026-12-07 · api-site",
  enviado_em: "2026-12-07T21:00:00.000Z",
  para: "Painel",
  permissoes: ["membros", "destaques"],
  dados: { membros: { total: 1, membros: [{ id: "123", nome: "Ána 🐉", avatar: null, cargo: "Soldado" }] }, destaques: { semana: null, mes: null } },
  ...over,
});

function send(body: string, { key = KEY, ts = String(nowS()), signature }: { key?: string; ts?: string; signature?: string } = {}) {
  const hex = createHmac("sha256", key).update(`${ts}.${body}`).digest("hex");
  return POST(
    new Request("http://x/api/lvt", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", "X-LVT-Timestamp": ts, "X-LVT-Assinatura": signature ?? `sha256=${hex}` },
      body,
    }),
  );
}

beforeEach(() => vi.stubEnv("LVT_CHAVE", KEY));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("dados enviados pelo bot (/api/lvt)", () => {
  it("assinatura certa: responde 204 e salva; o próximo envio substitui tudo", async () => {
    // espaços no JSON: a conta é sobre o corpo exatamente como chegou
    expect((await send(JSON.stringify(pack(), null, 2))).status).toBe(204);
    const { enviado_em, permissoes, dados } = pack();
    expect(await saved()).toEqual({ enviado_em, permissoes, dados });

    const next = { enviado_em: "2026-12-07T21:05:00.000Z", permissoes: ["agenda"], dados: { agenda: { eventos: [] } } };
    expect((await send(JSON.stringify(pack(next)))).status).toBe(204);
    expect(await saved()).toEqual(next);

    // envio atrasado não volta no tempo
    expect((await send(JSON.stringify(pack()))).status).toBe(204);
    expect(await saved()).toEqual(next);
  });

  it("assinatura errada, ausente ou de outro corpo: 401 e nada é salvo", async () => {
    const body = JSON.stringify(pack());
    const ts = String(nowS());
    const other = createHmac("sha256", KEY).update(`${ts}.{}`).digest("hex");
    expect((await send(body, { key: "lvt_outra" })).status).toBe(401);
    expect((await send(body, { ts, signature: `sha256=${other}` })).status).toBe(401);
    for (const signature of ["", "sha256=", "sha256=zz"]) expect((await send(body, { signature })).status).toBe(401);
    expect((await POST(new Request("http://x/api/lvt", { method: "POST", body }))).status).toBe(401);
    expect(await saved()).toBeUndefined();
  });

  it("recusa horário com mais de 5 minutos de diferença", async () => {
    const body = JSON.stringify(pack());
    for (const ts of [String(nowS() - 310), String(nowS() + 310), "abc"]) expect((await send(body, { ts })).status).toBe(401);
    expect((await send(body, { ts: String(nowS() - 280) })).status).toBe(204);
  });

  it("corpo inválido não apaga o que estava salvo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await send(JSON.stringify(pack()));
    expect((await send("{quebrado")).status).toBe(400);
    expect((await send(JSON.stringify(pack({ dados: null })))).status).toBe(400);
    expect(await saved()).toMatchObject({ dados: pack().dados });
  });

  it("sem chave configurada não aceita nada", async () => {
    vi.stubEnv("LVT_CHAVE", "");
    expect((await send(JSON.stringify(pack()), { key: "" })).status).toBe(503);
    expect(await saved()).toBeUndefined();
  });
});

describe("o que cada cargo vê dos dados do bot", () => {
  const ana = { id: "dev-soldado", nome: "Nina", avatar: "https://cdn.discordapp.com/a.png", cargo: "Soldado" };
  const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
  const dados = () => ({
    destaques: { semana: { periodo: "01/12 a 07/12", vendas: 9, membro: ana }, mes: null },
    ranking: { semana: { inicio: "2026-12-07", fim: "2026-12-13" }, vendas: 12, total: 98765, ranking: [{ posicao: 1, ...ana, vendas: 9, total: 43210 }, { estranho: true }] },
    metas: { semana: null, completaram: 1, membros: [{ id: "1", nome: "Bia", percentual: 140, completa: true, ausente: false }] },
    agenda: { eventos: [{ id: 5, titulo: "Depois", tipo: "treino", quando: inDays(2), descricao: null, confirmados: 7 }, { id: 4, titulo: "Antes", tipo: null, quando: inDays(1), descricao: null, confirmados: 0 }, { id: 3, titulo: "Passou", tipo: "treino", quando: inDays(-1), descricao: null, confirmados: 2 }] },
  });
  const viewerAs = async (who: string) => {
    await actAs(who);
    return (await getViewer())!;
  };

  it("todo membro vê o ranking; os valores em R$ só com ranking.valores", async () => {
    await send(JSON.stringify(pack({ dados: dados() })));
    const gerente = await botDataFor(await viewerAs("dev-gerente"));
    expect(gerente?.ranking).toMatchObject({ total: 98765, ranking: [{ posicao: 1, total: 43210 }] });

    const viewer = await viewerAs("dev-soldado");
    const soldado = await botDataFor(viewer);
    expect(soldado?.ranking?.ranking).toHaveLength(1);
    expect(soldado?.highlights?.semana?.membro.nome).toBe("Nina");
    expect(soldado?.events.map((e) => e.titulo)).toEqual(["Antes", "Depois"]);
    expect(JSON.stringify(soldado)).not.toMatch(/98765|43210/);

    // o assistente segue a mesma regra
    const tool = TOOLS.find((t) => t.name === "ver_ranking")!;
    if (tool.kind !== "read") throw new Error("ver_ranking deveria ser consulta");
    const answer = JSON.stringify(await tool.run(viewer, {}));
    expect(answer).toContain("Nina");
    expect(answer).not.toMatch(/98765|43210/);
  });

  it("metas e agenda seguem as permissões das áreas; sem ranking.ver não vê o ranking", async () => {
    await send(JSON.stringify(pack({ dados: dados() })));
    await setRankPerms("Soldado", ["painel.ver", "metas.ver"]);
    expect(await botDataFor(await viewerAs("dev-soldado"))).toMatchObject({ highlights: null, ranking: null, goals: null, events: [] });
    await setRankPerms("Soldado", ["painel.ver", "ranking.ver", "metas.ver"]);
    expect(await botDataFor(await viewerAs("dev-soldado"))).toMatchObject({ ranking: { vendas: 12 }, goals: { completaram: 1 }, events: [] });
  });

  it("parte que muda de formato some sozinha, avisa no log e não derruba as outras", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await send(JSON.stringify(pack({ dados: { ...dados(), ranking: "mudou" } })))).status).toBe(204);
    expect(log).toHaveBeenCalledWith(expect.any(String), "ranking");
    const data = await botDataFor(await viewerAs("dev-lider"));
    expect(data?.ranking).toBeNull();
    expect(data?.goals?.completaram).toBe(1);
  });

  it("liga o ID do Discord à ficha de quem está na fac", async () => {
    const nina = await memberByName("Nina Torres");
    const lider = await viewerAs("dev-lider");
    expect((await profilesByDiscordId(lider)).get("dev-soldado")).toBe(nina.id);
    await db.member.update({ where: { id: nina.id }, data: { status: "SAIU" } });
    expect((await profilesByDiscordId(lider)).has("dev-soldado")).toBe(false);
  });
});

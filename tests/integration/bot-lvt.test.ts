import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/lvt/route";
import { BOT_LVT_KEY } from "@/lib/bot-lvt";
import { db } from "../helpers/db";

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

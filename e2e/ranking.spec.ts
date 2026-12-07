import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { as, day } from "./helpers";

/** Envia como o bot do Discord (a chave é a LVT_CHAVE do .env.test). */
async function sendFromBot(request: APIRequestContext) {
  const people = [
    ["dev-lider", "Dante"], ["1", "Ana Beatriz de Albuquerque Cavalcanti Montenegro"], ["2", "Caio"], ["3", "Bia"], ["4", "Téo"], ["dev-soldado", "Nina"], ["5", "Gil"],
  ].map(([id, nome]) => ({ id, nome, avatar: null, cargo: "Soldado" }));
  const semana = { inicio: day(0), fim: day(6) };
  const body = JSON.stringify({
    api: "LVT",
    enviado_em: new Date().toISOString(),
    permissoes: ["membros", "destaques", "ranking", "metas", "agenda", "financeiro"],
    dados: {
      destaques: { semana: { periodo: "01/12 a 07/12", vendas: 9, membro: people[1] }, mes: { periodo: "2026-11", nota: 87, membro: people[0] } },
      ranking: { semana, vendas: 31, total: 310000, ranking: people.map((p, i) => ({ posicao: i + 1, ...p, vendas: 7 - i, total: (7 - i) * 10000 })) },
      metas: { semana, completaram: 1, membros: people.map((p, i) => ({ ...p, percentual: 100 - i * 12, completa: i === 0, ausente: i === 6 })) },
      agenda: { eventos: [{ id: 4, titulo: "Treino do Discord", tipo: "treino", quando: `${day(1)}T20:00:00-03:00`, descricao: "Levar moto", confirmados: 7 }] },
    },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const res = await request.post("/api/lvt", {
    headers: { "Content-Type": "application/json; charset=utf-8", "X-LVT-Timestamp": ts, "X-LVT-Assinatura": `sha256=${createHmac("sha256", "lvt_chave-de-teste").update(`${ts}.${body}`).digest("hex")}` },
    data: Buffer.from(body),
  });
  expect(res.status()).toBe(204);
}

test.beforeEach(({ request }) => sendFromBot(request));

const shot = (name: string) => (process.env.SHOTS ? `${process.env.SHOTS}/${name}.png` : undefined);

test.describe("ranking (líder)", () => {
  test.use(as("lider"));

  test("página com destaques, vendas em R$ e metas", async ({ page }) => {
    await page.goto("/ranking");
    await expect(page.getByTestId("highlight")).toHaveCount(2);
    await expect(page.getByTestId("highlight").last()).toContainText("novembro de 2026");
    await expect(page.getByTestId("ranking-row")).toHaveCount(7);
    await expect(page.getByTestId("ranking-row").first()).toContainText("R$ 70.000");
    await expect(page.getByTestId("discord-goal").last()).toContainText("ausente");
    if (shot("ranking")) await page.waitForTimeout(800).then(() => page.screenshot({ path: shot("ranking"), fullPage: true }));
    await page.getByTestId("ranking-row").first().click();
    await expect(page.getByRole("heading", { name: "Dante Moretti" })).toBeVisible();
  });

  test("agenda mostra o que foi marcado no Discord", async ({ page }) => {
    await page.goto("/agenda");
    await expect(page.getByTestId("discord-event")).toContainText("Treino do Discord");
    if (shot("agenda")) await page.waitForTimeout(800).then(() => page.screenshot({ path: shot("agenda"), fullPage: true }));
  });

  test("cards lado a lado no Início têm a altura do próprio conteúdo", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByTestId("dashboard-ranking")).toBeVisible();
    await expect(page.getByTestId("dashboard-vault").locator("xpath=..")).toHaveCSS("align-items", /start$/);
    if (shot("inicio")) await page.waitForTimeout(800).then(() => page.screenshot({ path: shot("inicio"), fullPage: true }));
  });
});

test.describe("ranking (soldado)", () => {
  test.use({ ...as("soldado"), viewport: { width: 390, height: 844 } });

  test("no Início vê o top 5 e a própria posição, sem valores", async ({ page }) => {
    await page.goto("/dashboard");
    const rows = page.getByTestId("ranking-row");
    await expect(rows).toHaveCount(6);
    await expect(rows.last()).toContainText("6º");
    await expect(rows.last()).toContainText("você");
    await expect(page.getByTestId("dashboard-ranking")).not.toContainText("R$");
    if (shot("celular")) await page.waitForTimeout(800).then(() => page.screenshot({ path: shot("celular"), fullPage: true }));
  });
});

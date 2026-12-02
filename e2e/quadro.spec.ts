import { expect, test } from "@playwright/test";
import { as, expectToast, pick, uid } from "./helpers";

test.describe("quadro investigativo (liderança)", () => {
  test.use(as("lider"));

  test("menu e quadro com a Leviatã no centro", async ({ page }) => {
    await page.goto("/quadro");
    await expect(page.getByRole("heading", { level: 1, name: "Quadro investigativo" })).toBeVisible();
    await expect(page.locator('a[href="/quadro"]').first()).toBeAttached();
    await expect(page.locator('[data-node="leviata:fac"]')).toBeVisible();
    await page.getByRole("link", { name: "90 dias" }).click();
    await expect(page).toHaveURL(/dias=90/);
    await expect(page.getByRole("link", { name: "90 dias" })).toHaveAttribute("aria-current", "page");
  });

  test("cola pista, puxa barbante, corta e tira a pista", async ({ page }) => {
    test.slow();
    const text = `Carro preto sem placa no porto ${uid()}`;
    await page.goto("/quadro");
    await page.getByRole("button", { name: "Colar pista" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Pista").fill(text);
    await d.getByRole("button", { name: "Colar no quadro" }).click();
    await expectToast(page, "Pista colada no quadro");

    // acha pela busca e abre o painel
    await page.getByRole("combobox", { name: "Buscar no quadro" }).fill(text);
    await page.getByRole("option", { name: new RegExp(text) }).click();
    const panel = page.getByTestId("board-panel");
    await expect(panel).toContainText(text);
    await expect(page).toHaveURL(/no=pista/);

    await panel.getByRole("button", { name: "Puxar barbante" }).click();
    await pick(page.getByRole("dialog").getByLabel("Ligar a"), { label: "Leviatã · Leviatã" });
    await page.getByRole("dialog").getByLabel("Legenda (opcional)").fill("Avisar a liderança");
    await page.getByRole("dialog").getByRole("button", { name: "Ligar" }).click();
    await expectToast(page, "Barbante ligado");
    await expect(panel.getByRole("listitem").filter({ hasText: "Avisar a liderança" })).toContainText("Leviatã");

    await panel.getByRole("button", { name: "Cortar barbante com Leviatã" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cortar" }).click();
    await expectToast(page, "Barbante cortado");

    await panel.getByRole("button", { name: "Tirar pista" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Tirar" }).click();
    await expectToast(page, "Pista removida");
    await expect(page.locator("[data-node^='pista:']", { hasText: text })).toHaveCount(0);
  });

  test("filtro de tipos fica na URL", async ({ page }) => {
    test.slow();
    const text = `Pista do filtro ${uid()}`;
    await page.goto("/quadro");
    await page.getByRole("button", { name: "Colar pista" }).click();
    await page.getByRole("dialog").getByLabel("Pista").fill(text);
    await page.getByRole("dialog").getByRole("button", { name: "Colar no quadro" }).click();
    await expectToast(page, "Pista colada no quadro");
    const card = page.locator("[data-node^='pista:']", { hasText: text });
    await expect(card).toBeAttached();

    const chip = page.getByRole("group", { name: "Mostrar no quadro" }).getByRole("button", { name: /Pistas/ });
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(card).toHaveCount(0);
    await expect(page).toHaveURL(/ocultar=pista/);
    await page.reload();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(card).toHaveCount(0);

    // limpa: mostra de novo e tira a pista
    await chip.click();
    await page.getByRole("combobox", { name: "Buscar no quadro" }).fill(text);
    await page.getByRole("option", { name: new RegExp(text) }).click();
    await page.getByTestId("board-panel").getByRole("button", { name: "Tirar pista" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Tirar" }).click();
    await expectToast(page, "Pista removida");
  });
});

test.describe("quadro investigativo (sem permissão)", () => {
  test.use(as("soldado"));
  test("soldado fora da Investigativa não vê o quadro", async ({ page }) => {
    await page.goto("/quadro");
    await expect(page).toHaveURL(/sem-acesso/);
  });
});

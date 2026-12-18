import { expect, test } from "@playwright/test";
import { as, expectToast, uid, pick } from "./helpers";

test.describe("facções (gerência)", () => {
  test.use(as("gerente"));

  test("cadastrar, filtrar por relação, mudar relação (vai pro histórico), registrar evento e apagar", async ({ page }) => {
    test.slow(); // fluxo longo: mais tempo quando a suíte inteira roda
    const name = `Ballas ${uid()}`;
    await page.goto("/faccoes");
    await page.getByRole("button", { name: "Nova facção" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nome").fill(name);
    await dialog.getByLabel("Sigla").fill("BL");
    await pick(dialog.getByLabel("Relação com a Leviatã"), "TENSA");
    await dialog.getByLabel("Território").fill("Grove Street");
    await dialog.getByRole("button", { name: "Cadastrar" }).click();
    await expectToast(page, `${name} cadastrada`);

    await page.getByRole("link", { name: /Tensa/ }).first().click();
    await expect(page).toHaveURL(/relacao=TENSA/);
    const card = page.getByTestId("faction-card").filter({ hasText: name });
    await expect(card).toBeVisible();
    await card.click();
    await expect(page.getByRole("heading", { name: new RegExp(name) })).toBeVisible();

    await page.getByRole("button", { name: "Editar" }).click();
    await pick(page.getByRole("dialog").getByLabel("Relação com a Leviatã"), "GUERRA");
    await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
    await expectToast(page, "Facção atualizada");
    const timeline = page.getByTestId("faction-timeline");
    await expect(timeline).toContainText("Relação: Tensa → Em guerra");

    await page.getByRole("button", { name: "Registrar" }).click();
    await page.getByRole("dialog").getByLabel("O que aconteceu").fill("Tiroteio na praça");
    await page.getByRole("dialog").getByRole("button", { name: "Registrar" }).click();
    await expectToast(page, "Registrado no histórico");
    await expect(timeline).toContainText("Tiroteio na praça");

    await page.getByRole("button", { name: `Apagar ${name}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Apagar" }).click();
    await expect(page).toHaveURL(/\/faccoes$/);
    await expect(page.getByTestId("faction-card").filter({ hasText: name })).toHaveCount(0);
  });
});

test.describe("relações entre facções (liderança)", () => {
  test.use(as("lider"));

  test("registra guerra entre duas facções, aparece no quadro e encerra", async ({ page }) => {
    test.slow();
    const id = uid();
    const [a, b] = [`Norte ${id}`, `Sul ${id}`];
    // o cartão da outra facção cita o nome no "Último: Com …": casa só pelo começo
    const card = (name: string) => page.getByTestId("faction-card").and(page.getByRole("link", { name: new RegExp(`^${name}`) }));
    await page.goto("/faccoes");
    for (const name of [a, b]) {
      await page.getByRole("button", { name: "Nova facção" }).click();
      await page.getByRole("dialog").getByLabel("Nome").fill(name);
      await page.getByRole("dialog").getByRole("button", { name: "Cadastrar" }).click();
      await expectToast(page, `${name} cadastrada`);
    }
    await card(a).click();
    await expect(page.getByRole("heading", { name: new RegExp(a) })).toBeVisible();

    await page.getByRole("button", { name: "Relação", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await pick(dialog.getByLabel("Facção"), { label: b });
    await pick(dialog.getByLabel("Tipo"), { label: "Guerra" });
    await dialog.getByLabel("Observação (opcional)").fill("Disputa pelo porto");
    await dialog.getByRole("button", { name: "Salvar relação" }).click();
    await expectToast(page, `Relação com ${b} registrada`);
    const tie = page.getByTestId("faction-tie").filter({ hasText: b });
    await expect(tie).toContainText("Guerra");
    await expect(tie).toContainText("Disputa pelo porto");
    await expect(page.getByTestId("faction-timeline")).toContainText(`Com ${b}: Guerra`);

    // no quadro, a relação vira uma ligação com o nome sempre visível
    await page.goto("/quadro?ocultar=pessoa,diario,lore,historico,lugar,pista");
    await expect(page.getByRole("button", { name: "Mapa político" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("combobox", { name: "Buscar no quadro" }).fill(b);
    await page.getByRole("option", { name: new RegExp(b) }).click();
    const panel = page.getByTestId("board-panel");
    await expect(panel.getByRole("list", { name: "Relações" })).toContainText(a);
    await expect(panel.getByRole("list", { name: "Relações" })).toContainText("Disputa pelo porto");

    await page.goto("/faccoes");
    await card(b).click();
    await page.getByRole("button", { name: `Encerrar relação com ${a}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Encerrar" }).click();
    await expectToast(page, "Relação encerrada");
    await expect(page.getByTestId("faction-tie")).toHaveCount(0);
    await expect(page.getByTestId("faction-timeline")).toContainText(`Com ${a}: Guerra encerrada`);

    for (const name of [b, a]) {
      if (name === a) {
        await page.goto("/faccoes");
        await card(a).click();
      }
      await page.getByRole("button", { name: `Apagar ${name}` }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Apagar" }).click();
      await expect(page).toHaveURL(/\/faccoes$/);
    }
  });
});

test.describe("facções (soldado)", () => {
  test.use(as("soldado"));
  test("lê, mas não cadastra", async ({ page }) => {
    await page.goto("/faccoes");
    await expect(page.getByRole("heading", { name: "Facções" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nova facção" })).toHaveCount(0);
  });
});

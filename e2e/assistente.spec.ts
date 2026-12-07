import { expect, test, type Page } from "@playwright/test";
import { as, day, expectImageLoaded, expectToast, FIXTURE, uid } from "./helpers";

test.describe("assistente (soldado)", () => {
  test.use(as("soldado"));

  test("abre o chat, prepara um registro no diário e só salva ao confirmar", async ({ page }) => {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Abrir o assistente" }).click();
    const panel = page.getByTestId("assistant-panel");
    await expect(panel.getByRole("heading", { name: "Assistente" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "O que eu consigo fazer no painel?" })).toBeVisible();

    await panel.getByLabel("Mensagem para o assistente").fill("anota no diário que teve perseguição");
    await panel.getByLabel("Mensagem para o assistente").press("Enter");
    const card = panel.getByTestId("assistant-action");
    await expect(card).toContainText("Registrar no diário");
    await expect(card).toContainText("Teste do assistente");

    await card.getByRole("button", { name: "Confirmar" }).click();
    await expectToast(page, "Registrado no diário");
    await expect(card).toContainText("Registrado no diário");

    await page.keyboard.press("Escape");
    await page.goto("/diario");
    await expect(page.getByTestId("diary-entry").filter({ hasText: "Teste do assistente" }).first()).toBeVisible();
  });
});


test.describe("assistente (líder)", () => {
  test.use(as("lider"));

  /** O modelo de teste entende "/ferramenta {json}" ($anexo = id da imagem anexada). */
  async function ask(page: Page, command: string) {
    const panel = page.getByTestId("assistant-panel");
    await panel.getByLabel("Mensagem para o assistente").fill(command);
    await panel.getByLabel("Mensagem para o assistente").press("Enter");
    await expect(panel.getByText("Pensando…")).toBeHidden();
    return panel.getByTestId("assistant-action").last();
  }

  test("anexa imagem, escolhe o ponto no mapa, edita com antes → depois e apaga", async ({ page }) => {
    const name = `Galpão ${uid()}`;
    await page.goto("/mapa");
    await page.getByRole("button", { name: "Abrir o assistente" }).click();
    const panel = page.getByTestId("assistant-panel");

    await panel.getByLabel("Imagens para o assistente").setInputFiles(FIXTURE.map);
    await expect(panel.getByRole("button", { name: /^Remover / })).toBeVisible();
    let card = await ask(page, '/trocar_imagem_mapa {"imagem":"$anexo","largura":1000,"altura":1000}');
    await card.getByRole("button", { name: "Confirmar" }).click();
    await expect(card).toContainText("Mapa atualizado");

    card = await ask(page, `/marcar_lugar {"nome":"${name}","categoria":"BASE"}`);
    await expect(card.getByRole("button", { name: "Confirmar" })).toBeDisabled();
    await expectImageLoaded(card.getByTestId("spot-picker").locator("img"));
    await card.getByTestId("spot-picker").click({ position: { x: 60, y: 60 } });
    await card.getByRole("button", { name: "Confirmar" }).click();
    await expect(card).toContainText("marcado no mapa");

    card = await ask(page, `/editar_lugar {"alvo":"${name}","categoria":"FUGA"}`);
    await expect(card).toContainText("Base → Rota de fuga");
    await card.getByRole("button", { name: "Confirmar" }).click();
    await expect(card).toContainText("Marcador atualizado");

    card = await ask(page, `/apagar_lugar {"alvo":"${name}"}`);
    await card.getByRole("button", { name: "Confirmar" }).click();
    await expect(card).toContainText("Marcador removido");
  });

  test("ação que redireciona fica no chat, com link para abrir", async ({ page }) => {
    const title = `Treino ${uid()}`;
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Abrir o assistente" }).click();
    const card = await ask(page, `/agendar_evento {"titulo":"${title}","tipo":"TREINO","inicio":"${day(2)}T20:00"}`);
    await card.getByRole("button", { name: "Confirmar" }).click();
    await expect(card).toContainText("Criado com sucesso");
    await expect(page).toHaveURL(/dashboard/);
    await page.setViewportSize({ width: 375, height: 800 });
    await card.getByRole("link", { name: "Abrir" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  });

  test("vários cartões: Confirmar todos salva cada um", async ({ page }) => {
    const id = uid();
    await page.goto("/fabricacao");
    await page.getByRole("button", { name: "Abrir o assistente" }).click();
    await ask(page, `/criar_item [{"nome":"Parafuso ${id}"},{"nome":"Mola ${id}"}]`);
    const panel = page.getByTestId("assistant-panel");
    await expect(panel.getByTestId("assistant-action")).toHaveCount(2);
    await panel.getByRole("button", { name: "Confirmar todos (2)" }).click();
    await expect(panel.getByText(`Parafuso ${id} cadastrado`)).toBeVisible();
    await expect(panel.getByText(`Mola ${id} cadastrado`)).toBeVisible();
  });
});

import { expect, test, type Page } from "@playwright/test";
import { FIXTURE, as, expectToast, pick, uid, uploadImages } from "./helpers";

/** Os mapas da Propulsão usam a imagem do Mapa da cidade: envia uma se o banco de teste ainda não tiver. */
async function ensureCityMap(page: Page) {
  await page.goto("/mapa");
  if (await page.getByText("O mapa ainda não foi configurado").isVisible()) {
    await page.getByRole("button", { name: /imagem do mapa/ }).click();
    const d = page.getByRole("dialog");
    await uploadImages(d, "Imagem do mapa", [FIXTURE.map]);
    await expect(d.getByText(/Tamanho detectado/)).toBeVisible();
    await d.getByRole("button", { name: "Salvar mapa" }).click();
    await expectToast(page, "Mapa atualizado");
  }
}

async function clickMap(page: Page, fx = 0.5, fy = 0.5) {
  const map = page.getByTestId("map");
  await expect(map.locator(".leaflet-image-layer")).toBeVisible();
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

test.describe("propulsão (liderança)", () => {
  test.use(as("lider"));

  test("menu tem a categoria Propulsão com as três páginas", async ({ page }) => {
    await page.goto("/propulsao/modulacao");
    await expect(page.getByRole("heading", { level: 1, name: "Mapa de modulação" })).toBeVisible();
    await expect(page.locator('a[href="/propulsao/modulacao"]').first()).toBeAttached();
    await expect(page.locator('a[href="/propulsao/mapa-tatico"]').first()).toBeAttached();
    await expect(page.locator('a[href="/propulsao/pilotos"]').first()).toBeAttached();
  });

  test("modulação: marca região com a call e treina escondendo o nome", async ({ page }) => {
    test.slow();
    const region = `Praça ${uid()}`;
    const call = `Cubo ${uid()}`;
    await ensureCityMap(page);
    await page.goto("/propulsao/modulacao");
    await page.getByRole("button", { name: "Marcar região" }).click();
    await clickMap(page, 0.4, 0.4);
    const d = page.getByRole("dialog");
    await d.getByLabel("Região").fill(region);
    await d.getByLabel("Call na rádio").fill(call);
    await d.getByRole("button", { name: "Marcar" }).click();
    await expectToast(page, `"${region}" marcado no mapa de modulação`);

    // o nome da call aparece em cima do ponto
    await expect(page.locator(".leviata-call", { hasText: call })).toBeVisible();
    await page.getByRole("list", { name: "Regiões" }).getByRole("button", { name: region }).click();
    await expect(page.getByTestId("call-name")).toContainText(call);

    // treino: some do mapa e do card até revelar
    await page.getByRole("button", { name: "Fechar" }).click();
    await page.getByRole("button", { name: "Modo treino" }).click();
    await expect(page).toHaveURL(/treino=1/);
    await expect(page.locator(".leviata-call")).toHaveCount(0);
    await page.getByRole("list", { name: "Regiões" }).getByRole("button", { name: region }).click();
    await expect(page.getByTestId("call-name")).not.toContainText(call);
    await page.getByRole("button", { name: "Revelar call" }).click();
    await expect(page.getByTestId("call-name")).toContainText(call);

    await page.getByRole("button", { name: `Remover ${region}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
    await expectToast(page, "Marcação removida");
  });

  test("mapa tático: marca beco com observação e filtra por tipo", async ({ page }) => {
    const name = `Beco ${uid()}`;
    await ensureCityMap(page);
    await page.goto("/propulsao/mapa-tatico");
    await page.getByRole("button", { name: "Marcar ponto" }).click();
    await clickMap(page, 0.6, 0.6);
    const d = page.getByRole("dialog");
    await d.getByLabel("Nome").fill(name);
    await pick(d.getByLabel("Tipo"), { label: "Beco" });
    await d.getByLabel("Observações").fill("Entrar pela direita e apagar o farol");
    await d.getByRole("button", { name: "Marcar" }).click();
    await expectToast(page, `"${name}" marcado no mapa tático`);

    const list = page.getByRole("list", { name: "Marcações" });
    await expect(list.getByRole("button", { name: name })).toBeVisible();
    await page.getByRole("group", { name: "Tipos" }).getByRole("button", { name: /Beco/ }).click();
    await expect(list.getByRole("button", { name: name })).toHaveCount(0);
    await page.getByRole("group", { name: "Tipos" }).getByRole("button", { name: /Beco/ }).click();
    await list.getByRole("button", { name: name }).click();
    await expect(page.getByTestId("pin-panel")).toContainText("Entrar pela direita");
  });

  test("desenvolvimento: ficha do piloto com função e feedback", async ({ page }) => {
    test.slow();
    await page.goto("/propulsao/pilotos");
    const row = page.getByTestId("pilot-row").filter({ hasText: "Léo Vieira" });
    if (await row.count()) {
      // de uma execução anterior: apaga para recomeçar
      await row.click();
      await page.getByRole("button", { name: "Apagar ficha de Léo Vieira" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Apagar" }).click();
      await expect(page).toHaveURL(/\/propulsao\/pilotos(\?|$)/);
    }
    await page.getByRole("button", { name: "Nova ficha" }).click();
    const d = page.getByRole("dialog");
    await pick(d.getByLabel("Piloto"), { label: "Léo Vieira" });
    await pick(d.getByLabel("Função"), { label: "P2 · Copiloto (rádio e modulação)" });
    await d.getByLabel("Pontos fortes").fill("Calma na rádio");
    await d.getByLabel("Dificuldades").fill("Perde o carro na reta");
    await d.getByLabel("Foco dos treinos").fill("Calls do centro");
    await d.getByRole("button", { name: "Criar ficha" }).click();
    await expectToast(page, "Ficha de Léo Vieira criada");

    await page.getByRole("navigation", { name: "Filtrar por função" }).getByRole("link", { name: "P2", exact: true }).click();
    await expect(page).toHaveURL(/funcao=P2/);
    await page.getByTestId("pilot-row").filter({ hasText: "Léo Vieira" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Léo Vieira" })).toBeVisible();
    await expect(page.getByText("Perde o carro na reta")).toBeVisible();

    await page.getByRole("button", { name: "Feedback" }).click();
    await page.getByRole("dialog").getByLabel("Feedback").fill("Segurou bem a fuga pelo porto");
    await page.getByRole("dialog").getByRole("button", { name: "Registrar" }).click();
    await expectToast(page, "Feedback registrado");
    await expect(page.getByTestId("pilot-feedback")).toContainText("Segurou bem a fuga pelo porto");
  });
});

test.describe("propulsão (sem permissão)", () => {
  test.use(as("soldado"));
  test("soldado fora do setor não vê as páginas", async ({ page }) => {
    for (const path of ["/propulsao/modulacao", "/propulsao/mapa-tatico", "/propulsao/pilotos"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/sem-acesso/);
    }
  });
});

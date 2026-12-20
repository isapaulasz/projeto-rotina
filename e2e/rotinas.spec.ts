/**
 * E2E: criar, editar e arquivar atividades (US02).
 */
import { expect, test } from "@playwright/test";
import { criarUsuarioESessao, injetarSessao } from "./helpers/api.js";

test.beforeEach(async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`RotinasUser_${Date.now()}`);
  await injetarSessao(page, sessaoId);
  await page.goto("/rotinas");
});

test("criar atividade diária e ver na lista", async ({ page }) => {
  await page.getByRole("button", { name: /\+ nova/i }).click();

  await page.getByLabel(/título/i).fill("Tomar remédio");
  await page.getByLabel(/horário limite/i).fill("08:00");

  // Todos os dias já vem marcado por padrão
  await page.getByRole("button", { name: /salvar/i }).click();

  await expect(page.getByText("Tomar remédio")).toBeVisible();
  await expect(page.getByText(/08:00/)).toBeVisible();
});

test("criar atividade com data única", async ({ page }) => {
  await page.getByRole("button", { name: /\+ nova/i }).click();

  await page.getByLabel(/título/i).fill("Consulta médica");
  await page.getByLabel(/horário limite/i).fill("14:00");

  // Muda para "única"
  await page.getByRole("radio", { name: /única/i }).click();
  await page.getByLabel(/data/i).fill("2027-01-15");

  await page.getByRole("button", { name: /salvar/i }).click();

  await expect(page.getByText("Consulta médica")).toBeVisible();
});

test("editar título de uma atividade", async ({ page }) => {
  // Cria
  await page.getByRole("button", { name: /\+ nova/i }).click();
  await page.getByLabel(/título/i).fill("Original");
  await page.getByLabel(/horário limite/i).fill("07:00");
  await page.getByRole("button", { name: /salvar/i }).click();
  await expect(page.getByText("Original")).toBeVisible();

  // Edita
  await page.getByRole("button", { name: /editar original/i }).click();
  const campoTitulo = page.getByLabel(/título/i);
  await campoTitulo.clear();
  await campoTitulo.fill("Atualizado");
  await page.getByRole("button", { name: /salvar/i }).click();

  await expect(page.getByText("Atualizado")).toBeVisible();
  await expect(page.getByText("Original")).not.toBeVisible();
});

test("arquivar atividade remove da lista", async ({ page }) => {
  // Cria
  await page.getByRole("button", { name: /\+ nova/i }).click();
  await page.getByLabel(/título/i).fill("Para arquivar");
  await page.getByLabel(/horário limite/i).fill("09:00");
  await page.getByRole("button", { name: /salvar/i }).click();
  await expect(page.getByText("Para arquivar")).toBeVisible();

  // Aceita confirm de arquivamento
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /arquivar para arquivar/i }).click();

  await expect(page.getByText("Para arquivar")).not.toBeVisible();
});

test("formulário sem título não envia", async ({ page }) => {
  await page.getByRole("button", { name: /\+ nova/i }).click();
  // Título vazio — o campo é required, o botão não deve criar atividade
  await page.getByLabel(/horário limite/i).fill("10:00");
  await page.getByRole("button", { name: /salvar/i }).click();

  // Ainda na tela de formulário (título required não foi preenchido)
  await expect(page.getByRole("button", { name: /salvar/i })).toBeVisible();
});

test("usuário A não vê atividades do usuário B", async ({ page, browser }) => {
  // Usuário A cria uma atividade
  await page.getByRole("button", { name: /\+ nova/i }).click();
  await page.getByLabel(/título/i).fill("Atividade Privada A");
  await page.getByLabel(/horário limite/i).fill("10:00");
  await page.getByRole("button", { name: /salvar/i }).click();
  await expect(page.getByText("Atividade Privada A")).toBeVisible();

  // Usuário B em contexto separado
  const { sessaoId: sessaoB } = await criarUsuarioESessao(`UserB_${Date.now()}`);
  const ctxB = await browser.newContext();
  const pageB = await ctxB.newPage();
  await injetarSessao(pageB, sessaoB);
  await pageB.goto("/rotinas");

  await expect(pageB.getByText("Atividade Privada A")).not.toBeVisible();
  await ctxB.close();
});

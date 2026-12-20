/**
 * E2E: teste T2 (convite no primeiro uso).
 * Variante b vê a tela de boas-vindas com convite pulável; variante a cai
 * direto em "Hoje".
 */
import { expect, test } from "@playwright/test";
import { criarUsuarioESessao, injetarSessao } from "./helpers/api.js";

test("variante t2=b sem atividades: mostra boas-vindas e permite pular", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(
    "BoasVindasB",
    `e2e_t2b_${Date.now()}`,
    "t1=b;t2=b",
  );
  await injetarSessao(page, sessaoId, "/hoje");

  await expect(page.getByRole("heading", { name: /bem-vindo/i })).toBeVisible();
  // Etapa do primeiro uso: sem barra de navegação ainda
  await expect(page.locator("nav")).toHaveCount(0);

  await page.getByRole("button", { name: /pular por agora/i }).click();

  await expect(page).toHaveURL(/\/hoje/);
  await expect(page.locator("nav")).toBeVisible();
});

test("variante t2=b: convidar leva para a tela de responsáveis", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(
    "BoasVindasConvite",
    `e2e_t2bc_${Date.now()}`,
    "t1=b;t2=b",
  );
  await injetarSessao(page, sessaoId, "/hoje");

  await expect(page.getByRole("heading", { name: /bem-vindo/i })).toBeVisible();
  await page.getByRole("button", { name: /convidar responsável agora/i }).click();

  await expect(page).toHaveURL(/\/responsaveis/);
  await expect(page.getByRole("button", { name: /convidar responsável/i }).first()).toBeVisible();
});

test("variante t2=a: cai direto em Hoje, sem boas-vindas", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(
    "SemBoasVindas",
    `e2e_t2a_${Date.now()}`,
    "t1=b;t2=a",
  );
  await injetarSessao(page, sessaoId, "/hoje");

  await expect(page.locator("nav")).toBeVisible();
  await expect(page.getByRole("heading", { name: /bem-vindo/i })).toHaveCount(0);
});

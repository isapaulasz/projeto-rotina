/**
 * E2E: convidar responsável (US05).
 * Não testa o bot Telegram de verdade, apenas o fluxo do PWA.
 */
import { expect, test } from "@playwright/test";
import { criarUsuarioESessao, injetarSessao } from "./helpers/api.js";

test("gerar link de convite exibe URL do bot", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`ConvUser_${Date.now()}`);
  // Injeta já na tela de responsáveis
  await injetarSessao(page, sessaoId, "/responsaveis");

  await page.getByRole("button", { name: /convidar responsável/i }).click();

  // Aguarda o link aparecer
  await expect(page.getByText(/t\.me\/teste_bot/i)).toBeVisible({ timeout: 6_000 });
  // Deve conter o prefixo do convite
  await expect(page.getByText(/convite_/i)).toBeVisible();
});

test("lista responsáveis convidados após convite", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`ConvList_${Date.now()}`);
  await injetarSessao(page, sessaoId, "/responsaveis");

  await page.getByRole("button", { name: /convidar responsável/i }).click();

  // O responsável criado aparece na lista com estado "convidado"
  await expect(page.getByText(/convidado/i)).toBeVisible({ timeout: 6_000 });
});

test("usuário A não pode listar responsáveis do usuário B", async () => {
  const BASE = "http://localhost:3000";
  const { sessaoId: sessaoA } = await criarUsuarioESessao(`RespA_${Date.now()}`);
  const { sessaoId: sessaoB } = await criarUsuarioESessao(`RespB_${Date.now()}`);

  // Usuário A convida responsável
  await fetch(`${BASE}/api/responsaveis/convidar`, {
    method: "POST",
    headers: { "X-Sessao-Id": sessaoA },
  });

  // Usuário B lista responsáveis — deve ver lista vazia
  const res = await fetch(`${BASE}/api/responsaveis`, {
    headers: { "X-Sessao-Id": sessaoB },
  });
  const lista = (await res.json()) as unknown[];
  expect(lista).toHaveLength(0);
});

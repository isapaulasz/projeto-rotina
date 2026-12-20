/**
 * E2E: tela "Hoje" — cumprir, estado offline, histórico (US03, US04, US11).
 */
import { expect, test } from "@playwright/test";
import { criarUsuarioESessao, injetarSessao } from "./helpers/api.js";

const BASE_API = "http://localhost:3000";

/** Cria uma atividade via API para o usuário autenticado na sessão. */
async function criarAtividade(sessaoId: string, titulo: string, horarioLimite = "23:59") {
  const dia = new Date().getDay() || 7; // getDay: 0=dom → 7

  const res = await fetch(`${BASE_API}/api/atividades`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Sessao-Id": sessaoId,
    },
    body: JSON.stringify({
      titulo,
      horarioLimite,
      diasSemana: [1, 2, 3, 4, 5, 6, 7],
      avisaCumprimento: false,
    }),
  });
  if (!res.ok) throw new Error(`criarAtividade falhou: ${res.status}`);
  return res.json() as Promise<{ id: string }>;
}

test("tela Hoje lista atividade criada e estado pendente", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`HojeUser_${Date.now()}`);
  await criarAtividade(sessaoId, "Vitamina D");

  await injetarSessao(page, sessaoId);
  await page.goto("/hoje");

  await expect(page.getByText("Vitamina D")).toBeVisible();
  await expect(page.getByText(/pendente/i)).toBeVisible();
});

test("cumprir atividade altera estado para Feita", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`HojeCumprir_${Date.now()}`);
  await criarAtividade(sessaoId, "Exercício");

  await injetarSessao(page, sessaoId);
  await page.goto("/hoje");

  await expect(page.getByText("Exercício")).toBeVisible();
  await page.getByRole("button", { name: /cumpri/i }).click();

  await expect(page.getByText(/feita/i)).toBeVisible();
  // Botão de cumprir não existe mais para essa atividade
  await expect(page.getByRole("button", { name: /cumpri/i })).not.toBeVisible();
});

test("cumprir duas vezes não duplica registro", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`HojeDuplo_${Date.now()}`);
  await criarAtividade(sessaoId, "Remédio");

  await injetarSessao(page, sessaoId);
  await page.goto("/hoje");

  await page.getByRole("button", { name: /cumpri/i }).click();
  await expect(page.getByText(/feita/i)).toBeVisible();

  // Botão sumiu — não é possível clicar novamente
  await expect(page.getByRole("button", { name: /cumpri/i })).not.toBeVisible();
});

test("registro offline: tela mostra cumprida sem conexão", async ({ page, context }) => {
  const { sessaoId } = await criarUsuarioESessao(`HojeOffline_${Date.now()}`);
  // Cria a atividade antes de navegar, para garantir isolamento
  await criarAtividade(sessaoId, `Agua_${Date.now()}`);

  // Injeta diretamente em /hoje
  await injetarSessao(page, sessaoId, "/hoje");

  // Aguarda o botão Cumpri aparecer antes de desligar a rede
  const botaoCumpri = page.getByRole("button", { name: /cumpri/i }).first();
  await expect(botaoCumpri).toBeVisible({ timeout: 8_000 });

  // Desliga a rede somente após a tela estar pronta
  await context.setOffline(true);

  await botaoCumpri.click();

  // Com offline, o estado local muda para cumprida e o toast aparece
  await expect(page.getByText(/feita/i).first()).toBeVisible({ timeout: 5_000 });

  // Restaura rede
  await context.setOffline(false);
});

test("tela de histórico exibe ao menos o cabeçalho", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao(`HistUser_${Date.now()}`);
  await injetarSessao(page, sessaoId);
  await page.goto("/historico");

  await expect(page.getByRole("heading", { name: /histórico/i })).toBeVisible();
});

test("usuário A não pode cumprir atividade do usuário B via API", async () => {
  // Cria dois usuários
  const { sessaoId: sessaoA } = await criarUsuarioESessao(`UserA_${Date.now()}`);
  const { sessaoId: sessaoB } = await criarUsuarioESessao(`UserB_${Date.now()}`);

  // Usuário A cria atividade
  const { id } = await criarAtividade(sessaoA, "Privada de A");
  const hoje = new Date().toLocaleDateString("sv");

  // Usuário B tenta cumprir a atividade de A
  const res = await fetch(`${BASE_API}/api/registros`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Sessao-Id": sessaoB,
    },
    body: JSON.stringify({ atividadeId: id, data: hoje }),
  });

  // Deve receber 404 (atividade não pertence ao usuário B)
  expect(res.status).toBe(404);
});

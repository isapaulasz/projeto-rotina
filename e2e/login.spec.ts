/**
 * E2E: fluxo de login e proteção de sessão (US01).
 *
 * Estes testes não testam o bot do Telegram de verdade — verificam apenas
 * o que o PWA exibe e o comportamento do polling com sessão injetada via
 * endpoint interno.
 */
import { expect, test } from "@playwright/test";
import { criarUsuarioESessao, injetarSessao } from "./helpers/api.js";

test("tela de login exibe botão Entrar com Telegram", async ({ page }) => {
  await page.goto("/hoje");
  // Sem sessão → tela de login
  await expect(page.getByRole("button", { name: /entrar com telegram/i })).toBeVisible();
});

test("sessão injetada redireciona para /hoje", async ({ page }) => {
  const { sessaoId } = await criarUsuarioESessao("LoginTeste");
  await injetarSessao(page, sessaoId);

  await expect(page).toHaveURL(/\/hoje/);
  // NavBar visível confirma que está autenticado
  await expect(page.locator("nav")).toBeVisible();
});

test("sessão inválida exibe tela de login", async ({ page }) => {
  await page.goto("/hoje");
  await page.evaluate(() => localStorage.setItem("sessao_id", "sessao-inexistente"));
  await page.reload();

  await expect(page.getByRole("button", { name: /entrar com telegram/i })).toBeVisible();
});

test("clicar em Entrar com Telegram gera URL do bot e mostra spinner", async ({ page }) => {
  // Intercepta a rota de iniciar para não abrir janela externa
  await page.route("/api/auth/iniciar", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        codigo: "abc123",
        urlBot: "https://t.me/teste_bot?start=abc123",
      }),
    });
  });
  // Impede a abertura de nova aba do bot
  await page.addInitScript(() => {
    window.open = () => null;
  });

  await page.goto("/hoje");
  await page.getByRole("button", { name: /entrar com telegram/i }).click();

  // Spinner ou texto de "abrindo o bot" confirma que entrou no estado aguardando
  await expect(page.getByText(/abrindo o bot|aguardando/i)).toBeVisible();
});

test("sair limpa sessão e volta para login", async ({ browser }) => {
  // Usa contexto fresh para não herdar o addInitScript de injetarSessao
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  try {
    const { sessaoId } = await criarUsuarioESessao("LogoutTeste");

    // Injeta sessão manualmente (sem addInitScript que persistiria)
    await page.goto("http://localhost:5173/hoje");
    await page.evaluate((id) => localStorage.setItem("sessao_id", id), sessaoId);
    await page.reload();
    await page.waitForSelector("nav", { timeout: 10_000 });

    // Logout: invalida no servidor e limpa o localStorage
    await page.evaluate(async (id) => {
      await fetch("/api/auth/sair", {
        method: "POST",
        headers: { "X-Sessao-Id": id },
      });
      localStorage.removeItem("sessao_id");
    }, sessaoId);

    await page.reload();

    await expect(page.getByRole("button", { name: /entrar com telegram/i })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

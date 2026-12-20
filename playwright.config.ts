/**
 * Configuração Playwright para testes de ponta a ponta.
 * Sobe o servidor de API e o dev-server do PWA antes dos testes.
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false, // banco SQLite em memória não suporta escrita paralela
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],

  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], headless: true },
    },
  ],

  webServer: [
    {
      // Servidor de API em modo de teste (bot polling desabilitado)
      command: "pnpm --filter @rotina/server dev",
      url: "http://localhost:3000/health",
      reuseExistingServer: !process.env.CI,
      timeout: 20_000,
      env: {
        NODE_ENV: "test",
        PORT: "3000",
        BOT_USERNAME: "teste_bot",
        TELEGRAM_BOT_TOKEN: "0000000000:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        FUSO_PADRAO: "America/Belem",
        DB_PATH: "dados/rotina-e2e.sqlite",
      },
    },
    {
      // PWA dev server (proxied para o servidor)
      command: "pnpm --filter @rotina/web dev --port 5173",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env.CI,
      timeout: 25_000,
    },
  ],
});

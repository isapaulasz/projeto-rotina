/**
 * Helpers para os testes E2E:
 * - criarUsuarioESessao: cria usuário + sessão válida direto no banco via endpoint
 *   interno, retornando o sessaoId para injetar no localStorage.
 * - injetarSessao: salva o sessaoId no localStorage do contexto Playwright.
 */
import type { Page } from "@playwright/test";

const BASE_API = "http://localhost:3000";
const BASE_WEB = "http://localhost:5173";

export interface UsuarioTeste {
  sessaoId: string;
  usuarioId: string;
}

/** Registra um usuário via endpoint de teste e devolve a sessão. */
export async function criarUsuarioESessao(
  nome = "Teste E2E",
  chatTelegram = `e2e_${Date.now()}`,
  varianteAb?: string,
): Promise<UsuarioTeste> {
  const res = await fetch(`${BASE_API}/api/interno/criar-usuario-teste`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(varianteAb ? { nome, chatTelegram, varianteAb } : { nome, chatTelegram }),
  });
  if (!res.ok) throw new Error(`criar-usuario-teste falhou: ${res.status} ${await res.text()}`);
  return res.json() as Promise<UsuarioTeste>;
}

/**
 * Injeta a sessão no localStorage e navega para o destino.
 * Usa addInitScript para garantir que o localStorage esteja preenchido
 * antes que o React monte, evitando race conditions com a leitura do useState.
 */
export async function injetarSessao(
  page: Page,
  sessaoId: string,
  destino = "/hoje",
): Promise<void> {
  // Injeta o sessaoId antes de qualquer script da página
  await page.addInitScript((id) => {
    localStorage.setItem("sessao_id", id);
  }, sessaoId);

  // Navega diretamente para o destino usando URL absoluta para evitar
  // qualquer ambiguidade de baseURL em workers paralelos
  await page.goto(`${BASE_WEB}${destino}`, { waitUntil: "domcontentloaded" });

  // Aguarda o app montar: barra de navegação (sessão normal) ou tela de
  // boas-vindas (variante t2=b do teste T2, ainda sem NavBar).
  await page.waitForSelector('nav, [data-tela="boas-vindas"]', { timeout: 10_000 });
}

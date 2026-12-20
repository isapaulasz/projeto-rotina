/**
 * Regressão do Funnel: a raiz da URL pública precisa servir o PWA construído
 * (era o 404 relatado ao abrir o link `.ts.net`). /api desconhecida segue 404.
 */
import { describe, expect, it } from "vitest";
import { caminhoDist, criarApp } from "../src/http/index.js";
import { criarDbTeste } from "./helpers/db.js";

const distExiste = caminhoDist() !== null;

describe("serviço do PWA pelo servidor do PC", () => {
  it("GET / devolve o index.html do PWA construído", async (ctx) => {
    if (!distExiste) return ctx.skip();
    const app = criarApp(criarDbTeste() as never);
    const resposta = await app.request("/");
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("content-type")).toContain("text/html");
    const corpo = await resposta.text();
    expect(corpo).toContain('id="root"');
  });

  it("rota de navegação desconhecida cai no index.html (SPA)", async (ctx) => {
    if (!distExiste) return ctx.skip();
    const app = criarApp(criarDbTeste() as never);
    const resposta = await app.request("/historico");
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("content-type")).toContain("text/html");
  });

  it("rota /api inexistente continua 404 de JSON, não index.html", async () => {
    const app = criarApp(criarDbTeste() as never);
    const resposta = await app.request("/api/rota-que-nao-existe");
    expect(resposta.status).toBe(404);
    const corpo = await resposta.text();
    expect(corpo).not.toContain('id="root"');
  });
});

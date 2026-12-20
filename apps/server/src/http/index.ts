import { existsSync } from "node:fs";
/**
 * Fábrica da aplicação HTTP no PC — delega ao pacote compartilhado `@rotina/api`
 * e acrescenta o que é próprio do ambiente local: servir os arquivos do PWA
 * construídos em `apps/web/dist` (o Vite só existe em desenvolvimento).
 *
 * Mantém a assinatura anterior (`criarApp(db, notif, bot)`) usada pelos testes.
 */
import { readFile, stat } from "node:fs/promises";
import { join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { type EntradaApp, criarApp as criarAppCompartilhada } from "@rotina/api";
import type { Hono } from "hono";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** Caminhos candidatos à pasta dist do PWA, válidos partindo de qualquer cwd. */
function candidatosDist(): string[] {
  const aqui = fileURLToPath(new URL(".", import.meta.url)); // apps/server/src/http/
  const cwd = process.cwd();
  return [
    join(aqui, "..", "..", "..", "web", "dist"), // rotina/apps/web/dist
    join(cwd, "dist"), // cwd = apps/web
    join(cwd, "web", "dist"),
    join(cwd, "..", "web", "dist"), // cwd = apps/server
    join(cwd, "apps", "web", "dist"), // cwd = raiz do monorepo
  ];
}

/** Devolve a pasta dist existente ou null (PWA ainda não construído). */
export function caminhoDist(): string | null {
  for (const candidato of candidatosDist()) {
    if (existsSync(join(candidato, "index.html"))) return candidato;
  }
  return null;
}

async function responderArquivo(caminho: string): Promise<Response> {
  const conteudo = await readFile(caminho);
  const tipo = MIME[extnameDe(caminho)] ?? "application/octet-stream";
  return new Response(new Uint8Array(conteudo), {
    status: 200,
    headers: { "content-type": tipo, "cache-control": "no-cache" },
  });
}

function extnameDe(caminho: string): string {
  const ponto = caminho.lastIndexOf(".");
  const barra = caminho.lastIndexOf(sep);
  return ponto > barra ? caminho.slice(ponto) : "";
}

/** Anexa o serviço de arquivos estáticos do PWA (com fallback SPA). */
function servirPwa(app: Hono): void {
  const dist = caminhoDist();
  if (!dist) {
    console.warn(
      "[pwa] apps/web/dist não encontrado — rode `pnpm --filter @rotina/web build` " +
        "para que a URL do Funnel sirva o aplicativo. /health e /api continuam funcionando.",
    );
    return;
  }
  app.get("*", async (c) => {
    const url = new URL(c.req.url);
    let caminho = decodeURIComponent(url.pathname);
    if (caminho.startsWith("/api") || caminho.startsWith("/bot")) {
      return c.notFound(); // rotas de API inexistentes continuam 404 de JSON
    }
    caminho = normalize(caminho).replaceAll("\\", "/");
    if (caminho.includes("/../") || caminho.includes("..")) {
      return c.notFound();
    }
    if (caminho === "/" || caminho === "") caminho = "/index.html";
    const alvo = join(dist, caminho);
    try {
      const infos = await stat(alvo);
      if (infos.isDirectory()) {
        return await responderArquivo(join(alvo, "index.html"));
      }
      return await responderArquivo(alvo);
    } catch {
      // SPA: qualquer rota de navegação cai no index.html do PWA.
      try {
        return await responderArquivo(join(dist, "index.html"));
      } catch {
        return c.notFound();
      }
    }
  });
}

export function criarApp(
  db: unknown,
  notificador?: unknown,
  bot?: unknown,
  cfg?: EntradaApp["cfg"],
): Hono {
  const app = criarAppCompartilhada({ db, notificador, bot, cfg });
  servirPwa(app);
  return app;
}

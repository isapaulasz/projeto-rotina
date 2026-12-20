/**
 * Ponto de entrada do servidor no PC.
 *
 * Fase 7: toda a lógica de API, bot e agendamento vem do pacote compartilhado
 * `@rotina/api`, o mesmo código que roda no Cloudflare Workers. Aqui ficam só
 * as partes próprias do PC: arquivo SQLite, PM2, backup diário, heartbeat
 * externo e recebimento do Telegram por consulta periódica.
 */
import "dotenv/config";
import { mkdirSync } from "node:fs";
import { serve } from "@hono/node-server";
import { TelegramFetch, configPadrao, sqlDe } from "@rotina/api";
import { criarBot } from "./bot/index.js";
import { NotificadorTelegram } from "./bot/notificador.js";
import { getDb } from "./db/index.js";
import { migrar } from "./db/migrar.js";
import { RepositorioDB } from "./db/repositorio.js";
import { criarApp } from "./http/index.js";
import { iniciarAgenda } from "./jobs/agenda.js";
import { iniciarHeartbeat } from "./jobs/heartbeat.js";

const PORT = Number(process.env.PORT ?? 3000);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) {
  console.error("TELEGRAM_BOT_TOKEN não definido. Configure o arquivo .env.");
  process.exit(1);
}

// Garante a pasta de dados e o banco
mkdirSync("dados", { recursive: true });
const db = getDb();
migrar(db);
const sql = sqlDe(db);

// Telegram (envio por HTTP; recebimento por polling)
const telegram = new TelegramFetch(TOKEN, {
  baseUrl: process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org",
});
const bot = criarBot(TOKEN, db);
const notif = new NotificadorTelegram(sql, telegram, configPadrao().appUrl);

// HTTP
const app = criarApp(db, notif, bot);
serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`[server] ouvindo em http://localhost:${info.port}`);
});

// Agendador (passa db para detectar queda e manter heartbeat local)
const repo = new RepositorioDB(db);
iniciarAgenda(repo, notif, db);

// Heartbeat externo (monitor de disponibilidade)
iniciarHeartbeat();

// Recebimento do Telegram — desligado em modo de teste para não exigir token real
if (process.env.NODE_ENV === "test") {
  console.log("[bot] modo de teste: polling desabilitado");
} else {
  void bot.start({
    onStart: (info) => console.log(`[bot] @${info.username} online (polling)`),
  });
}

// Encerramento gracioso
const encerrar = async () => {
  console.log("[server] encerrando…");
  await bot.stop();
  process.exit(0);
};
process.on("SIGINT", () => void encerrar());
process.on("SIGTERM", () => void encerrar());

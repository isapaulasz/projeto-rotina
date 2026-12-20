/**
 * Regressão da fase 7: montar o app com o `BotServidor` do PC
 * (`{ api: TelegramFetch, start, stop }`) não pode lançar erro no
 * `telegramDe`. Era a falha ao subir `pnpm --filter @rotina/server dev`.
 */
import { describe, expect, it } from "vitest";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { criarApp } from "../src/http/index.js";
import { criarDbTeste } from "./helpers/db.js";

function botServidorFalso() {
  const api = {
    enviarMensagem: async () => {},
    enviarFoto: async () => ({ fileId: "F1" }),
    editarTexto: async () => {},
    removerTeclado: async () => {},
    responderCallback: async () => {},
  };
  return { api, start: async () => {}, stop: async () => {} };
}

describe("montagem do app com BotServidor", () => {
  it("criarApp(db, notificador, bot) sobe e responde /health e 401 sem sessão", async () => {
    const db = criarDbTeste();
    const bot = botServidorFalso();
    const notif = new NotificadorTelegram(bot.api, db as never);
    const app = criarApp(db as never, notif, bot as never);

    const saude = await app.request("/health");
    expect(saude.status).toBe(200);

    const semSessao = await app.request("/api/atividades");
    expect(semSessao.status).toBe(401);
  });
});

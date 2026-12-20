/**
 * Bot no PC: cliente Telegram via HTTP e recebimento por consulta periódica.
 * Os handlers vivem no pacote compartilhado (`@rotina/api`), iguais aos do
 * webhook no Workers.
 */
import {
  type PollingTelegram,
  TelegramFetch,
  configPadrao,
  iniciarPollingTelegram,
  processarAtualizacao,
  sqlDe,
} from "@rotina/api";

export interface BotServidor {
  api: TelegramFetch;
  start(opcoes?: { onStart?: (info: { username: string }) => void }): Promise<void>;
  stop(): Promise<void>;
}

export function criarBot(token: string, db: unknown): BotServidor {
  const telegram = new TelegramFetch(token);
  const sql = sqlDe(db);
  const cfg = configPadrao();
  let polling: PollingTelegram | null = null;

  return {
    api: telegram,
    async start(opcoes = {}) {
      polling = iniciarPollingTelegram(
        token,
        (atualizacao) => processarAtualizacao(sql, telegram, cfg, atualizacao),
        {
          desabilitado: cfg.modoTeste,
          baseUrl: telegramBasePadrao(),
          fetchFn: fetch.bind(globalThis),
        },
      );
      opcoes.onStart?.({ username: process.env.BOT_USERNAME ?? "bot" });
    },
    async stop() {
      polling?.parar();
    },
  };
}

function telegramBasePadrao(): string {
  return process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org";
}

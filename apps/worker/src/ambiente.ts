import {
  type Config,
  NotificadorTelegram,
  RepositorioSql,
  SqlD1,
  TelegramFetch,
  criarApp,
  garantirEsquema,
} from "@rotina/api";
/**
 * Montagem do ambiente do Worker a partir dos bindings.
 * Espelha a inicialização do servidor no PC, trocando SQLite por D1 e
 * polling por webhook.
 */
import { relogioReal, verificarVencidas } from "@rotina/core";
import type { Hono } from "hono";

export interface EnvWorker {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string;
  BOT_USERNAME: string;
  APP_URL?: string;
  WEBHOOK_SEGREDO: string;
  MONITOR_URL?: string;
  TELEGRAM_API_BASE?: string;
  FUSO_PADRAO?: string;
}

export interface AmbienteWorker {
  app: Hono;
  sql: SqlD1;
  repo: RepositorioSql;
  notif: NotificadorTelegram;
  telegram: TelegramFetch;
  cfg: Config;
}

export interface OpcoesAmbiente {
  /** fetch injetável — usado nos testes para capturar as chamadas ao Telegram. */
  fetchFn?: typeof fetch;
}

// O esquema é garantido uma vez por isolado (declarações idempotentes).
let promessaEsquema: Promise<void> | null = null;

export async function criarAmbiente(
  env: EnvWorker,
  opcoes: OpcoesAmbiente = {},
): Promise<AmbienteWorker> {
  const sql = new SqlD1(env.DB);
  if (!promessaEsquema) {
    promessaEsquema = garantirEsquema(sql).catch((erro) => {
      promessaEsquema = null; // deixa a próxima requisição tentar de novo
      throw erro;
    });
  }
  await promessaEsquema;

  const telegram = new TelegramFetch(env.TELEGRAM_BOT_TOKEN, {
    baseUrl: env.TELEGRAM_API_BASE ?? "https://api.telegram.org",
    fetchFn: opcoes.fetchFn,
  });
  const notif = new NotificadorTelegram(sql, telegram, env.APP_URL);
  const repo = new RepositorioSql(sql);
  const cfg: Config = {
    botUsername: env.BOT_USERNAME,
    appUrl: env.APP_URL ?? "https://rotina.workers.dev",
    fusoPadrao: env.FUSO_PADRAO ?? "America/Belem",
    modoTeste: false,
    webhookSegredo: env.WEBHOOK_SEGREDO,
  };
  const app = criarApp({ sql, telegram, cfg });
  return { app, sql, repo, notif, telegram, cfg };
}

/** Uma volta do agendador — chamada pelo Cron Trigger a cada minuto. */
export async function rodarCiclo(
  env: EnvWorker,
  agora = relogioReal(),
  opcoes: OpcoesAmbiente = {},
): Promise<{
  lembretes: number;
  descumprimentos: number;
  falhas: number;
}> {
  const { sql, repo, notif } = await criarAmbiente(env, opcoes);
  const resumo = await verificarVencidas(repo, notif, agora);
  if (env.MONITOR_URL) {
    try {
      await fetch(env.MONITOR_URL, { signal: AbortSignal.timeout(5_000) });
    } catch {
      // monitor indisponível: não deve derrubar o ciclo
    }
  }
  return resumo;
}

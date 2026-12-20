/**
 * Registra a janela em que o programa ficou fora do ar.
 *
 * Estratégia:
 *   - Ao iniciar, lê o último heartbeat gravado no banco (tabela `heartbeats`).
 *   - Se o intervalo entre o último heartbeat e agora for maior que 2 minutos,
 *     houve uma queda; loga no console com início e duração exatas.
 *   - Atualiza o heartbeat a cada 60 s para que a próxima inicialização
 *     consiga calcular a janela.
 *
 * A tabela `heartbeats` tem uma única linha (id = 'singleton').
 */
import type { Db } from "../db/index.js";

const INTERVALO_MS = 60_000;
const TOLERANCIA_QUEDA_MS = 2 * INTERVALO_MS; // 2 min sem heartbeat = queda

let _intervalo: NodeJS.Timeout | null = null;

function getDb(db: Db) {
  return db.$client as import("better-sqlite3").Database;
}

function garantirTabela(db: Db) {
  getDb(db).exec(`
    CREATE TABLE IF NOT EXISTS heartbeats (
      id TEXT PRIMARY KEY,
      em INTEGER NOT NULL
    )
  `);
}

function lerUltimo(db: Db): number | null {
  const row = getDb(db).prepare("SELECT em FROM heartbeats WHERE id = 'singleton'").get() as
    | { em: number }
    | undefined;
  return row?.em ?? null;
}

function gravarAgora(db: Db, agora: number) {
  getDb(db)
    .prepare(
      "INSERT INTO heartbeats (id, em) VALUES ('singleton', ?) ON CONFLICT(id) DO UPDATE SET em = excluded.em",
    )
    .run(agora);
}

/** Chama na inicialização. Devolve a duração da queda em ms (0 se não houve). */
export function detectarQueda(db: Db): number {
  garantirTabela(db);
  const agora = Date.now();
  const ultimo = lerUltimo(db);

  let duracao = 0;
  if (ultimo !== null) {
    duracao = agora - ultimo;
    if (duracao > TOLERANCIA_QUEDA_MS) {
      const inicio = new Date(ultimo).toISOString();
      const minutos = Math.round(duracao / 60_000);
      console.warn(
        `[queda] programa ficou fora do ar por ~${minutos} min (desde ${inicio}). Avisos perdidos serão enviados com marca 'detectado com atraso'.`,
      );
    } else {
      duracao = 0; // reinício rápido, não conta como queda
    }
  }

  gravarAgora(db, agora);
  return duracao;
}

/** Inicia o laço que atualiza o heartbeat a cada 60 s. */
export function iniciarHeartbeatLocal(db: Db): void {
  if (_intervalo) return;
  _intervalo = setInterval(() => {
    try {
      gravarAgora(db, Date.now());
    } catch (err) {
      console.error("[heartbeat-local] erro ao gravar:", err);
    }
  }, INTERVALO_MS);
}

export function pararHeartbeatLocal(): void {
  if (_intervalo) {
    clearInterval(_intervalo);
    _intervalo = null;
  }
}

/**
 * Cria todas as tabelas se ainda não existem — declarações compartilhadas
 * com o D1 do Workers (fase 7). Execução síncrona no SQLite local.
 */
import { DECLARACOES_ESQUEMA } from "@rotina/api";
import type { Db } from "./index.js";

export function migrar(db: Db) {
  const sq = db.$client as import("better-sqlite3").Database;
  for (const declaracao of DECLARACOES_ESQUEMA) {
    sq.exec(`${declaracao};`);
  }
}

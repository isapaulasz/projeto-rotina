/**
 * Cria um banco SQLite em memória para cada teste.
 */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrar } from "../../src/db/migrar.js";
import * as schema from "../../src/db/schema.js";

export function criarDbTeste() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrar(db as any);
  return db;
}

export type DbTeste = ReturnType<typeof criarDbTeste>;

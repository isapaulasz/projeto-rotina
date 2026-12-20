/**
 * Binding D1 simulado sobre better-sqlite3 em memória.
 * Reproduz a forma de uso que o adaptador SqlD1 faz do binding:
 * prepare(sql).bind(...params).all() / .run().
 */
import Database from "better-sqlite3";

interface ResultadoAll<T> {
  results?: T[];
}
interface ResultadoRun {
  meta?: { changes?: number };
}

export function criarD1Falso(ddl: string[]): {
  binding: {
    prepare(sql: string): {
      bind(...params: unknown[]): {
        all(): Promise<ResultadoAll<Record<string, unknown>>>;
        run(): Promise<ResultadoRun>;
      };
    };
  };
  cliente: Database.Database;
} {
  const cliente = new Database(":memory:");
  cliente.pragma("foreign_keys = ON");
  for (const declaracao of ddl) cliente.exec(declaracao);

  const binding = {
    prepare(sql: string) {
      const stmt = cliente.prepare(sql);
      return {
        bind(...params: unknown[]) {
          return {
            async all() {
              const rows = stmt.all(...params) as Record<string, unknown>[];
              return { results: rows };
            },
            async run() {
              const info = stmt.run(...params);
              return { meta: { changes: Number(info.changes ?? 0) } };
            },
          };
        },
      };
    },
  };
  return { binding, cliente };
}

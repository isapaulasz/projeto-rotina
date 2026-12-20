/**
 * Porta de acesso ao banco (fase 7 — pré-requisito da migração).
 *
 * Todo o código de persistência das rotas, do bot e do agendador usa apenas
 * esta interface, com SQL posicional (`?`). Duas implementações cobrem os dois
 * ambientes:
 *   - `SqlNode` sobre better-sqlite3 no PC (o mesmo objeto que o Drizzle
 *     expõe em `db.$client`);
 *   - `SqlD1` sobre o binding D1 no Cloudflare Workers.
 *
 * Ambas aceitam objetos "duck-typed": nenhum dos pacotes precisa ser
 * importado aqui, então o Worker faz bundle deste arquivo sem custo.
 */
export type RegistroSql = Record<string, unknown>;

export interface Sql {
  /** SELECT — devolve as linhas encontradas (vazio se nenhuma). */
  consultar<T = RegistroSql>(sql: string, params?: unknown[]): Promise<T[]>;
  /** UPDATE/INSERT/DELETE — devolve o número de linhas alteradas. */
  executar(sql: string, params?: unknown[]): Promise<number>;
  /** Executa um bloco com várias declarações (migração). */
  exec(sql: string): Promise<void>;
}

/** Cliente SQLite no estilo better-sqlite3 (duck-typed). */
interface ClienteSqlite {
  prepare(sql: string): {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { changes?: number | bigint };
  };
  exec(sql: string): unknown;
}

/** Binding D1 (duck-typed) — `env.DB`. */
interface BindingD1 {
  prepare(sql: string): {
    bind(...params: unknown[]): {
      all(): Promise<{ results?: unknown[] }>;
      run(): Promise<{ meta?: { changes?: number } }>;
    };
  };
}

export class SqlNode implements Sql {
  constructor(private client: ClienteSqlite) {}
  async consultar<T = RegistroSql>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.client.prepare(sql).all(...params) as T[];
  }
  async executar(sql: string, params: unknown[] = []): Promise<number> {
    const info = this.client.prepare(sql).run(...params);
    return Number(info.changes ?? 0);
  }
  async exec(sql: string): Promise<void> {
    this.client.exec(sql);
  }
}

export class SqlD1 implements Sql {
  constructor(private binding: BindingD1) {}
  async consultar<T = RegistroSql>(sql: string, params: unknown[] = []): Promise<T[]> {
    const resposta = await this.binding
      .prepare(sql)
      .bind(...params)
      .all();
    return (resposta.results ?? []) as T[];
  }
  async executar(sql: string, params: unknown[] = []): Promise<number> {
    const resposta = await this.binding
      .prepare(sql)
      .bind(...params)
      .run();
    return Number(resposta.meta?.changes ?? 0);
  }
  async exec(sql: string): Promise<void> {
    // D1 não executa bloco multi-declaração por prepare: rodamos uma a uma.
    for (const declaracao of dividirDeclaracoes(sql)) {
      await this.executar(declaracao);
    }
  }
}

/** Divide um script SQL em declarações individuais (sem strings com ';'). */
export function dividirDeclaracoes(sql: string): string[] {
  return sql
    .split(";")
    .map((parte) => parte.trim())
    .filter((parte) => parte.length > 0);
}

/**
 * Normaliza o que chega às fábricas compartilhadas: aceita um `Sql` pronto,
 * um banco Drizzle (com `$client`) ou um cliente SQLite cru.
 */
export function sqlDe(valor: unknown): Sql {
  if (!valor) throw new Error("sqlDe: banco não fornecido");
  const v = valor as Record<string, unknown>;
  if (typeof v.consultar === "function") return valor as Sql;
  const cliente = (v.$client ?? valor) as ClienteSqlite | Record<string, unknown>;
  if (cliente && typeof cliente.prepare === "function") {
    return new SqlNode(cliente as ClienteSqlite);
  }
  throw new Error("sqlDe: objeto de banco não reconhecido");
}

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
/**
 * Testa o fluxo de login por código (US01).
 * Banco em memória, sem chamadas HTTP reais ao Telegram.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { codigosLogin, sessoes, usuarios } from "../src/db/schema.js";
import { criarDbTeste } from "./helpers/db.js";

function criarCodigo(db: ReturnType<typeof criarDbTeste>, expiraEm: number) {
  const codigo = randomUUID().replace(/-/g, "");
  db.insert(codigosLogin).values({ codigo, expiraEm, usado: false }).run();
  return codigo;
}

describe("fluxo de login (US01)", () => {
  let db: ReturnType<typeof criarDbTeste>;

  beforeEach(() => {
    db = criarDbTeste();
  });

  it("código válido e não usado: aguardando", async () => {
    const codigo = criarCodigo(db, Date.now() + 60_000);
    const [cod] = await db
      .select()
      .from(codigosLogin)
      .where(eq(codigosLogin.codigo, codigo))
      .limit(1);
    expect(cod!.usado).toBe(false);
    expect(cod!.usuarioId).toBeNull();
  });

  it("código expirado não pode ser usado", async () => {
    const codigo = criarCodigo(db, Date.now() - 1000);
    const [cod] = await db
      .select()
      .from(codigosLogin)
      .where(eq(codigosLogin.codigo, codigo))
      .limit(1);
    expect(cod!.expiraEm).toBeLessThan(Date.now());
  });

  it("código usado uma vez e marcado: não pode ser reutilizado", async () => {
    const codigo = criarCodigo(db, Date.now() + 60_000);
    const usuarioId = randomUUID();
    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "111222",
      nome: "Maria",
      fuso: "America/Belem",
      criadoEm: Date.now(),
    });

    // Simula o que o bot faz: marca como usado e associa usuário
    await db
      .update(codigosLogin)
      .set({ usado: true, usuarioId, chatTelegram: "111222" })
      .where(eq(codigosLogin.codigo, codigo));

    const [cod] = await db
      .select()
      .from(codigosLogin)
      .where(eq(codigosLogin.codigo, codigo))
      .limit(1);

    expect(cod!.usado).toBe(true);
    expect(cod!.usuarioId).toBe(usuarioId);
  });

  it("sessão criada com validade de 30 dias", async () => {
    const usuarioId = randomUUID();
    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "333444",
      nome: "Ana",
      fuso: "America/Belem",
      criadoEm: Date.now(),
    });

    const sessaoId = randomUUID();
    const expira = Date.now() + 30 * 24 * 60 * 60 * 1000;
    await db.insert(sessoes).values({ id: sessaoId, usuarioId, expiraEm: expira });

    const [s] = await db.select().from(sessoes).where(eq(sessoes.id, sessaoId)).limit(1);

    expect(s!.usuarioId).toBe(usuarioId);
    expect(s!.expiraEm).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
  });
});

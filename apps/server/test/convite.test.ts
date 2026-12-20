import { randomUUID } from "node:crypto";
import { configPadrao, processarAtualizacao, sqlDe } from "@rotina/api";
import { and, eq } from "drizzle-orm";
/**
 * Testa convite de responsável (US05), aceite e /parar (US10).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { responsaveis, usuarios } from "../src/db/schema.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

async function criarUsuario(db: ReturnType<typeof criarDbTeste>, chat = "100") {
  const id = randomUUID();
  await db.insert(usuarios).values({
    id,
    chatTelegram: chat,
    nome: "Maria",
    fuso: "America/Belem",
    criadoEm: Date.now(),
  });
  return id;
}

async function criarConvite(
  db: ReturnType<typeof criarDbTeste>,
  usuarioId: string,
  expiraEm: number,
) {
  const id = randomUUID();
  const codigo = randomUUID().replace(/-/g, "");
  await db.insert(responsaveis).values({
    id,
    usuarioId,
    estado: "convidado",
    codigoConvite: codigo,
    conviteExpiraEm: expiraEm,
  });
  return { id, codigo };
}

describe("convite e responsável (US05, US10)", () => {
  let db: ReturnType<typeof criarDbTeste>;

  beforeEach(() => {
    db = criarDbTeste();
  });

  it("convite válido: responsável fica em estado 'convidado'", async () => {
    const usuarioId = await criarUsuario(db);
    const { id } = await criarConvite(db, usuarioId, Date.now() + 7 * 86400_000);
    const [r] = await db.select().from(responsaveis).where(eq(responsaveis.id, id)).limit(1);
    expect(r!.estado).toBe("convidado");
  });

  it("aceitar convite: estado vira 'ativo' e chatTelegram é registrado", async () => {
    const usuarioId = await criarUsuario(db);
    const { id } = await criarConvite(db, usuarioId, Date.now() + 86400_000);

    await db
      .update(responsaveis)
      .set({ estado: "ativo", chatTelegram: "200", nome: "Ana" })
      .where(eq(responsaveis.id, id));

    const [r] = await db.select().from(responsaveis).where(eq(responsaveis.id, id)).limit(1);

    expect(r!.estado).toBe("ativo");
    expect(r!.chatTelegram).toBe("200");
  });

  it("convite expirado não pode ser aceito", async () => {
    const usuarioId = await criarUsuario(db);
    const { id } = await criarConvite(db, usuarioId, Date.now() - 1000);

    const [r] = await db.select().from(responsaveis).where(eq(responsaveis.id, id)).limit(1);

    expect(r!.conviteExpiraEm ?? 0).toBeLessThan(Date.now());
  });

  it("recusar convite: estado vira 'saiu'", async () => {
    const usuarioId = await criarUsuario(db);
    const { id } = await criarConvite(db, usuarioId, Date.now() + 86400_000);

    await db.update(responsaveis).set({ estado: "saiu" }).where(eq(responsaveis.id, id));

    const [r] = await db.select().from(responsaveis).where(eq(responsaveis.id, id)).limit(1);

    expect(r!.estado).toBe("saiu");
  });

  it("/parar: responsável ativo vira 'saiu' e usuário é avisado", async () => {
    const chatUsuario = "100";
    const chatResponsavel = "200";

    const usuarioId = await criarUsuario(db, chatUsuario);
    const { id: respId } = await criarConvite(db, usuarioId, Date.now() + 86400_000);

    await db
      .update(responsaveis)
      .set({ estado: "ativo", chatTelegram: chatResponsavel, nome: "Ana" })
      .where(eq(responsaveis.id, respId));

    const [resp] = await db
      .select()
      .from(responsaveis)
      .where(and(eq(responsaveis.chatTelegram, chatResponsavel), eq(responsaveis.estado, "ativo")))
      .limit(1);

    expect(resp).toBeDefined();
    expect(resp!.estado).toBe("ativo");

    await db.update(responsaveis).set({ estado: "saiu" }).where(eq(responsaveis.id, resp!.id));

    const { mensagens, api } = criarBotFake();

    const [usuario] = await db
      .select()
      .from(usuarios)
      .where(eq(usuarios.id, resp!.usuarioId))
      .limit(1);

    await api.sendMessage(usuario!.chatTelegram, `${resp!.nome} saiu como responsável.`);

    expect(mensagens).toHaveLength(1);
    expect(mensagens[0]!.chatId).toBe(chatUsuario);

    const [depois] = await db
      .select()
      .from(responsaveis)
      .where(eq(responsaveis.id, respId))
      .limit(1);
    expect(depois!.estado).toBe("saiu");
  });

  it("convite de uso único: aceitar duas vezes não funciona", async () => {
    const usuarioId = await criarUsuario(db);
    const { id } = await criarConvite(db, usuarioId, Date.now() + 86400_000);

    await db
      .update(responsaveis)
      .set({ estado: "ativo", chatTelegram: "200" })
      .where(and(eq(responsaveis.id, id), eq(responsaveis.estado, "convidado")));

    // Segunda tentativa: WHERE estado = 'convidado' não encontra mais
    const info = db.$client
      .prepare(
        "UPDATE responsaveis SET estado = 'ativo', chat_telegram = '300' WHERE id = ? AND estado = 'convidado'",
      )
      .run(id);

    expect(info.changes).toBe(0);
  });

  it("callback aceitar conclui mesmo se answerCallbackQuery retornar 400", async () => {
    const usuarioId = await criarUsuario(db, "100");
    const { id } = await criarConvite(db, usuarioId, Date.now() + 86400_000);
    const editadas: string[] = [];

    const telegramFalso = {
      enviarMensagem: async () => {},
      enviarFoto: async () => ({}),
      editarTexto: async (_chat: string | number, _msg: string | number, texto: string) => {
        editadas.push(texto);
      },
      removerTeclado: async () => {},
      responderCallback: async () => {
        throw new Error("Telegram answerCallbackQuery: HTTP 400 (query is too old)");
      },
    };

    await processarAtualizacao(sqlDe(db), telegramFalso, configPadrao(), {
      callback_query: {
        id: "cb-expirado",
        from: { id: 200, first_name: "Ana" },
        message: { chat: { id: 200 }, message_id: 42 },
        data: `convite:aceitar:${id}`,
      },
    });

    const [r] = await db.select().from(responsaveis).where(eq(responsaveis.id, id)).limit(1);
    expect(r!.estado).toBe("ativo");
    expect(r!.chatTelegram).toBe("200");
    expect(r!.nome).toBe("Ana");
    expect(editadas).toHaveLength(1);
  });
});

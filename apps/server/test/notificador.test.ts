import { randomUUID } from "node:crypto";
import type { ContextoAviso } from "@rotina/core";
import { DateTime } from "luxon";
/**
 * Testa o NotificadorTelegram com banco real (memória) e bot falso.
 * Cobre UC05, UC06, UC07 (lembrete, descumprimento, cumprimento, falha).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { atividades, ocorrencias, responsaveis, usuarios } from "../src/db/schema.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

const BELEM = "America/Belem";
const DATA = "2026-12-19";
const PRAZO = DateTime.fromISO(`${DATA}T08:00`, { zone: BELEM }).toMillis();

async function montar() {
  const db = criarDbTeste();
  const bot = criarBotFake();
  const notif = new NotificadorTelegram(bot as any, db as any);

  const usuarioId = randomUUID();
  const respId = randomUUID();
  const atividadeId = randomUUID();

  await db.insert(usuarios).values({
    id: usuarioId,
    chatTelegram: "1001",
    nome: "Maria",
    fuso: BELEM,
    criadoEm: Date.now(),
  });

  await db.insert(responsaveis).values({
    id: respId,
    usuarioId,
    chatTelegram: "2002",
    nome: "Ana",
    estado: "ativo",
  });

  await db.insert(atividades).values({
    id: atividadeId,
    usuarioId,
    titulo: "Tomar o remédio",
    horarioLimite: "08:00",
    diasSemana: "[1,2,3,4,5,6,7]",
    avisaCumprimento: true,
    responsavelId: respId,
    desde: DATA,
    arquivada: false,
  });

  await db.insert(ocorrencias).values({
    atividadeId,
    data: DATA,
    estado: "pendente",
    detectadoComAtraso: false,
    tentativasLembrete: 0,
    tentativasDescumprimento: 0,
    tentativasCumprimento: 0,
  });

  const ctx: ContextoAviso = {
    atividade: {
      id: atividadeId,
      usuarioId,
      titulo: "Tomar o remédio",
      horarioLimite: "08:00",
      diasSemana: [1, 2, 3, 4, 5, 6, 7],
      avisaCumprimento: true,
      responsavelId: respId,
      desde: DATA,
      arquivada: false,
      fuso: BELEM,
    },
    data: DATA,
    prazo: PRAZO,
    atrasado: false,
  };

  return { db, bot, notif, ctx, usuarioId, respId, atividadeId };
}

describe("NotificadorTelegram", () => {
  it("enviarLembrete: envia ao usuário com botão Cumpri", async () => {
    const { notif, ctx, bot } = await montar();
    await notif.enviarLembrete(ctx);
    expect(bot.mensagens).toHaveLength(1);
    expect(bot.mensagens[0]!.chatId).toBe("1001");
    expect(bot.mensagens[0]!.texto).toContain("Tomar o remédio");
    // Deve ter botão inline
    const teclado = bot.mensagens[0]!.replyMarkup as any;
    expect(teclado?.inline_keyboard[0][0].callback_data).toMatch(/^cumprir:/);
  });

  it("enviarDescumprimento: envia ao responsável e ao usuário", async () => {
    const { notif, ctx, bot } = await montar();
    await notif.enviarDescumprimento(ctx);
    expect(bot.mensagens).toHaveLength(2);
    const chats = bot.mensagens.map((m) => m.chatId);
    expect(chats).toContain("2002"); // responsável
    expect(chats).toContain("1001"); // usuário
  });

  it("enviarDescumprimento atrasado: mensagem contém indicação de atraso", async () => {
    const { notif, ctx, bot } = await montar();
    await notif.enviarDescumprimento({ ...ctx, atrasado: true });
    const msgResp = bot.mensagens.find((m) => m.chatId === "2002");
    // O texto usa "Detectado com atraso" com Markdown itálico
    expect(msgResp?.texto?.toLowerCase()).toContain("detectado com atraso");
  });

  it("enviarFalhaEntrega: envia ao usuário mencionando responsável", async () => {
    const { notif, ctx, bot } = await montar();
    await notif.enviarFalhaEntrega(ctx);
    expect(bot.mensagens).toHaveLength(1);
    expect(bot.mensagens[0]!.chatId).toBe("1001");
    expect(bot.mensagens[0]!.texto).toContain("Ana");
  });

  it("enviarCumprimento: envia ao responsável quando avisaCumprimento=true", async () => {
    const { notif, bot, atividadeId } = await montar();
    await notif.enviarCumprimento(
      atividadeId,
      "Maria",
      "Tomar o remédio",
      PRAZO - 5000,
      BELEM,
      false,
    );
    expect(bot.mensagens).toHaveLength(1);
    expect(bot.mensagens[0]!.chatId).toBe("2002");
    // O texto usa "registrou" (texto revisado na fase 5)
    expect(bot.mensagens[0]!.texto).toContain("registrou");
  });

  it("enviarCumprimento com atraso: texto indica atraso", async () => {
    const { notif, bot, atividadeId } = await montar();
    await notif.enviarCumprimento(
      atividadeId,
      "Maria",
      "Tomar o remédio",
      PRAZO + 60_000,
      BELEM,
      true,
    );
    expect(bot.mensagens[0]!.texto).toContain("atraso");
  });

  it("enviarCumprimento com foto: usa sendPhoto", async () => {
    const { notif, bot, atividadeId } = await montar();
    await notif.enviarCumprimento(
      atividadeId,
      "Maria",
      "Tomar o remédio",
      PRAZO - 5000,
      BELEM,
      false,
      "AgACAgIAAxk", // file_id falso
    );
    expect(bot.mensagens[0]!.fileId).toBe("AgACAgIAAxk");
  });

  it("sem responsável ativo: descumprimento não envia nada ao responsável", async () => {
    const db = criarDbTeste();
    const bot = criarBotFake();
    const notif = new NotificadorTelegram(bot as any, db as any);

    const usuarioId = randomUUID();
    const atividadeId = randomUUID();

    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "5005",
      nome: "Pedro",
      fuso: BELEM,
      criadoEm: Date.now(),
    });

    await db.insert(atividades).values({
      id: atividadeId,
      usuarioId,
      titulo: "Exercício",
      horarioLimite: "07:00",
      diasSemana: "[1,2,3,4,5,6,7]",
      avisaCumprimento: false,
      responsavelId: null,
      desde: DATA,
      arquivada: false,
    });

    const ctx: ContextoAviso = {
      atividade: {
        id: atividadeId,
        usuarioId,
        titulo: "Exercício",
        horarioLimite: "07:00",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
        desde: DATA,
        arquivada: false,
        fuso: BELEM,
      },
      data: DATA,
      prazo: PRAZO,
      atrasado: false,
    };

    await notif.enviarDescumprimento(ctx);

    // Apenas o usuário recebe (sem responsável, ainda envia a mensagem ao usuário)
    const paraMsgResponsavel = bot.mensagens.filter((m) => m.chatId !== "5005");
    expect(paraMsgResponsavel).toHaveLength(0);
  });
});

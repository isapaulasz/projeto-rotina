import { randomUUID } from "node:crypto";
import { MIN, verificarVencidas } from "@rotina/core";
import { DateTime } from "luxon";
/**
 * Teste de integração: ciclo completo pelo Telegram.
 * Usa banco em memória, bot falso e verificarVencidas do core.
 * Cobre UC03 (cumprimento), UC05 (descumprimento), UC07 (lembrete),
 * UC08 (cumprimento com aviso), UC09 (recuperação pós-queda).
 */
import { describe, expect, it } from "vitest";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { RepositorioDB } from "../src/db/repositorio.js";
import { atividades, responsaveis, usuarios } from "../src/db/schema.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

const BELEM = "America/Belem";
const DATA = "2026-12-19";
const PRAZO_STR = `${DATA}T08:00`;
const PRAZO = DateTime.fromISO(PRAZO_STR, { zone: BELEM }).toMillis();

async function montar(opções: { avisaCumprimento?: boolean; semResponsavel?: boolean } = {}) {
  const db = criarDbTeste();
  const bot = criarBotFake();
  const repo = new RepositorioDB(db as any);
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

  if (!opções.semResponsavel) {
    await db.insert(responsaveis).values({
      id: respId,
      usuarioId,
      chatTelegram: "2002",
      nome: "Ana",
      estado: "ativo",
    });
  }

  await db.insert(atividades).values({
    id: atividadeId,
    usuarioId,
    titulo: "Tomar o remédio",
    horarioLimite: "08:00",
    diasSemana: "[1,2,3,4,5,6,7]",
    avisaCumprimento: Boolean(opções.avisaCumprimento),
    responsavelId: opções.semResponsavel ? null : respId,
    desde: DATA,
    arquivada: false,
  });

  return { db, bot, repo, notif, usuarioId, respId, atividadeId };
}

describe("ciclo completo – lembrete (UC07)", () => {
  it("lembrete sai 15 min antes do prazo, uma única vez", async () => {
    const { repo, notif, bot } = await montar();
    const t15 = PRAZO - 15 * MIN;

    await verificarVencidas(repo, notif, t15 - MIN); // antes: nada
    expect(bot.mensagens).toHaveLength(0);

    await verificarVencidas(repo, notif, t15); // janela: lembrete
    await verificarVencidas(repo, notif, t15 + MIN); // repete: nada
    expect(bot.mensagens).toHaveLength(1);
    expect(bot.mensagens[0]!.chatId).toBe("1001");
    expect(bot.mensagens[0]!.texto).toContain("Tomar o remédio");
  });

  it("lembrete não dispara se já cumprida", async () => {
    const { repo, notif, bot, atividadeId, db } = await montar();

    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    await repo.atualizarOcorrencia(atividadeId, DATA, { estado: "cumprida" });

    await verificarVencidas(repo, notif, PRAZO - 15 * MIN);
    expect(bot.mensagens).toHaveLength(0);
  });
});

describe("ciclo completo – descumprimento (UC05)", () => {
  it("descumprimento sai após o prazo, ao responsável e ao usuário", async () => {
    const { repo, notif, bot } = await montar();

    await verificarVencidas(repo, notif, PRAZO + MIN); // venceu
    expect(bot.mensagens).toHaveLength(2);
    const chats = bot.mensagens.map((m) => m.chatId);
    expect(chats).toContain("2002");
    expect(chats).toContain("1001");
  });

  it("segundo ciclo: aviso não se repete", async () => {
    const { repo, notif, bot } = await montar();
    await verificarVencidas(repo, notif, PRAZO + MIN);
    await verificarVencidas(repo, notif, PRAZO + 2 * MIN);
    expect(bot.mensagens).toHaveLength(2); // ainda 2
  });

  it("sem responsável: ocorrência vira descumprida mas ninguém recebe mensagem", async () => {
    const { repo, notif, bot } = await montar({ semResponsavel: true });
    await verificarVencidas(repo, notif, PRAZO + MIN);
    expect(bot.mensagens).toHaveLength(0);
  });
});

describe("ciclo completo – recuperação pós-queda (UC09)", () => {
  it("3 atividades vencidas enquanto fora: cada aviso sai uma vez, marcado com atraso", async () => {
    const db = criarDbTeste();
    const bot = criarBotFake();
    const repo = new RepositorioDB(db as any);
    const notif = new NotificadorTelegram(bot as any, db as any);

    const usuarioId = randomUUID();
    const respId = randomUUID();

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

    const horarios = ["08:00", "08:05", "08:10"];
    for (const h of horarios) {
      await db.insert(atividades).values({
        id: randomUUID(),
        usuarioId,
        titulo: `Atividade ${h}`,
        horarioLimite: h,
        diasSemana: "[1,2,3,4,5,6,7]",
        avisaCumprimento: false,
        responsavelId: respId,
        desde: DATA,
        arquivada: false,
      });
    }

    // Programa "cai" às 07:50 e volta às 08:30 — mais de 2 min após cada prazo
    const volta = DateTime.fromISO(`${DATA}T08:30`, { zone: BELEM }).toMillis();
    const r = await verificarVencidas(repo, notif, volta);

    expect(r.descumprimentos).toBe(3);

    // Cada atividade envia 2 mensagens (responsável + usuário) = 6
    expect(bot.mensagens).toHaveLength(6);

    // Todas marcadas com atraso
    const textos = bot.mensagens.filter((m) => m.chatId === "2002").map((m) => m.texto ?? "");
    expect(textos.every((t) => t.includes("atraso"))).toBe(true);
  });
});

describe("ciclo completo – aviso de cumprimento (US08)", () => {
  it("cumprimento com avisaCumprimento=true: responsável recebe aviso", async () => {
    const { repo, notif, bot, atividadeId, db } = await montar({ avisaCumprimento: true });

    // Registra cumprimento direto no banco (simula PWA)
    await repo.obterOuCriarOcorrencia(atividadeId, DATA);
    await repo.atualizarOcorrencia(atividadeId, DATA, {
      estado: "cumprida",
      registradoEm: PRAZO - 5000,
    } as any);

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
});

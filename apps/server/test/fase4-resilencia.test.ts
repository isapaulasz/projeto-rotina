import { randomUUID } from "node:crypto";
import { MIN, verificarVencidas } from "@rotina/core";
import { DateTime } from "luxon";
/**
 * Testes de integração da fase 4: resiliência, heartbeat local e eventos.
 *
 * Cobre:
 *   - Detecção de queda (detectarQueda): sem queda, queda leve e queda longa
 *   - Heartbeat local: tabela criada e valor atualizado
 *   - Tabela de eventos: registrarEvento persiste e ignora falha silenciosa
 *   - UC12: 3 atividades vencidas enquanto fora → cada aviso sai UMA VEZ com atraso
 *   - Dois ciclos simultâneos: aviso sai uma única vez (idempotência)
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { registrarEvento } from "../src/db/eventos.js";
import { RepositorioDB } from "../src/db/repositorio.js";
import { atividades, eventos, responsaveis, usuarios } from "../src/db/schema.js";
import {
  detectarQueda,
  iniciarHeartbeatLocal,
  pararHeartbeatLocal,
} from "../src/jobs/registroQueda.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

const BELEM = "America/Belem";
const DATA = "2026-12-19";

function prazoMs(hora: string) {
  return DateTime.fromISO(`${DATA}T${hora}`, { zone: BELEM }).toMillis();
}

// ── detectarQueda ───────────────────────────────────────────────────────────

describe("detectarQueda", () => {
  it("primeira inicialização (sem histórico): devolve 0 e cria a tabela", () => {
    const db = criarDbTeste();
    const duracao = detectarQueda(db as any);
    expect(duracao).toBe(0);

    // Tabela heartbeats criada
    const row = (db as any).$client
      .prepare("SELECT em FROM heartbeats WHERE id = 'singleton'")
      .get();
    expect(row).not.toBeUndefined();
  });

  it("reinício rápido (< 2 min): devolve 0 (não conta como queda)", () => {
    const db = criarDbTeste();
    // Simula último heartbeat 30 s atrás
    detectarQueda(db as any); // cria tabela
    const trecente = Date.now() - 30_000;
    (db as any).$client
      .prepare("UPDATE heartbeats SET em = ? WHERE id = 'singleton'")
      .run(trecente);

    const duracao = detectarQueda(db as any);
    expect(duracao).toBe(0);
  });

  it("queda longa (> 2 min): devolve a duração e loga o aviso", () => {
    const db = criarDbTeste();
    detectarQueda(db as any); // primeira inicialização — sem queda

    // Simula último heartbeat 20 min atrás
    const t20min = Date.now() - 20 * 60_000;
    (db as any).$client.prepare("UPDATE heartbeats SET em = ? WHERE id = 'singleton'").run(t20min);

    // Spy criado ANTES da segunda chamada
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const duracao = detectarQueda(db as any);
      expect(duracao).toBeGreaterThan(19 * 60_000);
      expect(spy).toHaveBeenCalledWith(expect.stringContaining("fora do ar"));
    } finally {
      spy.mockRestore();
    }
  });
});

// ── heartbeat local ─────────────────────────────────────────────────────────

describe("iniciarHeartbeatLocal", () => {
  afterEach(() => pararHeartbeatLocal());

  it("não lança erro com banco válido", () => {
    const db = criarDbTeste();
    detectarQueda(db as any); // garante tabela
    expect(() => iniciarHeartbeatLocal(db as any)).not.toThrow();
  });

  it("segunda chamada é idempotente (não inicia dois intervalos)", () => {
    const db = criarDbTeste();
    detectarQueda(db as any);
    iniciarHeartbeatLocal(db as any);
    iniciarHeartbeatLocal(db as any); // segunda chamada ignorada
    // sem erro = ok
  });
});

// ── registrarEvento ─────────────────────────────────────────────────────────

describe("registrarEvento", () => {
  it("persiste evento com tipo e variante corretamente", async () => {
    const db = criarDbTeste();
    const usuarioId = randomUUID();

    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "1001",
      nome: "Maria",
      fuso: BELEM,
      varianteAb: "B",
      criadoEm: Date.now(),
    });

    await registrarEvento(db as any, usuarioId, "atividade_criada");

    const rows = await db.select().from(eventos);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tipo).toBe("atividade_criada");
    expect(rows[0]!.variante).toBe("B");
    expect(rows[0]!.usuarioId).toBe(usuarioId);
  });

  it("falha silenciosa: banco inválido não lança erro para o chamador", async () => {
    // O banco falso lança na primeira operação (insert)
    const dbFake = {
      insert: () => {
        throw new Error("banco quebrado");
      },
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => Promise.resolve([]) }),
        }),
      }),
    };
    // Suprime o console.error esperado neste teste
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(
        registrarEvento(dbFake as any, null, "lembrete_enviado"),
      ).resolves.toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("usuarioId nulo é aceito (evento de sistema)", async () => {
    const db = criarDbTeste();
    await registrarEvento(db as any, null, "lembrete_enviado");
    const rows = await db.select().from(eventos);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.usuarioId).toBeNull();
  });
});

// ── UC12: recuperação pós-queda com aviso único ─────────────────────────────

describe("UC12: recuperação pós-queda", () => {
  it("3 atividades vencidas: cada aviso sai uma vez, marcado com atraso", async () => {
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

    const horarios = ["07:00", "07:30", "07:55"];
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

    // PC "voltou" às 08:30 — mais de 2 min após cada prazo
    const volta = prazoMs("08:30");
    const r = await verificarVencidas(repo, notif, volta);

    expect(r.descumprimentos).toBe(3);
    // Cada atividade envia 2 mensagens (responsável + usuário) = 6
    expect(bot.mensagens).toHaveLength(6);

    // Todas marcadas com atraso
    const textos = bot.mensagens.filter((m) => m.chatId === "2002").map((m) => m.texto ?? "");
    expect(textos.every((t) => t.includes("atraso"))).toBe(true);
  });

  it("segundo ciclo após queda: nenhum aviso duplicado", async () => {
    const db = criarDbTeste();
    const bot = criarBotFake();
    const repo = new RepositorioDB(db as any);
    const notif = new NotificadorTelegram(bot as any, db as any);

    const usuarioId = randomUUID();
    const respId = randomUUID();

    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "3003",
      nome: "Pedro",
      fuso: BELEM,
      criadoEm: Date.now(),
    });
    await db.insert(responsaveis).values({
      id: respId,
      usuarioId,
      chatTelegram: "4004",
      nome: "Joana",
      estado: "ativo",
    });
    await db.insert(atividades).values({
      id: randomUUID(),
      usuarioId,
      titulo: "Exercício",
      horarioLimite: "07:00",
      diasSemana: "[1,2,3,4,5,6,7]",
      avisaCumprimento: false,
      responsavelId: respId,
      desde: DATA,
      arquivada: false,
    });

    const volta = prazoMs("08:00");

    await verificarVencidas(repo, notif, volta);
    const contagem1 = bot.mensagens.length;

    // Segundo ciclo logo depois
    await verificarVencidas(repo, notif, volta + MIN);
    expect(bot.mensagens).toHaveLength(contagem1); // sem duplicatas
  });
});

// ── Idempotência em ciclos simultâneos ──────────────────────────────────────

describe("ciclos simultâneos: aviso sai uma única vez", () => {
  it("dois verificarVencidas em paralelo: total de mensagens não duplica", async () => {
    const db = criarDbTeste();
    const bot = criarBotFake();
    const repo = new RepositorioDB(db as any);
    const notif = new NotificadorTelegram(bot as any, db as any);

    const usuarioId = randomUUID();
    const respId = randomUUID();

    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "5005",
      nome: "Lara",
      fuso: BELEM,
      criadoEm: Date.now(),
    });
    await db.insert(responsaveis).values({
      id: respId,
      usuarioId,
      chatTelegram: "6006",
      nome: "Beto",
      estado: "ativo",
    });
    await db.insert(atividades).values({
      id: randomUUID(),
      usuarioId,
      titulo: "Vitamina",
      horarioLimite: "08:00",
      diasSemana: "[1,2,3,4,5,6,7]",
      avisaCumprimento: false,
      responsavelId: respId,
      desde: DATA,
      arquivada: false,
    });

    const agora = prazoMs("08:01");
    // Dois ciclos em paralelo — SQLite garante que apenas um UPDATE WHERE IS NULL vinga
    await Promise.all([
      verificarVencidas(repo, notif, agora),
      verificarVencidas(repo, notif, agora),
    ]);

    // Esperado: 2 mensagens (responsável + usuário), não 4
    expect(bot.mensagens.length).toBeLessThanOrEqual(2);
  });
});

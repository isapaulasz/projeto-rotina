import { randomUUID } from "node:crypto";
import type { ContextoAviso } from "@rotina/core";
import { DateTime } from "luxon";
/**
 * Testes da fase 6 (piloto):
 *   - sorteio e leitura das variantes A/B (T1 e T2)
 *   - T1: lembrete da variante "a" sem botão Cumpri; "b" com botão
 *   - eventos carregam a variante serializada do usuário
 *   - relatório do piloto: extração + cálculo das metas do MVP
 */
import { describe, expect, it } from "vitest";
import { parseVariantes, sortearVariantes, varianteDe } from "../src/ab/variantes.js";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { registrarEvento } from "../src/db/eventos.js";
import { atividades, eventos, ocorrencias, responsaveis, usuarios } from "../src/db/schema.js";
import { calcularMetricas, extrairDados, formatarRelatorio } from "../src/piloto/relatorio.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

const BELEM = "America/Belem";
const DATA = "2026-12-19";

// ── variantes ───────────────────────────────────────────────────────────────

describe("variantes A/B", () => {
  it("sorteio produz as duas chaves com valores a ou b", () => {
    const sequencia = [0.1, 0.9, 0.1, 0.9];
    let i = 0;
    const valor = sortearVariantes(() => sequencia[i++ % sequencia.length]!);
    expect(valor).toBe("t1=a;t2=b");
    expect(parseVariantes(valor)).toEqual({ t1: "a", t2: "b" });
  });

  it("valor nulo, vazio ou corrompido vira 'sem variante'", () => {
    expect(parseVariantes(null)).toEqual({ t1: null, t2: null });
    expect(parseVariantes("")).toEqual({ t1: null, t2: null });
    expect(parseVariantes("lixo=zz")).toEqual({ t1: null, t2: null });
  });

  it("valor legado de uma letra conta como T1", () => {
    expect(parseVariantes("B")).toEqual({ t1: "b", t2: null });
    expect(varianteDe("B", "t1")).toBe("b");
  });

  it("usuários sem variante recebem o comportamento padrão (T1 = botão)", () => {
    expect(varianteDe(null, "t1")).toBeNull();
  });
});

// ── T1: lembrete por variante ──────────────────────────────────────────────

async function montarLembrete(varianteAb: string | null) {
  const db = criarDbTeste();
  const bot = criarBotFake();
  const notif = new NotificadorTelegram(bot as any, db as any);

  const usuarioId = randomUUID();
  const atividadeId = randomUUID();

  await db.insert(usuarios).values({
    id: usuarioId,
    chatTelegram: "1001",
    nome: "Maria",
    fuso: BELEM,
    varianteAb,
    criadoEm: Date.now(),
  });

  await db.insert(atividades).values({
    id: atividadeId,
    usuarioId,
    titulo: "Tomar o remédio",
    horarioLimite: "08:00",
    diasSemana: "[1,2,3,4,5,6,7]",
    avisaCumprimento: false,
    desde: DATA,
    arquivada: false,
  });

  const ctx: ContextoAviso = {
    atividade: {
      id: atividadeId,
      usuarioId,
      titulo: "Tomar o remédio",
      horarioLimite: "08:00",
      diasSemana: [1, 2, 3, 4, 5, 6, 7],
      avisaCumprimento: false,
      desde: DATA,
      arquivada: false,
      fuso: BELEM,
    },
    data: DATA,
    prazo: DateTime.fromISO(`${DATA}T08:00`, { zone: BELEM }).toMillis(),
    atrasado: false,
  };

  return { notif, bot, ctx };
}

function tecladoDe(m: { replyMarkup?: unknown }) {
  return m.replyMarkup as { inline_keyboard: Array<Array<Record<string, string>>> };
}

describe("T1: lembrete por variante", () => {
  it("variante a: texto com link para o app e sem botão Cumpri", async () => {
    const { notif, bot, ctx } = await montarLembrete("t1=a;t2=a");
    await notif.enviarLembrete(ctx);
    expect(bot.mensagens).toHaveLength(1);
    const teclado = tecladoDe(bot.mensagens[0]!);
    const botoes = teclado.inline_keyboard[0]!;
    expect(botoes).toHaveLength(1);
    expect(botoes[0]!.url).toBeDefined();
    expect(botoes.every((b) => b.callback_data === undefined)).toBe(true);
  });

  it("variante b: mantém os botões Cumpri e Abrir o app", async () => {
    const { notif, bot, ctx } = await montarLembrete("t1=b;t2=a");
    await notif.enviarLembrete(ctx);
    const teclado = tecladoDe(bot.mensagens[0]!);
    const botoes = teclado.inline_keyboard[0]!;
    expect(botoes[0]!.callback_data).toMatch(/^cumprir:/);
    expect(botoes[1]!.url).toBeDefined();
  });

  it("sem variante sorteada: usa os botões (comportamento padrão)", async () => {
    const { notif, bot, ctx } = await montarLembrete(null);
    await notif.enviarLembrete(ctx);
    const teclado = tecladoDe(bot.mensagens[0]!);
    expect(teclado.inline_keyboard[0]![0]!.callback_data).toMatch(/^cumprir:/);
  });

  it("o evento do lembrete carrega a variante serializada do usuário", async () => {
    const db = criarDbTeste();
    const usuarioId = randomUUID();
    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "7007",
      nome: "Lara",
      fuso: BELEM,
      varianteAb: "t1=a;t2=b",
      criadoEm: Date.now(),
    });

    await registrarEvento(db as any, usuarioId, "lembrete_enviado");

    const rows = await db.select().from(eventos);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.variante).toBe("t1=a;t2=b");
  });
});

// ── relatório do piloto ────────────────────────────────────────────────────

describe("relatório do piloto", () => {
  it("extração e cálculo produzem as metas do MVP a partir do banco", async () => {
    const db = criarDbTeste();
    const T0 = DateTime.fromISO("2026-12-01T08:00", { zone: BELEM }).toMillis();
    const DIA = 24 * 60 * 60 * 1000;

    const usuarioA = randomUUID();
    const usuarioB = randomUUID();

    await db.insert(usuarios).values([
      {
        id: usuarioA,
        chatTelegram: "1001",
        nome: "Maria",
        fuso: BELEM,
        varianteAb: "t1=a;t2=b",
        criadoEm: T0,
      },
      {
        id: usuarioB,
        chatTelegram: "2002",
        nome: "Pedro",
        fuso: BELEM,
        varianteAb: "t1=b;t2=a",
        criadoEm: T0,
      },
    ]);

    // Maria: 3 atividades no dia 1, responsável aceito na 1ª semana e uso na semana 4
    await db.insert(eventos).values([
      {
        id: randomUUID(),
        usuarioId: usuarioA,
        tipo: "atividade_criada",
        variante: "t1=a;t2=b",
        em: T0 + 60_000,
      },
      {
        id: randomUUID(),
        usuarioId: usuarioA,
        tipo: "atividade_criada",
        variante: "t1=a;t2=b",
        em: T0 + 120_000,
      },
      {
        id: randomUUID(),
        usuarioId: usuarioA,
        tipo: "atividade_criada",
        variante: "t1=a;t2=b",
        em: T0 + 180_000,
      },
      {
        id: randomUUID(),
        usuarioId: usuarioA,
        tipo: "responsavel_aceitou",
        variante: "t1=a;t2=b",
        em: T0 + 2 * DIA,
      },
      {
        id: randomUUID(),
        usuarioId: usuarioA,
        tipo: "atividade_cumprida",
        variante: "t1=a;t2=b",
        em: T0 + 23 * DIA,
      },
      // Pedro: só 2 atividades no dia 1 (abaixo do corte) e nada depois
      {
        id: randomUUID(),
        usuarioId: usuarioB,
        tipo: "atividade_criada",
        variante: "t1=b;t2=a",
        em: T0 + 60_000,
      },
      {
        id: randomUUID(),
        usuarioId: usuarioB,
        tipo: "atividade_criada",
        variante: "t1=b;t2=a",
        em: T0 + 90_000,
      },
    ]);

    const respAtivo = randomUUID();
    await db.insert(responsaveis).values({
      id: respAtivo,
      usuarioId: usuarioA,
      chatTelegram: "3003",
      nome: "Ana",
      estado: "ativo",
    });

    const atividadeCom = randomUUID();
    const atividadeSem = randomUUID();
    await db.insert(atividades).values([
      {
        id: atividadeCom,
        usuarioId: usuarioA,
        titulo: "Remédio",
        horarioLimite: "08:00",
        diasSemana: "[1,2,3,4,5,6,7]",
        avisaCumprimento: false,
        responsavelId: respAtivo,
        desde: DATA,
        arquivada: false,
      },
      {
        id: atividadeSem,
        usuarioId: usuarioB,
        titulo: "Exercício",
        horarioLimite: "08:00",
        diasSemana: "[1,2,3,4,5,6,7]",
        avisaCumprimento: false,
        responsavelId: null,
        desde: DATA,
        arquivada: false,
      },
    ]);

    const prazoData = (data: string) =>
      DateTime.fromISO(`${data}T08:00`, { zone: BELEM }).toMillis();

    await db.insert(ocorrencias).values([
      // Com responsável: uma cumprida no prazo e uma descumprida com aviso rápido
      {
        atividadeId: atividadeCom,
        data: "2026-12-18",
        estado: "cumprida",
        avisoDescumprimentoEm: null,
      },
      {
        atividadeId: atividadeCom,
        data: DATA,
        estado: "descumprida",
        avisoDescumprimentoEm: prazoData(DATA) + 90_000, // 30 s após o minuto do prazo
      },
      // Sem responsável: uma cumprida e uma descumprida com aviso em 3 min
      {
        atividadeId: atividadeSem,
        data: "2026-12-18",
        estado: "cumprida",
        avisoDescumprimentoEm: null,
      },
      {
        atividadeId: atividadeSem,
        data: DATA,
        estado: "descumprida",
        avisoDescumprimentoEm: prazoData(DATA) + 4 * 60_000, // 3 min após vencer
      },
    ]);

    const dados = extrairDados(db as any);
    expect(dados.usuarios).toHaveLength(2);
    expect(dados.eventos).toHaveLength(7);
    expect(dados.atividades.find((a) => a.id === atividadeCom)!.responsavelAtivo).toBe(true);
    expect(dados.atividades.find((a) => a.id === atividadeSem)!.responsavelAtivo).toBe(false);

    const m = calcularMetricas(dados);

    expect(m.usuariosTotal).toBe(2);
    expect(m.tresAtividadesPrimeiroDia).toEqual({ usuarios: 1, taxa: 0.5 });
    expect(m.responsavelAtivoPrimeiraSemana).toEqual({ usuarios: 1, taxa: 0.5 });
    expect(m.retencaoSemana4).toEqual({ usuarios: 1, taxa: 0.5 });

    expect(m.cumprimento.comResponsavel).toMatchObject({
      previstas: 2,
      cumpridasNoPrazo: 1,
      cumpridas: 1,
      taxaNoPrazo: 0.5,
    });
    expect(m.cumprimento.semResponsavel.taxaNoPrazo).toBe(0.5);
    expect(m.cumprimento.diferencaPontos).toBe(0);

    expect(m.avisosDescumprimento.enviados).toBe(2);
    expect(m.avisosDescumprimento.dentroDe2Minutos).toBe(1);
    expect(m.avisosDescumprimento.taxa).toBe(0.5);
    expect(m.avisosDescumprimento.atrasoMedioSegundos).toBe(105);
    expect(m.avisosDescumprimento.piorAtrasoSegundos).toBe(180);

    expect(m.variantes.t1).toEqual({ a: 1, b: 1, semVariante: 0 });
    expect(m.variantes.t2).toEqual({ a: 1, b: 1, semVariante: 0 });

    const texto = formatarRelatorio(m);
    expect(texto).toContain("Relatório do piloto");
    expect(texto).toContain("Usuários: 2");
    expect(texto).toContain("t1: a=1 · b=1");
  });

  it("banco vazio: métricas nulas sem lançar erro", () => {
    const db = criarDbTeste();
    const m = calcularMetricas(extrairDados(db as any));
    expect(m.usuariosTotal).toBe(0);
    expect(m.tresAtividadesPrimeiroDia.taxa).toBeNull();
    expect(m.avisosDescumprimento.enviados).toBe(0);
    expect(m.cumprimento.diferencaPontos).toBeNull();
  });
});

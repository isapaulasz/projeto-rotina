import { DECLARACOES_ESQUEMA } from "@rotina/api";
import { MIN } from "@rotina/core";
import { DateTime } from "luxon";
/**
 * Testes do Worker (fase 7): webhook do Telegram, API sobre D1 e ciclo do cron.
 * Usa um binding D1 simulado sobre SQLite em memória e um fetch falso para o
 * Telegram — nenhum acesso à rede.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { type EnvWorker, criarAmbiente, rodarCiclo } from "../src/ambiente.js";
import { criarD1Falso } from "./helpers/d1-falso.js";
import { criarFetchTelegramFalso } from "./helpers/telegram-falso.js";

const BELEM = "America/Belem";
const DATA = "2026-12-19";
const PRAZO = DateTime.fromISO(`${DATA}T08:00`, { zone: BELEM }).toMillis();
const SEGRED0 = "s3gr3d0";

function montar() {
  const d1 = criarD1Falso(DECLARACOES_ESQUEMA);
  const telegram = criarFetchTelegramFalso();
  const env: EnvWorker = {
    DB: d1.binding as unknown as D1Database,
    TELEGRAM_BOT_TOKEN: "TOKEN",
    BOT_USERNAME: "rotina_bot",
    APP_URL: "https://rotina.example",
    WEBHOOK_SEGREDO: SEGRED0,
  };
  return { d1, telegram, env };
}

function semearBasico(cliente: ReturnType<typeof criarD1Falso>["cliente"], agora = Date.now()) {
  cliente
    .prepare(
      `INSERT INTO usuarios (id, chat_telegram, nome, fuso, variante_ab, criado_em)
       VALUES ('u1', '1001', 'Maria', ?, 't1=b;t2=a', ?)`,
    )
    .run(BELEM, agora);
  cliente
    .prepare(`INSERT INTO sessoes (id, usuario_id, expira_em) VALUES ('sess1', 'u1', ?)`)
    .run(agora + 86_400_000);
}

describe("worker – webhook do Telegram", () => {
  let ctx: ReturnType<typeof montar>;
  beforeEach(() => {
    ctx = montar();
  });

  it("login por /start no webhook confirma o código e abre sessão no PWA", async () => {
    const { d1, telegram, env } = ctx;
    const agora = Date.now();
    semearBasico(d1.cliente, agora);
    d1.cliente
      .prepare("INSERT INTO codigos_login (codigo, expira_em, usado) VALUES ('COD1', ?, 0)")
      .run(agora + 300_000);

    const { app } = await criarAmbiente(env, { fetchFn: telegram.fetchFalso });
    const resposta = await app.request(`/bot/${SEGRED0}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        update_id: 1,
        message: {
          chat: { id: 555 },
          from: { id: 555, first_name: "Maria" },
          text: "/start COD1",
        },
      }),
    });
    expect(resposta.status).toBe(200);

    // O bot confirmou o login por mensagem.
    const enviadas = telegram.chamadas.filter((c) => c.metodo === "sendMessage");
    expect(enviadas.length).toBe(1);
    expect((enviadas[0]!.corpo as { chat_id: string }).chat_id).toBe("555");

    // O PWA recebe a sessão ao consultar o código.
    const verificacao = await app.request("/api/auth/verificar/COD1");
    const json = (await verificacao.json()) as { ok: boolean; sessaoId?: string };
    expect(json.ok).toBe(true);
    expect(typeof json.sessaoId).toBe("string");
  });

  it("webhook com segredo errado não é atendido", async () => {
    const { env } = ctx;
    const { app } = await criarAmbiente(env, { fetchFn: ctx.telegram.fetchFalso });
    const resposta = await app.request("/bot/errado", {
      method: "POST",
      body: JSON.stringify({ update_id: 1 }),
    });
    expect(resposta.status).toBe(404);
  });

  it("callback Cumpri no webhook registra a atividade do usuário", async () => {
    const { d1, telegram, env } = ctx;
    const agora = Date.now();
    semearBasico(d1.cliente, agora);
    d1.cliente
      .prepare(
        `INSERT INTO atividades (id, usuario_id, titulo, horario_limite, dias_semana,
         avisa_cumprimento, desde, arquivada) VALUES ('a1', 'u1', 'Tomar o remédio', '08:00', '[1,2,3,4,5,6,7]', 0, ?, 0)`,
      )
      .run(DATA);

    const { app } = await criarAmbiente(env, { fetchFn: telegram.fetchFalso });
    const resposta = await app.request(`/bot/${SEGRED0}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        update_id: 2,
        callback_query: {
          id: 9,
          from: { id: 1001, first_name: "Maria" },
          message: { chat: { id: 1001 }, message_id: 42 },
          data: `cumprir:a1:${DATA}`,
        },
      }),
    });
    expect(resposta.status).toBe(200);

    const estado = d1.cliente
      .prepare("SELECT estado, registrado_em FROM ocorrencias WHERE atividade_id = 'a1'")
      .get() as { estado: string; registrado_em: number };
    expect(estado).toBeTruthy();
    expect(estado.estado).toMatch(/^cumprida/);
  });
});

describe("worker – cron do agendador", () => {
  let ctx: ReturnType<typeof montar>;
  beforeEach(() => {
    ctx = montar();
  });

  it("descumprimento sai ao responsável e ao usuário, uma única vez", async () => {
    const { d1, telegram, env } = ctx;
    const agora = Date.now();
    semearBasico(d1.cliente, agora);
    d1.cliente
      .prepare(
        `INSERT INTO responsaveis (id, usuario_id, chat_telegram, nome, estado)
         VALUES ('r1', 'u1', '2002', 'Ana', 'ativo')`,
      )
      .run();
    d1.cliente
      .prepare(
        `INSERT INTO atividades (id, usuario_id, titulo, horario_limite, dias_semana,
         avisa_cumprimento, responsavel_id, desde, arquivada)
         VALUES ('a1', 'u1', 'Tomar o remédio', '08:00', '[1,2,3,4,5,6,7]', 0, 'r1', ?, 0)`,
      )
      .run(DATA);

    const resumo1 = await rodarCiclo(env, PRAZO + MIN, { fetchFn: telegram.fetchFalso });
    expect(resumo1.descumprimentos).toBe(1);
    const chats = telegram.chamadas
      .filter((c) => c.metodo === "sendMessage")
      .map((c) => (c.corpo as { chat_id: string }).chat_id);
    expect(chats).toContain("2002");
    expect(chats).toContain("1001");

    const enviadasAntes = telegram.chamadas.length;
    await rodarCiclo(env, PRAZO + 2 * MIN, { fetchFn: telegram.fetchFalso });
    expect(telegram.chamadas.length).toBe(enviadasAntes);
  });

  it("lembrete sai 15 minutos antes do prazo, uma única vez", async () => {
    const { d1, telegram, env } = ctx;
    const agora = Date.now();
    semearBasico(d1.cliente, agora);
    d1.cliente
      .prepare(
        `INSERT INTO atividades (id, usuario_id, titulo, horario_limite, dias_semana,
         avisa_cumprimento, desde, arquivada)
         VALUES ('a1', 'u1', 'Tomar o remédio', '08:00', '[1,2,3,4,5,6,7]', 0, ?, 0)`,
      )
      .run(DATA);

    const antes = await rodarCiclo(env, PRAZO - 16 * MIN, { fetchFn: telegram.fetchFalso });
    expect(antes.lembretes).toBe(0);
    const naJanela = await rodarCiclo(env, PRAZO - 15 * MIN, { fetchFn: telegram.fetchFalso });
    expect(naJanela.lembretes).toBe(1);
    const depois = await rodarCiclo(env, PRAZO - 14 * MIN, { fetchFn: telegram.fetchFalso });
    expect(depois.lembretes).toBe(0);
  });
});

describe("worker – API sobre D1", () => {
  let ctx: ReturnType<typeof montar>;
  beforeEach(() => {
    ctx = montar();
  });

  it("cria atividade pela API e ela aparece no dia (sessão via X-Sessao-Id)", async () => {
    const { d1, telegram, env } = ctx;
    semearBasico(d1.cliente);
    const { app } = await criarAmbiente(env, { fetchFn: telegram.fetchFalso });

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "content-type": "application/json", "X-Sessao-Id": "sess1" },
      body: JSON.stringify({
        titulo: "Tomar o remédio",
        horarioLimite: "08:00",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
      }),
    });
    expect(criacao.status).toBe(201);
    const atividade = (await criacao.json()) as { id: string };

    const hoje = await app.request("/api/registros/hoje", {
      headers: { "X-Sessao-Id": "sess1" },
    });
    expect(hoje.status).toBe(200);
    const lista = (await hoje.json()) as { atividadeId: string; estado: string }[];
    expect(lista.some((i) => i.atividadeId === atividade.id)).toBe(true);
  });

  it("sem sessão, a API responde 401", async () => {
    const { telegram, env } = ctx;
    const { app } = await criarAmbiente(env, { fetchFn: telegram.fetchFalso });
    const resposta = await app.request("/api/atividades");
    expect(resposta.status).toBe(401);
  });

  it("upload de foto vai ao Telegram pelo adaptador multipart", async () => {
    const { d1, telegram, env } = ctx;
    semearBasico(d1.cliente);
    const { app } = await criarAmbiente(env, { fetchFn: telegram.fetchFalso });
    const formulario = new FormData();
    formulario.append("file", new Blob([new Uint8Array([1, 2, 3])]), "foto.jpg");
    const resposta = await app.request("/api/foto", {
      method: "POST",
      headers: { "X-Sessao-Id": "sess1" },
      body: formulario,
    });
    expect(resposta.status).toBe(200);
    const json = (await resposta.json()) as { fileId: string | null };
    expect(json).toHaveProperty("fileId");
    expect(telegram.chamadas.some((c) => c.metodo === "sendPhoto")).toBe(true);
  });
});

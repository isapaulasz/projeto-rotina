import { randomUUID } from "node:crypto";
import { testClient } from "hono/testing";
/**
 * Testa as rotas de atividades e registros via Hono test client.
 * Banco em memória, bot falso.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { sessoes, usuarios } from "../src/db/schema.js";
import { criarApp } from "../src/http/index.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

async function montarApp() {
  const db = criarDbTeste();
  const bot = criarBotFake();
  const notif = new NotificadorTelegram(bot as any, db as any);
  const app = criarApp(db as any, notif, bot as any);

  // Cria usuário e sessão válida
  const usuarioId = randomUUID();
  const sessaoId = randomUUID();
  const agora = Date.now();

  await db.insert(usuarios).values({
    id: usuarioId,
    chatTelegram: "9001",
    nome: "Teste",
    fuso: "America/Belem",
    criadoEm: agora,
  });

  await db.insert(sessoes).values({
    id: sessaoId,
    usuarioId,
    expiraEm: agora + 86400_000,
  });

  return { app, db, usuarioId, sessaoId, bot };
}

describe("API atividades (US02)", () => {
  it("POST /atividades cria atividade válida", async () => {
    const { app, sessaoId } = await montarApp();

    const res = await app.request("/api/atividades", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sessao-Id": sessaoId,
      },
      body: JSON.stringify({
        titulo: "Tomar remédio",
        horarioLimite: "08:00",
        diasSemana: [1, 2, 3, 4, 5],
        avisaCumprimento: false,
      }),
    });

    expect(res.status).toBe(201);
    const json = (await res.json()) as any;
    expect(json.titulo).toBe("Tomar remédio");
    expect(json.id).toBeDefined();
  });

  it("POST /atividades sem autenticação retorna 401", async () => {
    const { app } = await montarApp();
    const res = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titulo: "X", horarioLimite: "08:00", diasSemana: [1] }),
    });
    expect(res.status).toBe(401);
  });

  it("GET /atividades lista só as do usuário", async () => {
    const { app, sessaoId } = await montarApp();

    // Cria uma atividade
    await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({
        titulo: "Exercício",
        horarioLimite: "07:00",
        diasSemana: [1, 2, 3],
        avisaCumprimento: false,
      }),
    });

    const res = await app.request("/api/atividades", {
      headers: { "X-Sessao-Id": sessaoId },
    });
    const lista = (await res.json()) as any[];
    expect(lista.length).toBe(1);
    expect(lista[0]!.titulo).toBe("Exercício");
  });

  it("PATCH /atividades/:id edita título", async () => {
    const { app, sessaoId } = await montarApp();

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({
        titulo: "Original",
        horarioLimite: "09:00",
        diasSemana: [1],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as any;

    const res = await app.request(`/api/atividades/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({ titulo: "Atualizado" }),
    });
    const json = (await res.json()) as any;
    expect(json.titulo).toBe("Atualizado");
  });

  it("DELETE /atividades/:id arquiva (não some)", async () => {
    const { app, sessaoId, db } = await montarApp();

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({
        titulo: "Para arquivar",
        horarioLimite: "10:00",
        diasSemana: [1],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as any;

    const del = await app.request(`/api/atividades/${id}`, {
      method: "DELETE",
      headers: { "X-Sessao-Id": sessaoId },
    });
    expect(del.status).toBe(200);

    // Verificar no banco que arquivada=1
    const row = db.$client.prepare("SELECT arquivada FROM atividades WHERE id = ?").get(id) as any;
    expect(row.arquivada).toBe(1);
  });
});

describe("API registros (US03)", () => {
  it("POST /registros cumpre atividade do dia", async () => {
    const { app, sessaoId } = await montarApp();

    // Cria atividade
    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({
        titulo: "Remédio",
        horarioLimite: "23:59",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as any;

    const hoje = new Date().toLocaleDateString("sv");
    const res = await app.request("/api/registros", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({ atividadeId: id, data: hoje }),
    });

    const json = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
  });

  it("POST /registros duplicado retorna ja_registrada", async () => {
    const { app, sessaoId } = await montarApp();

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({
        titulo: "Vitamina",
        horarioLimite: "23:59",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as any;
    const hoje = new Date().toLocaleDateString("sv");

    await app.request("/api/registros", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({ atividadeId: id, data: hoje }),
    });

    const res2 = await app.request("/api/registros", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({ atividadeId: id, data: hoje }),
    });
    const json = (await res2.json()) as any;
    expect(json.motivo).toBe("ja_registrada");
  });

  it("GET /registros/hoje lista atividades do dia", async () => {
    const { app, sessaoId } = await montarApp();

    await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoId },
      body: JSON.stringify({
        titulo: "Água",
        horarioLimite: "12:00",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
      }),
    });

    const res = await app.request("/api/registros/hoje", {
      headers: { "X-Sessao-Id": sessaoId },
    });
    const lista = (await res.json()) as any[];
    expect(Array.isArray(lista)).toBe(true);
    expect(lista[0]!.titulo).toBe("Água");
    expect(lista[0]!.estado).toBe("pendente");
  });
});

describe("API responsáveis (US05)", () => {
  it("POST /responsaveis/convidar gera urlConvite", async () => {
    const { app, sessaoId } = await montarApp();
    // Precisa de BOT_USERNAME
    process.env.BOT_USERNAME = "teste_bot";

    const res = await app.request("/api/responsaveis/convidar", {
      method: "POST",
      headers: { "X-Sessao-Id": sessaoId },
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as any;
    expect(json.urlConvite).toContain("t.me/teste_bot");
    expect(json.urlConvite).toContain("convite_");
  });

  it("GET /responsaveis lista responsáveis do usuário", async () => {
    const { app, sessaoId } = await montarApp();
    process.env.BOT_USERNAME = "teste_bot";

    await app.request("/api/responsaveis/convidar", {
      method: "POST",
      headers: { "X-Sessao-Id": sessaoId },
    });

    const res = await app.request("/api/responsaveis", {
      headers: { "X-Sessao-Id": sessaoId },
    });
    const lista = (await res.json()) as any[];
    expect(lista.length).toBe(1);
    expect(lista[0]!.estado).toBe("convidado");
  });
});

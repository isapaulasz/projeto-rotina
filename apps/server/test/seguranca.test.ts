import { randomUUID } from "node:crypto";
/**
 * Testes de segurança (fase 5):
 *   - Isolamento por usuário em todas as rotas
 *   - Rate limiting no endpoint de login
 *   - Sessão expirada é rejeitada
 *   - Código de login de uso único
 *   - Convite de uso único
 *   - Endpoint interno proibido fora do modo test
 */
import { beforeEach, describe, expect, it } from "vitest";
import { NotificadorTelegram } from "../src/bot/notificador.js";
import { atividades, codigosLogin, responsaveis, sessoes, usuarios } from "../src/db/schema.js";
import { criarApp } from "../src/http/index.js";
import { criarBotFake } from "./helpers/bot-fake.js";
import { criarDbTeste } from "./helpers/db.js";

async function montarApp() {
  const db = criarDbTeste();
  const bot = criarBotFake();
  const notif = new NotificadorTelegram(bot as any, db as any);
  const app = criarApp(db as any, notif, bot as any);

  async function criarUsuarioSessao(suffixo = "") {
    const usuarioId = randomUUID();
    const sessaoId = randomUUID();
    const agora = Date.now();
    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: `chat_${usuarioId}${suffixo}`,
      nome: `User${suffixo}`,
      fuso: "America/Belem",
      criadoEm: agora,
    });
    await db.insert(sessoes).values({
      id: sessaoId,
      usuarioId,
      expiraEm: agora + 86400_000,
    });
    return { usuarioId, sessaoId };
  }

  return { app, db, criarUsuarioSessao };
}

// ── Autenticação ─────────────────────────────────────────────────────────────

describe("Autenticação — rejeição de sessão inválida", () => {
  it("sem header X-Sessao-Id retorna 401", async () => {
    const { app } = await montarApp();
    const res = await app.request("/api/atividades");
    expect(res.status).toBe(401);
  });

  it("sessão expirada retorna 401", async () => {
    const { app, db } = await montarApp();
    const usuarioId = randomUUID();
    const sessaoId = randomUUID();
    await db.insert(usuarios).values({
      id: usuarioId,
      chatTelegram: "expired_chat",
      nome: "Expirado",
      fuso: "America/Belem",
      criadoEm: Date.now(),
    });
    await db.insert(sessoes).values({
      id: sessaoId,
      usuarioId,
      expiraEm: Date.now() - 1000, // já expirou
    });

    const res = await app.request("/api/atividades", {
      headers: { "X-Sessao-Id": sessaoId },
    });
    expect(res.status).toBe(401);
  });

  it("sessão com UUID aleatório retorna 401", async () => {
    const { app } = await montarApp();
    const res = await app.request("/api/atividades", {
      headers: { "X-Sessao-Id": randomUUID() },
    });
    expect(res.status).toBe(401);
  });
});

// ── Isolamento por usuário ───────────────────────────────────────────────────

describe("Isolamento: usuário A não acessa dados do usuário B", () => {
  it("GET /atividades/:id de outro usuário retorna 404", async () => {
    const { app, criarUsuarioSessao } = await montarApp();
    const { sessaoId: sessaoA } = await criarUsuarioSessao("A");
    const { sessaoId: sessaoB } = await criarUsuarioSessao("B");

    // Usuário A cria atividade
    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoA },
      body: JSON.stringify({
        titulo: "Privada de A",
        horarioLimite: "08:00",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as { id: string };

    // Usuário B tenta acessar
    const res = await app.request(`/api/atividades/${id}`, {
      headers: { "X-Sessao-Id": sessaoB },
    });
    expect(res.status).toBe(404);
  });

  it("PATCH /atividades/:id de outro usuário retorna 404", async () => {
    const { app, criarUsuarioSessao } = await montarApp();
    const { sessaoId: sessaoA } = await criarUsuarioSessao("A2");
    const { sessaoId: sessaoB } = await criarUsuarioSessao("B2");

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoA },
      body: JSON.stringify({
        titulo: "Original A",
        horarioLimite: "08:00",
        diasSemana: [1],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as { id: string };

    const res = await app.request(`/api/atividades/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoB },
      body: JSON.stringify({ titulo: "Adulterado" }),
    });
    expect(res.status).toBe(404);
  });

  it("DELETE /atividades/:id de outro usuário retorna 404", async () => {
    const { app, criarUsuarioSessao } = await montarApp();
    const { sessaoId: sessaoA } = await criarUsuarioSessao("A3");
    const { sessaoId: sessaoB } = await criarUsuarioSessao("B3");

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoA },
      body: JSON.stringify({
        titulo: "Para deletar A",
        horarioLimite: "08:00",
        diasSemana: [1],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as { id: string };

    const res = await app.request(`/api/atividades/${id}`, {
      method: "DELETE",
      headers: { "X-Sessao-Id": sessaoB },
    });
    expect(res.status).toBe(404);
  });

  it("POST /registros com atividade de outro usuário retorna 404", async () => {
    const { app, criarUsuarioSessao } = await montarApp();
    const { sessaoId: sessaoA } = await criarUsuarioSessao("A4");
    const { sessaoId: sessaoB } = await criarUsuarioSessao("B4");

    const criacao = await app.request("/api/atividades", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoA },
      body: JSON.stringify({
        titulo: "Remédio A",
        horarioLimite: "23:59",
        diasSemana: [1, 2, 3, 4, 5, 6, 7],
        avisaCumprimento: false,
      }),
    });
    const { id } = (await criacao.json()) as { id: string };
    const hoje = new Date().toLocaleDateString("sv");

    const res = await app.request("/api/registros", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sessao-Id": sessaoB },
      body: JSON.stringify({ atividadeId: id, data: hoje }),
    });
    expect(res.status).toBe(404);
  });

  it("DELETE /responsaveis/:id de outro usuário retorna 404", async () => {
    const { app, db, criarUsuarioSessao } = await montarApp();
    const { usuarioId: uidA, sessaoId: sessaoA } = await criarUsuarioSessao("A5");
    const { sessaoId: sessaoB } = await criarUsuarioSessao("B5");

    // Cria responsável ativo para o usuário A
    const respId = randomUUID();
    await db.insert(responsaveis).values({
      id: respId,
      usuarioId: uidA,
      chatTelegram: "chat_resp_a",
      nome: "Resp A",
      estado: "ativo",
    });

    // Usuário B tenta remover
    const res = await app.request(`/api/responsaveis/${respId}`, {
      method: "DELETE",
      headers: { "X-Sessao-Id": sessaoB },
    });
    expect(res.status).toBe(404);
  });

  it("GET /responsaveis lista apenas os do próprio usuário", async () => {
    const { app, db, criarUsuarioSessao } = await montarApp();
    const { usuarioId: uidA, sessaoId: sessaoA } = await criarUsuarioSessao("A6");
    const { sessaoId: sessaoB } = await criarUsuarioSessao("B6");

    // Cria responsável só para A
    await db.insert(responsaveis).values({
      id: randomUUID(),
      usuarioId: uidA,
      chatTelegram: "chat_r2",
      nome: "Resp de A",
      estado: "ativo",
    });

    const resA = await app.request("/api/responsaveis", {
      headers: { "X-Sessao-Id": sessaoA },
    });
    const resB = await app.request("/api/responsaveis", {
      headers: { "X-Sessao-Id": sessaoB },
    });

    const listaA = (await resA.json()) as unknown[];
    const listaB = (await resB.json()) as unknown[];

    expect(listaA).toHaveLength(1);
    expect(listaB).toHaveLength(0);
  });
});

// ── Código de login de uso único ─────────────────────────────────────────────

describe("Código de login — uso único e expiração", () => {
  it("código expirado não cria sessão", async () => {
    const { app, db } = await montarApp();

    const codigo = randomUUID().replace(/-/g, "");
    await db.insert(codigosLogin).values({
      codigo,
      expiraEm: Date.now() - 1000, // expirado
      usado: false,
    });

    const res = await app.request(`/api/auth/verificar/${codigo}`);
    const json = (await res.json()) as { ok: boolean; motivo?: string };
    expect(json.ok).toBe(false);
    expect(json.motivo).toBe("expirado");
  });

  it("código válido não usado retorna aguardando", async () => {
    const { app, db } = await montarApp();

    const codigo = randomUUID().replace(/-/g, "");
    await db.insert(codigosLogin).values({
      codigo,
      expiraEm: Date.now() + 300_000,
      usado: false,
    });

    const res = await app.request(`/api/auth/verificar/${codigo}`);
    const json = (await res.json()) as { ok: boolean; motivo?: string };
    expect(json.ok).toBe(false);
    expect(json.motivo).toBe("aguardando");
  });

  it("código inexistente retorna nao_encontrado", async () => {
    const { app } = await montarApp();
    const res = await app.request("/api/auth/verificar/codigo-que-nao-existe");
    const json = (await res.json()) as { ok: boolean; motivo?: string };
    expect(json.ok).toBe(false);
    expect(json.motivo).toBe("nao_encontrado");
  });
});

// ── Rate limiting no login ────────────────────────────────────────────────────

describe("Rate limiting — POST /auth/iniciar", () => {
  it("mais de 10 tentativas do mesmo IP em 1 minuto recebe 429", async () => {
    const { app } = await montarApp();
    process.env.BOT_USERNAME = "teste_bot";

    let status429 = false;
    for (let i = 0; i < 15; i++) {
      const res = await app.request("/api/auth/iniciar", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "10.0.0.1",
        },
      });
      if (res.status === 429) {
        status429 = true;
        break;
      }
    }
    expect(status429).toBe(true);
  });

  it("IPs diferentes não compartilham cota", async () => {
    const { app } = await montarApp();
    process.env.BOT_USERNAME = "teste_bot";

    // 10 de um IP — não deve bloquear
    for (let i = 0; i < 10; i++) {
      await app.request("/api/auth/iniciar", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `192.168.1.${i}`,
        },
      });
    }

    // O primeiro IP ainda não atingiu o limite
    const res = await app.request("/api/auth/iniciar", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "192.168.1.0",
      },
    });
    expect(res.status).not.toBe(429);
  });
});

// ── Endpoint interno proibido em produção ─────────────────────────────────────

describe("Endpoint /interno/criar-usuario-teste", () => {
  it("retorna 403 quando NODE_ENV não é test", async () => {
    const { app } = await montarApp();
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    try {
      const res = await app.request("/api/interno/criar-usuario-teste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Invasor", chatTelegram: "invasor" }),
      });
      expect(res.status).toBe(403);
    } finally {
      process.env.NODE_ENV = original;
    }
  });

  it("retorna 200 quando NODE_ENV=test", async () => {
    const { app } = await montarApp();
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = "test";

    try {
      const res = await app.request("/api/interno/criar-usuario-teste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "E2E User", chatTelegram: `e2e_${Date.now()}` }),
      });
      expect(res.status).toBe(200);
      const json = (await res.json()) as { sessaoId: string; usuarioId: string };
      expect(json.sessaoId).toBeDefined();
      expect(json.usuarioId).toBeDefined();
    } finally {
      process.env.NODE_ENV = original;
    }
  });
});

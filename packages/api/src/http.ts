import { prazoEm, previstaEm, registrarCumprimento } from "@rotina/core";
/**
 * Aplicação Hono compartilhada entre o servidor do PC e o Worker.
 * Serve o PWA por trás dos assets, a API em /api e, quando um segredo de
 * webhook é configurado, o endpoint do Telegram em /bot/<segredo>.
 */
import { type Context, Hono, type Next } from "hono";
import { DateTime } from "luxon";
import { z } from "zod";
import {
  type LinhaAtividade,
  type LinhaResponsavel,
  apagarCodigoLogin,
  apagarSessao,
  arquivarAtividade,
  atualizarAtividade,
  criarSessao,
  criarUsuario,
  desativarResponsavel,
  gravarCumprimentoOcorrencia,
  inserirAtividade,
  inserirCodigoLogin,
  inserirConviteResponsavel,
  inserirOcorrenciaPendente,
  listarAtividadesDoUsuario,
  listarOcorrenciasDoPeriodo,
  listarResponsaveisDoUsuario,
  obterAtividadeDoUsuario,
  obterAtividadePorIdComDono,
  obterCodigoLogin,
  obterOcorrencia,
  obterResponsavelAtivoDoUsuario,
  obterSessao,
  obterUsuarioPorChat,
  obterUsuarioPorId,
} from "./acesso.js";
import { processarAtualizacao } from "./bot.js";
import { type Config, configPadrao } from "./config.js";
import { cumprirPorChat } from "./cumprir.js";
import { registrarEvento } from "./eventos.js";
import { agoraMs, codigoHex, uuid } from "./ids.js";
import { NotificadorTelegram } from "./notificador.js";
import { type Sql, sqlDe } from "./sql.js";
import { type TelegramCliente, TelegramFetch, telegramDe } from "./telegram.js";
import { parseVariantes } from "./variantes.js";

type Vars = { usuarioId: string };

const DURACAO_CODIGO_MS = 5 * 60 * 1000; // 5 minutos
const DURACAO_SESSAO_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
const DURACAO_CONVITE_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

// ── Schemas Zod (iguais aos anteriores) ─────────────────────────────────────
const schemaAtividade = z.object({
  titulo: z.string().min(1).max(120),
  horarioLimite: z.string().regex(/^\d{2}:\d{2}$/),
  diasSemana: z.array(z.number().int().min(1).max(7)).default([]),
  unicaEm: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  avisaCumprimento: z.boolean().default(false),
  responsavelId: z.string().optional(),
});

const schemaCumprir = z.object({
  atividadeId: z.string(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  registradoEm: z.number().int().optional(),
  foto: z.string().optional(),
});

const schemaCumprirTelegram = z.object({
  chatId: z.string(),
  atividadeId: z.string(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

// ── Rate limiting do login (por isolado de execução) ───────────────────────
const LIMITE_TENTATIVAS = 10;
const JANELA_MS = 60_000;
const contadorIp = new Map<string, { contagem: number; desde: number }>();

function permitirIp(ip: string): boolean {
  const agora = agoraMs();
  const entrada = contadorIp.get(ip);
  if (!entrada || agora - entrada.desde > JANELA_MS) {
    contadorIp.set(ip, { contagem: 1, desde: agora });
    return true;
  }
  entrada.contagem++;
  return entrada.contagem <= LIMITE_TENTATIVAS;
}

// ── Serialização (formatos idênticos aos anteriores) ───────────────────────
function serializarAtividade(a: LinhaAtividade) {
  return {
    id: a.id,
    titulo: a.titulo,
    horarioLimite: a.horarioLimite,
    diasSemana: JSON.parse(a.diasSemana) as number[],
    unicaEm: a.unicaEm,
    avisaCumprimento: Boolean(a.avisaCumprimento),
    responsavelId: a.responsavelId,
    desde: a.desde,
    arquivada: Boolean(a.arquivada),
  };
}

function serializarResponsavel(r: LinhaResponsavel) {
  return {
    id: r.id,
    nome: r.nome,
    estado: r.estado,
    chatTelegram: r.chatTelegram,
    conviteExpiraEm: r.conviteExpiraEm,
  };
}

export interface EntradaApp {
  sql?: Sql | unknown;
  db?: unknown;
  notificador?: unknown;
  telegram?: unknown;
  bot?: unknown;
  cfg?: Partial<Config>;
}

/** Resolve SQL e cliente Telegram a partir de qualquer forma de entrada. */
function resolverDependencias(entrada: EntradaApp): {
  sql: Sql;
  telegram: TelegramCliente;
  cfg: Config;
  sobreposicao: Partial<Config>;
} {
  const sql = entrada.sql ? sqlDe(entrada.sql) : sqlDe(entrada.db);
  const sobreposicao = entrada.cfg ?? {};
  const cfg: Config = { ...configPadrao(), ...sobreposicao };
  let telegram: TelegramCliente | null = null;
  if (entrada.telegram) telegram = telegramDe(entrada.telegram);
  if (!telegram && entrada.bot) telegram = telegramDe(entrada.bot);
  if (!telegram && entrada.notificador) {
    const n = entrada.notificador as { cliente?: TelegramCliente } & NotificadorTelegram;
    telegram = n.cliente ?? null;
  }
  if (!telegram) telegram = new TelegramFetch(tokenPadrao(), {});
  return { sql, telegram: telegram as TelegramCliente, cfg, sobreposicao };
}

function tokenPadrao(): string {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.TELEGRAM_BOT_TOKEN ?? "token-nao-configurado";
}

export function criarApp(entrada: EntradaApp): Hono;
export function criarApp(
  dbOuSql: unknown,
  notificador?: unknown,
  bot?: unknown,
  cfg?: Partial<Config>,
): Hono;
export function criarApp(
  a: EntradaApp | unknown,
  b?: unknown,
  c?: unknown,
  cfg?: Partial<Config>,
): Hono {
  const entrada: EntradaApp =
    a && typeof a === "object" && ("sql" in a || "db" in a || "telegram" in a || "cfg" in a)
      ? (a as EntradaApp)
      : { db: a, notificador: b, bot: c, cfg };
  const { sql, telegram, cfg: config, sobreposicao } = resolverDependencias(entrada);
  const notif = new NotificadorTelegram(sql, telegram, config.appUrl);
  // Configuração relida a cada uso: os testes alteram variáveis de ambiente
  // depois de montar o app, e o Worker injeta valores fixos via `cfg`.
  const cfgAtual = (): Config => ({ ...configPadrao(), ...sobreposicao });

  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true, ts: agoraMs() }));

  // Middleware de sessão — valida X-Sessao-Id e injeta usuarioId.
  const auth = async (c: Context, next: Next) => {
    const sessaoId = c.req.header("X-Sessao-Id");
    if (!sessaoId) return c.json({ erro: "não autenticado" }, 401);
    const sessao = await obterSessao(sql, sessaoId);
    if (!sessao || sessao.expiraEm < agoraMs()) {
      return c.json({ erro: "sessão expirada" }, 401);
    }
    c.set("usuarioId", sessao.usuarioId);
    await next();
  };

  const api = new Hono<{ Variables: Vars }>();

  // ── /api/auth ────────────────────────────────────────────────────────────
  const authRotas = new Hono<{ Variables: Vars }>();
  authRotas.use("/eu", auth);
  authRotas.get("/eu", async (c) => {
    const usuario = await obterUsuarioPorId(sql, c.get("usuarioId"));
    if (!usuario) return c.json({ erro: "usuário não encontrado" }, 404);
    return c.json({
      nome: usuario.nome,
      fuso: usuario.fuso,
      criadoEm: usuario.criadoEm,
      variantes: parseVariantes(usuario.varianteAb),
    });
  });
  authRotas.post("/iniciar", async (c) => {
    const ip = c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ?? "unknown";
    if (!permitirIp(ip)) {
      return c.json({ erro: "Muitas tentativas. Aguarde um minuto e tente novamente." }, 429);
    }
    const cfg = cfgAtual();
    if (!cfg.botUsername) return c.json({ erro: "BOT_USERNAME não configurado" }, 500);
    const codigo = codigoHex(16);
    await inserirCodigoLogin(sql, { codigo, expiraEm: agoraMs() + DURACAO_CODIGO_MS });
    return c.json({ codigo, urlBot: `https://t.me/${cfg.botUsername}?start=${codigo}` });
  });
  authRotas.get("/verificar/:codigo", async (c) => {
    const { codigo } = c.req.param();
    const cod = await obterCodigoLogin(sql, codigo);
    if (!cod) return c.json({ ok: false, motivo: "nao_encontrado" });
    if (cod.expiraEm < agoraMs()) return c.json({ ok: false, motivo: "expirado" });
    if (Number(cod.usado) === 0 || !cod.usuarioId) {
      return c.json({ ok: false, motivo: "aguardando" });
    }
    const sessaoId = uuid();
    await criarSessao(sql, {
      id: sessaoId,
      usuarioId: cod.usuarioId,
      expiraEm: agoraMs() + DURACAO_SESSAO_MS,
    });
    await apagarCodigoLogin(sql, codigo);
    return c.json({ ok: true, sessaoId });
  });
  authRotas.post("/sair", async (c) => {
    const sessaoId = c.req.header("X-Sessao-Id");
    if (sessaoId) await apagarSessao(sql, sessaoId);
    return c.json({ ok: true });
  });
  api.route("/auth", authRotas);

  // ── /api/atividades ─────────────────────────────────────────────────────
  const atividadesRotas = new Hono<{ Variables: Vars }>();
  atividadesRotas.use("*", auth);
  atividadesRotas.get("/", async (c) => {
    const lista = await listarAtividadesDoUsuario(sql, c.get("usuarioId"));
    return c.json(lista.map(serializarAtividade));
  });
  atividadesRotas.get("/:id", async (c) => {
    const a = await obterAtividadeDoUsuario(sql, c.req.param("id"), c.get("usuarioId"));
    if (!a) return c.json({ erro: "não encontrada" }, 404);
    return c.json(serializarAtividade(a));
  });
  atividadesRotas.post("/", async (c) => {
    const usuarioId = c.get("usuarioId");
    const parsed = schemaAtividade.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ erro: parsed.error.flatten() }, 400);
    const d = parsed.data;
    if (d.responsavelId) {
      const r = await obterResponsavelAtivoDoUsuario(sql, d.responsavelId, usuarioId);
      if (!r) return c.json({ erro: "responsável inválido" }, 400);
    }
    const usuario = await obterUsuarioPorId(sql, usuarioId);
    const id = uuid();
    const hoje = DateTime.now()
      .setZone(usuario?.fuso ?? cfgAtual().fusoPadrao)
      .toFormat("yyyy-MM-dd");
    await inserirAtividade(sql, {
      id,
      usuarioId,
      titulo: d.titulo,
      horarioLimite: d.horarioLimite,
      diasSemana: JSON.stringify(d.diasSemana),
      unicaEm: d.unicaEm ?? null,
      avisaCumprimento: d.avisaCumprimento,
      responsavelId: d.responsavelId ?? null,
      desde: hoje,
    });
    const criada = await obterAtividadeDoUsuario(sql, id, usuarioId);
    void registrarEvento(sql, usuarioId, "atividade_criada");
    return c.json(serializarAtividade(criada as LinhaAtividade), 201);
  });
  atividadesRotas.patch("/:id", async (c) => {
    const { id } = c.req.param();
    const usuarioId = c.get("usuarioId");
    const existente = await obterAtividadeDoUsuario(sql, id, usuarioId);
    if (!existente) return c.json({ erro: "não encontrada" }, 404);
    const parsed = schemaAtividade.partial().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ erro: parsed.error.flatten() }, 400);
    const d = parsed.data;
    await atualizarAtividade(sql, id, {
      titulo: d.titulo,
      horarioLimite: d.horarioLimite,
      diasSemana: d.diasSemana === undefined ? undefined : JSON.stringify(d.diasSemana),
      unicaEm: d.unicaEm,
      avisaCumprimento: d.avisaCumprimento === undefined ? undefined : d.avisaCumprimento ? 1 : 0,
      responsavelId: "responsavelId" in d ? (d.responsavelId ?? null) : undefined,
    });
    const atualizada = await obterAtividadeDoUsuario(sql, id, usuarioId);
    return c.json(serializarAtividade(atualizada as LinhaAtividade));
  });
  atividadesRotas.delete("/:id", async (c) => {
    const alteradas = await arquivarAtividade(sql, c.req.param("id"), c.get("usuarioId"));
    if (alteradas === 0) return c.json({ erro: "não encontrada" }, 404);
    return c.json({ ok: true });
  });
  api.route("/atividades", atividadesRotas);

  // ── /api/registros ──────────────────────────────────────────────────────
  const registrosRotas = new Hono<{ Variables: Vars }>();
  registrosRotas.use("*", auth);
  registrosRotas.get("/hoje", async (c) => {
    const usuarioId = c.get("usuarioId");
    const usuario = await obterUsuarioPorId(sql, usuarioId);
    if (!usuario) return c.json({ erro: "usuário não encontrado" }, 404);
    const hoje = DateTime.now().setZone(usuario.fuso).toFormat("yyyy-MM-dd");
    const todas = await listarAtividadesDoUsuario(sql, usuarioId);
    const previstas = todas.filter((a) =>
      previstaEm(
        {
          id: a.id,
          usuarioId: a.usuarioId,
          titulo: a.titulo,
          horarioLimite: a.horarioLimite,
          diasSemana: JSON.parse(a.diasSemana) as number[],
          unicaEm: a.unicaEm ?? undefined,
          avisaCumprimento: Boolean(a.avisaCumprimento),
          responsavelId: a.responsavelId ?? undefined,
          desde: a.desde,
          arquivada: Boolean(a.arquivada),
          fuso: usuario.fuso,
        },
        hoje,
      ),
    );
    const doDia = await Promise.all(
      previstas.map(async (a) => {
        const oc = await obterOcorrencia(sql, a.id, hoje);
        return {
          atividadeId: a.id,
          titulo: a.titulo,
          horarioLimite: a.horarioLimite,
          estado: oc?.estado ?? "pendente",
          registradoEm: oc?.registradoEm ?? null,
          foto: oc?.foto ?? null,
        };
      }),
    );
    return c.json(doDia);
  });
  registrosRotas.post("/", async (c) => {
    const usuarioId = c.get("usuarioId");
    const parsed = schemaCumprir.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ erro: parsed.error.flatten() }, 400);
    const { atividadeId, data, foto } = parsed.data;
    const agoraServidor = agoraMs();
    const agoraEfetivo =
      parsed.data.registradoEm && parsed.data.registradoEm <= agoraServidor + 30 * 60_000
        ? parsed.data.registradoEm
        : agoraServidor;
    const atividade = await obterAtividadePorIdComDono(sql, atividadeId);
    if (!atividade || atividade.usuarioId !== usuarioId) {
      return c.json({ erro: "atividade não encontrada" }, 404);
    }
    const prazo = prazoEm({ horarioLimite: atividade.horarioLimite, fuso: atividade.fuso }, data);
    await inserirOcorrenciaPendente(sql, atividadeId, data);
    const linha = await obterOcorrencia(sql, atividadeId, data);
    if (!linha) return c.json({ erro: "atividade não encontrada" }, 404);
    const ocorrencia = {
      atividadeId: linha.atividadeId,
      data: linha.data,
      estado: linha.estado,
      registradoEm: linha.registradoEm ?? undefined,
      lembreteEm: linha.lembreteEm ?? undefined,
      avisoDescumprimentoEm: linha.avisoDescumprimentoEm ?? undefined,
      avisoCumprimentoEm: linha.avisoCumprimentoEm ?? undefined,
      detectadoComAtraso: Boolean(linha.detectadoComAtraso),
      tentativas: {
        lembrete_em: linha.tentativasLembrete || undefined,
        aviso_descumprimento_em: linha.tentativasDescumprimento || undefined,
        aviso_cumprimento_em: linha.tentativasCumprimento || undefined,
      },
    };
    const resultado = registrarCumprimento(ocorrencia as never, agoraEfetivo, prazo);
    if (!resultado.ok) return c.json({ ok: false, motivo: resultado.motivo });
    await gravarCumprimentoOcorrencia(sql, {
      atividadeId,
      data,
      estado: resultado.estado,
      registradoEm: agoraEfetivo,
      foto: foto ?? linha.foto,
    });
    if (atividade.avisaCumprimento) {
      try {
        await notif.enviarCumprimento(
          atividadeId,
          atividade.nomeDono,
          atividade.titulo,
          agoraEfetivo,
          atividade.fuso,
          resultado.estado === "cumprida_com_atraso",
          foto,
        );
      } catch {
        /* falha silenciosa */
      }
    }
    void registrarEvento(sql, usuarioId, "atividade_cumprida");
    return c.json({ ok: true, estado: resultado.estado });
  });
  registrosRotas.get("/historico", async (c) => {
    const usuarioId = c.get("usuarioId");
    const usuario = await obterUsuarioPorId(sql, usuarioId);
    if (!usuario) return c.json({ erro: "usuário não encontrado" }, 404);
    const semanas = Number(c.req.query("semanas") ?? "8");
    const hoje = DateTime.now().setZone(usuario.fuso);
    const inicioPeriodo = hoje.startOf("week").minus({ weeks: semanas - 1 });
    const ocs = await listarOcorrenciasDoPeriodo(
      sql,
      usuarioId,
      inicioPeriodo.toFormat("yyyy-MM-dd"),
      hoje.toFormat("yyyy-MM-dd"),
    );
    const semanaMap = new Map<string, { cumpridas: number; total: number }>();
    for (const o of ocs) {
      const semana = DateTime.fromISO(o.data, { zone: usuario.fuso })
        .startOf("week")
        .toFormat("yyyy-MM-dd");
      const s = semanaMap.get(semana) ?? { cumpridas: 0, total: 0 };
      s.total++;
      if (o.estado === "cumprida" || o.estado === "cumprida_com_atraso") s.cumpridas++;
      semanaMap.set(semana, s);
    }
    const resultado = Array.from(semanaMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([semana, { cumpridas, total }]) => ({
        semana,
        cumpridas,
        total,
        taxa: total > 0 ? Math.round((cumpridas / total) * 100) : null,
      }));
    return c.json(resultado);
  });
  api.route("/registros", registrosRotas);

  // ── /api/responsaveis ────────────────────────────────────────────────────
  const responsaveisRotas = new Hono<{ Variables: Vars }>();
  responsaveisRotas.use("*", auth);
  responsaveisRotas.get("/", async (c) => {
    const lista = await listarResponsaveisDoUsuario(sql, c.get("usuarioId"));
    return c.json(lista.map(serializarResponsavel));
  });
  responsaveisRotas.post("/convidar", async (c) => {
    const usuarioId = c.get("usuarioId");
    const cfg = cfgAtual();
    if (!cfg.botUsername) return c.json({ erro: "BOT_USERNAME não configurado" }, 500);
    const id = uuid();
    const codigoConvite = uuid().replace(/-/g, "");
    const expiraEm = agoraMs() + DURACAO_CONVITE_MS;
    await inserirConviteResponsavel(sql, {
      id,
      usuarioId,
      codigoConvite,
      conviteExpiraEm: expiraEm,
    });
    void registrarEvento(sql, usuarioId, "responsavel_convidado");
    return c.json(
      {
        id,
        urlConvite: `https://t.me/${cfg.botUsername}?start=convite_${codigoConvite}`,
        expiraEm,
      },
      201,
    );
  });
  responsaveisRotas.delete("/:id", async (c) => {
    const usuarioId = c.get("usuarioId");
    const alteradas = await desativarResponsavel(sql, c.req.param("id"), usuarioId);
    if (alteradas === 0) return c.json({ erro: "não encontrado ou inativo" }, 404);
    void registrarEvento(sql, usuarioId, "responsavel_removido");
    return c.json({ ok: true });
  });
  api.route("/responsaveis", responsaveisRotas);

  // ── /api/foto ────────────────────────────────────────────────────────────
  const fotoRotas = new Hono<{ Variables: Vars }>();
  fotoRotas.use("*", auth);
  fotoRotas.post("/", async (c) => {
    const usuarioId = c.get("usuarioId");
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ erro: "multipart inválido" }, 400);
    const bruto = form.get("file");
    const file = bruto as unknown as { size?: number; arrayBuffer?: () => Promise<ArrayBuffer> };
    if (!bruto || typeof bruto === "string" || typeof file.size !== "number") {
      return c.json({ erro: "campo 'file' ausente" }, 400);
    }
    if (file.size > 10 * 1024 * 1024) return c.json({ erro: "foto maior que 10 MB" }, 413);
    const usuario = await obterUsuarioPorId(sql, usuarioId);
    if (!usuario) return c.json({ erro: "usuário não encontrado" }, 404);
    const bytes = new Uint8Array(await (file.arrayBuffer?.() ?? new ArrayBuffer(0)));
    try {
      const resposta = await telegram.enviarFoto(usuario.chatTelegram, bytes, {
        nome: "foto.jpg",
        caption: "📷 Foto registrada",
      });
      return c.json({ fileId: resposta.fileId ?? null });
    } catch (erro) {
      console.error("[foto] erro ao enviar ao Telegram:", erro);
      return c.json({ erro: "falha ao enviar foto" }, 502);
    }
  });
  api.route("/foto", fotoRotas);

  // ── /api/interno ────────────────────────────────────────────────────────
  const internoRotas = new Hono();
  internoRotas.post("/cumprir-telegram", async (c) => {
    const parsed = schemaCumprirTelegram.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ ok: false, motivo: "dados_invalidos" }, 400);
    const resultado = await cumprirPorChat(sql, notif, parsed.data);
    if (!resultado.ok) return c.json({ ok: false, motivo: resultado.motivo }, 404);
    return c.json({ ok: true, estado: resultado.estado });
  });
  internoRotas.post("/criar-usuario-teste", async (c) => {
    if (!cfgAtual().modoTeste) return c.json({ erro: "Disponível apenas em modo de teste" }, 403);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const nome = typeof body.nome === "string" ? body.nome : "Teste E2E";
    const chatTelegram =
      typeof body.chatTelegram === "string" ? body.chatTelegram : `e2e_${uuid().slice(0, 8)}`;
    const varianteAb = typeof body.varianteAb === "string" ? body.varianteAb : "t1=b;t2=a";
    const agora = agoraMs();
    const usuarioId = uuid();
    const sessaoId = uuid();
    const existente = await obterUsuarioPorChat(sql, chatTelegram);
    const uidFinal = existente?.id ?? usuarioId;
    if (!existente) {
      await criarUsuario(sql, {
        id: usuarioId,
        chatTelegram,
        nome,
        fuso: cfgAtual().fusoPadrao,
        varianteAb,
        criadoEm: agora,
      });
    }
    await criarSessao(sql, {
      id: sessaoId,
      usuarioId: uidFinal,
      expiraEm: agora + DURACAO_SESSAO_MS,
    });
    return c.json({ sessaoId, usuarioId: uidFinal });
  });
  api.route("/interno", internoRotas);

  app.route("/api", api);

  // ── Webhook do Telegram (Workers) ────────────────────────────────────────
  if (config.webhookSegredo) {
    app.post(`/bot/${config.webhookSegredo}`, async (c) => {
      const atualizacao = await c.req.json().catch(() => null);
      if (!atualizacao) return c.json({ ok: false }, 400);
      try {
        await processarAtualizacao(sql, telegram, config, atualizacao);
      } catch (erro) {
        console.error("[bot] erro ao tratar update:", erro);
      }
      // O Telegram só exige 200; erros internos não devem gerar reenvio.
      return c.json({ ok: true });
    });
  }

  return app;
}

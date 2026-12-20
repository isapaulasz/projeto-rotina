/**
 * Tratamento das mensagens do bot, independente do transporte.
 *
 * O mesmo `processarAtualizacao` serve ao polling do PC (`getUpdates`) e ao
 * webhook do Worker — apenas a entrega do update muda entre os ambientes.
 * Comandos: /start (login + convite), /parar, /apagar, /ajuda
 * Callbacks: cumprir:atividadeId:data, convite:aceitar|recusar:id, apagar:confirmar
 */
import {
  aceitarResponsavel,
  apagarUsuarioPorId,
  criarUsuario,
  marcarCodigoUsado,
  marcarResponsavelSaiu,
  obterCodigoLogin,
  obterResponsavelAtivoPorChat,
  obterResponsavelPorCodigoConvite,
  obterResponsavelPorId,
  obterUsuarioPorChat,
  obterUsuarioPorId,
  recusarResponsavel,
  vincularCodigoLogin,
} from "./acesso.js";
import type { Config } from "./config.js";
import { cumprirPorChat } from "./cumprir.js";
import { registrarEvento } from "./eventos.js";
import { agoraMs, uuid } from "./ids.js";
import { NotificadorTelegram } from "./notificador.js";
import type { Sql } from "./sql.js";
import type { TelegramCliente } from "./telegram.js";
import * as T from "./textos.js";
import { sortearVariantes } from "./variantes.js";

export interface AtualizacaoTelegram {
  update_id?: number;
  message?: {
    chat?: { id?: number | string };
    from?: { id?: number | string; first_name?: string; last_name?: string };
    text?: string;
  };
  callback_query?: {
    id?: number | string;
    from?: { id?: number | string; first_name?: string; last_name?: string };
    message?: { chat?: { id?: number | string }; message_id?: number | string };
    data?: string;
  };
}

function nomeDe(from: { first_name?: string; last_name?: string } | undefined, padrao: string) {
  return [from?.first_name, from?.last_name].filter(Boolean).join(" ") || padrao;
}

export async function processarAtualizacao(
  sql: Sql,
  telegram: TelegramCliente,
  cfg: Config,
  atualizacao: AtualizacaoTelegram,
): Promise<void> {
  const mensagem = atualizacao.message;
  const callback = atualizacao.callback_query;
  if (mensagem?.text) {
    const texto = mensagem.text.trim();
    const chatId = String(mensagem.chat?.id ?? mensagem.from?.id ?? "");
    const nome = nomeDe(mensagem.from, "Usuário");
    const comando = texto.split(/\s+/)[0] ?? "";
    const payload = texto.slice(comando.length).trim();
    if (comando === "/start") return tratarStart(sql, telegram, cfg, chatId, nome, payload);
    if (comando === "/parar") return tratarParar(sql, telegram, chatId);
    if (comando === "/apagar") return tratarApagar(sql, telegram, chatId);
    if (comando === "/ajuda" || comando === "/help") {
      await telegram.enviarMensagem(chatId, T.AJUDA);
      return;
    }
    return; // texto comum: ignorado
  }
  if (callback?.data) {
    await tratarCallback(sql, telegram, callback);
  }
}

// ── /start ──────────────────────────────────────────────────────────────────
async function tratarStart(
  sql: Sql,
  telegram: TelegramCliente,
  cfg: Config,
  chatId: string,
  nome: string,
  payload: string,
) {
  if (payload.startsWith("convite_")) {
    return tratarConvite(sql, telegram, chatId, nome, payload.slice("convite_".length));
  }
  if (payload.length > 0) {
    return tratarLogin(sql, cfg, telegram, chatId, nome, payload);
  }
  await telegram.enviarMensagem(chatId, T.BEM_VINDO, { parse_mode: "Markdown" });
}

// ── login por código ────────────────────────────────────────────────────────
async function tratarLogin(
  sql: Sql,
  cfg: Config,
  telegram: TelegramCliente,
  chatId: string,
  nome: string,
  codigo: string,
) {
  const agora = agoraMs();
  const cod = await obterCodigoLogin(sql, codigo);
  if (!cod || Number(cod.usado) !== 0 || cod.expiraEm < agora) {
    await telegram.enviarMensagem(chatId, T.LOGIN_EXPIRADO);
    return;
  }
  // Marca como usado imediatamente (evita corrida entre dois envios).
  await marcarCodigoUsado(sql, codigo);
  let usuarioId = cod.usuarioId;
  if (!usuarioId) {
    const existente = await obterUsuarioPorChat(sql, chatId);
    if (existente) {
      usuarioId = existente.id;
    } else {
      usuarioId = uuid();
      await criarUsuario(sql, {
        id: usuarioId,
        chatTelegram: chatId,
        nome,
        fuso: cfg.fusoPadrao,
        varianteAb: sortearVariantes(),
        criadoEm: agora,
      });
    }
  }
  // Associa o código ao usuário e grava o chat para o polling do PWA.
  await vincularCodigoLogin(sql, { codigo, usuarioId, chatTelegram: chatId });
  const usuario = await obterUsuarioPorId(sql, usuarioId);
  await telegram.enviarMensagem(chatId, T.LOGIN_OK(usuario?.nome ?? nome), {
    parse_mode: "Markdown",
  });
}

// ── convite de responsável ───────────────────────────────────────────────────
async function tratarConvite(
  sql: Sql,
  telegram: TelegramCliente,
  chatId: string,
  nome: string,
  codigoConvite: string,
) {
  const resp = await obterResponsavelPorCodigoConvite(sql, codigoConvite);
  if (!resp || resp.estado !== "convidado" || (resp.conviteExpiraEm ?? 0) < agoraMs()) {
    await telegram.enviarMensagem(chatId, T.CONVITE_EXPIRADO);
    return;
  }
  const usuario = await obterUsuarioPorId(sql, resp.usuarioId);
  await telegram.enviarMensagem(chatId, T.CONVITE_RECEBIDO(usuario?.nome ?? "o usuário"), {
    parse_mode: "Markdown",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Aceitar", callback_data: `convite:aceitar:${resp.id}` },
          { text: "❌ Recusar", callback_data: `convite:recusar:${resp.id}` },
        ],
      ],
    },
  });
}

// ── /parar ──────────────────────────────────────────────────────────────────
async function tratarParar(sql: Sql, telegram: TelegramCliente, chatId: string) {
  const resp = await obterResponsavelAtivoPorChat(sql, chatId);
  if (!resp) {
    await telegram.enviarMensagem(chatId, T.PARAR_SEM_VINCULO);
    return;
  }
  await marcarResponsavelSaiu(sql, resp.id);
  const usuario = await obterUsuarioPorId(sql, resp.usuarioId);
  if (usuario) {
    try {
      await telegram.enviarMensagem(
        usuario.chatTelegram,
        T.USUARIO_SEM_RESPONSAVEL(resp.nome ?? "Seu responsável"),
        { parse_mode: "Markdown" },
      );
    } catch {
      /* usuário bloqueou o bot */
    }
  }
  void registrarEvento(sql, resp.usuarioId, "responsavel_removido");
  await telegram.enviarMensagem(chatId, T.PARAR_OK);
}

// ── /apagar ─────────────────────────────────────────────────────────────────
async function tratarApagar(sql: Sql, telegram: TelegramCliente, chatId: string) {
  const usuario = await obterUsuarioPorChat(sql, chatId);
  if (!usuario) {
    await telegram.enviarMensagem(chatId, T.APAGAR_SEM_CONTA);
    return;
  }
  await telegram.enviarMensagem(chatId, T.APAGAR_CONFIRMACAO, {
    reply_markup: {
      inline_keyboard: [[{ text: "🗑 Apagar meus dados", callback_data: "apagar:confirmar" }]],
    },
  });
}

// ── callbacks ────────────────────────────────────────────────────────────────
async function tratarCallback(
  sql: Sql,
  telegram: TelegramCliente,
  callback: NonNullable<AtualizacaoTelegram["callback_query"]>,
) {
  const dados = callback.data ?? "";
  const callbackId = String(callback.id ?? callback.from?.id ?? "");
  const chatId = String(callback.message?.chat?.id ?? callback.from?.id ?? "");
  const messageId = callback.message?.message_id ?? "";
  const nome = nomeDe(callback.from, "Responsável");

  const convite = /^convite:(aceitar|recusar):(.+)$/.exec(dados);
  if (convite) {
    // Não interrompe a ação se o callback_query já tiver expirado no Telegram.
    await telegram.responderCallback(callbackId).catch((erro) => {
      console.warn("[bot] falha ao responder callback de convite:", erro);
    });
    const acao = convite[1] ?? "";
    const respId = convite[2] ?? "";
    const resp = await obterResponsavelPorId(sql, respId);
    if (!resp || resp.estado !== "convidado") {
      await telegram.editarTexto(chatId, messageId, T.CONVITE_EXPIRADO).catch(() => {});
      return;
    }
    if (acao === "recusar") {
      await recusarResponsavel(sql, respId);
      await telegram.editarTexto(chatId, messageId, T.CONVITE_RECUSADO).catch(() => {});
      return;
    }
    await aceitarResponsavel(sql, { id: respId, chatTelegram: chatId, nome });
    const usuario = await obterUsuarioPorId(sql, resp.usuarioId);
    await telegram
      .editarTexto(chatId, messageId, T.CONVITE_ACEITO(usuario?.nome ?? "o usuário"), {
        parse_mode: "Markdown",
      })
      .catch(() => {});
    void registrarEvento(sql, resp.usuarioId, "responsavel_aceitou");
    return;
  }

  if (dados === "apagar:confirmar") {
    await telegram.responderCallback(callbackId).catch((erro) => {
      console.warn("[bot] falha ao responder callback de apagar:", erro);
    });
    const usuario = await obterUsuarioPorChat(sql, chatId);
    if (!usuario) {
      await telegram.editarTexto(chatId, messageId, T.APAGAR_SEM_CONTA).catch(() => {});
      return;
    }
    // ON DELETE CASCADE remove sessões, atividades, ocorrências, responsáveis
    // e códigos de login; eventos ficam com usuario_id nulo (métricas anônimas).
    await apagarUsuarioPorId(sql, usuario.id);
    await telegram.editarTexto(chatId, messageId, T.APAGADO).catch(() => {});
    return;
  }

  const cumprir = /^cumprir:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(dados);
  if (cumprir) {
    await telegram.responderCallback(callbackId, "Registrando…").catch((erro) => {
      console.warn("[bot] falha ao responder callback de cumprir:", erro);
    });
    const atividadeId = cumprir[1] ?? "";
    const data = cumprir[2] ?? "";
    const notif = new NotificadorTelegram(sql, telegram);
    const resultado = await cumprirPorChat(sql, notif, { chatId, atividadeId, data });
    if (resultado.ok) {
      await telegram.removerTeclado(chatId, messageId).catch(() => {});
      await telegram.enviarMensagem(chatId, "✅ Registrado!");
    } else if (resultado.motivo === "ja_registrada") {
      await telegram.removerTeclado(chatId, messageId).catch(() => {});
      await telegram.enviarMensagem(chatId, "Já registrado anteriormente.");
    } else {
      await telegram.enviarMensagem(chatId, "Não foi possível registrar. Tente pelo app.");
    }
    return;
  }
}

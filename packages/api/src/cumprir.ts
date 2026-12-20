/**
 * Registro de cumprimento identificado pelo chat do Telegram.
 * Usado pelo botão "Cumpri" do Telegram e pela rota interna do servidor —
 * no Worker, os dois caminhos chamam esta função diretamente, sem HTTP interno.
 */
import { type Ocorrencia, prazoEm, registrarCumprimento } from "@rotina/core";
import {
  gravarCumprimentoOcorrencia,
  inserirOcorrenciaPendente,
  obterAtividadePorIdComDono,
  obterOcorrencia,
} from "./acesso.js";
import type { LinhaOcorrencia } from "./acesso.js";
import { registrarEvento } from "./eventos.js";
import { NotificadorTelegram } from "./notificador.js";
import type { Sql } from "./sql.js";
import type { TelegramCliente } from "./telegram.js";

export type EnvioCumprimento = NotificadorTelegram | TelegramCliente;

export interface PedidoCumprir {
  chatId: string;
  atividadeId: string;
  data: string;
}

export type ResultadoCumprir =
  | { ok: true; estado: string }
  | { ok: false; motivo: "nao_encontrada" | "ja_registrada" };

function ocorrenciaDeLinha(l: LinhaOcorrencia): Ocorrencia {
  return {
    atividadeId: l.atividadeId,
    data: l.data,
    estado: l.estado as Ocorrencia["estado"],
    registradoEm: l.registradoEm ?? undefined,
    detectadoComAtraso: Boolean(l.detectadoComAtraso),
    tentativas: {
      lembrete_em: l.tentativasLembrete || undefined,
      aviso_descumprimento_em: l.tentativasDescumprimento || undefined,
      aviso_cumprimento_em: l.tentativasCumprimento || undefined,
    },
  };
}

/** Extrai o notificador de qualquer forma de envio aceita. */
export function notificadorDe(sql: Sql, envio: EnvioCumprimento): NotificadorTelegram {
  const e = envio as NotificadorTelegram;
  if (typeof e.enviarCumprimento === "function") return e;
  return new NotificadorTelegram(sql, envio as TelegramCliente);
}

export async function cumprirPorChat(
  sql: Sql,
  envio: EnvioCumprimento,
  pedido: PedidoCumprir,
  agora = Date.now(),
): Promise<ResultadoCumprir> {
  const { chatId, atividadeId, data } = pedido;
  const atividade = await obterAtividadePorIdComDono(sql, atividadeId, chatId);
  if (!atividade) return { ok: false, motivo: "nao_encontrada" };
  await inserirOcorrenciaPendente(sql, atividadeId, data);
  const linha = await obterOcorrencia(sql, atividadeId, data);
  if (!linha) return { ok: false, motivo: "nao_encontrada" };
  const prazo = prazoEm({ horarioLimite: atividade.horarioLimite, fuso: atividade.fuso }, data);
  const resultado = registrarCumprimento(ocorrenciaDeLinha(linha), agora, prazo);
  if (!resultado.ok) return { ok: false, motivo: "ja_registrada" };
  await gravarCumprimentoOcorrencia(sql, {
    atividadeId,
    data,
    estado: resultado.estado,
    registradoEm: agora,
    foto: linha.foto,
  });
  if (atividade.avisaCumprimento) {
    try {
      const notif = notificadorDe(sql, envio);
      await notif.enviarCumprimento(
        atividadeId,
        atividade.nomeDono,
        atividade.titulo,
        agora,
        atividade.fuso,
        resultado.estado === "cumprida_com_atraso",
        linha.foto ?? undefined,
      );
    } catch {
      /* falha silenciosa no aviso de cumprimento */
    }
  }
  void registrarEvento(sql, atividade.usuarioId, "atividade_cumprida");
  return { ok: true, estado: resultado.estado };
}

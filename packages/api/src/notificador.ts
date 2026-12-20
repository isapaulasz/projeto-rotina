/**
 * Implementação do `Notificador` do core sobre o cliente Telegram e a porta Sql.
 * Envia lembrete, descumprimento, falha de entrega e cumprimento.
 */
import type { ContextoAviso, Notificador } from "@rotina/core";
import { DateTime } from "luxon";
import {
  obterAtividadePorIdComDono,
  obterResponsavelPorId,
  responsavelAtivoDaAtividade,
} from "./acesso.js";
import { configPadrao } from "./config.js";
import { registrarEvento } from "./eventos.js";
import { type Sql, sqlDe } from "./sql.js";
import { type TelegramCliente, telegramDe } from "./telegram.js";
import * as T from "./textos.js";
import { varianteDe } from "./variantes.js";

export class NotificadorTelegram implements Notificador {
  private sql: Sql;
  private clienteTelegram: TelegramCliente;
  private appUrl?: string;

  /**
   * Aceita as duas ordens usadas no projeto:
   *   - servidor/testes: `new NotificadorTelegram(botOuDb, dbOuBot)`
   *   - worker: `new NotificadorTelegram(sql, telegram)`
   */
  constructor(a?: unknown, b?: unknown, appUrl?: string) {
    const pareceTelegram = (x: unknown) => {
      const v = x as { enviarMensagem?: unknown; api?: unknown } | null | undefined;
      return Boolean(v && ("enviarMensagem" in v || "api" in v));
    };
    if (pareceTelegram(a)) {
      this.clienteTelegram = telegramDe(a);
      this.sql = sqlDe(b);
    } else {
      this.sql = sqlDe(a);
      this.clienteTelegram = telegramDe(b);
    }
    this.appUrl = appUrl;
  }

  /** Cliente Telegram em uso — permite reutilizar a conexão na montagem do app. */
  get cliente(): TelegramCliente {
    return this.clienteTelegram;
  }

  private async dadosParaAviso(c: ContextoAviso) {
    const atividade = await obterAtividadePorIdComDono(this.sql, c.atividade.id);
    if (!atividade) throw new Error(`Atividade ${c.atividade.id} não encontrada`);
    let chatResponsavel: string | null = null;
    let nomeResponsavel: string | null = null;
    if (atividade.responsavelId) {
      const resp = await obterResponsavelPorId(this.sql, atividade.responsavelId);
      if (resp?.estado === "ativo") {
        chatResponsavel = resp.chatTelegram ?? null;
        nomeResponsavel = resp.nome ?? null;
      }
    }
    const horaFormatada = DateTime.fromMillis(c.prazo, { zone: atividade.fuso }).toFormat("HH:mm");
    return {
      nomeUsuario: atividade.nomeDono,
      chatUsuario: atividade.chatDono,
      chatResponsavel,
      nomeResponsavel,
      fusoUsuario: atividade.fuso,
      horaFormatada,
      varianteAb: await this.varianteDoUsuario(atividade.usuarioId),
    };
  }

  private async varianteDoUsuario(usuarioId: string): Promise<string | null> {
    const { obterVarianteAb } = await import("./acesso.js");
    return obterVarianteAb(this.sql, usuarioId);
  }

  async enviarLembrete(c: ContextoAviso): Promise<void> {
    const d = await this.dadosParaAviso(c);
    const urlApp = this.appUrl ?? configPadrao().appUrl;
    // Teste T1: variante "a" recebe só texto com link (sem botão Cumpri).
    const teclado =
      varianteDe(d.varianteAb, "t1") === "a"
        ? { inline_keyboard: [[{ text: "📱 Abrir o app", url: urlApp }]] }
        : {
            inline_keyboard: [
              [
                { text: "✅ Cumpri", callback_data: `cumprir:${c.atividade.id}:${c.data}` },
                { text: "📱 Abrir o app", url: urlApp },
              ],
            ],
          };
    await this.clienteTelegram.enviarMensagem(
      d.chatUsuario,
      T.LEMBRETE(c.atividade.titulo, d.horaFormatada),
      { parse_mode: "Markdown", reply_markup: teclado },
    );
    void registrarEvento(this.sql, c.atividade.usuarioId, "lembrete_enviado");
  }

  async enviarDescumprimento(c: ContextoAviso): Promise<void> {
    const d = await this.dadosParaAviso(c);
    if (d.chatResponsavel && d.nomeResponsavel) {
      await this.clienteTelegram.enviarMensagem(
        d.chatResponsavel,
        T.DESCUMPRIMENTO_RESPONSAVEL(
          d.nomeUsuario,
          c.atividade.titulo,
          d.horaFormatada,
          c.atrasado,
        ),
        { parse_mode: "Markdown" },
      );
    }
    await this.clienteTelegram.enviarMensagem(
      d.chatUsuario,
      T.DESCUMPRIMENTO_USUARIO(d.nomeResponsavel ?? "Seu responsável", c.atividade.titulo),
      {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "📝 Registrar agora", callback_data: `cumprir:${c.atividade.id}:${c.data}` }],
          ],
        },
      },
    );
    void registrarEvento(this.sql, c.atividade.usuarioId, "aviso_descumprimento_enviado");
  }

  async enviarFalhaEntrega(c: ContextoAviso): Promise<void> {
    const d = await this.dadosParaAviso(c);
    await this.clienteTelegram.enviarMensagem(
      d.chatUsuario,
      T.FALHA_ENTREGA(d.nomeResponsavel ?? "Seu responsável"),
      { parse_mode: "Markdown" },
    );
  }

  /** Envia aviso de cumprimento ao responsável (chamado ao registrar). */
  async enviarCumprimento(
    atividadeId: string,
    nomeUsuario: string,
    titulo: string,
    registradoEm: number,
    fuso: string,
    atraso: boolean,
    fileIdFoto?: string,
  ): Promise<void> {
    const responsavel = await responsavelAtivoDaAtividade(this.sql, atividadeId);
    if (!responsavel?.chatTelegram) return;
    const hora = DateTime.fromMillis(registradoEm, { zone: fuso }).toFormat("HH:mm");
    const texto = atraso
      ? T.CUMPRIMENTO_ATRASADO_RESPONSAVEL(nomeUsuario, titulo, hora)
      : T.CUMPRIMENTO_RESPONSAVEL(nomeUsuario, titulo, hora);
    if (fileIdFoto) {
      await this.clienteTelegram.enviarFoto(responsavel.chatTelegram, fileIdFoto, {
        caption: texto,
        parse_mode: "Markdown",
      });
    } else {
      await this.clienteTelegram.enviarMensagem(responsavel.chatTelegram, texto, {
        parse_mode: "Markdown",
      });
    }
  }
}

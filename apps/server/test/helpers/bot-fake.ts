/**
 * Bot Telegram simulado para testes.
 * Registra todas as mensagens enviadas sem fazer chamadas HTTP.
 */

export interface MensagemEnviada {
  chatId: string;
  texto?: string;
  caption?: string;
  fileId?: string;
  replyMarkup?: unknown;
}

export function criarBotFake() {
  const mensagens: MensagemEnviada[] = [];

  const api = {
    sendMessage: async (chatId: number | string, text: string, opts?: any) => {
      mensagens.push({ chatId: String(chatId), texto: text, replyMarkup: opts?.reply_markup });
      return { message_id: mensagens.length };
    },
    sendPhoto: async (chatId: number | string, fileId: string, opts?: any) => {
      mensagens.push({
        chatId: String(chatId),
        fileId,
        caption: opts?.caption,
        replyMarkup: opts?.reply_markup,
      });
      return { message_id: mensagens.length };
    },
  };

  return { api, mensagens };
}

export type BotFake = ReturnType<typeof criarBotFake>;

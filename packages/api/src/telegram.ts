/**
 * Cliente Telegram portável (PC e Workers).
 *
 * Envia mensagens, fotos e botões pela HTTP API do Telegram com `fetch` —
 * disponível no Node 22 e no Workers. No PC, o recebimento continua por
 * consulta periódica (`getUpdates`), ver `polling.ts`; no Workers, chega por
 * webhook e é tratado em `bot.ts`.
 */
export interface OpcoesEnvio {
  parse_mode?: string;
  reply_markup?: unknown;
}

export interface OpcoesFoto {
  caption?: string;
  parse_mode?: string;
  nome?: string;
}

export interface RespostaFoto {
  fileId?: string;
}

export interface TelegramCliente {
  enviarMensagem(chat: string | number, texto: string, opts?: OpcoesEnvio): Promise<void>;
  /** `foto` pode ser um file_id do Telegram ou os bytes de um upload. */
  enviarFoto(
    chat: string | number,
    foto: string | Uint8Array,
    opts?: OpcoesFoto,
  ): Promise<RespostaFoto>;
  editarTexto(
    chat: string | number,
    messageId: number | string,
    texto: string,
    opts?: OpcoesEnvio,
  ): Promise<void>;
  removerTeclado(chat: string | number, messageId: number | string): Promise<void>;
  responderCallback(id: string | number, texto?: string): Promise<void>;
}

export interface OpcoesTelegramFetch {
  /** Base da API — injetada nos testes para capturar as chamadas. */
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export class TelegramFetch implements TelegramCliente {
  private base: string;
  private fetchFn: typeof fetch;
  constructor(
    private token: string,
    opcoes: OpcoesTelegramFetch = {},
  ) {
    this.base = opcoes.baseUrl ?? "https://api.telegram.org";
    this.fetchFn = opcoes.fetchFn ?? fetch.bind(globalThis);
  }
  private async chamar<T = unknown>(metodo: string, corpo: Record<string, unknown>): Promise<T> {
    const resposta = await this.fetchFn(`${this.base}/bot${this.token}/${metodo}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const json = (await resposta.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: T;
    };
    if (!resposta.ok || json.ok === false) {
      const detalhe = json.description ? ` (${json.description})` : "";
      throw new Error(`Telegram ${metodo}: HTTP ${resposta.status}${detalhe}`);
    }
    return json.result as T;
  }
  async enviarMensagem(
    chat: string | number,
    texto: string,
    opts: OpcoesEnvio = {},
  ): Promise<void> {
    await this.chamar("sendMessage", { chat_id: chat, text: texto, ...opts });
  }
  async enviarFoto(
    chat: string | number,
    foto: string | Uint8Array,
    opts: OpcoesFoto = {},
  ): Promise<RespostaFoto> {
    if (typeof foto === "string") {
      const resultado = await this.chamar<{ photo?: { file_id: string }[] }>("sendPhoto", {
        chat_id: chat,
        photo: foto,
        caption: opts.caption,
        parse_mode: opts.parse_mode,
      });
      return { fileId: resultado.photo?.at(-1)?.file_id };
    }
    // Upload multipart — FormData/Blob existem no Node 22 e no Workers.
    const formulario = new FormData();
    formulario.append("chat_id", String(chat));
    if (opts.caption) formulario.append("caption", opts.caption);
    if (opts.parse_mode) formulario.append("parse_mode", opts.parse_mode);
    formulario.append("photo", new Blob([foto as never]), opts.nome ?? "foto.jpg");
    const resposta = await this.fetchFn(`${this.base}/bot${this.token}/sendPhoto`, {
      method: "POST",
      body: formulario,
    });
    const json = (await resposta.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { photo?: { file_id: string }[] };
    };
    if (!resposta.ok || json.ok === false) {
      throw new Error(`Telegram sendPhoto: HTTP ${resposta.status}`);
    }
    return { fileId: json.result?.photo?.at(-1)?.file_id };
  }
  async editarTexto(
    chat: string | number,
    messageId: number | string,
    texto: string,
    opts: OpcoesEnvio = {},
  ): Promise<void> {
    await this.chamar("editMessageText", {
      chat_id: chat,
      message_id: messageId,
      text: texto,
      ...opts,
    });
  }
  async removerTeclado(chat: string | number, messageId: number | string): Promise<void> {
    await this.chamar("editMessageReplyMarkup", {
      chat_id: chat,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    });
  }
  async responderCallback(id: string | number, texto?: string): Promise<void> {
    await this.chamar("answerCallbackQuery", { callback_query_id: id, text: texto });
  }
}

/**
 * Normaliza o que chega às fábricas compartilhadas. Aceita, em qualquer nível:
 * um cliente pronto (`TelegramFetch` ou equivalente), o `BotServidor` do PC
 * (`{ api: TelegramFetch, start, stop }`) e o bot falso dos testes
 * (`{ api: { sendMessage, sendPhoto } }`).
 */
export function telegramDe(valor: unknown): TelegramCliente {
  if (!valor) throw new Error("telegramDe: cliente não fornecido");
  const v = valor as TelegramCliente & {
    api?: {
      sendMessage?: (chat: unknown, texto: unknown, opts?: unknown) => Promise<unknown>;
      sendPhoto?: (chat: unknown, foto: unknown, opts?: unknown) => Promise<unknown>;
    };
  };
  if (typeof v.enviarMensagem === "function") return v;
  // Bot do PC: api já é um cliente completo.
  if (v.api && typeof (v.api as TelegramCliente).enviarMensagem === "function") {
    return v.api as TelegramCliente;
  }
  // Bot falso dos testes: api tem sendMessage/sendPhoto estilo grammY.
  if (v.api?.sendMessage) {
    const api = v.api;
    return {
      enviarMensagem: async (chat, texto, opts) => {
        await api.sendMessage?.(chat, texto, opts);
      },
      enviarFoto: async (chat, foto, opts) => {
        const resultado = (await api.sendPhoto?.(chat, foto, opts)) as
          | { photo?: { file_id: string }[] }
          | undefined;
        return { fileId: resultado?.photo?.at(-1)?.file_id };
      },
      editarTexto: async () => {},
      removerTeclado: async () => {},
      responderCallback: async () => {},
    };
  }
  throw new Error("telegramDe: objeto Telegram não reconhecido");
}

/**
 * Configuração compartilhada. O servidor no PC lê variáveis de ambiente do
 * processo; o Worker recebe as mesmas chaves como bindings/vars.
 */
export interface Config {
  botUsername: string;
  /** URL pública do PWA — usada nos botões "Abrir o app". */
  appUrl: string;
  fusoPadrao: string;
  /** Habilita rotas e comportamentos exclusivos de teste (E2E). */
  modoTeste: boolean;
  /** Se definido, o app responde ao webhook do Telegram em /bot/<segredo>. */
  webhookSegredo?: string;
}

function envDeProcesso(): Record<string, string | undefined> {
  const processo = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process;
  return processo?.env ?? {};
}

export function configPadrao(env: Record<string, string | boolean | undefined> = {}): Config {
  const e = { ...envDeProcesso(), ...env } as Record<string, string | boolean | undefined>;
  return {
    botUsername: (e.BOT_USERNAME as string | undefined) ?? "",
    appUrl: (e.APP_URL as string | undefined) ?? "http://localhost:3000",
    fusoPadrao: (e.FUSO_PADRAO as string | undefined) ?? "America/Belem",
    modoTeste: e.NODE_ENV === "test" || e.modoTeste === true,
    webhookSegredo: (e.WEBHOOK_SEGREDO as string | undefined) ?? undefined,
  };
}

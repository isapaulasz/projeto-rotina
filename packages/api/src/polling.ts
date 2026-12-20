/**
 * Recebimento por consulta periódica (`getUpdates`) — usado apenas no PC.
 * O Workers recebe os mesmos updates por webhook; nenhum handler muda.
 */
import type { AtualizacaoTelegram } from "./bot.js";
import type { OpcoesTelegramFetch } from "./telegram.js";

export interface OpcoesPolling {
  /** Milissegundos entre chamadas consecutivas de long polling. */
  intervaloMs?: number;
  /** Espera antes de tentar novamente quando getUpdates falha. */
  erroBackoffMs?: number;
  /** Desliga o laço (modo de teste). */
  desabilitado?: boolean;
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

export interface PollingTelegram {
  parar(): void;
}

export function iniciarPollingTelegram(
  token: string,
  aoReceber: (atualizacao: AtualizacaoTelegram) => Promise<void>,
  opcoes: OpcoesPolling = {},
): PollingTelegram {
  // getUpdates já faz long polling (timeout=25); aguardar mais 25s entre
  // chamadas fazia callbacks expirarem antes de serem lidos pelo servidor.
  const intervalo = opcoes.intervaloMs ?? 200;
  const erroBackoff = opcoes.erroBackoffMs ?? 3_000;
  const fetchFn = opcoes.fetchFn ?? fetch.bind(globalThis);
  const base = opcoes.baseUrl ?? "https://api.telegram.org";
  let offset = 0;
  let rodando = !opcoes.desabilitado;
  let temporizador: ReturnType<typeof setTimeout> | null = null;

  async function consultar() {
    if (!rodando) return;
    let espera = intervalo;
    try {
      const resposta = await fetchFn(`${base}/bot${token}/getUpdates?timeout=25&offset=${offset}`, {
        method: "POST",
      });
      const json = (await resposta.json().catch(() => ({}))) as {
        ok?: boolean;
        description?: string;
        result?: { update_id: number }[];
      };
      if (!resposta.ok || json.ok === false) {
        console.error(
          `[polling] getUpdates retornou HTTP ${resposta.status}${
            json.description ? ` (${json.description})` : ""
          }`,
        );
        espera = Math.max(intervalo, erroBackoff);
        return;
      }
      for (const atualizacao of json.result ?? []) {
        offset = Math.max(offset, (atualizacao.update_id ?? 0) + 1);
        try {
          await aoReceber(atualizacao as AtualizacaoTelegram);
        } catch (erro) {
          console.error("[polling] erro ao tratar update:", erro);
        }
      }
    } catch (erro) {
      console.error("[polling] falha no getUpdates:", erro);
      espera = Math.max(intervalo, erroBackoff);
    } finally {
      if (rodando) temporizador = setTimeout(() => void consultar(), espera);
    }
  }

  if (rodando) {
    void consultar();
  } else {
    console.log("[polling] modo de teste: consulta desabilitada");
  }

  return {
    parar() {
      rodando = false;
      if (temporizador) clearTimeout(temporizador);
    },
  };
}

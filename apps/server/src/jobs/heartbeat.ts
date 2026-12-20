/**
 * Heartbeat para monitor externo (US12 — operação no PC).
 *
 * A cada 5 minutos faz GET na URL configurada em HEALTHCHECK_URL.
 * Se a URL não estiver definida, o módulo não faz nada (modo silencioso).
 *
 * Serviços compatíveis: Uptime Kuma (self-hosted), Better Uptime,
 * Healthchecks.io — qualquer um que aceite um GET periódico como "sinal de vida".
 *
 * Em caso de erro, loga no console mas NÃO derruba o processo.
 */

const INTERVALO_MS = 5 * 60_000;

let _intervalo: NodeJS.Timeout | null = null;

export function iniciarHeartbeat(): void {
  const url = process.env.HEALTHCHECK_URL;
  if (!url) {
    console.log(
      "[heartbeat] HEALTHCHECK_URL não configurada — monitor externo desabilitado. " +
        "Defina a variável no .env para receber alertas quando o programa parar.",
    );
    return;
  }

  if (_intervalo) return;

  async function ping() {
    try {
      const res = await fetch(url as string, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) {
        console.warn(`[heartbeat] ping retornou ${res.status}`);
      }
    } catch (err) {
      console.error("[heartbeat] falha ao enviar sinal:", err);
    }
  }

  // Ping imediato ao iniciar (confirma que voltou do ar)
  void ping();

  _intervalo = setInterval(() => void ping(), INTERVALO_MS);
  console.log(`[heartbeat] monitor ativo — ping a cada 5 min para ${url}`);
}

export function pararHeartbeat(): void {
  if (_intervalo) {
    clearInterval(_intervalo);
    _intervalo = null;
  }
}

/**
 * Sincroniza a fila offline com o servidor ao recuperar conexão.
 * Chamado no evento 'online' e na montagem do app.
 */
import { registrosApi } from "../api.js";
import { incrementarTentativas, listarPendentes, remover } from "./fila.js";

const MAX_TENTATIVAS = 5;

export async function sincronizar(): Promise<void> {
  if (!navigator.onLine) return;

  const pendentes = await listarPendentes();
  for (const r of pendentes) {
    if (r.tentativas >= MAX_TENTATIVAS) continue;
    try {
      const res = await registrosApi.cumprir({
        atividadeId: r.atividadeId,
        data: r.data,
        registradoEm: r.registradoEm,
        foto: r.foto,
      });
      // Aceita tanto ok quanto já_registrada (idempotente)
      if (res.ok || res.motivo === "ja_registrada") {
        await remover(r.id!);
      } else {
        await incrementarTentativas(r.id!);
      }
    } catch {
      await incrementarTentativas(r.id!);
    }
  }
}

/** Registra listeners de reconexão. Chame uma vez na inicialização do app. */
export function iniciarSync(): void {
  window.addEventListener("online", () => void sincronizar());
  // Tenta sincronizar imediatamente se já estiver online
  if (navigator.onLine) void sincronizar();
}

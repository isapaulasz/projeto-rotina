import { vencida } from "./tempo";
import type { Ocorrencia } from "./tipos";

export type ResultadoRegistro =
  | { ok: true; estado: "cumprida" | "cumprida_com_atraso"; ocorrencia: Ocorrencia }
  | { ok: false; motivo: "ja_registrada" };

/**
 * Registra o cumprimento. No minuto exato do prazo ainda conta como no prazo.
 * Não duplica no mesmo dia (US03).
 */
export function registrarCumprimento(
  o: Ocorrencia,
  agora: number,
  prazo: number,
): ResultadoRegistro {
  if (o.estado === "cumprida" || o.estado === "cumprida_com_atraso") {
    return { ok: false, motivo: "ja_registrada" };
  }
  const estado = !vencida(prazo, agora) ? "cumprida" : "cumprida_com_atraso";
  return { ok: true, estado, ocorrencia: { ...o, estado, registradoEm: agora } };
}

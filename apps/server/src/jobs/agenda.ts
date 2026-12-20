/**
 * Laço do agendador: chama verificarVencidas() a cada 60 segundos.
 * Idempotente — pode iniciar múltiplas vezes sem duplicar avisos.
 *
 * Fase 4: integra detecção de queda e heartbeat local.
 */
import { relogioReal, verificarVencidas } from "@rotina/core";
import type { Notificador, Repositorio } from "@rotina/core";
import type { Db } from "../db/index.js";
import { detectarQueda, iniciarHeartbeatLocal, pararHeartbeatLocal } from "./registroQueda.js";

let intervalo: NodeJS.Timeout | null = null;

export function iniciarAgenda(repo: Repositorio, notif: Notificador, db: Db): void {
  if (intervalo) return; // já rodando

  // Detecta e loga a janela de queda (se houver) antes do primeiro ciclo
  detectarQueda(db);

  // Mantém o heartbeat local atualizado a cada 60 s
  iniciarHeartbeatLocal(db);

  async function ciclo() {
    try {
      const resumo = await verificarVencidas(repo, notif, relogioReal());
      if (resumo.lembretes + resumo.descumprimentos + resumo.falhas > 0) {
        console.log(
          `[agenda] lembretes=${resumo.lembretes} descumprimentos=${resumo.descumprimentos} falhas=${resumo.falhas}`,
        );
      }
    } catch (err) {
      console.error("[agenda] erro no ciclo:", err);
    }
  }

  // Roda imediatamente ao iniciar (recuperação pós-queda)
  void ciclo();

  intervalo = setInterval(() => void ciclo(), 60_000);
}

export function pararAgenda(): void {
  if (intervalo) {
    clearInterval(intervalo);
    intervalo = null;
  }
  pararHeartbeatLocal();
}

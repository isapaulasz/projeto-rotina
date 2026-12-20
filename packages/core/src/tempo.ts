import { DateTime } from "luxon";
import type { Atividade } from "./tipos";

export const MIN = 60_000;
/** O prazo "08:00" vale até 08:00:59; vence quando o minuto termina. */
export const FIM_DO_MINUTO = MIN;
export const ANTECEDENCIA_LEMBRETE = 15 * MIN;
/** Acima disso, o aviso é marcado "detectado com atraso" (meta: 2 minutos). */
export const TOLERANCIA_ATRASO = 2 * MIN;
/** Quantos dias para trás o agendador olha ao recuperar de uma queda. */
export const JANELA_RECUPERACAO_DIAS = 3;

export function dataLocal(agora: number, fuso: string): string {
  return DateTime.fromMillis(agora, { zone: fuso }).toFormat("yyyy-MM-dd");
}

export function diaDaSemana(data: string, fuso: string): number {
  return DateTime.fromISO(data, { zone: fuso }).weekday;
}

/** Instante (UTC ms) do prazo da atividade em `data`, respeitando fuso e horário de verão. */
export function prazoEm(a: Pick<Atividade, "horarioLimite" | "fuso">, data: string): number {
  const dt = DateTime.fromISO(`${data}T${a.horarioLimite}`, { zone: a.fuso });
  if (!dt.isValid) throw new Error(`Prazo inválido: ${data} ${a.horarioLimite} ${a.fuso}`);
  return dt.toMillis();
}

export function previstaEm(a: Atividade, data: string): boolean {
  if (a.arquivada) return false;
  if (data < a.desde) return false;
  if (a.unicaEm) return a.unicaEm === data;
  return a.diasSemana.includes(diaDaSemana(data, a.fuso));
}

/** Datas candidatas, da mais antiga à de hoje, limitadas por `desde`. */
export function datasCandidatas(
  a: Atividade,
  agora: number,
  dias = JANELA_RECUPERACAO_DIAS,
): string[] {
  const hoje = DateTime.fromMillis(agora, { zone: a.fuso }).startOf("day");
  const saida: string[] = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = hoje.minus({ days: i }).toFormat("yyyy-MM-dd");
    if (previstaEm(a, d)) saida.push(d);
  }
  return saida;
}

export function vencida(prazo: number, agora: number): boolean {
  return agora >= prazo + FIM_DO_MINUTO;
}

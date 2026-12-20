/**
 * Registra eventos para os testes A/B (tabela `eventos`).
 *
 * Tipos documentados no plano:
 *   atividade_criada | responsavel_convidado | responsavel_aceitou
 *   lembrete_enviado | atividade_cumprida    | aviso_descumprimento_enviado
 *   responsavel_removido
 *
 * Falhas silenciosas: o evento é secundário; nunca deve derrubar a operação.
 */
import { inserirEvento, obterVarianteAb } from "./acesso.js";
import { agoraMs, uuid } from "./ids.js";
import { sqlDe } from "./sql.js";

export type TipoEvento =
  | "atividade_criada"
  | "responsavel_convidado"
  | "responsavel_aceitou"
  | "lembrete_enviado"
  | "atividade_cumprida"
  | "aviso_descumprimento_enviado"
  | "responsavel_removido";

function logErro(motivo: string, erro: unknown): void {
  const console = (globalThis as { console?: { error: (...a: unknown[]) => void } }).console;
  console?.error(`[eventos] falha ao registrar: ${motivo}`, erro);
}

export async function registrarEvento(
  banco: unknown,
  usuarioId: string | null,
  tipo: TipoEvento,
): Promise<void> {
  try {
    const sql = sqlDe(banco);
    const variante = usuarioId ? await obterVarianteAb(sql, usuarioId) : null;
    await inserirEvento(sql, {
      id: uuid(),
      usuarioId,
      tipo,
      variante,
      em: agoraMs(),
    });
  } catch (erro) {
    logErro(tipo, erro);
  }
}

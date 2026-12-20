/**
 * Implementação do `Repositorio` do core sobre SQL puro.
 * Roda tanto no SQLite do PC quanto no D1 do Workers (mesmas declarações).
 * A regra de aviso único continua sendo o UPDATE ... WHERE coluna IS NULL.
 */
import type { Atividade, ColunaAviso, Ocorrencia, Repositorio } from "@rotina/core";
import type { LinhaOcorrencia } from "./acesso.js";
import { type Sql, sqlDe } from "./sql.js";

const COLUNA_AVISO: Record<ColunaAviso, string> = {
  lembrete_em: "lembrete_em",
  aviso_descumprimento_em: "aviso_descumprimento_em",
  aviso_cumprimento_em: "aviso_cumprimento_em",
};

const COLUNA_TENTATIVAS: Record<ColunaAviso, string> = {
  lembrete_em: "tentativas_lembrete",
  aviso_descumprimento_em: "tentativas_descumprimento",
  aviso_cumprimento_em: "tentativas_cumprimento",
};

interface LinhaAtividadeRepo {
  id: string;
  usuarioId: string;
  titulo: string;
  horarioLimite: string;
  diasSemana: string;
  unicaEm: string | null;
  avisaCumprimento: number;
  responsavelId: string | null;
  desde: string;
  arquivada: number;
  fuso: string;
}

function linhaParaAtividade(r: LinhaAtividadeRepo): Atividade {
  return {
    id: r.id,
    usuarioId: r.usuarioId,
    titulo: r.titulo,
    horarioLimite: r.horarioLimite,
    diasSemana: JSON.parse(r.diasSemana) as number[],
    unicaEm: r.unicaEm ?? undefined,
    avisaCumprimento: Boolean(r.avisaCumprimento),
    responsavelId: r.responsavelId ?? undefined,
    desde: r.desde,
    arquivada: Boolean(r.arquivada),
    fuso: r.fuso,
  };
}

function linhaParaOcorrencia(r: LinhaOcorrencia): Ocorrencia {
  return {
    atividadeId: r.atividadeId,
    data: r.data,
    estado: r.estado as Ocorrencia["estado"],
    registradoEm: r.registradoEm ?? undefined,
    lembreteEm: r.lembreteEm ?? undefined,
    avisoDescumprimentoEm: r.avisoDescumprimentoEm ?? undefined,
    avisoCumprimentoEm: r.avisoCumprimentoEm ?? undefined,
    detectadoComAtraso: Boolean(r.detectadoComAtraso),
    tentativas: {
      lembrete_em: r.tentativasLembrete || undefined,
      aviso_descumprimento_em: r.tentativasDescumprimento || undefined,
      aviso_cumprimento_em: r.tentativasCumprimento || undefined,
    },
  };
}

const COLS_OCORRENCIA = `
  o.atividade_id AS "atividadeId",
  o.data AS data,
  o.estado AS estado,
  o.registrado_em AS "registradoEm",
  o.foto AS foto,
  o.lembrete_em AS "lembreteEm",
  o.tentativas_lembrete AS "tentativasLembrete",
  o.aviso_descumprimento_em AS "avisoDescumprimentoEm",
  o.tentativas_descumprimento AS "tentativasDescumprimento",
  o.aviso_cumprimento_em AS "avisoCumprimentoEm",
  o.tentativas_cumprimento AS "tentativasCumprimento",
  o.detectado_com_atraso AS "detectadoComAtraso"
`;

export class RepositorioSql implements Repositorio {
  private sql: Sql;
  constructor(banco: Sql | unknown) {
    this.sql = sqlDe(banco);
  }
  async listarAtividades(): Promise<Atividade[]> {
    const linhas = await this.sql.consultar<LinhaAtividadeRepo>(
      `SELECT a.id AS id, a.usuario_id AS "usuarioId", a.titulo AS titulo,
              a.horario_limite AS "horarioLimite", a.dias_semana AS "diasSemana",
              a.unica_em AS "unicaEm", a.avisa_cumprimento AS "avisaCumprimento",
              a.responsavel_id AS "responsavelId", a.desde AS desde,
              a.arquivada AS arquivada, u.fuso AS fuso
       FROM atividades a INNER JOIN usuarios u ON u.id = a.usuario_id
       WHERE a.arquivada = 0`,
    );
    return linhas.map(linhaParaAtividade);
  }
  async obterOuCriarOcorrencia(atividadeId: string, data: string): Promise<Ocorrencia> {
    await this.sql.executar(
      `INSERT OR IGNORE INTO ocorrencias (atividade_id, data, estado, detectado_com_atraso)
       VALUES (?, ?, 'pendente', 0)`,
      [atividadeId, data],
    );
    const [linha] = await this.sql.consultar<LinhaOcorrencia>(
      `SELECT ${COLS_OCORRENCIA} FROM ocorrencias o WHERE o.atividade_id = ? AND o.data = ?`,
      [atividadeId, data],
    );
    if (!linha) throw new Error(`Ocorrência não criada para ${atividadeId} em ${data}`);
    return linhaParaOcorrencia(linha);
  }
  async atualizarOcorrencia(
    atividadeId: string,
    data: string,
    patch: Partial<Pick<Ocorrencia, "estado" | "detectadoComAtraso">>,
  ): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.estado !== undefined) {
      sets.push("estado = ?");
      params.push(patch.estado);
    }
    if (patch.detectadoComAtraso !== undefined) {
      sets.push("detectado_com_atraso = ?");
      params.push(patch.detectadoComAtraso ? 1 : 0);
    }
    if (sets.length === 0) return;
    params.push(atividadeId, data);
    await this.sql.executar(
      `UPDATE ocorrencias SET ${sets.join(", ")} WHERE atividade_id = ? AND data = ?`,
      params,
    );
  }
  async reivindicar(
    atividadeId: string,
    data: string,
    coluna: ColunaAviso,
    agora: number,
  ): Promise<boolean> {
    const col = COLUNA_AVISO[coluna];
    const alteradas = await this.sql.executar(
      `UPDATE ocorrencias SET ${col} = ? WHERE atividade_id = ? AND data = ? AND ${col} IS NULL`,
      [agora, atividadeId, data],
    );
    return alteradas === 1;
  }
  async liberar(atividadeId: string, data: string, coluna: ColunaAviso): Promise<void> {
    const col = COLUNA_AVISO[coluna];
    await this.sql.executar(
      `UPDATE ocorrencias SET ${col} = NULL WHERE atividade_id = ? AND data = ?`,
      [atividadeId, data],
    );
  }
  async registrarTentativa(
    atividadeId: string,
    data: string,
    coluna: ColunaAviso,
  ): Promise<number> {
    const col = COLUNA_TENTATIVAS[coluna];
    await this.sql.executar(
      `UPDATE ocorrencias SET ${col} = ${col} + 1 WHERE atividade_id = ? AND data = ?`,
      [atividadeId, data],
    );
    const [linha] = await this.sql.consultar<Record<string, number>>(
      `SELECT ${col} AS total FROM ocorrencias WHERE atividade_id = ? AND data = ?`,
      [atividadeId, data],
    );
    return Number(linha?.total ?? 0);
  }
}

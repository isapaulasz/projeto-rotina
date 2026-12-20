export type EstadoOcorrencia = "pendente" | "cumprida" | "cumprida_com_atraso" | "descumprida";

/** Colunas de envio únicas em `ocorrencias` (regra do aviso único). */
export type ColunaAviso = "lembrete_em" | "aviso_descumprimento_em" | "aviso_cumprimento_em";

export interface Atividade {
  id: string;
  usuarioId: string;
  titulo: string;
  /** "HH:mm", 24 h, no fuso do usuário */
  horarioLimite: string;
  /** 1 = segunda ... 7 = domingo (ISO). Ignorado se `unicaEm` existir. */
  diasSemana: number[];
  /** Atividade única: data "yyyy-MM-dd" */
  unicaEm?: string;
  avisaCumprimento: boolean;
  responsavelId?: string;
  /** Primeiro dia cobrado "yyyy-MM-dd": impede cobrar dias anteriores ao cadastro */
  desde: string;
  arquivada: boolean;
  fuso: string;
}

export interface Ocorrencia {
  atividadeId: string;
  /** "yyyy-MM-dd" no fuso do usuário */
  data: string;
  estado: EstadoOcorrencia;
  registradoEm?: number;
  lembreteEm?: number;
  avisoDescumprimentoEm?: number;
  avisoCumprimentoEm?: number;
  detectadoComAtraso: boolean;
  tentativas: Partial<Record<ColunaAviso, number>>;
}

export type TipoAviso = "lembrete" | "descumprimento";

export interface AtividadeItem {
  id: string;
  titulo: string;
  horarioLimite: string;
  diasSemana: number[];
  unicaEm?: string | null;
  avisaCumprimento: boolean;
  responsavelId?: string | null;
  desde: string;
  arquivada: boolean;
}

export interface ItemHoje {
  atividadeId: string;
  titulo: string;
  horarioLimite: string;
  estado: "pendente" | "cumprida" | "cumprida_com_atraso" | "descumprida";
  registradoEm: number | null;
  foto: string | null;
}

export interface ResponsavelItem {
  id: string;
  nome: string | null;
  estado: string;
  chatTelegram: string | null;
  conviteExpiraEm: number | null;
}

export interface SemanaHistorico {
  semana: string;
  cumpridas: number;
  total: number;
  taxa: number | null;
}

export interface Sessao {
  sessaoId: string;
  nome?: string;
}

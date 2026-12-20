import type { Repositorio } from "./agenda";
import type { Atividade, ColunaAviso, Ocorrencia } from "./tipos";

const CAMPO: Record<ColunaAviso, "lembreteEm" | "avisoDescumprimentoEm" | "avisoCumprimentoEm"> = {
  lembrete_em: "lembreteEm",
  aviso_descumprimento_em: "avisoDescumprimentoEm",
  aviso_cumprimento_em: "avisoCumprimentoEm",
};

/** Repositório em memória: testes e protótipo. Cada método é atômico (sem await interno). */
export class RepositorioMemoria implements Repositorio {
  atividades: Atividade[] = [];
  ocorrencias = new Map<string, Ocorrencia>();

  private k(id: string, data: string) {
    return `${id}|${data}`;
  }
  async listarAtividades() {
    return this.atividades;
  }
  async obterOuCriarOcorrencia(atividadeId: string, data: string) {
    const k = this.k(atividadeId, data);
    let o = this.ocorrencias.get(k);
    if (!o) {
      o = { atividadeId, data, estado: "pendente", detectadoComAtraso: false, tentativas: {} };
      this.ocorrencias.set(k, o);
    }
    return o;
  }
  async atualizarOcorrencia(
    atividadeId: string,
    data: string,
    patch: Partial<Pick<Ocorrencia, "estado" | "detectadoComAtraso">>,
  ) {
    Object.assign(this.ocorrencias.get(this.k(atividadeId, data)) as Ocorrencia, patch);
  }
  async reivindicar(atividadeId: string, data: string, coluna: ColunaAviso, agora: number) {
    const o = this.ocorrencias.get(this.k(atividadeId, data));
    if (!o || o[CAMPO[coluna]] !== undefined) return false;
    o[CAMPO[coluna]] = agora;
    return true;
  }
  async liberar(atividadeId: string, data: string, coluna: ColunaAviso) {
    const o = this.ocorrencias.get(this.k(atividadeId, data));
    if (o) o[CAMPO[coluna]] = undefined;
  }
  async registrarTentativa(atividadeId: string, data: string, coluna: ColunaAviso) {
    const o = this.ocorrencias.get(this.k(atividadeId, data)) as Ocorrencia;
    o.tentativas[coluna] = (o.tentativas[coluna] ?? 0) + 1;
    return o.tentativas[coluna] as number;
  }
}

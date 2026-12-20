import {
  ANTECEDENCIA_LEMBRETE,
  FIM_DO_MINUTO,
  TOLERANCIA_ATRASO,
  datasCandidatas,
  prazoEm,
  vencida,
} from "./tempo";
import type { Atividade, ColunaAviso, Ocorrencia } from "./tipos";

export const MAX_TENTATIVAS = 3;

export interface ContextoAviso {
  atividade: Atividade;
  data: string;
  prazo: number;
  /** Detectado depois de mais de 2 minutos do vencimento */
  atrasado: boolean;
}

/** Porta de persistência. No servidor: Drizzle/SQLite. Nos testes: memória. */
export interface Repositorio {
  listarAtividades(): Promise<Atividade[]>;
  obterOuCriarOcorrencia(atividadeId: string, data: string): Promise<Ocorrencia>;
  atualizarOcorrencia(
    atividadeId: string,
    data: string,
    patch: Partial<Pick<Ocorrencia, "estado" | "detectadoComAtraso">>,
  ): Promise<void>;
  /** UPDATE ... WHERE coluna IS NULL. Verdadeiro só se alterou uma linha. */
  reivindicar(
    atividadeId: string,
    data: string,
    coluna: ColunaAviso,
    agora: number,
  ): Promise<boolean>;
  /** Volta a coluna a nulo para a próxima volta tentar de novo. */
  liberar(atividadeId: string, data: string, coluna: ColunaAviso): Promise<void>;
  /** Soma 1 às tentativas da coluna e devolve o total. */
  registrarTentativa(atividadeId: string, data: string, coluna: ColunaAviso): Promise<number>;
}

/** Porta de envio. Deve lançar erro se a entrega falhar (ex.: bot bloqueado). */
export interface Notificador {
  enviarLembrete(c: ContextoAviso): Promise<void>;
  enviarDescumprimento(c: ContextoAviso): Promise<void>;
  enviarFalhaEntrega(c: ContextoAviso): Promise<void>;
}

export interface ResumoCiclo {
  lembretes: number;
  descumprimentos: number;
  falhas: number;
}

async function tentar(
  repo: Repositorio,
  c: ContextoAviso,
  coluna: ColunaAviso,
  enviar: () => Promise<void>,
  notif: Notificador,
  resumo: ResumoCiclo,
): Promise<boolean> {
  try {
    await enviar();
    return true;
  } catch {
    const n = await repo.registrarTentativa(c.atividade.id, c.data, coluna);
    if (n < MAX_TENTATIVAS) {
      await repo.liberar(c.atividade.id, c.data, coluna);
    } else {
      // Desiste: mantém a coluna preenchida (nunca mais repete) e avisa o usuário.
      resumo.falhas++;
      try {
        await notif.enviarFalhaEntrega(c);
      } catch {
        /* sem outra saída: o usuário também bloqueou o bot */
      }
    }
    return false;
  }
}

/**
 * Uma volta do agendador. Idempotente: pode rodar a cada 60 s, em paralelo ou depois
 * de uma queda; cada aviso sai uma única vez.
 */
export async function verificarVencidas(
  repo: Repositorio,
  notif: Notificador,
  agora: number,
): Promise<ResumoCiclo> {
  const resumo: ResumoCiclo = { lembretes: 0, descumprimentos: 0, falhas: 0 };
  const atividades = await repo.listarAtividades();

  for (const atividade of atividades) {
    for (const data of datasCandidatas(atividade, agora)) {
      const prazo = prazoEm(atividade, data);
      const o = await repo.obterOuCriarOcorrencia(atividade.id, data);
      const atrasado = agora - (prazo + FIM_DO_MINUTO) > TOLERANCIA_ATRASO;
      const ctx: ContextoAviso = { atividade, data, prazo, atrasado };

      // Lembrete: só enquanto pendente e dentro da janela de 15 min antes do prazo.
      if (
        o.estado === "pendente" &&
        agora >= prazo - ANTECEDENCIA_LEMBRETE &&
        !vencida(prazo, agora) &&
        !o.lembreteEm
      ) {
        if (await repo.reivindicar(atividade.id, data, "lembrete_em", agora)) {
          const ok = await tentar(
            repo,
            ctx,
            "lembrete_em",
            () => notif.enviarLembrete(ctx),
            notif,
            resumo,
          );
          if (ok) resumo.lembretes++;
        }
        continue;
      }

      // Descumprimento: pendente (ou já marcada e ainda sem aviso) depois do prazo.
      if (
        (o.estado === "pendente" || o.estado === "descumprida") &&
        vencida(prazo, agora) &&
        !o.avisoDescumprimentoEm
      ) {
        if (await repo.reivindicar(atividade.id, data, "aviso_descumprimento_em", agora)) {
          await repo.atualizarOcorrencia(atividade.id, data, {
            estado: "descumprida",
            detectadoComAtraso: atrasado,
          });
          if (!atividade.responsavelId) {
            resumo.descumprimentos++; // sem responsável: ninguém é avisado, só o app alerta
            continue;
          }
          const ok = await tentar(
            repo,
            ctx,
            "aviso_descumprimento_em",
            () => notif.enviarDescumprimento(ctx),
            notif,
            resumo,
          );
          if (ok) resumo.descumprimentos++;
        }
      }
    }
  }
  return resumo;
}

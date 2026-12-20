/**
 * Relatório do piloto (fase 6): extrai os dados do banco e calcula as metas
 * do escopo do MVP a partir da tabela `eventos` e de `ocorrencias`.
 *
 * As duas etapas são separadas de propósito: `extrairDados` conversa com o
 * SQLite e `calcularMetricas` é pura, testada sem banco.
 */
import { FIM_DO_MINUTO, MIN, prazoEm } from "@rotina/core";
import { type TesteAb, parseVariantes } from "../ab/variantes.js";
import type { Db } from "../db/index.js";

export interface UsuarioPiloto {
  id: string;
  criadoEm: number;
  varianteAb: string | null;
}

export interface EventoPiloto {
  usuarioId: string | null;
  tipo: string;
  variante: string | null;
  em: number;
}

export interface AtividadePiloto {
  id: string;
  usuarioId: string;
  horarioLimite: string;
  fuso: string;
  responsavelAtivo: boolean;
}

export interface OcorrenciaPiloto {
  atividadeId: string;
  data: string;
  estado: string;
  avisoDescumprimentoEm: number | null;
}

export interface DadosPiloto {
  usuarios: UsuarioPiloto[];
  eventos: EventoPiloto[];
  atividades: AtividadePiloto[];
  ocorrencias: OcorrenciaPiloto[];
}

export interface TaxaGrupo {
  previstas: number;
  cumpridasNoPrazo: number;
  cumpridas: number;
  taxaNoPrazo: number | null;
  taxaCumpridas: number | null;
}

export interface MetricasPiloto {
  usuariosTotal: number;
  tresAtividadesPrimeiroDia: { usuarios: number; taxa: number | null };
  responsavelAtivoPrimeiraSemana: { usuarios: number; taxa: number | null };
  retencaoSemana4: { usuarios: number; taxa: number | null };
  cumprimento: {
    comResponsavel: TaxaGrupo;
    semResponsavel: TaxaGrupo;
    /** cumprimento no prazo com responsável menos sem responsável, em pontos percentuais */
    diferencaPontos: number | null;
  };
  avisosDescumprimento: {
    enviados: number;
    dentroDe2Minutos: number;
    taxa: number | null;
    atrasoMedioSegundos: number | null;
    piorAtrasoSegundos: number | null;
  };
  variantes: Record<TesteAb, { a: number; b: number; semVariante: number }>;
}

const DIA = 24 * 60 * MIN;
const SEMANA = 7 * DIA;
const META_ATIVIDADES_DIA_1 = 0.6;
const META_RESPONSAVEL_7D = 0.4;
const META_RETENCAO_4S = 0.35;
const META_DIFERENCA_PONTOS = 15;
const META_AVISOS_2MIN = 0.98;

// ── extração ────────────────────────────────────────────────────────────────

export function extrairDados(db: Db): DadosPiloto {
  const sq = db.$client as import("better-sqlite3").Database;

  const usuarios = (
    sq.prepare("SELECT id, criado_em, variante_ab FROM usuarios").all() as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    criadoEm: Number(r.criado_em),
    varianteAb: (r.variante_ab as string | null) ?? null,
  }));

  const eventos = (
    sq.prepare("SELECT usuario_id, tipo, variante, em FROM eventos ORDER BY em").all() as Record<
      string,
      unknown
    >[]
  ).map((r) => ({
    usuarioId: (r.usuario_id as string | null) ?? null,
    tipo: String(r.tipo),
    variante: (r.variante as string | null) ?? null,
    em: Number(r.em),
  }));

  const atividades = (
    sq
      .prepare(
        `SELECT a.id, a.usuario_id, a.horario_limite, u.fuso,
                CASE WHEN r.estado = 'ativo' THEN 1 ELSE 0 END AS resp_ativo
         FROM atividades a
         JOIN usuarios u ON u.id = a.usuario_id
         LEFT JOIN responsaveis r ON r.id = a.responsavel_id`,
      )
      .all() as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    usuarioId: String(r.usuario_id),
    horarioLimite: String(r.horario_limite),
    fuso: String(r.fuso),
    responsavelAtivo: Number(r.resp_ativo) === 1,
  }));

  const ocorrencias = (
    sq
      .prepare("SELECT atividade_id, data, estado, aviso_descumprimento_em FROM ocorrencias")
      .all() as Record<string, unknown>[]
  ).map((r) => ({
    atividadeId: String(r.atividade_id),
    data: String(r.data),
    estado: String(r.estado),
    avisoDescumprimentoEm:
      r.aviso_descumprimento_em === null || r.aviso_descumprimento_em === undefined
        ? null
        : Number(r.aviso_descumprimento_em),
  }));

  return { usuarios, eventos, atividades, ocorrencias };
}

// ── cálculo ─────────────────────────────────────────────────────────────────

function contarEventosNoPeriodo(
  eventos: EventoPiloto[],
  usuarioId: string,
  tipo: string,
  inicio: number,
  fim: number,
): number {
  return eventos.filter(
    (e) => e.usuarioId === usuarioId && e.tipo === tipo && e.em >= inicio && e.em < fim,
  ).length;
}

function usuariosCom(
  usuarios: UsuarioPiloto[],
  eventos: EventoPiloto[],
  tipo: string,
  janela: (criadoEm: number) => [number, number],
  minimo = 1,
): number {
  let total = 0;
  for (const u of usuarios) {
    const [inicio, fim] = janela(u.criadoEm);
    const n = contarEventosNoPeriodo(eventos, u.id, tipo, inicio, fim);
    if (n >= minimo) total++;
  }
  return total;
}

function taxa(parte: number, todo: number): number | null {
  return todo > 0 ? parte / todo : null;
}

function pct(x: number | null): string {
  return x === null ? "—" : `${(x * 100).toFixed(1)}%`;
}

function pontos(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : (a - b) * 100;
}

export function calcularMetricas(d: DadosPiloto): MetricasPiloto {
  const total = d.usuarios.length;

  const dia1 = d.usuarios.filter(
    (u) =>
      contarEventosNoPeriodo(d.eventos, u.id, "atividade_criada", u.criadoEm, u.criadoEm + DIA) >=
      3,
  ).length;

  const resp7d = usuariosCom(d.usuarios, d.eventos, "responsavel_aceitou", (c) => [c, c + SEMANA]);

  const ret4s = usuariosCom(d.usuarios, d.eventos, "atividade_cumprida", (c) => [
    c + 22 * DIA,
    c + 28 * DIA,
  ]);

  // Cumprimento por grupo (com/sem responsável ativo na atividade)
  const atividadePorId = new Map(d.atividades.map((a) => [a.id, a]));
  const grupos: Record<"com" | "sem", TaxaGrupo> = {
    com: {
      previstas: 0,
      cumpridasNoPrazo: 0,
      cumpridas: 0,
      taxaNoPrazo: null,
      taxaCumpridas: null,
    },
    sem: {
      previstas: 0,
      cumpridasNoPrazo: 0,
      cumpridas: 0,
      taxaNoPrazo: null,
      taxaCumpridas: null,
    },
  };

  const atrasos: number[] = [];

  for (const o of d.ocorrencias) {
    const a = atividadePorId.get(o.atividadeId);
    if (!a) continue;
    const g = grupos[a.responsavelAtivo ? "com" : "sem"];
    g.previstas++;
    const cumprida = o.estado === "cumprida" || o.estado === "cumprida_com_atraso";
    if (o.estado === "cumprida") g.cumpridasNoPrazo++;
    if (cumprida) g.cumpridas++;

    if (o.avisoDescumprimentoEm !== null) {
      const vencimento =
        prazoEm({ horarioLimite: a.horarioLimite, fuso: a.fuso }, o.data) + FIM_DO_MINUTO;
      atrasos.push(o.avisoDescumprimentoEm - vencimento);
    }
  }

  for (const g of Object.values(grupos)) {
    g.taxaNoPrazo = taxa(g.cumpridasNoPrazo, g.previstas);
    g.taxaCumpridas = taxa(g.cumpridas, g.previstas);
  }

  const dentro2min = atrasos.filter((a) => a <= 2 * MIN).length;
  const atrasoMedio =
    atrasos.length > 0
      ? Math.round(atrasos.reduce((s, a) => s + a, 0) / atrasos.length / 1000)
      : null;
  const piorAtraso = atrasos.length > 0 ? Math.round(Math.max(...atrasos) / 1000) : null;

  const variantes: MetricasPiloto["variantes"] = {
    t1: { a: 0, b: 0, semVariante: 0 },
    t2: { a: 0, b: 0, semVariante: 0 },
  };
  for (const u of d.usuarios) {
    const v = parseVariantes(u.varianteAb);
    for (const teste of ["t1", "t2"] as TesteAb[]) {
      const alvo = v[teste];
      if (alvo === "a") variantes[teste].a++;
      else if (alvo === "b") variantes[teste].b++;
      else variantes[teste].semVariante++;
    }
  }

  return {
    usuariosTotal: total,
    tresAtividadesPrimeiroDia: { usuarios: dia1, taxa: taxa(dia1, total) },
    responsavelAtivoPrimeiraSemana: { usuarios: resp7d, taxa: taxa(resp7d, total) },
    retencaoSemana4: { usuarios: ret4s, taxa: taxa(ret4s, total) },
    cumprimento: {
      comResponsavel: grupos.com,
      semResponsavel: grupos.sem,
      diferencaPontos: pontos(grupos.com.taxaNoPrazo, grupos.sem.taxaNoPrazo),
    },
    avisosDescumprimento: {
      enviados: atrasos.length,
      dentroDe2Minutos: dentro2min,
      taxa: taxa(dentro2min, atrasos.length),
      atrasoMedioSegundos: atrasoMedio,
      piorAtrasoSegundos: piorAtraso,
    },
    variantes,
  };
}

// ── formatação ──────────────────────────────────────────────────────────────

function meta(alcancado: boolean): string {
  return alcancado ? "✔ meta" : "✘ abaixo da meta";
}

export function formatarRelatorio(m: MetricasPiloto): string {
  const linhas: string[] = [];

  linhas.push("Relatório do piloto");
  linhas.push("===================");
  linhas.push(`Usuários: ${m.usuariosTotal}`);
  linhas.push("");

  linhas.push("Metas do MVP");
  const t1 = m.tresAtividadesPrimeiroDia.taxa;
  linhas.push(
    `- 3+ atividades no primeiro dia: ${m.tresAtividadesPrimeiroDia.usuarios} usuário(s) — ${pct(t1)} (meta 60%) ${t1 === null ? "" : meta(t1 >= META_ATIVIDADES_DIA_1)}`,
  );
  const t2m = m.responsavelAtivoPrimeiraSemana.taxa;
  linhas.push(
    `- Responsável ativo na 1ª semana: ${m.responsavelAtivoPrimeiraSemana.usuarios} usuário(s) — ${pct(t2m)} (meta 40%) ${t2m === null ? "" : meta(t2m >= META_RESPONSAVEL_7D)}`,
  );
  const t4 = m.retencaoSemana4.taxa;
  linhas.push(
    `- Retenção na semana 4: ${m.retencaoSemana4.usuarios} usuário(s) — ${pct(t4)} (meta 35%) ${t4 === null ? "" : meta(t4 >= META_RETENCAO_4S)}`,
  );
  const dp = m.cumprimento.diferencaPontos;
  linhas.push(
    `- Cumprimento no prazo com responsável: ${pct(m.cumprimento.comResponsavel.taxaNoPrazo)} · sem: ${pct(m.cumprimento.semResponsavel.taxaNoPrazo)} · diferença: ${dp === null ? "—" : `${dp.toFixed(1)} pp`} (meta +15 pp) ${dp === null ? "" : meta(dp >= META_DIFERENCA_PONTOS)}`,
  );
  const ta = m.avisosDescumprimento.taxa;
  linhas.push(
    `- Avisos de descumprimento em até 2 min: ${m.avisosDescumprimento.dentroDe2Minutos}/${m.avisosDescumprimento.enviados} — ${pct(ta)} (meta 98%) ${ta === null ? "" : meta(ta >= META_AVISOS_2MIN)}`,
  );
  linhas.push("");

  linhas.push("Cumprimento por grupo");
  linhas.push(
    `- Com responsável ativo: ${m.cumprimento.comResponsavel.cumpridasNoPrazo}/${m.cumprimento.comResponsavel.previstas} no prazo · ${m.cumprimento.comResponsavel.cumpridas}/${m.cumprimento.comResponsavel.previstas} cumpridas`,
  );
  linhas.push(
    `- Sem responsável ativo: ${m.cumprimento.semResponsavel.cumpridasNoPrazo}/${m.cumprimento.semResponsavel.previstas} no prazo · ${m.cumprimento.semResponsavel.cumpridas}/${m.cumprimento.semResponsavel.previstas} cumpridas`,
  );
  linhas.push("");

  linhas.push("Entrega de avisos");
  linhas.push(
    `- Atraso médio: ${m.avisosDescumprimento.atrasoMedioSegundos ?? "—"} s · pior caso: ${m.avisosDescumprimento.piorAtrasoSegundos ?? "—"} s`,
  );
  linhas.push("");

  linhas.push("Variantes (usuários)");
  for (const [teste, cont] of Object.entries(m.variantes)) {
    linhas.push(`- ${teste}: a=${cont.a} · b=${cont.b} · sem variante=${cont.semVariante}`);
  }

  return linhas.join("\n");
}

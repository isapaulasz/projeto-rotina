/**
 * Camada de acesso a dados sobre a porta `Sql` (fase 7).
 *
 * Todas as consultas usam aliases para devolver chaves camelCase iguais às que
 * o Drizzle devolvia, de modo que rotas, bot e notificador mantenham os mesmos
 * formatos de antes da migração.
 */
import type { Sql } from "./sql.js";

// ── Tipos de linha ──────────────────────────────────────────────────────────
export interface LinhaUsuario {
  id: string;
  chatTelegram: string;
  nome: string;
  fuso: string;
  varianteAb: string | null;
  criadoEm: number;
}
export interface LinhaAtividade {
  id: string;
  usuarioId: string;
  titulo: string;
  horarioLimite: string;
  diasSemana: string; // JSON number[]
  unicaEm: string | null;
  avisaCumprimento: number;
  responsavelId: string | null;
  desde: string;
  arquivada: number;
}
export interface LinhaAtividadeComDono extends LinhaAtividade {
  fuso: string;
  nomeDono: string;
  chatDono: string;
}
export interface LinhaResponsavel {
  id: string;
  usuarioId: string;
  chatTelegram: string | null;
  nome: string | null;
  estado: string;
  codigoConvite: string | null;
  conviteExpiraEm: number | null;
}
export interface LinhaCodigoLogin {
  codigo: string;
  usuarioId: string | null;
  chatTelegram: string | null;
  expiraEm: number;
  usado: number;
}
export interface LinhaSessao {
  id: string;
  usuarioId: string;
  expiraEm: number;
}
export interface LinhaOcorrencia {
  atividadeId: string;
  data: string;
  estado: string;
  registradoEm: number | null;
  foto: string | null;
  lembreteEm: number | null;
  tentativasLembrete: number;
  avisoDescumprimentoEm: number | null;
  tentativasDescumprimento: number;
  avisoCumprimentoEm: number | null;
  tentativasCumprimento: number;
  detectadoComAtraso: number;
}

const COLS_ATIVIDADE = `
  a.id AS id,
  a.usuario_id AS "usuarioId",
  a.titulo AS titulo,
  a.horario_limite AS "horarioLimite",
  a.dias_semana AS "diasSemana",
  a.unica_em AS "unicaEm",
  a.avisa_cumprimento AS "avisaCumprimento",
  a.responsavel_id AS "responsavelId",
  a.desde AS desde,
  a.arquivada AS arquivada
`;

const COLS_RESPONSAVEL = `
  r.id AS id,
  r.usuario_id AS "usuarioId",
  r.chat_telegram AS "chatTelegram",
  r.nome AS nome,
  r.estado AS estado,
  r.codigo_convite AS "codigoConvite",
  r.convite_expira_em AS "conviteExpiraEm"
`;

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

// ── Usuários ────────────────────────────────────────────────────────────────
export async function obterUsuarioPorId(sql: Sql, id: string): Promise<LinhaUsuario | null> {
  const [linha] = await sql.consultar<LinhaUsuario>(
    `SELECT id, chat_telegram AS "chatTelegram", nome, fuso,
            variante_ab AS "varianteAb", criado_em AS "criadoEm"
     FROM usuarios WHERE id = ?`,
    [id],
  );
  return linha ?? null;
}

export async function obterUsuarioPorChat(sql: Sql, chat: string): Promise<LinhaUsuario | null> {
  const [linha] = await sql.consultar<LinhaUsuario>(
    `SELECT id, chat_telegram AS "chatTelegram", nome, fuso,
            variante_ab AS "varianteAb", criado_em AS "criadoEm"
     FROM usuarios WHERE chat_telegram = ?`,
    [chat],
  );
  return linha ?? null;
}

export async function criarUsuario(
  sql: Sql,
  u: {
    id: string;
    chatTelegram: string;
    nome: string;
    fuso: string;
    varianteAb?: string | null;
    criadoEm: number;
  },
): Promise<void> {
  await sql.executar(
    `INSERT INTO usuarios (id, chat_telegram, nome, fuso, variante_ab, criado_em)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [u.id, u.chatTelegram, u.nome, u.fuso, u.varianteAb ?? null, u.criadoEm],
  );
}

export async function obterVarianteAb(sql: Sql, usuarioId: string): Promise<string | null> {
  const [linha] = await sql.consultar<{ varianteAb: string | null }>(
    `SELECT variante_ab AS "varianteAb" FROM usuarios WHERE id = ?`,
    [usuarioId],
  );
  return linha?.varianteAb ?? null;
}

export async function apagarUsuarioPorId(sql: Sql, id: string): Promise<number> {
  return sql.executar("DELETE FROM usuarios WHERE id = ?", [id]);
}

// ── Sessões ─────────────────────────────────────────────────────────────────
export async function obterSessao(sql: Sql, id: string): Promise<LinhaSessao | null> {
  const [linha] = await sql.consultar<LinhaSessao>(
    `SELECT id, usuario_id AS "usuarioId", expira_em AS "expiraEm" FROM sessoes WHERE id = ?`,
    [id],
  );
  return linha ?? null;
}

export async function criarSessao(
  sql: Sql,
  s: { id: string; usuarioId: string; expiraEm: number },
): Promise<void> {
  await sql.executar("INSERT INTO sessoes (id, usuario_id, expira_em) VALUES (?, ?, ?)", [
    s.id,
    s.usuarioId,
    s.expiraEm,
  ]);
}

export async function apagarSessao(sql: Sql, id: string): Promise<number> {
  return sql.executar("DELETE FROM sessoes WHERE id = ?", [id]);
}

// ── Códigos de login ────────────────────────────────────────────────────────
export async function inserirCodigoLogin(
  sql: Sql,
  c: { codigo: string; expiraEm: number },
): Promise<void> {
  await sql.executar("INSERT INTO codigos_login (codigo, expira_em, usado) VALUES (?, ?, 0)", [
    c.codigo,
    c.expiraEm,
  ]);
}

export async function obterCodigoLogin(sql: Sql, codigo: string): Promise<LinhaCodigoLogin | null> {
  const [linha] = await sql.consultar<LinhaCodigoLogin>(
    `SELECT codigo, usuario_id AS "usuarioId", chat_telegram AS "chatTelegram",
            expira_em AS "expiraEm", usado AS usado
     FROM codigos_login WHERE codigo = ?`,
    [codigo],
  );
  return linha ?? null;
}

export async function marcarCodigoUsado(sql: Sql, codigo: string): Promise<void> {
  await sql.executar("UPDATE codigos_login SET usado = 1 WHERE codigo = ?", [codigo]);
}

export async function vincularCodigoLogin(
  sql: Sql,
  c: { codigo: string; usuarioId: string | null; chatTelegram: string | null },
): Promise<void> {
  await sql.executar(
    "UPDATE codigos_login SET usuario_id = ?, chat_telegram = ? WHERE codigo = ?",
    [c.usuarioId, c.chatTelegram, c.codigo],
  );
}

export async function apagarCodigoLogin(sql: Sql, codigo: string): Promise<void> {
  await sql.executar("DELETE FROM codigos_login WHERE codigo = ?", [codigo]);
}

// ── Atividades ──────────────────────────────────────────────────────────────
export async function listarAtividadesDoUsuario(
  sql: Sql,
  usuarioId: string,
  incluirArquivadas = false,
): Promise<LinhaAtividade[]> {
  const filtro = incluirArquivadas ? "" : "AND a.arquivada = 0";
  return sql.consultar<LinhaAtividade>(
    `SELECT ${COLS_ATIVIDADE} FROM atividades a WHERE a.usuario_id = ? ${filtro} ORDER BY a.desde, a.horario_limite`,
    [usuarioId],
  );
}

export async function obterAtividadeDoUsuario(
  sql: Sql,
  id: string,
  usuarioId: string,
): Promise<LinhaAtividade | null> {
  const [linha] = await sql.consultar<LinhaAtividade>(
    `SELECT ${COLS_ATIVIDADE} FROM atividades a WHERE a.id = ? AND a.usuario_id = ?`,
    [id, usuarioId],
  );
  return linha ?? null;
}

export async function obterAtividadePorIdComDono(
  sql: Sql,
  atividadeId: string,
  donoChat?: string,
): Promise<LinhaAtividadeComDono | null> {
  const filtroDono = donoChat ? "AND u.chat_telegram = ?" : "";
  const params = donoChat ? [atividadeId, donoChat] : [atividadeId];
  const [linha] = await sql.consultar<LinhaAtividadeComDono>(
    `SELECT ${COLS_ATIVIDADE},
            u.fuso AS fuso, u.nome AS "nomeDono", u.chat_telegram AS "chatDono"
     FROM atividades a INNER JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.id = ? ${filtroDono}`,
    params,
  );
  return linha ?? null;
}

export async function inserirAtividade(
  sql: Sql,
  a: {
    id: string;
    usuarioId: string;
    titulo: string;
    horarioLimite: string;
    diasSemana: string; // JSON
    unicaEm?: string | null;
    avisaCumprimento: boolean;
    responsavelId?: string | null;
    desde: string;
  },
): Promise<void> {
  await sql.executar(
    `INSERT INTO atividades
       (id, usuario_id, titulo, horario_limite, dias_semana, unica_em,
        avisa_cumprimento, responsavel_id, desde, arquivada)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      a.id,
      a.usuarioId,
      a.titulo,
      a.horarioLimite,
      a.diasSemana,
      a.unicaEm ?? null,
      a.avisaCumprimento ? 1 : 0,
      a.responsavelId ?? null,
      a.desde,
    ],
  );
}

export interface PatchAtividade {
  titulo?: string;
  horarioLimite?: string;
  diasSemana?: string;
  unicaEm?: string | null;
  avisaCumprimento?: number;
  responsavelId?: string | null;
}

export async function atualizarAtividade(
  sql: Sql,
  id: string,
  patch: PatchAtividade,
): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.titulo !== undefined) {
    sets.push("titulo = ?");
    params.push(patch.titulo);
  }
  if (patch.horarioLimite !== undefined) {
    sets.push("horario_limite = ?");
    params.push(patch.horarioLimite);
  }
  if (patch.diasSemana !== undefined) {
    sets.push("dias_semana = ?");
    params.push(patch.diasSemana);
  }
  if (patch.unicaEm !== undefined) {
    sets.push("unica_em = ?");
    params.push(patch.unicaEm);
  }
  if (patch.avisaCumprimento !== undefined) {
    sets.push("avisa_cumprimento = ?");
    params.push(patch.avisaCumprimento);
  }
  if (patch.responsavelId !== undefined) {
    sets.push("responsavel_id = ?");
    params.push(patch.responsavelId);
  }
  if (sets.length === 0) return;
  params.push(id);
  await sql.executar(`UPDATE atividades SET ${sets.join(", ")} WHERE id = ?`, params);
}

export async function arquivarAtividade(sql: Sql, id: string, usuarioId: string): Promise<number> {
  return sql.executar("UPDATE atividades SET arquivada = 1 WHERE id = ? AND usuario_id = ?", [
    id,
    usuarioId,
  ]);
}

// ── Responsáveis ────────────────────────────────────────────────────────────
export async function listarResponsaveisDoUsuario(
  sql: Sql,
  usuarioId: string,
): Promise<LinhaResponsavel[]> {
  return sql.consultar<LinhaResponsavel>(
    `SELECT ${COLS_RESPONSAVEL} FROM responsaveis r WHERE r.usuario_id = ? ORDER BY r.id`,
    [usuarioId],
  );
}

export async function obterResponsavelAtivoDoUsuario(
  sql: Sql,
  id: string,
  usuarioId: string,
): Promise<LinhaResponsavel | null> {
  const [linha] = await sql.consultar<LinhaResponsavel>(
    `SELECT ${COLS_RESPONSAVEL} FROM responsaveis r
     WHERE r.id = ? AND r.usuario_id = ? AND r.estado = 'ativo'`,
    [id, usuarioId],
  );
  return linha ?? null;
}

export async function obterResponsavelPorId(
  sql: Sql,
  id: string,
): Promise<LinhaResponsavel | null> {
  const [linha] = await sql.consultar<LinhaResponsavel>(
    `SELECT ${COLS_RESPONSAVEL} FROM responsaveis r WHERE r.id = ?`,
    [id],
  );
  return linha ?? null;
}

export async function obterResponsavelPorCodigoConvite(
  sql: Sql,
  codigo: string,
): Promise<LinhaResponsavel | null> {
  const [linha] = await sql.consultar<LinhaResponsavel>(
    `SELECT ${COLS_RESPONSAVEL} FROM responsaveis r WHERE r.codigo_convite = ?`,
    [codigo],
  );
  return linha ?? null;
}

export async function obterResponsavelAtivoPorChat(
  sql: Sql,
  chat: string,
): Promise<LinhaResponsavel | null> {
  const [linha] = await sql.consultar<LinhaResponsavel>(
    `SELECT ${COLS_RESPONSAVEL} FROM responsaveis r
     WHERE r.chat_telegram = ? AND r.estado = 'ativo'`,
    [chat],
  );
  return linha ?? null;
}

export async function inserirConviteResponsavel(
  sql: Sql,
  r: { id: string; usuarioId: string; codigoConvite: string; conviteExpiraEm: number },
): Promise<void> {
  await sql.executar(
    `INSERT INTO responsaveis (id, usuario_id, estado, codigo_convite, convite_expira_em)
     VALUES (?, ?, 'convidado', ?, ?)`,
    [r.id, r.usuarioId, r.codigoConvite, r.conviteExpiraEm],
  );
}

export async function desativarResponsavel(
  sql: Sql,
  id: string,
  usuarioId: string,
): Promise<number> {
  return sql.executar(
    "UPDATE responsaveis SET estado = 'saiu' WHERE id = ? AND usuario_id = ? AND estado = 'ativo'",
    [id, usuarioId],
  );
}

/** Marca o responsável como 'saiu' pelo próprio id (usado pelo /parar). */
export async function marcarResponsavelSaiu(sql: Sql, id: string): Promise<number> {
  return sql.executar("UPDATE responsaveis SET estado = 'saiu' WHERE id = ?", [id]);
}

export async function recusarResponsavel(sql: Sql, id: string): Promise<number> {
  return sql.executar(
    "UPDATE responsaveis SET estado = 'saiu' WHERE id = ? AND estado = 'convidado'",
    [id],
  );
}

export async function aceitarResponsavel(
  sql: Sql,
  r: { id: string; chatTelegram: string; nome: string },
): Promise<number> {
  return sql.executar(
    `UPDATE responsaveis SET estado = 'ativo', chat_telegram = ?, nome = ?
     WHERE id = ? AND estado = 'convidado'`,
    [r.chatTelegram, r.nome, r.id],
  );
}

export async function responsavelAtivoDaAtividade(
  sql: Sql,
  atividadeId: string,
): Promise<{ chatTelegram: string; nome: string | null } | null> {
  const [linha] = await sql.consultar<{ chatTelegram: string; nome: string | null }>(
    `SELECT r.chat_telegram AS "chatTelegram", r.nome AS nome
     FROM atividades a INNER JOIN responsaveis r ON r.id = a.responsavel_id
     WHERE a.id = ? AND r.estado = 'ativo' AND a.avisa_cumprimento = 1`,
    [atividadeId],
  );
  return linha ?? null;
}

// ── Ocorrências ─────────────────────────────────────────────────────────────
export async function obterOcorrencia(
  sql: Sql,
  atividadeId: string,
  data: string,
): Promise<LinhaOcorrencia | null> {
  const [linha] = await sql.consultar<LinhaOcorrencia>(
    `SELECT ${COLS_OCORRENCIA} FROM ocorrencias o
     WHERE o.atividade_id = ? AND o.data = ?`,
    [atividadeId, data],
  );
  return linha ?? null;
}

export async function inserirOcorrenciaPendente(
  sql: Sql,
  atividadeId: string,
  data: string,
): Promise<void> {
  await sql.executar(
    `INSERT OR IGNORE INTO ocorrencias (atividade_id, data, estado, detectado_com_atraso)
     VALUES (?, ?, 'pendente', 0)`,
    [atividadeId, data],
  );
}

export async function gravarCumprimentoOcorrencia(
  sql: Sql,
  o: {
    atividadeId: string;
    data: string;
    estado: string;
    registradoEm: number;
    foto: string | null;
  },
): Promise<void> {
  await sql.executar(
    `UPDATE ocorrencias SET estado = ?, registrado_em = ?, foto = ?
     WHERE atividade_id = ? AND data = ?`,
    [o.estado, o.registradoEm, o.foto, o.atividadeId, o.data],
  );
}

export async function listarOcorrenciasDoPeriodo(
  sql: Sql,
  usuarioId: string,
  inicio: string,
  fim: string,
): Promise<{ data: string; estado: string; atividadeId: string }[]> {
  return sql.consultar<{ data: string; estado: string; atividadeId: string }>(
    `SELECT o.data AS data, o.estado AS estado, o.atividade_id AS "atividadeId"
     FROM ocorrencias o INNER JOIN atividades a ON a.id = o.atividade_id
     WHERE a.usuario_id = ? AND o.data >= ? AND o.data <= ?`,
    [usuarioId, inicio, fim],
  );
}

// ── Eventos A/B ─────────────────────────────────────────────────────────────
export async function inserirEvento(
  sql: Sql,
  e: { id: string; usuarioId: string | null; tipo: string; variante: string | null; em: number },
): Promise<void> {
  await sql.executar(
    "INSERT INTO eventos (id, usuario_id, tipo, variante, em) VALUES (?, ?, ?, ?, ?)",
    [e.id, e.usuarioId, e.tipo, e.variante, e.em],
  );
}

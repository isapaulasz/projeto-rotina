/**
 * Esquema compartilhado entre o SQLite do PC e o D1 do Workers.
 * As declarações são idempotentes (IF NOT EXISTS) para que qualquer ambiente
 * possa garantí-las na inicialização.
 */
import { type Sql, dividirDeclaracoes } from "./sql.js";

export const DECLARACOES_ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (
    id TEXT PRIMARY KEY,
    chat_telegram TEXT NOT NULL UNIQUE,
    nome TEXT NOT NULL,
    fuso TEXT NOT NULL DEFAULT 'America/Belem',
    variante_ab TEXT,
    criado_em INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessoes (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    expira_em INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS codigos_login (
    codigo TEXT PRIMARY KEY,
    usuario_id TEXT REFERENCES usuarios(id) ON DELETE CASCADE,
    chat_telegram TEXT,
    expira_em INTEGER NOT NULL,
    usado INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS responsaveis (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    chat_telegram TEXT,
    nome TEXT,
    estado TEXT NOT NULL DEFAULT 'convidado',
    codigo_convite TEXT UNIQUE,
    convite_expira_em INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS atividades (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    horario_limite TEXT NOT NULL,
    dias_semana TEXT NOT NULL DEFAULT '[]',
    unica_em TEXT,
    avisa_cumprimento INTEGER NOT NULL DEFAULT 0,
    responsavel_id TEXT REFERENCES responsaveis(id) ON DELETE SET NULL,
    desde TEXT NOT NULL,
    arquivada INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS ocorrencias (
    atividade_id TEXT NOT NULL REFERENCES atividades(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendente',
    registrado_em INTEGER,
    foto TEXT,
    lembrete_em INTEGER,
    tentativas_lembrete INTEGER NOT NULL DEFAULT 0,
    aviso_descumprimento_em INTEGER,
    tentativas_descumprimento INTEGER NOT NULL DEFAULT 0,
    aviso_cumprimento_em INTEGER,
    tentativas_cumprimento INTEGER NOT NULL DEFAULT 0,
    detectado_com_atraso INTEGER NOT NULL DEFAULT 0,
    UNIQUE(atividade_id, data)
  )`,
  `CREATE TABLE IF NOT EXISTS eventos (
    id TEXT PRIMARY KEY,
    usuario_id TEXT REFERENCES usuarios(id) ON DELETE SET NULL,
    tipo TEXT NOT NULL,
    variante TEXT,
    em INTEGER NOT NULL
  )`,
];

/** Texto único do esquema — usado pela migração do D1 (`wrangler d1 execute`). */
export const ESQUEMA_SQL = `${DECLARACOES_ESQUEMA.join(";\n")};\n`;

/** Cria todas as tabelas se ainda não existirem (idempotente). */
export async function garantirEsquema(sql: Sql): Promise<void> {
  for (const declaracao of DECLARACOES_ESQUEMA) {
    await sql.executar(declaracao);
  }
}

/** Divide em blocos executáveis; export útil para testes e ferramentas. */
export const declaracoesEsquema = () => dividirDeclaracoes(ESQUEMA_SQL);

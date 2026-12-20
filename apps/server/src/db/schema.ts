import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const usuarios = sqliteTable("usuarios", {
  id: text("id").primaryKey(),
  chatTelegram: text("chat_telegram").notNull().unique(),
  nome: text("nome").notNull(),
  fuso: text("fuso").notNull().default("America/Belem"),
  varianteAb: text("variante_ab"),
  criadoEm: integer("criado_em").notNull(), // ms UTC
});

export const sessoes = sqliteTable("sessoes", {
  id: text("id").primaryKey(),
  usuarioId: text("usuario_id")
    .notNull()
    .references(() => usuarios.id, { onDelete: "cascade" }),
  expiraEm: integer("expira_em").notNull(),
});

export const codigosLogin = sqliteTable("codigos_login", {
  codigo: text("codigo").primaryKey(),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "cascade" }),
  chatTelegram: text("chat_telegram"), // chat que iniciou; resolve após o login
  expiraEm: integer("expira_em").notNull(),
  usado: integer("usado", { mode: "boolean" }).notNull().default(false),
});

export const atividades = sqliteTable("atividades", {
  id: text("id").primaryKey(),
  usuarioId: text("usuario_id")
    .notNull()
    .references(() => usuarios.id, { onDelete: "cascade" }),
  titulo: text("titulo").notNull(),
  horarioLimite: text("horario_limite").notNull(), // "HH:mm"
  diasSemana: text("dias_semana").notNull().default("[]"), // JSON number[]
  unicaEm: text("unica_em"), // "yyyy-MM-dd" ou null
  avisaCumprimento: integer("avisa_cumprimento", { mode: "boolean" }).notNull().default(false),
  responsavelId: text("responsavel_id").references(() => responsaveis.id, {
    onDelete: "set null",
  }),
  desde: text("desde").notNull(), // "yyyy-MM-dd"
  arquivada: integer("arquivada", { mode: "boolean" }).notNull().default(false),
});

export const responsaveis = sqliteTable("responsaveis", {
  id: text("id").primaryKey(),
  usuarioId: text("usuario_id")
    .notNull()
    .references(() => usuarios.id, { onDelete: "cascade" }),
  chatTelegram: text("chat_telegram"),
  nome: text("nome"),
  estado: text("estado").notNull().default("convidado"), // convidado | ativo | saiu | bloqueado
  codigoConvite: text("codigo_convite").unique(),
  conviteExpiraEm: integer("convite_expira_em"),
});

export const ocorrencias = sqliteTable(
  "ocorrencias",
  {
    atividadeId: text("atividade_id")
      .notNull()
      .references(() => atividades.id, { onDelete: "cascade" }),
    data: text("data").notNull(), // "yyyy-MM-dd"
    estado: text("estado").notNull().default("pendente"),
    registradoEm: integer("registrado_em"),
    foto: text("foto"), // file_id do Telegram
    lembreteEm: integer("lembrete_em"),
    tentativasLembrete: integer("tentativas_lembrete").notNull().default(0),
    avisoDescumprimentoEm: integer("aviso_descumprimento_em"),
    tentativasDescumprimento: integer("tentativas_descumprimento").notNull().default(0),
    avisoCumprimentoEm: integer("aviso_cumprimento_em"),
    tentativasCumprimento: integer("tentativas_cumprimento").notNull().default(0),
    detectadoComAtraso: integer("detectado_com_atraso", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (t) => ({ ocorrenciaUnica: unique("ocorrencia_unica").on(t.atividadeId, t.data) }),
);

export const eventos = sqliteTable("eventos", {
  id: text("id").primaryKey(),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  tipo: text("tipo").notNull(),
  variante: text("variante"),
  em: integer("em").notNull(),
});

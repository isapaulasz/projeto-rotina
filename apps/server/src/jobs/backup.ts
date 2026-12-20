/**
 * Script de backup diário do banco SQLite.
 *
 * Uso: node dist/jobs/backup.js
 * Chamado pelo PM2 cron ou manualmente.
 *
 * Estratégia:
 *   - Usa `VACUUM INTO` para copiar o banco de forma segura (sem bloquear leituras).
 *   - Salva em BACKUP_DIR (padrão: dados/backups/) com nome rotina_<data>.sqlite.
 *   - Mantém os últimos MANTER_BACKUPS (padrão: 14) arquivos; apaga os mais antigos.
 *
 * Variáveis de ambiente:
 *   DB_PATH       caminho do banco principal (padrão: dados/rotina.sqlite)
 *   BACKUP_DIR    pasta de destino          (padrão: dados/backups)
 *   MANTER_BACKUPS número de cópias         (padrão: 14)
 */
import "dotenv/config";
import { mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const DB_PATH = process.env.DB_PATH ?? "dados/rotina.sqlite";
const BACKUP_DIR = process.env.BACKUP_DIR ?? "dados/backups";
const MANTER = Number(process.env.MANTER_BACKUPS ?? "14");

function nomeArquivo(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `rotina_${yyyy}${mm}${dd}_${hh}${mi}.sqlite`;
}

function rotacionar(dir: string, manter: number) {
  const arquivos = readdirSync(dir)
    .filter((f) => f.startsWith("rotina_") && f.endsWith(".sqlite"))
    .sort(); // ordem lexicográfica = cronológica com o formato acima

  const excesso = arquivos.length - manter;
  for (let i = 0; i < excesso; i++) {
    const nome = arquivos[i];
    if (!nome) continue;
    const alvo = join(dir, nome);
    unlinkSync(alvo);
    console.log(`[backup] removido ${alvo}`);
  }
}

function main() {
  mkdirSync(BACKUP_DIR, { recursive: true });

  const destino = join(BACKUP_DIR, nomeArquivo());
  const db = new Database(DB_PATH, { readonly: true });

  try {
    db.prepare("VACUUM INTO ?").run(destino);
    console.log(`[backup] salvo em ${destino}`);
  } finally {
    db.close();
  }

  rotacionar(BACKUP_DIR, MANTER);
}

main();

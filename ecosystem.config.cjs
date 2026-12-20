/**
 * Configuração PM2 — fase 4.
 *
 * Uso:
 *   pm2 start ecosystem.config.cjs    # inicia servidor e agenda de backup
 *   pm2 save                          # salva lista de processos
 *   pm2 startup                       # gera comando para iniciar com o sistema
 *
 * Processos:
 *   rotina-server  — servidor HTTP + bot + agendador (produção)
 *   rotina-backup  — backup diário às 03:00 do sistema
 *
 * Requisitos:
 *   - pnpm build (ou tsc) deve ter sido executado antes de `pm2 start`.
 *   - O arquivo .env deve existir em rotina/ com as variáveis configuradas.
 *   - O diretório rotina/dados/ deve existir (criado automaticamente no boot).
 */

module.exports = {
  apps: [
    {
      name: "rotina-server",
      script: "apps/server/src/index.ts",
      interpreter: "node",
      interpreter_args: "--import tsx/esm",
      cwd: __dirname,
      env_file: ".env",
      watch: false,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      // Logs rotativos — evita disco cheio
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      error_file: "logs/server-error.log",
      out_file: "logs/server-out.log",
      merge_logs: true,
    },
    {
      name: "rotina-backup",
      script: "apps/server/src/jobs/backup.ts",
      interpreter: "node",
      interpreter_args: "--import tsx/esm",
      cwd: __dirname,
      env_file: ".env",
      // Cron: todo dia às 03:00 (horário do sistema)
      cron_restart: "0 3 * * *",
      // Não reinicia automaticamente — roda só no horário do cron
      autorestart: false,
      watch: false,
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      error_file: "logs/backup-error.log",
      out_file: "logs/backup-out.log",
      merge_logs: true,
    },
  ],
};

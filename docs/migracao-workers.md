# Fase 7 — migração para Cloudflare Workers + D1

Uso geral do aplicativo e operação do PC estão em `docs/uso.md`.
O mesmo código que roda no PC agora roda no Workers: a lógica de API, bot e
agendamento vive em `packages/api` (SQL puro pela porta `Sql`), o PC usa
`SqlNode` (better-sqlite3) e polling do Telegram, o Worker usa `SqlD1` e
webhook. O agendador continua sendo `verificarVencidas()` do `@rotina/core`,
chamado pelo Cron Trigger a cada minuto.

## O que mudou no repositório

- `packages/api` (novo): porta `Sql` + adaptadores SQLite/D1, esquema
  compartilhado, acesso a dados, repositório, notificador, rotas Hono,
  handlers do bot, cliente Telegram via `fetch` e polling para o PC.
- `apps/server`: mantém só o que é próprio do PC — arquivo SQLite, PM2,
  backup diário, heartbeat externo, detecção de queda e polling do bot.
  O grammY saiu: envio e recebimento usam a HTTP API do Telegram direto.
- `apps/worker` (novo): Hono igual ao do PC, webhook em `/bot/<segredo>`,
  Cron Trigger por minuto, assets do PWA em `../web/dist`, migração SQL do D1.
- Fotos: no Worker o upload continua indo ao Telegram e só o `file_id` é
  guardado em `ocorrencias.foto` (mesmo comportamento do PC, sem pasta local).

## Passos de migração (com o piloto aprovado)

1. **Conta e banco**
   ```sh
   pnpm --filter @rotina/worker exec wrangler login
   pnpm --filter @rotina/worker exec wrangler d1 create rotina
   ```
   Cole o `database_id` no `apps/worker/wrangler.toml` (campo
   `PREENCHER_ID_D1`).
2. **Esquema e dados**
   ```sh
   pnpm --filter @rotina/worker exec wrangler d1 migrations apply rotina --remote
   sqlite3 dados/rotina.sqlite .dump > /tmp/rotina.sql
   # Remova as linhas CREATE TABLE/PRAGMA do dump; exporte só os INSERTs.
   grep '^INSERT INTO' /tmp/rotina.sql > /tmp/rotina-dados.sql
   pnpm --filter @rotina/worker exec wrangler d1 execute rotina --remote --file /tmp/rotina-dados.sql
   ```
3. **Segredos e variáveis** (`apps/worker/wrangler.tom` + secrets)
   ```sh
   pnpm --filter @rotina/worker exec wrangler secret put TELEGRAM_BOT_TOKEN
   pnpm --filter @rotina/worker exec wrangler secret put WEBHOOK_SEGREDO   # gere com: openssl rand -hex 16
   ```
   Defina em `[vars]`: `BOT_USERNAME` e `APP_URL`
   (`https://rotina.<sua-conta>.workers.dev`). Opcional: `MONITOR_URL` para
   o sinal de vida do cron e `TELEGRAM_API_BASE` só em teste.
4. **Webhook do bot** (troca o polling pelo empurrão do Telegram)
   ```sh
   curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d "url=https://rotina.<sua-conta>.workers.dev/bot/$WEBHOOK_SEGREDO" \
     -d "allowed_updates=[\"message\",\"callback_query\"]"
   ```
5. **Deploy**
   ```sh
   pnpm worker:deploy   # builda o PWA e publica o Worker
   ```
6. **Semana em paralelo (recomendada antes do corte)**
   - Duplique o bot em `@BotFather` (`/newbot`) com token de teste e rode o
     Worker com `TELEGRAM_BOT_TOKEN` de teste apontando para o D1 importado;
     compare `eventos` e `ocorrencias` com o PC ao fim de cada dia.
   - Faça uma queda simulada no PC (pare o PM2 por 20 min) e confirme que o
     cron do Worker manteve os avisos; o PC não deve emitir avisos duplicados
     porque a regra do aviso único está no banco compartilhado só após o
     corte — na semana em paralelo os bancos são distintos e duplicatas são
     esperadas no lado de teste.
7. **Corte**
   - Desligue o webhook do bot de teste (`deleteWebhook`) e reconfigure o
     `setWebhook` para o token real.
   - Pare o PM2 (`pm2 stop rotina && pm2 delete rotina`) e o Tailscale Funnel.
   - Exporte o SQLite do PC uma última vez (passo 2) e aplique no D1.

## Medição de CPU (critério de não migrar)

- `wrangler tail` durante um ciclo de minuto: o plano gratuito permite 10 ms
  de CPU por execução. Monitore `verificarVencidas()` com o volume real do
  piloto.
- Se passar de 10 ms: mova só o agendador para uma VM gratuita (o `core` e o
  `RepositorioSql` rodam em Node sem mudança) mantendo a API no Workers, ou
  assine o plano pago do Workers. Nada precisa ser reescrito.

## Rollback

Enquanto o PC não for desligado, reverter é manter o PM2 rodando e remover o
webhook (`curl .../deleteWebhook`). O bot volta ao polling automaticamente na
próxima inicialização do servidor no PC.

## Diferenças conhecidas PC × Workers

| Item | PC | Workers |
| --- | --- | --- |
| Recebimento do Telegram | polling `getUpdates` | webhook `/bot/<segredo>` |
| Banco | `dados/rotina.sqlite` | D1 (`rotina`) |
| Agendador | laço de 60 s | Cron Trigger `* * * * *` (UTC; o `core` converte pelo fuso do usuário) |
| PWA | servido pelo Hono/PM2 | assets estáticos do Worker |
| Backup | `VACUUM INTO` diário | export do D1 (`wrangler d1 export`) |
| Monitor externo | heartbeat HTTP | ping no `MONITOR_URL` dentro do cron |

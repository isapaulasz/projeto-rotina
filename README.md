# Rotina (MVP com Telegram)

Monorepo pnpm em TypeScript. Plano completo nos documentos de escopo e desenvolvimento.

## Estado

- Fase 0 (fundação): monorepo, Biome, Vitest, CI no GitHub Actions. Falta criar o bot no @BotFather e ligar o Tailscale Funnel (precisam de você).
- Fase 1 (núcleo): `packages/core` pronto, com 21 testes e 99% de cobertura de linhas. Cobre repetição, fuso e horário de verão, vencimentos, aviso único, tentativas (3) e recuperação após queda.
- Fases 2 a 4: `apps/server` completo — login por Telegram, atividades, registros, responsáveis, agendador com recuperação de queda, heartbeat e backup.
- Fase 5: concluída. 70 testes de unidade e 20 testes E2E Playwright passando. Rotas da API sob `/api` para evitar colisão com as rotas de navegação do React Router.
- Fase 6 (piloto): instrumentada. Sorteio de variantes T1 e T2 no cadastro, lembrete condicional por variante, tela de boas-vindas do T2 no PWA, comando `/apagar` de exclusão de conta e relatório de métricas (`pnpm --filter @rotina/server piloto`). Roteiro operacional em `docs/piloto.md`.
- Fase 7 (migração Workers): código pronto. Lógica de API, bot e agendamento movida para `packages/api`, compartilhada entre o PC (`apps/server`, SQLite + polling) e o Cloudflare Workers (`apps/worker`, D1 + webhook + Cron Trigger por minuto). O grammY saiu; o Telegram é chamado por HTTP em ambos os lados. Testes: 80 no servidor + 8 no worker, todos verdes. Execução do deploy está em `docs/migracao-workers.md`.

## Como usar

O guia completo — preparação (BotFather, `.env`, Tailscale Funnel), execução no
PC (dev, PM2, backup, monitor), execução no Workers e o passo a passo do
usuário no celular (login, atividades, cumprir com foto, responsáveis,
histórico, comandos do bot) — está em **`docs/uso.md`**. Resumo dos comandos:

    pnpm install
    pnpm test
    pnpm lint
    pnpm typecheck
    pnpm --filter @rotina/server dev     # API no PC (porta 3000)
    pnpm --filter @rotina/web dev        # PWA em desenvolvimento (porta 5173)
    pnpm --filter @rotina/web build      # gera apps/web/dist servido pela URL pública
    pnpm worker:dev                      # Worker local (wrangler dev, D1 simulado)
    pnpm worker:deploy                   # build do PWA + deploy do Worker
    pnpm test:e2e                        # Playwright (sobe API e PWA em modo teste)
    pnpm --filter @rotina/server piloto  # relatório de métricas do piloto

Documentação por assunto:

- `docs/uso.md` — uso do aplicativo e operação no PC/Workers.
- `docs/migracao-workers.md` — migração para Cloudflare Workers + D1 (runbook).
- `docs/piloto.md` — piloto, variantes A/B e metas do MVP.

## Decisões do núcleo

- O prazo "08:00" vale até 08:00:59. O aviso sai quando o minuto termina, dentro da meta de 2 minutos.
- `verificarVencidas(repo, notificador, agora)` é idempotente. O repositório compartilhado (`packages/api`, `RepositorioSql`) faz o aviso único com `UPDATE ... WHERE coluna IS NULL`, tanto no SQLite do PC quanto no D1 do Workers; o `Notificador` usa a HTTP API do Telegram.
- Ao cadastrar uma atividade, a API deve gravar `desde` como hoje, ou como amanhã se o prazo de hoje já passou. Senão o agendador cobraria um prazo que nunca existiu para o usuário.

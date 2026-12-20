# Como usar o app de rotina

Guia de uso para quem opera o sistema (você, no PC ou no Cloudflare) e para
quem usa o aplicativo no celular. A migração para o Workers está descrita à
parte, em `docs/migracao-workers.md`; o piloto e as métricas, em
`docs/piloto.md`.

## 1. O que o sistema faz

Um PWA instalável no celular, com login pelo Telegram e sem senha. O usuário
cadastra atividades com horário limite; quinze minutos antes do prazo o bot do
Telegram manda um lembrete com botão **Cumpri**; se o prazo passar sem
registro, o responsável escolhido recebe o aviso de descumprimento (e o
usuário fica sabendo disso). Cumprimentos podem levar foto, e o histórico
mostra a taxa semanal.

O mesmo código roda em dois ambientes:

| Ambiente | Banco | Telegram recebe por | PWA servido por |
| --- | --- | --- | --- |
| PC (`apps/server`) | SQLite em `dados/rotina.sqlite` | consulta periódica (`getUpdates`) | Hono + Tailscale Funnel |
| Cloudflare Workers (`apps/worker`) | D1 | webhook em `/bot/<segredo>` | assets estáticos do Worker |

## 2. Preparação única

1. **Node.js 22+ e pnpm** instalados.
2. **Bot do Telegram**: fale com [@BotFather](https://t.me/BotFather),
   `/newbot`, escolha nome e usuário. Anote o **token** e o **usuário do bot**
   (sem `@`).
3. **Copie o `.env.example` da raiz para `.env`** e preencha:
   - `TELEGRAM_BOT_TOKEN` — token do BotFather.
   - `BOT_USERNAME` — usuário do bot, sem `@`.
   - `APP_URL` — URL pública pela qual o celular abre o PWA
     (`https://SEU-NOME.ts.net` com Tailscale Funnel no PC;
     `https://rotina.SUA-CONTA.workers.dev` no Workers).
   - `FUSO_PADRAO` — fuso de novas contas (padrão `America/Belem`).
   - `HEALTHCHECK_URL` — ping do monitor externo (opcional, recomendado).
   - `DB_PATH`, `BACKUP_DIR`, `MANTER_BACKUPS`, `PORT` — ajuste se precisar.
4. **Tailscale Funnel** (só no PC): instale o Tailscale no PC e no celular,
   ative o Funnel apontando para a porta do servidor (padrão 3000; exemplo:
   `tailscale funnel 3000`). O PWA exige HTTPS para instalar e funcionar
   offline.
5. **Construa o PWA** (o servidor do PC serve esses arquivos na URL pública):

       pnpm --filter @rotina/web build

   Confirmação de que a URL está certa, na ordem: `https://SEU-NOME.ts.net/health`
   responde `{"ok":true,...}`; `https://SEU-NOME.ts.net/` abre o aplicativo
   (página de entrada com o botão **Entrar com Telegram**). Se o `/health`
   responder mas a raiz der 404, o servidor subiu sem achar `apps/web/dist` —
   rode o build acima e reinicie o processo. Se nem o `/health` responder,
   o Funnel está apontando para a porta errada ou o servidor está fora do ar.

## 3. Rodando no PC

Instalação e verificação:

    pnpm install
    pnpm test
    pnpm lint
    pnpm typecheck

Desenvolvimento (API na porta 3000 e PWA pelo Vite na 5173):

    pnpm --filter @rotina/server dev
    pnpm --filter @rotina/web dev

Produção com PM2 — sobe sozinho sempre que o PC liga (o PWA precisa estar
construído uma vez antes, e reconstruído a cada mudança na interface):

    pnpm --filter @rotina/web build
    pm2 start "pnpm --filter @rotina/server start" --name rotina
    pm2 startup && pm2 save

### Janela de funcionamento: o PC ligado só nos horários que você escolher

O computador **não precisa ficar ligado 24 horas por dia**. O sistema é
desenhado para janelas: enquanto o PC está desligado nada é enviado, e ao
ligar de novo o agendador envia cada aviso acumulado **uma única vez**,
marcado "detectado com atraso", com o horário real do envio. O responsável e
o usuário continuam sendo avisados; o que se perde é somente a pontualidade
(a meta de 2 minutos vale apenas com o PC ligado naquele momento).

Escolha da janela: cubra todos os horários limite das suas atividades —
incluindo os 15 minutos de lembrete antes de cada prazo. Exemplo: prazos
entre 07:00 e 22:00 sugerem janela **06:45–22:15**. Se um prazo cair fora da
janela escolhida, o aviso dele sai na próxima ligada, atrasado; se você
precisa de prazos a qualquer hora do dia, use o Workers (seção 4), que não
depende do PC.

Como programar ligar e desligar no Linux (o mesmo raciocínio vale com
ferramentas equivalentes no Windows/macOS):

1. **Ligar na hora certa — alarme de relógio da placa (RTC)**. Crie
   `/usr/local/bin/rotina-agendar-despertar`:

       #!/bin/sh
       # Agenda o próximo despertar do RTC para 06:50 locais.
       alvo=$(date -d "tomorrow 06:50" +%s)
       echo 0 > /sys/class/rtc/rtc0/wakealarm
       echo "$alvo" > /sys/class/rtc/rtc0/wakealarm

   Torne-o executável (`sudo chmod +x`) e confira o caminho do RTC
   (`/sys/class/rtc/rtc0`). Alternativas ao RTC: opção "Resume by RTC Alarm"
   na BIOS/UEFI (despertar diário sem script) ou Wake-on-LAN de outro
   aparelho.
2. **Desligar no fim da janela**. Crie `/etc/cron.d/rotina-janela`:

       # Agenda o despertar de amanhã e desliga no fim da janela.
       5 22 * * * root /usr/local/bin/rotina-agendar-despertar
       15 22 * * * root /sbin/shutdown -h now

   Ajuste os dois horários para a sua janela (despertar 06:50, desligar
   22:15 no exemplo). Para suspender em vez de desligar — religa mais rápido
   e consome menos que o PC ligado — troque o shutdown por
   `systemctl suspend`; o alarme do RTC também acorda da suspensão.
3. **Suspende/hiberna já configurado?** Só o desligar/suspender da janela
   basta; desative a suspensão automática por inatividade *dentro* da janela
   (Configurações de Energia), senão o agendador dorme no meio do expediente.

Rotina operacional recomendada:

- **Backup diário**: `pnpm --filter @rotina/server exec tsx src/jobs/backup.ts`
  (ou agende no PM2/cron, antes do horário de desligar). Copia com
  `VACUUM INTO` para `BACKUP_DIR` e mantém os últimos `MANTER_BACKUPS`
  arquivos.
- **Monitor**: aponte um serviço gratuito (Healthchecks.io, Better Uptime,
  Uptime Kuma) para `https://SUA-URL/health`, com período igual à sua janela
  diária (assim você não recebe alertas falsos fora dela); configure o alerta
  para o seu Telegram. O servidor também pinge `HEALTHCHECK_URL` a cada
  5 minutos enquanto está de pé.
- **Fora da janela é esperado**: o monitor externo só precisa gritar se o
  `/health` não responder durante o período em que o PC deveria estar ligado.
- **Queda não planejada**: ao religar, o agendador envia cada aviso perdido
  uma vez, marcado "detectado com atraso". Teste desligando o PC por 20
  minutos no horário de uma atividade (ou suspendendo) e religando.
- **Logs**: `pm2 logs rotina`. O token e o conteúdo das fotos nunca aparecem.

## 4. Rodando no Cloudflare Workers

Desenvolvimento local (D1 simulado pelo wrangler): copie
`apps/worker/.dev.vars.example` para `apps/worker/.dev.vars`, preencha e rode:

    pnpm worker:dev

Publicação real (conta, D1, secrets, importação do SQLite e `setWebhook`):
siga o passo a passo em `docs/migracao-workers.md`. O atalho de deploy é:

    pnpm worker:deploy

## 5. Usando o aplicativo (ponta a ponta)

1. **Instalação**: abra `APP_URL` no navegador do celular e use a opção
   "Adicionar à tela de início". Depois disso o app abre em tela cheia e
   funciona com pouca ou nenhuma rede (registros feitos offline ficam na fila
   e sincronizam sozinhos ao reconectar, com tolerância de 30 minutos no
   horário do aparelho).
2. **Entrar**: toque em **Entrar com Telegram**. O app gera um código de 5
   minutos e abre o bot. No Telegram, toque **Iniciar** — o bot responde
   confirmando o login. Volte ao navegador: a sessão (30 dias) entra sozinha.
   Não há senha nem cadastro de e-mail; cada conversa do Telegram é uma conta.
3. **Criar atividade**: em **Rotinas**, toque **+ Nova**. Informe título,
   horário limite (24 h), repetição (dias da semana ou data única) e, se
   quiser, o responsável da atividade e o aviso de cumprimento. A atividade
   passa a aparecer em **Hoje** nos dias previstos. Editar e arquivar
   (exclusão reversível) estão no mesmo lugar.
4. **Cumprir**: em **Hoje**, toque **Cumpri** — dois toques no máximo. Para
   anexar uma foto de comprovação, use o botão de câmera ao lado; a imagem é
   reduzida, enviada ao Telegram e guardada apenas como identificador do
   Telegram (`file_id`). Também dá para cumprir direto no Telegram, pelo
   botão **Cumpri** do lembrete. Cumprir depois do prazo registra "com
   atraso" e o responsável recebe a atualização.
5. **Responsável**: em **Responsáveis**, toque **Convidar responsável** e
   envie o link gerado (vale 7 dias, uso único). A pessoa abre o bot, recebe o
   convite e toca **Aceitar** (ou **Recusar**). Daí em diante ela é avisada
   dos descumprimentos e, se você ligou o aviso de cumprimento, das
   confirmações com foto. Para trocar, remova o vínculo na mesma tela.
6. **Histórico**: em **Histórico**, veja cumpridas ÷ previstas por semana.
7. **Sair**: no app, use a opção de sair (encerra a sessão deste aparelho).

### Mensagens que o Telegram envia

| Mensagem | Para quem | Quando |
| --- | --- | --- |
| Lembrete com botão **Cumpri** | Usuário | 15 min antes do prazo |
| Descumprimento (nome, atividade, prazo) | Responsável | no minuto em que o prazo vence |
| "O responsável foi avisado" com **Registrar agora** | Usuário | junto com o descumprimento |
| Cumprimento (com foto, se houver) | Responsável | ao registrar, quando o aviso está ligado |
| Cumprimento com atraso | Responsável | ao registrar após o prazo |
| Falha de entrega | Usuário | após 3 tentativas com o responsável bloqueado |
| Aviso de saída | Usuário | quando o responsável envia `/parar` |

Sem responsável ativo na atividade, ninguém é avisado e o app mostra o alerta.

### Comandos do bot

- `/start` — boas-vindas; com código, confirma o login; com `convite_…`,
  mostra o convite de responsável.
- `/ajuda` — lista de comandos.
- `/parar` — o responsável deixa de receber avisos na hora; o usuário é
  avisado.
- `/apagar` — apaga a conta e tudo que dela depende (atividades, registros,
  fotos/vínculos); eventos de métrica ficam anônimos.

## 6. Testes e relatório

    pnpm test                 # core, servidor, worker e web
    pnpm test:e2e             # Playwright (sobe API em modo teste + PWA)
    pnpm --filter @rotina/server piloto   # relatório de métricas do piloto

Detalhes de variantes A/B e metas: `docs/piloto.md`.

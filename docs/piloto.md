# Piloto (fase 6)

Roteiro operacional para rodar o piloto do MVP: 3 a 5 pessoas na primeira semana, depois 20 a 50, com os testes A/B T1 e T2 ativos e as metas medidas por 3 semanas.

Como preparar o ambiente (BotFather, `.env`, Funnel, PM2) e como usar o aplicativo do início ao fim estão em `docs/uso.md`.

## Instrumentação já pronta no código

- **Sorteio de variantes**: todo usuário criado pelo login do Telegram recebe `variante_ab = "t1=a;t2=b"` (sorteio 50/50 independente por teste). O E2E pode forçar a variante pelo endpoint interno de teste.
- **T1 (lembrete)**: variante `a` recebe o lembrete como texto com link "Abrir o app"; variante `b` recebe também o botão "Cumpri". Usuários sem variante (anteriores à fase 6) recebem o botão.
- **T2 (convite)**: variante `b` vê a tela de boas-vindas logo após o primeiro login, com "Convidar responsável agora" e "Pular por agora"; variante `a` cai direto em "Hoje". O aceite fica registrado em `localStorage`, então a tela não volta a aparecer.
- **Eventos** (`tabela eventos`, sempre com a variante): `atividade_criada`, `responsavel_convidado`, `responsavel_aceitou`, `lembrete_enviado`, `atividade_cumprida`, `aviso_descumprimento_enviado`, `responsavel_removido`.
- **Privacidade**: o `/start` informa onde os dados ficam e existe o comando `/apagar`, que remove a conta e tudo que depende dela (sessões, atividades, registros, responsáveis e códigos). Os eventos ficam com `usuario_id` nulo, para as métricas sobreviverem de forma anônima.

## Relatório de métricas

    pnpm --filter @rotina/server piloto

Lê o banco de `DB_PATH` e, sem a variável, procura em `dados/rotina.sqlite` e em `apps/server/dados/rotina.sqlite` (o servidor grava relativo ao diretório em que sobe). Imprime as metas do MVP em texto e em JSON:

| Métrica | Meta | Como é calculada |
| --- | --- | --- |
| Usuários com 3+ atividades no primeiro dia | 60% | eventos `atividade_criada` nas primeiras 24 h de cada conta |
| Responsável ativo na 1ª semana | 40% | evento `responsavel_aceitou` nos primeiros 7 dias |
| Retenção na semana 4 | 35% | evento `atividade_cumprida` entre os dias 22 e 28 |
| Cumprimento com responsável ativo | +15 p.p. sobre sem responsável | `ocorrencias` em estado `cumprida` ÷ previstas, agrupadas por atividade com responsável ativo |
| Avisos de descumprimento em até 2 min | 98% | `aviso_descumprimento_em` menos o fim do minuto do prazo |

Limitação conhecida: "previstas" conta as ocorrências que o agendador ou o registro tocaram. Para uma taxa exata por dia previsto, gere o relatório sempre depois da meia-noite do último dia medido.

## Antes de abrir para as pessoas

1. Bot criado no @BotFather e token no `.env` (`TELEGRAM_BOT_TOKEN`, `BOT_USERNAME`, `APP_URL`, `DB_PATH`).
2. Tailscale Funnel ativo; URL `.ts.net` abrindo o PWA pelo celular.
3. PM2 gerenciando o processo (`pm2 startup`, `pm2 save`) e suspensão do PC desativada.
4. Backup diário do banco e das fotos confirmado (`dados/`).
5. Monitor externo apontando para `/health`, com alerta no seu Telegram.
6. Teste de queda: parar o PM2 por 20 minutos no horário de uma atividade e religar; o aviso deve sair uma vez, marcado "detectado com atraso".

## Semana 1 — 3 a 5 pessoas

- Convide pessoas que respondam rápido; peça a cada uma para criar pelo menos uma atividade com prazo nos próximos 30 minutos, para validar o ciclo lembrete → cumprimento/descumprimento.
- Acompanhe `pm2 logs` nos primeiros dois dias em busca de erros de envio do Telegram.
- Rode o relatório ao fim da semana e confira apenas: avisos em até 2 min perto de 100% e nenhuma queixa de aviso duplicado. As demais metas ainda não têm amostra.

## Semanas 2 a 4 — 20 a 50 pessoas

- Cada usuário entra por login do Telegram e recebe as variantes de T1 e T2 sem intervenção manual.
- Não mude texto de mensagem nem comportamento das variantes durante a janela de medição.
- Rode o relatório semanalmente e guarde a saída JSON (`docs/metricas/semana-N.json`) para comparar as três semanas.
- T1 e T2 medem cumprimento no prazo, responsáveis ativos em 7 dias e conclusão do primeiro uso (atividades criadas no dia 1). T3, T4 e T5 ficam para depois do piloto.

## Leituras das variantes

- T1: compare cumprimento no prazo entre `t1=a` e `t1=b` nos eventos `lembrete_enviado` e `atividade_cumprida`.
- T2: compare responsáveis ativos em 7 dias entre `t2=a` e `t2=b` (eventos `responsavel_convidado` e `responsavel_aceitou`), vigiando a métrica de segurança (atividades criadas no dia 1).

Com menos de ~500 usuários, trate os resultados como direcionais, não como significância estatística.

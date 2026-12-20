/**
 * Textos do bot Telegram.
 * Todos os strings visíveis ao usuário ficam aqui para facilitar revisão.
 */
export const BEM_VINDO = `Olá! Sou o assistente de rotina.
Para entrar no app, abra o link que aparece na tela de login.
Se ainda não tem conta, o app cria uma para você automaticamente.
Suas atividades e fotos ficam apenas neste servidor e no Telegram de quem você escolher. Para excluir sua conta e seus dados, envie /apagar.
/ajuda — lista de comandos`;

export const LOGIN_OK = (nome: string) =>
  `✅ Olá, ${nome}! Pode fechar esta conversa e voltar ao navegador.`;

export const LOGIN_EXPIRADO =
  '⏱ Código expirado ou já utilizado. Volte ao app e clique em "Entrar" novamente para gerar um novo.';

export const CONVITE_RECEBIDO = (nomeUsuario: string) =>
  `👋 *${nomeUsuario}* gostaria que você acompanhasse a rotina dela como responsável.
Ao aceitar, você receberá uma mensagem quando ela não registrar uma atividade. Você pode sair a qualquer momento enviando /parar.`;

export const CONVITE_ACEITO = (nomeUsuario: string) =>
  `✅ Pronto! Você está acompanhando a rotina de *${nomeUsuario}*. Para sair, envie /parar.`;

export const CONVITE_RECUSADO = "Ok, convite recusado. Nenhuma ação necessária.";

export const CONVITE_EXPIRADO =
  "⏱ Este convite expirou ou já foi usado. Peça ao usuário que gere um novo link no app.";

export const USUARIO_SEM_RESPONSAVEL = (nomeResponsavel: string) =>
  `ℹ ${nomeResponsavel} saiu como seu responsável. Você pode convidar outra pessoa no app.`;

export const LEMBRETE = (titulo: string, horario: string) =>
  `⏰ *${titulo}* deve ser feita até ${horario}`;

export const DESCUMPRIMENTO_RESPONSAVEL = (
  nomeUsuario: string,
  titulo: string,
  horario: string,
  atrasado: boolean,
) => {
  const base = `❗ *${nomeUsuario}* ainda não registrou *${titulo}* (prazo ${horario})`;
  return atrasado ? `${base}\n_Detectado com atraso — sistema estava fora do ar._` : base;
};

export const DESCUMPRIMENTO_USUARIO = (nomeResponsavel: string, titulo: string) =>
  `📣 *${nomeResponsavel}* foi avisado(a) de que você não registrou *${titulo}*.`;

export const CUMPRIMENTO_RESPONSAVEL = (nomeUsuario: string, titulo: string, hora: string) =>
  `✅ *${nomeUsuario}* registrou *${titulo}* às ${hora}`;

export const CUMPRIMENTO_ATRASADO_RESPONSAVEL = (
  nomeUsuario: string,
  titulo: string,
  hora: string,
) => `⚠ *${nomeUsuario}* registrou *${titulo}* com atraso, às ${hora}`;

export const FALHA_ENTREGA = (nomeResponsavel: string) =>
  `⚠ Não foi possível enviar mensagem para *${nomeResponsavel}*. Ele(a) pode ter bloqueado o bot. Acesse o app para escolher outro responsável.`;

export const PARAR_OK = "Ok, você não receberá mais avisos. Obrigado por ter participado.";

export const PARAR_SEM_VINCULO =
  "Você não está vinculado a nenhum usuário como responsável no momento.";

export const APAGAR_CONFIRMACAO =
  "Isso apaga sua conta, suas atividades, seus registros e suas fotos deste sistema. Não dá para desfazer. Quer continuar?";

export const APAGADO =
  "Pronto, seus dados foram apagados. Se voltar a usar o app, é só entrar de novo.";

export const APAGAR_SEM_CONTA =
  "Não encontrei conta ligada a esta conversa. Cada conversa do Telegram só apaga a própria conta.";

export const AJUDA = `Comandos disponíveis:
/parar — parar de receber avisos como responsável
/apagar — apagar sua conta e seus dados`;

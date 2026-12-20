export function textoLembrete(titulo: string, horario: string): string {
  return `${titulo} até ${horario}`;
}
export function textoDescumprimentoResponsavel(
  nome: string,
  titulo: string,
  horario: string,
  atrasado: boolean,
): string {
  const base = `${nome} não registrou ${titulo} (prazo ${horario})`;
  return atrasado ? `${base} — detectado com atraso` : base;
}
export function textoDescumprimentoUsuario(nomeResponsavel: string, titulo: string): string {
  return `${nomeResponsavel} foi avisado(a) de que você não cumpriu ${titulo}`;
}
export function textoCumprimento(nome: string, titulo: string, hora: string): string {
  return `${nome} cumpriu ${titulo} às ${hora}`;
}
export function textoCumprimentoAtrasado(nome: string, titulo: string, hora: string): string {
  return `${nome} registrou ${titulo} com atraso, às ${hora}`;
}
export function textoFalhaEntrega(nomeResponsavel: string): string {
  return `${nomeResponsavel} não pôde ser avisado(a)`;
}

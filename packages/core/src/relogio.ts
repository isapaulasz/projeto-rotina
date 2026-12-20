/** Relógio injetável: nenhum código do core usa Date.now() direto. */
export type Relogio = () => number;
export const relogioReal: Relogio = () => Date.now();
export function relogioFixo(
  inicio: number,
): Relogio & { avancar(ms: number): void; ir(ms: number): void } {
  let agora = inicio;
  const f = (() => agora) as Relogio & { avancar(ms: number): void; ir(ms: number): void };
  f.avancar = (ms) => {
    agora += ms;
  };
  f.ir = (ms) => {
    agora = ms;
  };
  return f;
}

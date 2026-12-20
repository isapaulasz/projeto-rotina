/**
 * Sorteio e leitura das variantes dos testes A/B do piloto (fase 6).
 *
 * T1 — lembrete: variante "a" = texto com link para o app (sem botão Cumpri);
 *                    variante "b" = botões Cumpri e Abrir o app.
 * T2 — convite:  variante "a" = convite opcional, depois de criar atividades;
 *                    variante "b" = convite como passo do primeiro uso (pulável).
 *
 * O valor sorteado é gravado uma única vez em `usuarios.variante_ab`, no formato
 * "t1=a;t2=b", e copiado para cada linha de `eventos`.
 */
export type TesteAb = "t1" | "t2";
export type Variante = "a" | "b";
export type Variantes = Record<TesteAb, Variante | null>;

export function sortearVariantes(rng: () => number = Math.random): string {
  const t1 = rng() < 0.5 ? "a" : "b";
  const t2 = rng() < 0.5 ? "a" : "b";
  return `t1=${t1};t2=${t2}`;
}

export function parseVariantes(bruto: string | null | undefined): Variantes {
  const saida: Variantes = { t1: null, t2: null };
  if (!bruto) return saida;
  // Valor legado gravado antes da fase 6 (uma letra isolada) conta como T1.
  if (/^[ab]$/i.test(bruto)) {
    return { t1: bruto.toLowerCase() as Variante, t2: null };
  }
  for (const parte of bruto.split(";")) {
    const [chave, valor] = parte.split("=");
    if ((chave === "t1" || chave === "t2") && (valor === "a" || valor === "b")) {
      saida[chave] = valor;
    }
  }
  return saida;
}

export function varianteDe(bruto: string | null | undefined, teste: TesteAb): Variante | null {
  return parseVariantes(bruto)[teste];
}

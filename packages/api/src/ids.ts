/**
 * Geradores de identificador portáveis entre Node 22 e Workers.
 * Ambos expõem `globalThis.crypto`; o fallback cobre ambientes mínimos.
 */
function cryptoGlobal():
  | {
      randomUUID?: () => string;
      getRandomValues?: (a: Uint8Array) => Uint8Array;
    }
  | undefined {
  return (
    globalThis as unknown as {
      crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array };
    }
  ).crypto;
}

export function uuid(): string {
  const c = cryptoGlobal();
  if (c?.randomUUID) return c.randomUUID();
  // Fallback RFC4122 v4
  const bytes = new Uint8Array(16);
  preencher(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function codigoHex(bytes = 16): string {
  const buffer = new Uint8Array(bytes);
  preencher(buffer);
  return Array.from(buffer, (b) => b.toString(16).padStart(2, "0")).join("");
}

function preencher(destino: Uint8Array): void {
  const c = cryptoGlobal();
  if (c?.getRandomValues) {
    c.getRandomValues(destino);
    return;
  }
  for (let i = 0; i < destino.length; i++) destino[i] = Math.floor(Math.random() * 256);
}

/** Milissegundos UTC — função isolada para injeção em testes. */
export function agoraMs(): number {
  return Date.now();
}

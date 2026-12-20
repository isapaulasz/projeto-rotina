/**
 * fetch falso para o TelegramFetch: registra as chamadas e devolve respostas
 * plausíveis, sem rede.
 */
export interface ChamadaTelegram {
  metodo: string;
  corpo: unknown;
}

export function criarFetchTelegramFalso() {
  const chamadas: ChamadaTelegram[] = [];
  const fetchFalso: typeof fetch = async (entrada, init) => {
    const url = String(entrada);
    const metodo = url.split("/").pop() ?? "";
    let corpo: unknown = null;
    const body = (init as RequestInit | undefined)?.body;
    if (typeof body === "string") corpo = JSON.parse(body);
    else if (body instanceof FormData) corpo = Object.fromEntries(body.entries());
    chamadas.push({ metodo, corpo });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { chamadas, fetchFalso };
}

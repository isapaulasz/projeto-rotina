/**
 * Camada de acesso à API do servidor.
 * Lê o sessaoId do localStorage e o injeta em X-Sessao-Id.
 */

export const SESSAO_KEY = "sessao_id";

function sessaoId(): string | null {
  return localStorage.getItem(SESSAO_KEY);
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const id = sessaoId();
  if (id) headers["X-Sessao-Id"] = id;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    localStorage.removeItem(SESSAO_KEY);
    window.location.href = "/login";
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${text}`);
  }

  return res.json() as Promise<T>;
}

// Auth
export const auth = {
  iniciar: () => req<{ codigo: string; urlBot: string }>("POST", "/api/auth/iniciar"),
  verificar: (codigo: string) =>
    req<{ ok: boolean; sessaoId?: string; motivo?: string }>(
      "GET",
      `/api/auth/verificar/${codigo}`,
    ),
  sair: () => req<{ ok: boolean }>("POST", "/api/auth/sair"),
  eu: () =>
    req<{
      nome: string;
      fuso: string;
      criadoEm: number;
      variantes: { t1: "a" | "b" | null; t2: "a" | "b" | null };
    }>("GET", "/api/auth/eu"),
};

// Atividades
export const atividadesApi = {
  listar: () => req<import("./tipos.js").AtividadeItem[]>("GET", "/api/atividades"),
  criar: (data: Omit<import("./tipos.js").AtividadeItem, "id" | "desde" | "arquivada">) =>
    req<import("./tipos.js").AtividadeItem>("POST", "/api/atividades", data),
  editar: (id: string, data: Partial<import("./tipos.js").AtividadeItem>) =>
    req<import("./tipos.js").AtividadeItem>("PATCH", `/api/atividades/${id}`, data),
  arquivar: (id: string) => req<{ ok: boolean }>("DELETE", `/api/atividades/${id}`),
};

// Registros
export const registrosApi = {
  hoje: () => req<import("./tipos.js").ItemHoje[]>("GET", "/api/registros/hoje"),
  cumprir: (data: {
    atividadeId: string;
    data: string;
    registradoEm?: number;
    foto?: string;
  }) => req<{ ok: boolean; estado?: string; motivo?: string }>("POST", "/api/registros", data),
  historico: (semanas?: number) =>
    req<import("./tipos.js").SemanaHistorico[]>(
      "GET",
      `/api/registros/historico${semanas ? `?semanas=${semanas}` : ""}`,
    ),
};

// Responsáveis
export const responsaveisApi = {
  listar: () => req<import("./tipos.js").ResponsavelItem[]>("GET", "/api/responsaveis"),
  convidar: () =>
    req<{ id: string; urlConvite: string; expiraEm: number }>("POST", "/api/responsaveis/convidar"),
  remover: (id: string) => req<{ ok: boolean }>("DELETE", `/api/responsaveis/${id}`),
};

// Foto
export async function enviarFoto(file: File): Promise<{ fileId: string }> {
  const id = sessaoId();
  const form = new FormData();
  form.append("file", file);

  const res = await fetch("/api/foto", {
    method: "POST",
    headers: id ? { "X-Sessao-Id": id } : {},
    body: form,
  });

  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<{ fileId: string }>;
}

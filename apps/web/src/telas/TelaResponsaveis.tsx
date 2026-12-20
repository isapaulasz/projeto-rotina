/**
 * Tela "Responsáveis" (US05, US10).
 * Gera link de convite e lista responsáveis ativos.
 */
import React, { useState, useEffect, useCallback } from "react";
import { responsaveisApi } from "../api.js";
import type { Toast } from "../hooks/useToast.js";
import type { ResponsavelItem } from "../tipos.js";

interface Props {
  mostrarToast: (msg: string, tipo?: Toast["tipo"]) => void;
}

export function TelaResponsaveis({ mostrarToast }: Props) {
  const [lista, setLista] = useState<ResponsavelItem[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [urlConvite, setUrlConvite] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setLista(await responsaveisApi.listar());
    } catch {
      mostrarToast("Erro ao carregar responsáveis", "erro");
    } finally {
      setCarregando(false);
    }
  }, [mostrarToast]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function gerarConvite() {
    setGerando(true);
    try {
      const { urlConvite: url } = await responsaveisApi.convidar();
      setUrlConvite(url);
      await carregar();
    } catch {
      mostrarToast("Erro ao gerar convite", "erro");
    } finally {
      setGerando(false);
    }
  }

  async function remover(id: string, nome: string | null) {
    if (!confirm(`Remover ${nome ?? "este responsável"}?`)) return;
    try {
      await responsaveisApi.remover(id);
      setLista((prev) => prev.filter((r) => r.id !== id));
      mostrarToast("Responsável removido.", "sucesso");
    } catch {
      mostrarToast("Erro ao remover", "erro");
    }
  }

  if (carregando) return <div className="spinner" />;

  return (
    <>
      <h1 className="titulo-pagina">Responsáveis</h1>

      <button
        type="button"
        className="btn btn-primario btn-bloco"
        disabled={gerando}
        onClick={() => void gerarConvite()}
      >
        {gerando ? "Gerando…" : "Convidar responsável"}
      </button>

      {urlConvite && (
        <div className="card mt-2">
          <p style={{ margin: "0 0 0.5rem", fontWeight: 600 }}>Link de convite (válido 7 dias)</p>
          <p className="texto-muted" style={{ wordBreak: "break-all", margin: "0 0 0.75rem" }}>
            {urlConvite}
          </p>
          <div className="flex-linha">
            <button
              type="button"
              className="btn btn-primario"
              onClick={() => {
                void navigator.clipboard.writeText(urlConvite);
                mostrarToast("Link copiado!", "sucesso");
              }}
            >
              Copiar link
            </button>
            <a href={urlConvite} target="_blank" rel="noreferrer" className="btn btn-contorno">
              Abrir no Telegram
            </a>
          </div>
        </div>
      )}

      <div className="mt-2">
        {lista.length === 0 && <p className="texto-muted">Nenhum responsável ainda.</p>}
        {lista.map((r) => (
          <div key={r.id} className="card">
            <div className="flex-entre">
              <div>
                <strong>{r.nome ?? "Aguardando…"}</strong>
                <div className="texto-muted">
                  <BadgeEstado estado={r.estado} />
                  {r.estado === "convidado" && r.conviteExpiraEm && (
                    <span> · expira {new Date(r.conviteExpiraEm).toLocaleDateString("pt-BR")}</span>
                  )}
                </div>
              </div>
              {r.estado === "ativo" && (
                <button
                  type="button"
                  className="btn btn-contorno"
                  onClick={() => void remover(r.id, r.nome)}
                  aria-label={`Remover ${r.nome}`}
                >
                  Remover
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function BadgeEstado({ estado }: { estado: string }) {
  if (estado === "ativo") return <span className="badge badge-cumprida">Ativo</span>;
  if (estado === "convidado") return <span className="badge badge-pendente">Convidado</span>;
  if (estado === "saiu") return <span className="badge badge-descumprida">Saiu</span>;
  return <span className="badge badge-pendente">{estado}</span>;
}

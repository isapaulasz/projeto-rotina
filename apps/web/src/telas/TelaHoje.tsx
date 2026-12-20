/**
 * Tela "Hoje" (US03, US04).
 * Lista as atividades do dia com botão Cumprir e câmera opcional.
 */
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { enviarFoto, registrosApi } from "../api.js";
import type { Toast } from "../hooks/useToast.js";
import { enfileirar } from "../offline/fila.js";
import type { ItemHoje } from "../tipos.js";

interface Props {
  mostrarToast: (msg: string, tipo?: Toast["tipo"]) => void;
}

export function TelaHoje({ mostrarToast }: Props) {
  const [itens, setItens] = useState<ItemHoje[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [cumprindo, setCumprindo] = useState<string | null>(null);

  const dataHoje = new Date().toLocaleDateString("sv"); // "yyyy-MM-dd"

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const dados = await registrosApi.hoje();
      setItens(dados);
    } catch {
      mostrarToast("Erro ao carregar atividades", "erro");
    } finally {
      setCarregando(false);
    }
  }, [mostrarToast]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function cumprir(atividadeId: string, foto?: string) {
    setCumprindo(atividadeId);
    const registradoEm = Date.now();

    if (!navigator.onLine) {
      await enfileirar({ atividadeId, data: dataHoje, registradoEm, foto });
      setItens((prev) =>
        prev.map((i) => (i.atividadeId === atividadeId ? { ...i, estado: "cumprida" } : i)),
      );
      mostrarToast("Registrado offline. Será sincronizado ao reconectar.", "info");
      setCumprindo(null);
      return;
    }

    try {
      const res = await registrosApi.cumprir({ atividadeId, data: dataHoje, registradoEm, foto });
      if (res.ok) {
        setItens((prev) =>
          prev.map((i) =>
            i.atividadeId === atividadeId
              ? { ...i, estado: (res.estado as ItemHoje["estado"]) ?? "cumprida" }
              : i,
          ),
        );
        mostrarToast("✅ Registrado!", "sucesso");
      } else if (res.motivo === "ja_registrada") {
        mostrarToast("Já registrado hoje.", "info");
      }
    } catch {
      // Falha de rede: salva offline
      await enfileirar({ atividadeId, data: dataHoje, registradoEm, foto });
      setItens((prev) =>
        prev.map((i) => (i.atividadeId === atividadeId ? { ...i, estado: "cumprida" } : i)),
      );
      mostrarToast("Sem conexão. Registrado para sincronizar depois.", "info");
    } finally {
      setCumprindo(null);
    }
  }

  if (carregando) return <div className="spinner" />;

  return (
    <>
      <h1 className="titulo-pagina">
        {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}
      </h1>

      {itens.length === 0 && (
        <p className="texto-muted">Nenhuma atividade para hoje. Crie uma em Rotinas.</p>
      )}

      {itens.map((item) => (
        <CartaoAtividade
          key={item.atividadeId}
          item={item}
          cumprindo={cumprindo === item.atividadeId}
          onCumprir={cumprir}
          mostrarToast={mostrarToast}
        />
      ))}
    </>
  );
}

interface CartaoProps {
  item: ItemHoje;
  cumprindo: boolean;
  onCumprir: (atividadeId: string, foto?: string) => Promise<void>;
  mostrarToast: (msg: string, tipo?: Toast["tipo"]) => void;
}

function CartaoAtividade({ item, cumprindo, onCumprir, mostrarToast }: CartaoProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadando, setUploadando] = useState(false);

  const pendente = item.estado === "pendente";

  async function tirarFoto() {
    fileRef.current?.click();
  }

  async function aoSelecionarArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadando(true);
    try {
      const { fileId } = await enviarFoto(file);
      await onCumprir(item.atividadeId, fileId);
    } catch {
      mostrarToast("Erro ao enviar foto. Registrando sem foto.", "erro");
      await onCumprir(item.atividadeId);
    } finally {
      setUploadando(false);
      e.target.value = "";
    }
  }

  return (
    <div className="card">
      <div className="flex-entre">
        <div>
          <strong>{item.titulo}</strong>
          <div className="texto-muted">até {item.horarioLimite}</div>
        </div>
        <BadgeEstado estado={item.estado} />
      </div>

      {pendente && (
        <div className="flex-linha mt-2">
          <button
            type="button"
            className="btn btn-verde"
            disabled={cumprindo || uploadando}
            onClick={() => void onCumprir(item.atividadeId)}
            style={{ flex: 1 }}
          >
            {cumprindo ? "…" : "✅ Cumpri"}
          </button>

          <button
            type="button"
            className="btn btn-contorno"
            disabled={cumprindo || uploadando}
            onClick={() => void tirarFoto()}
            aria-label="Adicionar foto"
            title="Cumprir com foto"
          >
            {uploadando ? "…" : "📷"}
          </button>

          {/* Input de câmera — oculto */}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={aoSelecionarArquivo}
            tabIndex={-1}
          />
        </div>
      )}

      {item.estado === "cumprida" && (
        <p className="texto-muted mt-1" style={{ margin: "0.5rem 0 0" }}>
          Cumprida
          {item.registradoEm
            ? ` às ${new Date(item.registradoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
            : ""}
          {item.foto ? " · 📷" : ""}
        </p>
      )}

      {item.estado === "cumprida_com_atraso" && (
        <p className="texto-muted mt-1" style={{ margin: "0.5rem 0 0", color: "#854d0e" }}>
          Cumprida com atraso
          {item.registradoEm
            ? ` às ${new Date(item.registradoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
            : ""}
        </p>
      )}
    </div>
  );
}

function BadgeEstado({ estado }: { estado: ItemHoje["estado"] }) {
  if (estado === "cumprida") return <span className="badge badge-cumprida">Feita</span>;
  if (estado === "cumprida_com_atraso")
    return <span className="badge badge-atraso">Com atraso</span>;
  if (estado === "descumprida") return <span className="badge badge-descumprida">Não feita</span>;
  return <span className="badge badge-pendente">Pendente</span>;
}

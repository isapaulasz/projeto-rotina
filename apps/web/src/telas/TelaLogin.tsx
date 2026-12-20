/**
 * Tela de login via Telegram (US01).
 * 1. Pede um código ao servidor
 * 2. Abre o bot com o código no payload
 * 3. Faz polling até o bot confirmar
 */
import React, { useState, useEffect, useRef } from "react";
import { auth } from "../api.js";
import { useSessao } from "../contexto/SessaoContext.js";

interface Props {
  onLogin: () => void;
}

type Estado = "inicial" | "aguardando" | "ok" | "expirado";

const INTERVALO_POLLING_MS = 2000;
const MAX_TENTATIVAS = 150; // 5 minutos

export function TelaLogin({ onLogin }: Props) {
  const { entrar } = useSessao();
  const [estado, setEstado] = useState<Estado>("inicial");
  const [urlBot, setUrlBot] = useState("");
  const [codigo, setCodigo] = useState("");
  const tentativasRef = useRef(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function iniciarLogin() {
    setEstado("aguardando");
    tentativasRef.current = 0;

    try {
      const r = await auth.iniciar();
      setCodigo(r.codigo);
      setUrlBot(r.urlBot);
      window.open(r.urlBot, "_blank");
    } catch {
      setEstado("inicial");
      return;
    }
  }

  // Polling
  useEffect(() => {
    if (estado !== "aguardando" || !codigo) return;

    intervalRef.current = setInterval(async () => {
      tentativasRef.current++;
      if (tentativasRef.current >= MAX_TENTATIVAS) {
        if (intervalRef.current) clearInterval(intervalRef.current);
        setEstado("expirado");
        return;
      }

      try {
        const r = await auth.verificar(codigo);
        if (r.ok && r.sessaoId) {
          if (intervalRef.current) clearInterval(intervalRef.current);
          entrar(r.sessaoId);
          setEstado("ok");
          onLogin();
        } else if (r.motivo === "expirado") {
          if (intervalRef.current) clearInterval(intervalRef.current);
          setEstado("expirado");
        }
      } catch {
        // rede indisponível — aguarda próxima tentativa
      }
    }, INTERVALO_POLLING_MS);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [estado, codigo, entrar, onLogin]);

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "2rem",
        gap: "1.5rem",
        maxWidth: 400,
        margin: "0 auto",
      }}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="#2563eb"
        strokeWidth="1.5"
        style={{ width: 64, height: 64 }}
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>

      <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: 0, textAlign: "center" }}>
        Rotina
      </h1>

      {estado === "inicial" && (
        <>
          <p style={{ color: "#6b7280", textAlign: "center", margin: 0 }}>
            Entre com seu Telegram. Sem senha, sem cadastro.
          </p>
          <button
            type="button"
            className="btn btn-primario btn-bloco"
            onClick={() => void iniciarLogin()}
          >
            Entrar com Telegram
          </button>
        </>
      )}

      {estado === "aguardando" && (
        <>
          <p style={{ color: "#6b7280", textAlign: "center", margin: 0 }}>
            Abrindo o bot do Telegram…{" "}
            <a href={urlBot} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>
              Clique aqui se não abriu
            </a>
          </p>
          <p style={{ color: "#6b7280", textAlign: "center", margin: 0, fontSize: "0.875rem" }}>
            Depois de confirmar no Telegram, você será redirecionado automaticamente.
          </p>
          <div className="spinner" />
          <button
            type="button"
            className="btn btn-contorno"
            onClick={() => {
              if (intervalRef.current) clearInterval(intervalRef.current);
              setEstado("inicial");
            }}
          >
            Cancelar
          </button>
        </>
      )}

      {estado === "expirado" && (
        <>
          <p style={{ color: "#dc2626", textAlign: "center", margin: 0 }}>
            O código expirou. Tente novamente.
          </p>
          <button
            type="button"
            className="btn btn-primario btn-bloco"
            onClick={() => void iniciarLogin()}
          >
            Tentar novamente
          </button>
        </>
      )}
    </div>
  );
}

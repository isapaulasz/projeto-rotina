/**
 * Tela de boas-vindas (teste T2, variante b): convite do responsável como
 * passo do primeiro uso, sempre pulável.
 */
import React from "react";

interface Props {
  nome: string;
  onConcluir: (destino: "hoje" | "responsaveis") => void;
}

export function TelaBoasVindas({ nome, onConcluir }: Props) {
  return (
    <div
      data-tela="boas-vindas"
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "2rem",
        gap: "1rem",
        maxWidth: 400,
        margin: "0 auto",
        textAlign: "center",
      }}
    >
      <h1 style={{ fontSize: "1.5rem", fontWeight: 700, margin: 0 }}>Bem-vindo(a), {nome}!</h1>

      <p style={{ color: "#6b7280", margin: 0 }}>
        Quer que alguém acompanhe sua rotina? Essa pessoa recebe um aviso no Telegram quando você
        não registra uma atividade — e você é avisado de que ela foi informada.
      </p>

      <button
        type="button"
        className="btn btn-primario btn-bloco"
        onClick={() => onConcluir("responsaveis")}
      >
        Convidar responsável agora
      </button>

      <button
        type="button"
        className="btn btn-contorno btn-bloco"
        onClick={() => onConcluir("hoje")}
      >
        Pular por agora
      </button>

      <p style={{ color: "#9ca3af", fontSize: "0.875rem", margin: 0 }}>
        Você pode convidar depois, na aba Responsáveis.
      </p>
    </div>
  );
}

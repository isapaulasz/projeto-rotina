/**
 * Tela "Histórico" (US11) — taxa de cumprimento por semana.
 */
import React, { useState, useEffect } from "react";
import { registrosApi } from "../api.js";
import type { SemanaHistorico } from "../tipos.js";

export function TelaHistorico() {
  const [semanas, setSemanas] = useState<SemanaHistorico[]>([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    registrosApi
      .historico(8)
      .then(setSemanas)
      .catch(() => {})
      .finally(() => setCarregando(false));
  }, []);

  if (carregando) return <div className="spinner" />;

  const totalCumpridas = semanas.reduce((s, w) => s + w.cumpridas, 0);
  const totalPrevistas = semanas.reduce((s, w) => s + w.total, 0);
  const taxaGeral = totalPrevistas > 0 ? Math.round((totalCumpridas / totalPrevistas) * 100) : null;

  return (
    <>
      <h1 className="titulo-pagina">Histórico</h1>

      {taxaGeral !== null && (
        <div className="card" style={{ textAlign: "center", marginBottom: "1.5rem" }}>
          <div
            style={{
              fontSize: "2.5rem",
              fontWeight: 800,
              color: corTaxa(taxaGeral),
            }}
          >
            {taxaGeral}%
          </div>
          <div className="texto-muted">cumprimento geral (últimas 8 semanas)</div>
        </div>
      )}

      {semanas.length === 0 && (
        <p className="texto-muted">Ainda sem dados. Continue registrando suas atividades.</p>
      )}

      {semanas.map((s) => (
        <div key={s.semana} className="card">
          <div className="flex-entre">
            <div>
              <strong>{formatarSemana(s.semana)}</strong>
              <div className="texto-muted">
                {s.cumpridas} de {s.total} atividades cumpridas
              </div>
            </div>
            {s.taxa !== null && (
              <div
                style={{
                  fontSize: "1.5rem",
                  fontWeight: 700,
                  color: corTaxa(s.taxa),
                }}
              >
                {s.taxa}%
              </div>
            )}
          </div>

          {/* Barra de progresso */}
          {s.total > 0 && (
            <div
              style={{
                marginTop: "0.75rem",
                height: 8,
                borderRadius: 4,
                background: "#e5e7eb",
                overflow: "hidden",
              }}
              role="progressbar"
              tabIndex={-1}
              aria-valuenow={s.taxa ?? 0}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                style={{
                  height: "100%",
                  width: `${s.taxa ?? 0}%`,
                  borderRadius: 4,
                  background: corTaxa(s.taxa ?? 0),
                  transition: "width 0.4s ease",
                }}
              />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function corTaxa(taxa: number): string {
  if (taxa >= 80) return "#16a34a";
  if (taxa >= 50) return "#d97706";
  return "#dc2626";
}

function formatarSemana(dataIso: string): string {
  const d = new Date(`${dataIso}T12:00:00`);
  const fim = new Date(d);
  fim.setDate(d.getDate() + 6);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  return `${d.toLocaleDateString("pt-BR", opts)} – ${fim.toLocaleDateString("pt-BR", opts)}`;
}

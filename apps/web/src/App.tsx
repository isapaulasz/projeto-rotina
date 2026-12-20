import React, { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { atividadesApi, auth } from "./api.js";
import { NavBar } from "./componentes/NavBar.js";
import { ToastContainer } from "./componentes/Toast.js";
import { SessaoProvider, useSessao } from "./contexto/SessaoContext.js";
import { useToast } from "./hooks/useToast.js";
import { TelaBoasVindas } from "./telas/TelaBoasVindas.js";
import { TelaHistorico } from "./telas/TelaHistorico.js";
import { TelaHoje } from "./telas/TelaHoje.js";
import { TelaLogin } from "./telas/TelaLogin.js";
import { TelaResponsaveis } from "./telas/TelaResponsaveis.js";
import { TelaRotinas } from "./telas/TelaRotinas.js";

const BOAS_VINDAS_KEY = "boas_vindas_vistas";

function AppInterno() {
  const { sessaoId } = useSessao();
  const { toasts, mostrar } = useToast();
  const navigate = useNavigate();

  // Etapa pós-login: teste T2 — variante "b" vê o convite no primeiro uso.
  const [etapa, setEtapa] = useState<"carregando" | "app" | "boas-vindas">("carregando");
  const [nomeUsuario, setNomeUsuario] = useState("");

  useEffect(() => {
    if (!sessaoId) return;
    let cancelado = false;

    (async () => {
      try {
        const [eu, atividades] = await Promise.all([auth.eu(), atividadesApi.listar()]);
        if (cancelado) return;
        setNomeUsuario(eu.nome);
        const jaVisto = localStorage.getItem(BOAS_VINDAS_KEY) === "1";
        setEtapa(
          eu.variantes.t2 === "b" && !jaVisto && atividades.length === 0 ? "boas-vindas" : "app",
        );
      } catch {
        if (!cancelado) setEtapa("app");
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [sessaoId]);

  if (!sessaoId) {
    return (
      <>
        <TelaLogin onLogin={() => {}} />
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  if (etapa === "carregando") {
    return <div className="spinner" />;
  }

  if (etapa === "boas-vindas") {
    return (
      <>
        <TelaBoasVindas
          nome={nomeUsuario}
          onConcluir={(destino) => {
            localStorage.setItem(BOAS_VINDAS_KEY, "1");
            setEtapa("app");
            navigate(destino === "responsaveis" ? "/responsaveis" : "/hoje");
          }}
        />
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  return (
    <div className="app">
      <main className="conteudo">
        <Routes>
          <Route path="/" element={<Navigate to="/hoje" replace />} />
          <Route path="/hoje" element={<TelaHoje mostrarToast={mostrar} />} />
          <Route path="/rotinas" element={<TelaRotinas mostrarToast={mostrar} />} />
          <Route path="/responsaveis" element={<TelaResponsaveis mostrarToast={mostrar} />} />
          <Route path="/historico" element={<TelaHistorico />} />
          <Route path="/login" element={<Navigate to="/hoje" replace />} />
        </Routes>
      </main>
      <NavBar />
      <ToastContainer toasts={toasts} />
    </div>
  );
}

export function App() {
  return (
    <SessaoProvider>
      <BrowserRouter>
        <AppInterno />
      </BrowserRouter>
    </SessaoProvider>
  );
}

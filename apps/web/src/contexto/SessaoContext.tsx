import React, { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { SESSAO_KEY } from "../api.js";

interface SessaoCtx {
  sessaoId: string | null;
  entrar: (id: string) => void;
  sair: () => void;
}

const Ctx = createContext<SessaoCtx>({ sessaoId: null, entrar: () => {}, sair: () => {} });

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [sessaoId, setSessaoId] = useState<string | null>(() => localStorage.getItem(SESSAO_KEY));

  const entrar = (id: string) => {
    localStorage.setItem(SESSAO_KEY, id);
    setSessaoId(id);
  };

  const sair = () => {
    localStorage.removeItem(SESSAO_KEY);
    setSessaoId(null);
  };

  return <Ctx.Provider value={{ sessaoId, entrar, sair }}>{children}</Ctx.Provider>;
}

export function useSessao() {
  return useContext(Ctx);
}

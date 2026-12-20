import { useCallback, useState } from "react";

export interface Toast {
  id: number;
  mensagem: string;
  tipo: "info" | "sucesso" | "erro";
}

let _id = 0;

export function useToast() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const mostrar = useCallback((mensagem: string, tipo: Toast["tipo"] = "info", duracao = 3000) => {
    const id = ++_id;
    setToasts((prev) => [...prev, { id, mensagem, tipo }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duracao);
  }, []);

  return { toasts, mostrar };
}

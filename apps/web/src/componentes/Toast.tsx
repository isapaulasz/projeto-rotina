import React from "react";
import type { Toast } from "../hooks/useToast.js";

export function ToastContainer({ toasts }: { toasts: Toast[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tipo}`}>
          {t.mensagem}
        </div>
      ))}
    </div>
  );
}

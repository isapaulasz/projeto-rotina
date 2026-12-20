import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App.js";
import { iniciarSync } from "./offline/sync.js";
import "./index.css";

iniciarSync();

const raiz = document.getElementById("root") as HTMLElement;
ReactDOM.createRoot(raiz).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

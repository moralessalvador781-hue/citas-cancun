import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// PWA: service worker para poder instalar la app en el teléfono.
// updateViaCache "none": el navegador siempre revisa si hay versión
// nueva del service worker, nunca usa una copia vieja.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => reg.update().catch(() => undefined))
      .catch(() => undefined);
  });
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

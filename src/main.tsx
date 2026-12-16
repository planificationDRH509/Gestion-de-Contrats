import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
// Fonts — local, no CDN required (works offline)
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "material-symbols/rounded.css";
import "./styles/global.css";
import "./styles/mobileReader.css";
import "./styles/print.css";
import { initializeLocalDb } from "./data/local/localDb";

const root = ReactDOM.createRoot(document.getElementById("root")!);
const database = initializeLocalDb();

function renderApp(storageReady: boolean) {
  root.render(
    <React.StrictMode>
      <App database={database} storageReady={storageReady} />
    </React.StrictMode>
  );
}

renderApp(false);
void database.then(() => renderApp(true), error => {
  root.render(
    <main className="print-stack">
      <p role="alert">{error instanceof Error ? error.message : "Impossible d’ouvrir le stockage local."}</p>
      <button onClick={() => window.location.reload()}>Réessayer</button>
    </main>
  );
});

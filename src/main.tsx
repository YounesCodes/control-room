import { createRoot } from "react-dom/client";
import "@xterm/xterm/css/xterm.css";
import "@fontsource-variable/inter/opsz.css";
import "./styles.css";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { TooltipLayer } from "./components/TooltipLayer";
import { trackInputModality } from "./lib/input-modality";

async function start() {
  if (import.meta.env.MODE === "e2e") await import("@wdio/tauri-plugin");
  trackInputModality();
  createRoot(document.getElementById("root")!).render(
    <>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
      <TooltipLayer />
    </>,
  );
}

void start();

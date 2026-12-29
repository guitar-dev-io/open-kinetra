import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/app.css";
import { serveAgent, setBridge } from "./agent";
import { syncColors } from "./canvas/colors";
import { editor, getUi, setUi } from "./store";
import { applyTheme } from "./workspace";

// Dev builds expose the editor for automated UI tests in a browser.
if (import.meta.env.DEV) (window as unknown as { __anima: unknown }).__anima = { editor, getUi, setUi, serveAgent, setBridge };

applyTheme();
syncColors();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

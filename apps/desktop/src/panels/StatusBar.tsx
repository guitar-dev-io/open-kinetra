import { memo } from "react";
import { editor, getUi, useStructure } from "../store";
import { setWorkspace, showSide } from "../workspace";
import { bridgeStatus } from "./Assistant";
import { fileName, ZoomMenu } from "./TopBar";
import { tip } from "../ui/Tooltip";

export const StatusBar = memo(function StatusBar() {
  useStructure();
  const { doc, state } = editor;
  const s = bridgeStatus();
  const n = Object.keys(doc.nodes).length;
  return (
    <footer className="status">
      <span className="ellipsis">Project: <b>{doc.name}</b></span>
      <span>Dimension: <b>{doc.width} x {doc.height}</b></span>
      <span className="opt" title={getUi().filePath ?? undefined}>Format: <b>{/\.anima$/.test(fileName()) ? "Kinetra (.anima)" : fileName()}</b></span>
      <span className="opt"><b>{state.selection.length ? `${state.selection.length} of ${n}` : n}</b> {n === 1 ? "layer" : "layers"}{state.selection.length ? " selected" : ""}</span>
      <i className="grow" />
      <button type="button" className={`agent ${s.tone}`} onClick={() => (showSide("right", true), setWorkspace({ rightTab: "assistant" }))} {...tip(s.detail)}>
        <i /> {s.title}
      </button>
      <ZoomMenu />
    </footer>
  );
});

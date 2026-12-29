import { memo, useEffect, useState } from "react";
import { PRODUCT_NAME } from "@kinetra/core";
import logo from "../../../../brand/kinetra-mark.svg";
import { editor, getUi, run, setUi, useStructure, useValue, type Tool } from "../store";
import { Icon, PlayIcon, type IconName } from "../icons";
import { newDocument, openDocument, pickAndImport, saveDocument } from "../platform";
import { enterPreview, toggleFocus } from "../preview";
import { fitView, zoomBy, zoomTo } from "../canvas/viewport";
import { IconButton } from "../ui/controls";
import { Dropdown, openDropdown, type MenuItem } from "../ui/Menu";
import { tip } from "../ui/Tooltip";
import { getWorkspace, resetLayout, setWorkspace, showSide, sideShown, useNarrow, useWorkspace } from "../workspace";

export function setMode(mode: "design" | "animate") {
  if (mode === "animate" && !editor.doc.activeAnimation) run("anim.new", { name: "Animation 1", duration: 2 });
  setUi({ mode, playing: mode === "design" ? false : getUi().playing });
}

export const fileName = () => getUi().filePath?.replace(/^.*[\\/]/, "") ?? `${editor.doc.name}.anima`;

function projectMenu(): MenuItem[] {
  const { theme } = getWorkspace();
  return [
    { label: "New", icon: "docPlus", keys: "Mod+N", onSelect: newDocument },
    { label: "Open", icon: "folder", keys: "Mod+O", onSelect: openDocument },
    { label: "Import SVG, Lottie or image", icon: "photo", keys: "Mod+I", onSelect: pickAndImport },
    "-",
    { label: "Save", icon: "save", keys: "Mod+S", onSelect: () => saveDocument() },
    { label: "Save as", keys: "Mod+Shift+S", onSelect: () => saveDocument(true) },
    { label: "Export", icon: "export", keys: "Mod+E", onSelect: () => setUi({ exportOpen: true }) },
    "-",
    { heading: "Theme" },
    ...(["dark", "light", "system"] as const).map((t) => ({ label: t[0]!.toUpperCase() + t.slice(1), checked: theme === t, onSelect: () => setWorkspace({ theme: t }) })),
    "-",
    { label: "Reset panel layout", icon: "panelLeft", onSelect: resetLayout },
    { label: "Keyboard shortcuts", icon: "keyboard", keys: "?", onSelect: () => setUi({ shortcutsOpen: true }) },
    { label: `About ${PRODUCT_NAME}`, icon: "info", onSelect: () => setUi({ aboutOpen: true }) },
  ];
}

function ago(at: number) {
  const s = Math.round((Date.now() - at) / 1000);
  return s < 5 ? "just now" : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function SaveStatus() {
  useStructure();
  const { savedAt, filePath } = getUi();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  if (editor.dirty)
    return (
      <button type="button" className="save-status dirty" onClick={() => saveDocument()} {...tip("Save now", "Mod+S")}>
        <i /> Unsaved changes
      </button>
    );
  if (!filePath) return <span className="save-status">Not saved yet</span>;
  return (
    <span className="save-status ok">
      <Icon name="checkCircle" size={15} /> {savedAt ? `Saved ${ago(savedAt)}` : "Saved"}
    </span>
  );
}

export const TopBar = memo(function TopBar() {
  useStructure();
  const ui = getUi();
  const h = editor.history();
  return (
    <header className="top">
      <div className="top-l">
        <img className="logo" src={logo} alt="" width={24} height={24} />
        <b className="brand">{PRODUCT_NAME}</b>
        <span className="vr" />
        <Dropdown className="btn ghost project" items={projectMenu} title={ui.filePath ?? undefined}>
          <span className="ellipsis">{fileName()}</span> <Icon name="chevron" size={12} />
        </Dropdown>
        <SaveStatus />
      </div>
      <div className="mode" role="radiogroup" aria-label="Mode">
        {(["design", "animate"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={ui.mode === m} className={ui.mode === m ? "on" : ""} onClick={() => setMode(m)} {...tip(m === "design" ? "Edit the rest pose" : "Edits create keyframes", "Tab")}>
            {m === "design" ? "Design" : "Animate"}
          </button>
        ))}
      </div>
      <div className="top-r">
        <IconButton icon="undo" label={h.undo.length ? `Undo ${h.undo[h.undo.length - 1]!.toLowerCase()}` : "Undo"} keys="Mod+Z" disabled={!h.undo.length} onClick={() => run("history.undo")} />
        <IconButton icon="redo" label={h.redo.length ? `Redo ${h.redo[h.redo.length - 1]!.toLowerCase()}` : "Redo"} keys="Mod+Shift+Z" disabled={!h.redo.length} onClick={() => run("history.redo")} />
        <span className="vr" />
        <button type="button" className="btn" onClick={enterPreview} {...tip("Preview without handles", "Mod+Enter")}>
          <PlayIcon playing={false} /> <span className="lbl">Preview</span>
        </button>
        <button type="button" className="btn primary" onClick={() => setUi({ exportOpen: true })} {...tip("Export", "Mod+E")}>
          <Icon name="export" size={15} /> <span className="lbl">Export</span>
        </button>
      </div>
    </header>
  );
});

type ToolDef = { id: Tool; icon: IconName; label: string; key: string };
const SHAPES: ToolDef[] = [
  { id: "rect", icon: "rect", label: "Rectangle", key: "R" },
  { id: "polygon", icon: "polygon", label: "Polygon", key: "U" },
  { id: "star", icon: "star", label: "Star", key: "S" },
];
const BAR: (ToolDef | "shapes" | "|")[] = [
  { id: "select", icon: "cursor", label: "Select", key: "V" },
  { id: "pen", icon: "nib", label: "Pen", key: "P" },
  "shapes",
  { id: "ellipse", icon: "ellipse", label: "Ellipse", key: "O" },
  { id: "text", icon: "text", label: "Text", key: "T" },
  "|",
  { id: "hand", icon: "hand", label: "Hand", key: "H" },
  { id: "zoom", icon: "search", label: "Zoom", key: "Z" },
];

export function ZoomMenu() {
  const zoom = useZoom();
  return (
    <Dropdown
      className="btn ghost zoom"
      align="end"
      items={() => [
        { label: "Zoom in", keys: "Mod+=", onSelect: () => zoomBy(1.25) },
        { label: "Zoom out", keys: "Mod+-", onSelect: () => zoomBy(1 / 1.25) },
        { label: "Fit artboard", keys: "Shift+1", onSelect: fitView },
        "-",
        ...[0.25, 0.5, 1, 2, 4].map((z) => ({ label: `${z * 100}%`, keys: z === 1 ? "Mod+0" : undefined, onSelect: () => zoomTo(z) })),
      ]}
      aria-label={`Zoom, ${zoom}%`}
    >
      {zoom}% <Icon name="chevron" size={12} />
    </Dropdown>
  );
}

export const Toolbar = memo(function Toolbar() {
  useStructure();
  const { tool } = getUi();
  const ws = useWorkspace();
  const narrow = useNarrow();
  const [shape, setShape] = useState<Tool>("rect");
  const active = SHAPES.find((s) => s.id === tool);
  useEffect(() => {
    if (active) setShape(active.id);
  }, [active]);
  const cur = SHAPES.find((s) => s.id === shape)!;
  const button = (t: ToolDef) => <IconButton key={t.id} className="tool" icon={t.icon} size={18} label={t.label} keys={t.key} on={tool === t.id} onClick={() => setUi({ tool: t.id })} />;
  return (
    <div className="toolbar" role="toolbar" aria-label="Tools">
      {BAR.map((t, i) =>
        t === "|" ? (
          <span key={i} className="vr" />
        ) : t === "shapes" ? (
          <span key={i} className="split">
            {button(cur)}
            <button
              type="button"
              className="ib more"
              aria-haspopup="menu"
              {...tip("More shapes")}
              onClick={(e) => openDropdown(e.currentTarget.parentElement!, SHAPES.map((s) => ({ label: s.label, icon: s.icon, keys: s.key, checked: shape === s.id, onSelect: () => setUi({ tool: s.id }) })))}
            >
              <Icon name="chevron" size={11} />
            </button>
          </span>
        ) : (
          button(t)
        ),
      )}
      <ZoomMenu />
      <span className="grow" />
      <IconButton icon="grid" label="Artboard grid" keys="G" on={ws.grid} onClick={() => setWorkspace({ grid: !ws.grid })} />
      <IconButton icon="magnet" label="Snapping" keys="Shift+G" on={ws.snap} onClick={() => setWorkspace({ snap: !ws.snap })} />
      <span className="vr" />
      <IconButton icon="panelLeft" label="Layers panel" on={sideShown("left", narrow)} onClick={() => showSide("left", !sideShown("left"))} />
      <IconButton icon="panelBottom" label="Timeline panel" on={ws.bottom} onClick={() => setWorkspace({ bottom: !ws.bottom })} />
      <IconButton icon="panelRight" label="Inspector panel" on={sideShown("right", narrow)} onClick={() => showSide("right", !sideShown("right"))} />
      <IconButton icon="arrows" label="Canvas only" keys="Mod+\" onClick={toggleFocus} />
    </div>
  );
});

const useZoom = () => useValue(() => Math.round(getUi().zoom * 100));

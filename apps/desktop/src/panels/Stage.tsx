import { memo, useEffect, useRef } from "react";
import { artboardSummary, openArtboardOf } from "@kinetra/core";
import { Canvas } from "../canvas/Canvas";
import { fitView } from "../canvas/viewport";
import { editor, getUi, run, setTime, setUi, smRuntime, useStore, useStructure, useValue } from "../store";
import { exitPreview, toggleFocus } from "../preview";
import { Icon, PlayIcon, TransportIcon } from "../icons";
import { IconButton } from "../ui/controls";
import { Dropdown, type MenuItem } from "../ui/Menu";
import { tip } from "../ui/Tooltip";
import { timecode } from "../timeline";
import { togglePlay } from "./Timeline";

/** The canvas plus the labels and controls floating over it. */
export const Stage = memo(function Stage() {
  useStructure();
  const ui = getUi();
  const open = openArtboardOf(editor.doc).id;
  const shown = useRef(open);
  useEffect(() => {
    if (shown.current !== open) fitView();
    shown.current = open;
  }, [open]);
  return (
    <main className={`stage ${ui.preview ? "clean" : ""}`}>
      <Canvas />
      {!ui.preview && (
        <div className="stage-head">
          <ArtboardMenu />
          {ui.smPreview ? <SmBadge /> : ui.mode === "animate" && <span className="badge">Edits create keyframes</span>}
          <span className="grow" />
          {ui.focus && (
            <button type="button" className="btn" onClick={toggleFocus} {...tip("Show panels", "Mod+\\")}>
              <Icon name="arrows" size={14} /> Exit canvas only
            </button>
          )}
        </div>
      )}
      {ui.editPath && <div className="stage-tip">Click a segment to add a point. <kbd>Del</kbd> removes, <kbd>Alt</kbd> breaks handles, <kbd>Enter</kbd> finishes.</div>}
      {ui.tool === "pen" && <div className="stage-tip">Click to place points, drag for curves. <kbd>Enter</kbd> finishes the path.</div>}
      {ui.preview && <PreviewBar />}
    </main>
  );
});

function ArtboardMenu() {
  const { doc } = editor;
  const all = artboardSummary(doc);
  const at = all.findIndex((b) => b.open);
  const { id, name } = all[at]!;
  const items = (): MenuItem[] => [
    { heading: "Artboards" },
    ...all.map((b) => ({ label: `${b.name}  ${b.width} x ${b.height}`, checked: b.open, onSelect: () => b.open || run("artboard.select", { id: b.id }) })),
    "-",
    { label: "New artboard", icon: "plus", onSelect: () => run("artboard.add") },
    { label: "Duplicate artboard", icon: "copy", onSelect: () => run("artboard.duplicate") },
    { label: "Move up", icon: "arrowUp", disabled: at === 0, onSelect: () => run("artboard.update", { index: at - 1 }) },
    { label: "Move down", icon: "arrowDown", disabled: at === all.length - 1, onSelect: () => run("artboard.update", { index: at + 1 }) },
    { label: "Delete artboard", icon: "trash", danger: true, disabled: all.length < 2, onSelect: () => run("artboard.delete", { id }) },
    "-",
    { label: "Fit artboard", keys: "Shift+1", onSelect: fitView },
  ];
  return (
    <Dropdown className="btn ghost mini" items={items} {...tip("Artboards")}>
      {all.length > 1 ? name : doc.name} <small>{doc.width} x {doc.height}</small> <Icon name="chevron" size={11} />
    </Dropdown>
  );
}

function SmBadge() {
  const state = useValue(() => smRuntime?.current.state.name ?? "");
  return <span className="badge">State: {state}</span>;
}

function PreviewBar() {
  useStructure();
  const { smPreview, playing, activeSm } = getUi();
  const { animations, activeAnimation, stateMachines } = editor.doc;
  const anim = animations.find((a) => a.id === activeAnimation);
  const sm = smPreview ? (stateMachines.find((s) => s.id === activeSm) ?? stateMachines[0]) : undefined;
  const items = (): MenuItem[] => [
    { heading: "Animations" },
    ...animations.map((a) => ({
      label: a.name,
      checked: !sm && a.id === activeAnimation,
      onSelect: () => {
        if (a.id !== activeAnimation) run("anim.select", { id: a.id });
        setUi({ smPreview: false, mode: "animate", playing: true });
        setTime(0);
      },
    })),
    ...(stateMachines.length ? [{ heading: "Interactive" } as MenuItem] : []),
    ...stateMachines.map((s) => ({
      label: s.name,
      checked: sm?.id === s.id,
      onSelect: () => {
        setUi({ smPreview: false });
        setUi({ activeSm: s.id, smPreview: true, playing: false });
      },
    })),
  ];
  return (
    <div className="preview-bar" role="toolbar" aria-label="Preview">
      {anim && !sm && (
        <>
          <button type="button" className="ib" onClick={() => setTime(0)} {...tip("Restart")}><TransportIcon kind="start" /></button>
          <button type="button" className="btn primary play" onClick={togglePlay} {...tip(playing ? "Pause" : "Play", "Space")}><PlayIcon playing={playing} /></button>
          <Clock duration={anim.duration} />
        </>
      )}
      {sm && <span className="hintish">Hover and click the artwork</span>}
      {animations.length + stateMachines.length > 0 ? (
        <Dropdown items={items}>{sm?.name ?? anim?.name} <Icon name="chevron" size={11} /></Dropdown>
      ) : (
        <span className="hintish">No animation yet</span>
      )}
      <IconButton icon="x" label="Close preview" keys="Esc" onClick={exitPreview} />
    </div>
  );
}

function Clock({ duration }: { duration: number }) {
  useStore();
  return <span className="clock">{timecode(editor.state.time)} / {timecode(duration)}</span>;
}

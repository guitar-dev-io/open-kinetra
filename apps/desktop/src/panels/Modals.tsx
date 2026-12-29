import { useEffect, useRef, useState } from "react";
import { openArtboardOf, ANIMA_VERSION, ATTRIBUTION, planVideo, PRODUCT_NAME, TAGLINE, type VideoSettings } from "@kinetra/core";
import logo from "../../../../brand/kinetra-mark.svg";
import { exportAs, isDesktop, videoProblem, type ExportKind } from "../platform";
import { editor, getUi, setUi, useStructure } from "../store";
import { Icon } from "../icons";
import { IconButton } from "../ui/controls";
import { CommitInput } from "../ui/fields";
import { keyLabel } from "../ui/keys";
import { timecode } from "../timeline";

function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // The native dialog traps focus and restores it on close.
    const d = ref.current!;
    if (!d.open) d.showModal();
    (d.querySelector<HTMLElement>("[data-focus]") ?? d).focus();
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`modal ${wide ? "wide" : ""}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-in">
        <header>
          <h2>{title}</h2>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

interface Format {
  kind: ExportKind;
  title: string;
  sub: string;
  ext: string;
  /** Encoded by ffmpeg through the desktop shell. */
  video?: boolean;
  frame?: boolean;
}
/** Only what the exporter in platform.ts can write. */
const FORMATS: Format[] = [
  { kind: "lottie", title: "Lottie JSON", sub: "Plays in lottie-web, iOS, Android, Flutter and Skottie.", ext: ".json" },
  { kind: "svg", title: "SVG", sub: "Vector of the frame at the playhead.", ext: ".svg", frame: true },
  { kind: "gif", title: "GIF", sub: "Loops everywhere: chats, docs, email.", ext: ".gif", video: true },
  { kind: "png", title: "PNG", sub: "The frame at the playhead.", ext: ".png", frame: true },
  { kind: "mp4", title: "MP4", sub: "H.264 video, ready for social and decks.", ext: ".mp4", video: true },
  { kind: "webm", title: "WebM", sub: "VP9 video that keeps transparency.", ext: ".webm", video: true },
  { kind: "mov", title: "MOV", sub: "ProRes 4444 with transparency, for video editors. Large files.", ext: ".mov", video: true },
  { kind: "html", title: "Web page", sub: "One file with the player inside: state machines, hover and clicks.", ext: ".html" },
];

function ExportDialog() {
  const [kind, setKind] = useState<ExportKind>("lottie");
  const close = () => setUi({ exportOpen: false });
  const f = FORMATS.find((x) => x.kind === kind)!;
  const { doc, state } = editor;
  const anim = doc.animations.find((a) => a.id === doc.activeAnimation);
  const clip = anim?.duration ?? 1;
  const [set, setSet] = useState({ png: 2, video: 1, fps: doc.fps, from: 0, to: clip, loops: 1 });
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => void videoProblem().then(setProblem), []);
  const settings: VideoSettings = f.video ? { scale: set.video, fps: set.fps, from: set.from, to: set.to, loops: set.loops } : kind === "png" ? { scale: set.png } : {};
  const plan = planVideo(doc, kind, settings);
  const sized = f.video || kind === "png";
  const facts: [string, string][] = [
    ...(doc.artboards.length > 1 ? ([["Artboard", openArtboardOf(doc).name]] as [string, string][]) : []),
    ["Size", sized ? `${plan.width} x ${plan.height} px` : `${doc.width} x ${doc.height}`],
    ...(f.frame ? ([["Frame", timecode(state.time)]] as [string, string][]) : [["Animation", anim ? `${anim.name}, ${+anim.duration.toFixed(2)}s` : "None, a still image"] as [string, string]]),
    ...(f.frame ? [] : [["Frame rate", `${+plan.fps.toFixed(2)} fps`] as [string, string]]),
    ...(f.video ? [["Length", `${+(plan.frames / plan.fps).toFixed(2)}s, ${plan.frames} frames`] as [string, string]] : []),
  ];
  const second = (label: string, value: number, ok: (v: number) => boolean, put: (v: number) => void) => (
    <label>
      <span>{label}</span>
      <div className="field">
        <CommitInput
          label={`${label} in seconds`}
          value={`${+value.toFixed(3)}s`}
          onCommit={(raw) => {
            const v = parseFloat(raw);
            if (Number.isFinite(v) && ok(v)) put(v);
          }}
        />
      </div>
    </label>
  );
  const select = (label: string, value: number, options: number[], text: (v: number) => string, put: (v: number) => void) => (
    <label>
      <span>{label}</span>
      <select className="sel" value={value} onChange={(e) => put(Number(e.target.value))}>
        {options.map((o) => (
          <option key={o} value={o}>{text(o)}</option>
        ))}
      </select>
    </label>
  );
  const go = () => {
    close();
    exportAs(kind, settings);
  };
  return (
    <Dialog title="Export" wide onClose={close}>
      <div className="formats" role="radiogroup" aria-label="Format">
        {FORMATS.map((o) => {
          const off = !!o.video && !isDesktop;
          return (
            <button key={o.kind} type="button" role="radio" aria-checked={kind === o.kind} disabled={off} className={kind === o.kind ? "on" : ""} onClick={() => setKind(o.kind)}>
              <b>{o.title}</b>
              <small>{off ? "Desktop app only" : o.ext}</small>
            </button>
          );
        })}
      </div>
      <p>{f.sub}</p>
      {f.video && problem && <p className="problem" role="alert">{problem}</p>}
      {sized && (
        <div className="settings">
          {select("Scale", f.video ? set.video : set.png, [0.5, 1, 2, 3, 4], (v) => `${v}x`, (v) => setSet({ ...set, [f.video ? "video" : "png"]: v }))}
          {f.video && (
            <>
              {select("Frame rate", set.fps, [...new Set([doc.fps, 12, 24, 25, 30, 50, 60])].sort((a, b) => a - b), (v) => `${v} fps`, (fps) => setSet({ ...set, fps }))}
              {second("From", set.from, (v) => v >= 0 && v < set.to, (from) => setSet({ ...set, from }))}
              {second("To", set.to, (v) => v > set.from && v <= clip + 1e-6, (to) => setSet({ ...set, to: Math.min(to, clip) }))}
              {select("Repeat", set.loops, [1, 2, 3, 4, 5, 10], (v) => (v === 1 ? "Once" : `${v} times`), (loops) => setSet({ ...set, loops }))}
            </>
          )}
        </div>
      )}
      <dl>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <footer>
        <button type="button" className="btn" onClick={close}>Cancel</button>
        <button type="button" className="btn primary" data-focus disabled={!!f.video && !!problem} onClick={go}>
          <Icon name="export" size={15} /> Export {f.title}
        </button>
      </footer>
    </Dialog>
  );
}

const KEYS: [string, [string, string][]][] = [
  ["Tools", [["Select", "V"], ["Pen", "P"], ["Rectangle", "R"], ["Ellipse", "O"], ["Polygon", "U"], ["Star", "S"], ["Text", "T"], ["Hand", "H"], ["Zoom", "Z"]]],
  ["Animate", [["Design / Animate", "Tab"], ["Play / pause", "Space"], ["Key the selection", "K"], ["Previous / next frame", ", ."], ["Start / end", "Home End"], ["Select more keys", "Shift+Click"], ["Select keys in an area", "Shift+Drag"], ["Copy / paste keys", "Mod+C V"]]],
  ["View", [["Pan", "Space+Drag"], ["Zoom", "Mod+Wheel"], ["Fit artboard", "Shift+1"], ["100%", "Mod+0"], ["Grid", "G"], ["Snapping", "Shift+G"], ["Canvas only", "Mod+\\"], ["Preview", "Mod+Enter"]]],
  ["Edit", [["Undo", "Mod+Z"], ["Redo", "Mod+Shift+Z"], ["Duplicate", "Mod+D"], ["Group / ungroup", "Mod+G"], ["Order", "Mod+[ ]"], ["Nudge 1 / 10 px", "Arrows"], ["Save", "Mod+S"], ["Export", "Mod+E"]]],
];

export function Modals() {
  useStructure();
  const ui = getUi();
  if (ui.exportOpen) return <ExportDialog />;
  if (ui.shortcutsOpen)
    return (
      <Dialog title="Keyboard shortcuts" wide onClose={() => setUi({ shortcutsOpen: false })}>
        <div className="keys">
          {KEYS.map(([group, list]) => (
            <section key={group}>
              <h3>{group}</h3>
              {list.map(([label, k]) => (
                <div key={label}>
                  {label} <kbd>{keyLabel(k)}</kbd>
                </div>
              ))}
            </section>
          ))}
        </div>
      </Dialog>
    );
  if (ui.aboutOpen)
    return (
      <Dialog title={`About ${PRODUCT_NAME}`} onClose={() => setUi({ aboutOpen: false })}>
        <div className="about">
          <img src={logo} alt="" width={56} height={56} />
          <div>
            <b>{TAGLINE}</b>
            <small>Version {ANIMA_VERSION}, MIT License</small>
          </div>
        </div>
        <p>Vector animation and Lottie design studio. Every tool in this window is a command that AI agents can run too.</p>
        <p className="attrib">
          {ATTRIBUTION}
          <br />
          <a href="https://github.com/guitar-dev-io/open-kinetra" target="_blank" rel="noreferrer">github.com/guitar-dev-io/open-kinetra</a>
        </p>
      </Dialog>
    );
  return null;
}

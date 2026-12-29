import { useEffect, useRef, useState } from "react";
import { ANIMA_VERSION, ATTRIBUTION, PRODUCT_NAME, TAGLINE } from "@kinetra/core";
import logo from "../../../../brand/kinetra-mark.svg";
import { exportAs, isDesktop, type ExportKind } from "../platform";
import { editor, getUi, setUi, useStructure } from "../store";
import { Icon } from "../icons";
import { IconButton } from "../ui/controls";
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
  { kind: "png", title: "PNG", sub: "The frame at the playhead, at 2x.", ext: ".png", frame: true },
  { kind: "mp4", title: "MP4", sub: "H.264 video, ready for social and decks.", ext: ".mp4", video: true },
  { kind: "webm", title: "WebM", sub: "VP9 video that keeps transparency.", ext: ".webm", video: true },
  { kind: "html", title: "Web page", sub: "One file with the player inside: state machines, hover and clicks.", ext: ".html" },
];

function ExportDialog() {
  const [kind, setKind] = useState<ExportKind>("lottie");
  const close = () => setUi({ exportOpen: false });
  const f = FORMATS.find((x) => x.kind === kind)!;
  const { doc, state } = editor;
  const anim = doc.animations.find((a) => a.id === doc.activeAnimation);
  const even = (v: number, k = 1) => Math.max(2, Math.round((v * k) / 2) * 2);
  const facts: [string, string][] = [
    ["Size", kind === "png" ? `${even(doc.width, 2)} x ${even(doc.height, 2)} px` : f.video ? `${even(doc.width)} x ${even(doc.height)} px` : `${doc.width} x ${doc.height}`],
    ...(f.frame ? ([["Frame", timecode(state.time)]] as [string, string][]) : [["Animation", anim ? `${anim.name}, ${+anim.duration.toFixed(2)}s` : "None, a still image"] as [string, string]]),
    ...(f.frame ? [] : [["Frame rate", `${doc.fps} fps`] as [string, string]]),
    ...(f.video ? [["Frames", String(Math.max(1, Math.round((anim?.duration ?? 1) * doc.fps)))] as [string, string]] : []),
  ];
  const go = () => {
    close();
    exportAs(kind);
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
      <p>{f.sub}{f.video && " Needs ffmpeg installed."}</p>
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
        <button type="button" className="btn primary" data-focus onClick={go}>
          <Icon name="export" size={15} /> Export {f.title}
        </button>
      </footer>
    </Dialog>
  );
}

const KEYS: [string, [string, string][]][] = [
  ["Tools", [["Select", "V"], ["Pen", "P"], ["Rectangle", "R"], ["Ellipse", "O"], ["Polygon", "U"], ["Star", "S"], ["Text", "T"], ["Hand", "H"], ["Zoom", "Z"]]],
  ["Animate", [["Design / Animate", "Tab"], ["Play / pause", "Space"], ["Key the selection", "K"], ["Previous / next frame", ", ."], ["Start / end", "Home End"], ["Select more keys", "Shift+Click"], ["Select keys in an area", "Shift+Drag"], ["Copy / paste keys", "Mod+C V"]]],
  ["View", [["Pan", "Space+Drag"], ["Zoom", "Mod+Wheel"], ["Fit artboard", "Shift+1"], ["100%", "Mod+0"], ["Grid", "G"], ["Canvas only", "Mod+\\"], ["Preview", "Mod+Enter"]]],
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

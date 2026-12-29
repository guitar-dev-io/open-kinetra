import { useRef, useState } from "react";
import { isColor } from "@kinetra/core";
import { currentValue, editor, editProp, editProps, getUi, run, trackInfo } from "../store";
import { Diamond, Icon } from "../icons";
import { setWorkspace, useWorkspace } from "../workspace";
import { calc } from "./calc";
import { tip } from "./Tooltip";

const fmt = (v: number) => String(Math.round(v * 100) / 100);

/** Text input that commits on Enter or blur, reverts on Escape, and never fights live updates while focused. */
export function CommitInput({ value, onCommit, onStep, label, ...rest }: { value: string; onCommit: (raw: string) => void; onStep?: (dir: 1 | -1, big: boolean) => void; label: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  return (
    <input
      {...rest}
      aria-label={label}
      value={draft ?? value}
      onFocus={(e) => {
        cancelled.current = false;
        setDraft(value);
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value && !cancelled.current) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        } else if (onStep && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          onStep(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          setDraft(null);
        }
      }}
    />
  );
}

export function KeyButton({ nodeId, prop }: { nodeId: string; prop: string }) {
  if (!editor.doc.activeAnimation) return null;
  const { hasTrack, keyHere } = trackInfo(nodeId, prop);
  return (
    <button
      type="button"
      className={`keybtn ${keyHere ? "on" : hasTrack ? "track" : ""}`}
      {...tip(keyHere ? "Remove keyframe" : "Add keyframe at the playhead")}
      onClick={() => {
        const time = +editor.state.time.toFixed(4);
        if (keyHere) run("keyframe.delete", { nodeId, prop, time });
        else run("keyframe.set", { nodeId, prop, time, value: currentValue(nodeId, prop) });
      }}
    >
      <Diamond />
    </button>
  );
}

interface NumProps {
  label: string;
  nodeId: string;
  prop: string;
  /** Step in document units. */
  step?: number;
  min?: number;
  max?: number;
  title?: string;
  /** Shown value = document value x factor (100 for percentages). */
  factor?: number;
  unit?: string;
  keyable?: boolean;
  /** Property that follows proportionally while the pair is linked. */
  linked?: string;
}

export function NumField({ label, nodeId, prop, step = 1, min, max, title, factor = 1, unit = "", keyable = true, linked }: NumProps) {
  const value = Number(currentValue(nodeId, prop) ?? 0);
  const keyed = trackInfo(nodeId, prop).hasTrack && getUi().mode === "animate";
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const apply = (v: number, from: number, other: number, key?: string) => {
    if (!linked) return editProp(nodeId, prop, v, key);
    const o = from ? Math.round(((other * v) / from) * 1000) / 1000 : v;
    editProps(nodeId, { [prop]: v, [linked]: o }, key ?? `link-${prop}-${Date.now()}`);
  };
  const other = () => Number(linked ? currentValue(nodeId, linked) : 0);
  const commit = (raw: string) => {
    // Small expressions like "100*2" or "+20" are handy when typing numbers.
    const s = raw.replace(/[%°]|px$/g, "").trim();
    let v = NaN;
    try {
      v = calc(s.startsWith("+") || s.startsWith("*") ? `${value * factor}${s}` : s) / factor;
    } catch {
      /* not a number: ignore */
    }
    if (Number.isFinite(v) && clamp(v) !== value) apply(clamp(v), value, other());
  };
  const scrub = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, v0 = value, o0 = other();
    const key = `scrub-${prop}-${Date.now()}`;
    const move = (ev: PointerEvent) => {
      const d = Math.round((ev.clientX - x0) / 2) * step * (ev.shiftKey ? 10 : 1);
      apply(clamp(Math.round((v0 + d) * 1000) / 1000), v0, o0, key);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div className={`field ${keyed ? "keyed" : ""}`} title={title}>
      <span className="scrub" onPointerDown={scrub}>{label}</span>
      <CommitInput
        label={title ?? `${label} ${prop}`}
        inputMode="decimal"
        value={fmt(value * factor) + unit}
        onCommit={commit}
        onStep={(dir, big) => apply(clamp(Math.round((value + dir * step * (big ? 10 : 1)) * 1000) / 1000), value, other())}
      />
      {keyable && <KeyButton nodeId={nodeId} prop={prop} />}
    </div>
  );
}

export function LinkToggle({ which, label }: { which: "lockSize" | "lockScale"; label: string }) {
  const on = useWorkspace()[which];
  return (
    <button type="button" className={`ib small ${on ? "on" : ""}`} aria-pressed={on} {...tip(label)} onClick={() => setWorkspace({ [which]: !on })}>
      <Icon name="link" size={13} />
    </button>
  );
}

const alphaOf = (c: string) => (c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1);
const withAlpha = (c: string, a: number) => (a >= 0.999 ? c.slice(0, 7) : c.slice(0, 7) + Math.round(Math.max(0, a) * 255).toString(16).padStart(2, "0"));

/** Swatch, hex and opacity of one colour. onChange gets a key while a picker drag is running. */
export function ColorField({ value, onChange, keyed, children }: { value: string; onChange: (c: string, key?: string) => void; keyed?: boolean; children?: React.ReactNode }) {
  return (
    <>
      <span className="swatch">
        <i style={{ background: value }} />
        <input type="color" aria-label="Pick a colour" value={value.slice(0, 7).toLowerCase()} onChange={(e) => onChange(e.target.value + value.slice(7), "color-drag")} />
      </span>
      <div className={`field hex ${keyed ? "keyed" : ""}`}>
        <CommitInput
          label="Hex colour"
          spellCheck={false}
          value={value.slice(0, 7).toUpperCase()}
          onCommit={(raw) => {
            let v = raw.trim().toLowerCase();
            if (!v.startsWith("#")) v = `#${v}`;
            if (/^#[0-9a-f]{3}$/.test(v)) v = `#${[...v.slice(1)].map((c) => c + c).join("")}`;
            if (isColor(v)) onChange(v.length === 7 ? withAlpha(v, alphaOf(value)) : v);
          }}
        />
        {children}
      </div>
      <div className="field alpha">
        <CommitInput
          label="Colour opacity"
          value={`${Math.round(alphaOf(value) * 100)}%`}
          onCommit={(raw) => {
            const n = Number(raw.replace("%", ""));
            if (Number.isFinite(n)) onChange(withAlpha(value, Math.min(1, Math.max(0, n / 100))));
          }}
        />
      </div>
    </>
  );
}

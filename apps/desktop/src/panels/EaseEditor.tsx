import { useRef } from "react";
import { EASE_NAMES, easeToCubic, type Ease } from "@kinetra/core";
import { editor, getUi, run, type SelectedKey } from "../store";

export const EASE_LABEL: Record<string, string> = { linear: "Linear", hold: "Hold", easeIn: "Ease in", easeOut: "Ease out", easeInOut: "Ease in out", backIn: "Back in", backOut: "Back out", backInOut: "Back in out" };
export const easeLabel = (e: Ease) => (typeof e === "string" ? (EASE_LABEL[e] ?? e) : "Custom curve");

export function findKey(k: SelectedKey | undefined) {
  if (!k) return undefined;
  const anim = editor.doc.animations.find((a) => a.id === editor.doc.activeAnimation);
  return anim?.tracks.find((t) => t.nodeId === k.nodeId && t.prop === k.prop)?.keys.find((x) => Math.abs(x.time - k.time) < 1e-6);
}

/** Selected keys that still exist (undo or an agent may have removed some). */
export const liveKeys = () => getUi().selectedKeys.filter(findKey);

/** Set the curve of every selected key as one undo step. */
export function setEase(ease: Ease, historyKey = `ease-${Date.now()}`) {
  for (const k of liveKeys()) run("keyframe.setEase", { nodeId: k.nodeId, prop: k.prop, time: k.time, ease }, historyKey);
}

// The box leaves room for overshoot: back eases reach -0.6 and 1.6.
const W = 240, H = 170, MX = 20, MY = 50;
const px = (x: number) => MX + x * (W - MX * 2);
const py = (y: number) => H - MY - y * (H - MY * 2);
/** Handles beyond the view stay on its edge, so they can always be grabbed. */
const hy = (y: number) => Math.min(H - 8, Math.max(8, py(y)));

export function EaseEditor() {
  const svg = useRef<SVGSVGElement>(null);
  const keys = liveKeys();
  const key = findKey(keys[keys.length - 1]);
  if (!key) return <p className="hint">Select a keyframe in the timeline to shape the motion that leaves it.</p>;
  const cubic = easeToCubic(key.ease);
  const drag = (i: 0 | 1) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const r = svg.current!.getBoundingClientRect();
    const history = `ease-${Date.now()}`;
    const c = [...(cubic ?? [0, 0, 1, 1])] as [number, number, number, number];
    const move = (ev: PointerEvent) => {
      const x = ((ev.clientX - r.left) * (W / r.width) - MX) / (W - MX * 2);
      const y = (H - MY - (ev.clientY - r.top) * (H / r.height)) / (H - MY * 2);
      c[i * 2] = Math.round(Math.min(1, Math.max(0, x)) * 100) / 100;
      c[i * 2 + 1] = Math.round(Math.min(3, Math.max(-2, y)) * 100) / 100;
      setEase({ cubic: [...c] }, history);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div className="ease">
      <select className="sel" aria-label="Easing" value={typeof key.ease === "string" ? key.ease : "custom"} onChange={(e) => setEase(e.target.value === "custom" ? { cubic: cubic ?? [0.42, 0, 0.58, 1] } : (e.target.value as Ease))}>
        {EASE_NAMES.map((n) => (
          <option key={n} value={n}>{easeLabel(n)}</option>
        ))}
        <option value="custom">Custom curve</option>
      </select>
      <svg className="curve" ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Easing curve: ${easeLabel(key.ease)}`}>
        <rect x={px(0)} y={py(1)} width={W - MX * 2} height={H - MY * 2} className="box" />
        {cubic ? (
          <>
            <path className="arm" d={`M${px(0)} ${py(0)}L${px(cubic[0])} ${py(cubic[1])}M${px(1)} ${py(1)}L${px(cubic[2])} ${py(cubic[3])}`} />
            <path className="line" d={`M${px(0)} ${py(0)}C${px(cubic[0])} ${py(cubic[1])} ${px(cubic[2])} ${py(cubic[3])} ${px(1)} ${py(1)}`} />
            <circle cx={px(cubic[0])} cy={hy(cubic[1])} r="6" onPointerDown={drag(0)} />
            <circle cx={px(cubic[2])} cy={hy(cubic[3])} r="6" onPointerDown={drag(1)} />
          </>
        ) : (
          <path className="line" d={`M${px(0)} ${py(0)}H${px(1)}V${py(1)}`} />
        )}
      </svg>
      <p className="hint mono">
        {cubic ? `cubic-bezier(${cubic.join(", ")})` : "Holds the value until the next keyframe"}
        {keys.length > 1 && `, ${keys.length} keys`}
      </p>
    </div>
  );
}

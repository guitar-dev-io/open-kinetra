import { useRef, useState } from "react";
import type { AnimaNode, GradientStop, Paint } from "@kinetra/core";
import { currentValue, editProp, getUi, run, trackInfo } from "../store";
import { ColorField, KeyButton } from "../ui/fields";
import { IconButton } from "../ui/controls";

const paintOf = (node: AnimaNode, which: "fill" | "stroke"): Paint => (which === "fill" ? node.fill : (node.stroke?.paint ?? { type: "none" }));

function setPaint(node: AnimaNode, which: "fill" | "stroke", p: Paint | string | null, key?: string) {
  run("node.update", { id: node.id, props: which === "fill" ? { fill: p } : { stroke: p === null ? null : { paint: p } } }, key);
}

export function PaintType({ node, which }: { node: AnimaNode; which: "fill" | "stroke" }) {
  const paint = paintOf(node, which);
  const setType = (t: string) => {
    const base = paint.type === "solid" ? paint.color : paint.type === "linear" || paint.type === "radial" ? paint.stops[0]!.color : "#8295ff";
    const size = node.type === "rect" || node.type === "ellipse" || node.type === "image" ? Math.max(node.width, node.height) / 2 : node.type === "polygon" || node.type === "star" ? node.radius : node.type === "text" ? node.fontSize * 2 : 100;
    const stops = paint.type === "linear" || paint.type === "radial" ? paint.stops : [{ offset: 0, color: base }, { offset: 1, color: "#171a21" }];
    if (t === "none") setPaint(node, which, which === "stroke" ? null : { type: "none" });
    else if (t === "solid") setPaint(node, which, base);
    else if (t === "linear") setPaint(node, which, { type: "linear", from: { x: -size, y: 0 }, to: { x: size, y: 0 }, stops });
    else setPaint(node, which, { type: "radial", center: { x: 0, y: 0 }, radius: size, stops });
  };
  return (
    <select className="sel mini" aria-label={`${which} type`} value={paint.type} onChange={(e) => setType(e.target.value)}>
      <option value="none">None</option>
      <option value="solid">Solid</option>
      <option value="linear">Linear</option>
      <option value="radial">Radial</option>
    </select>
  );
}

export function PaintEditor({ node, which }: { node: AnimaNode; which: "fill" | "stroke" }) {
  const paint = paintOf(node, which);
  const prop = which === "fill" ? "fill.color" : "stroke.paint.color";
  if (paint.type === "none") return null;
  if (paint.type === "solid") {
    const live = currentValue(node.id, prop);
    return (
      <div className="row">
        <ColorField value={typeof live === "string" ? live : paint.color} keyed={trackInfo(node.id, prop).hasTrack && getUi().mode === "animate"} onChange={(c, k) => editProp(node.id, prop, c, k && `${k}-${node.id}-${which}`)}>
          <KeyButton nodeId={node.id} prop={prop} />
        </ColorField>
      </div>
    );
  }
  return <GradientEditor key={node.id + which} paint={paint} onChange={(p, k) => setPaint(node, which, p, k)} />;
}

type Gradient = Extract<Paint, { type: "linear" | "radial" }>;

function GradientEditor({ paint, onChange }: { paint: Gradient; onChange: (p: Gradient, key?: string) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState(0);
  const i = Math.min(sel, paint.stops.length - 1);
  const stop = paint.stops[i]!;
  // Stops stay sorted because lottie and canvas exports expect ascending offsets.
  const setStops = (stops: GradientStop[], pick: GradientStop, key?: string) => {
    const sorted = [...stops].sort((a, b) => a.offset - b.offset);
    setSel(sorted.indexOf(pick));
    onChange({ ...paint, stops: sorted }, key);
  };
  const offsetAt = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (x - r.left) / r.width)) * 100) / 100;
  };
  const drag = (index: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setSel(index);
    const key = `stop-${Date.now()}`;
    const others = paint.stops.filter((_, j) => j !== index);
    const move = (ev: PointerEvent) => {
      const s = { ...paint.stops[index]!, offset: offsetAt(ev.clientX) };
      setStops([...others, s], s, key);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const angle = paint.type === "linear" ? Math.round((Math.atan2(paint.to.y - paint.from.y, paint.to.x - paint.from.x) * 180) / Math.PI) : 0;
  const rotate = (deg: number) => {
    if (paint.type !== "linear" || !Number.isFinite(deg)) return;
    const { from, to } = paint;
    const cx = (from.x + to.x) / 2, cy = (from.y + to.y) / 2, r = Math.hypot(to.x - from.x, to.y - from.y) / 2;
    const c = Math.cos((deg * Math.PI) / 180) * r, s = Math.sin((deg * Math.PI) / 180) * r;
    const n = (v: number) => Math.round(v * 100) / 100;
    onChange({ ...paint, from: { x: n(cx - c), y: n(cy - s) }, to: { x: n(cx + c), y: n(cy + s) } });
  };
  return (
    <>
      <div
        className="gradient"
        ref={bar}
        style={{ "--g": `linear-gradient(90deg, ${paint.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(", ")})` } as React.CSSProperties}
        title="Click to add a stop"
        onPointerDown={(e) => {
          const s = { offset: offsetAt(e.clientX), color: stop.color };
          setStops([...paint.stops, s], s);
        }}
      >
        {paint.stops.map((s, j) => (
          <button key={j} type="button" aria-label={`Stop at ${Math.round(s.offset * 100)}%`} className={j === i ? "on" : ""} style={{ left: `${s.offset * 100}%`, "--c": s.color } as React.CSSProperties} onPointerDown={drag(j)} onFocus={() => setSel(j)} />
        ))}
      </div>
      <div className="row">
        <ColorField
          value={stop.color}
          onChange={(c, k) => {
            const s = { ...stop, color: c };
            setStops(paint.stops.map((x, j) => (j === i ? s : x)), s, k && `${k}-stop-${i}`);
          }}
        />
        <IconButton icon="trash" size={13} className="small" label="Remove stop" disabled={paint.stops.length <= 2} onClick={() => setStops(paint.stops.filter((_, j) => j !== i), paint.stops[i ? 0 : 1]!)} />
      </div>
      {paint.type === "linear" && (
        <label className="row prop">
          <span>Angle</span>
          <input type="range" min={-180} max={180} value={angle} aria-label="Gradient angle" onKeyDown={(e) => e.stopPropagation()} onChange={(e) => rotate(Number(e.target.value))} />
          <output>{angle}°</output>
        </label>
      )}
    </>
  );
}

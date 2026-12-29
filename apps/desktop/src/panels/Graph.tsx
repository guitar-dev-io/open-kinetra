import { useRef, useState } from "react";
import { editor, run, setTime, setUi, type SelectedKey } from "../store";
import { curvePath, curvesOf, dragHandle, familyOf, handlesOf, legalValue, moveKeys, propName, valueRange, valueTicks, type Curve, type Row } from "../timeline";
import { Thumb } from "../ui/Thumb";
import { liveKeys } from "./EaseEditor";
import { pressKeys, RowKey, sameKey, track } from "./keys";

const COLORS = ["var(--accent)", "var(--ok)", "var(--warn)", "var(--accent-2)", "var(--danger)"];
const idOf = (c: { nodeId: string; prop: string }) => `${c.nodeId}/${c.prop}`;
const activeAnim = () => editor.doc.animations.find((a) => a.id === editor.doc.activeAnimation);
const rowOf = (c: Curve): Row => ({ key: idOf(c), nodeId: c.nodeId, label: propName(c.prop), props: [c.prop], times: c.keys.map((k) => k.time), child: false, expandable: false, open: false });

/** Value curves of the selected layers. Shares the ruler, zoom and playhead of the timeline around it. */
export function Graph({ height, laneW, tx, xt, snap, laneX, selected, onKeyMenu }: {
  height: number;
  laneW: number;
  tx: (t: number) => number;
  xt: (x: number) => number;
  snap: (t: number) => number;
  laneX: (clientX: number) => number;
  selected: SelectedKey[];
  onKeyMenu: (e: React.MouseEvent, row: Row, t: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [focus, setFocus] = useState<string[]>([]);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** The value axis stands still while a key or handle is dragged. */
  const [frozen, setFrozen] = useState<[number, number] | null>(null);
  const anim = activeAnim()!;
  // A group without keys of its own shows the curves inside it.
  const inside = (ids: string[]): string[] => ids.flatMap((id) => {
    const n = editor.doc.nodes[id];
    return n?.type === "group" ? [...n.children, ...inside(n.children)] : [];
  });
  const own = curvesOf(anim, editor.state.selection);
  const curves = own.length ? own : curvesOf(anim, inside(editor.state.selection));
  if (!curves.length)
    return <p className="hint pad">{editor.state.selection.length ? "The selected layer has no number keyframes to draw. Colors and paths stay in the track list." : "Select a layer with keyframes to see its curves."}</p>;

  // Curves share one value axis, so by default only one kind of value shows: Position, or Opacity, not both.
  const picked = curves.filter((c) => focus.includes(idOf(c)));
  const lastKey = [...selected].reverse().find((k) => curves.some((c) => idOf(c) === idOf(k)));
  const lead = familyOf((lastKey ?? curves[0]!).prop);
  const shown = picked.length ? picked : curves.filter((c) => familyOf(c.prop) === lead);
  const colorOf = (c: Curve) => COLORS[curves.findIndex((x) => idOf(x) === idOf(c)) % COLORS.length]!;

  const range = valueRange(shown);
  const [lo, hi] = frozen ?? range;
  const vy = (v: number) => 8 + ((hi - v) / (hi - lo)) * (height - 16);
  const yv = (y: number) => hi - ((y - 8) / (height - 16)) * (hi - lo);
  const perPixel = (hi - lo) / Math.max(1, height - 16);
  const top = () => svg.current!.getBoundingClientRect().top;
  const isOn = (k: SelectedKey) => selected.some((s) => sameKey(s, k));

  const toggle = (c: Curve, add: boolean) => {
    const id = idOf(c), now = shown.map(idOf);
    const next = add ? (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]) : now.length === 1 && now[0] === id ? [] : [id];
    setFocus(next);
  };

  const dragKey = (e: React.PointerEvent, c: Curve, i: number) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const key = c.keys[i]!;
    const keys = pressKeys([{ nodeId: c.nodeId, prop: c.prop, time: key.time }], e.shiftKey);
    if (!keys) return;
    setUi({ playing: false, selectedKeys: keys });
    setTime(key.time);
    setFrozen([lo, hi]);
    const x0 = e.clientX, y0 = e.clientY;
    const history = `graph-${Date.now()}`;
    // Only keys drawn here can change value; the others just follow in time.
    const start = keys.map((k) => shown.find((x) => idOf(x) === idOf(k))?.keys.find((q) => Math.abs(q.time - k.time) < 1e-6)?.value);
    let now = keys, at = key.time, moved = false;
    track(
      (ev) => {
        let dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        const target = dx ? snap(key.time + xt(dx) - xt(0)) : key.time;
        const a = activeAnim();
        const steps = a && Math.abs(target - at) > 1e-6 ? moveKeys(a, now, target - at) : null;
        if (steps) {
          for (const s of steps) run("keyframe.move", { nodeId: s.from.nodeId, prop: s.from.prop, time: s.from.time, to: s.to }, history);
          now = now.map((k) => ({ ...k, time: steps.find((s) => s.from === k)!.to }));
          at = target;
        }
        const tracks = activeAnim()!.tracks;
        now.forEach((k, j) => {
          if (start[j] === undefined) return;
          const q = tracks.find((t) => idOf(t) === idOf(k))?.keys.find((x) => Math.abs(x.time - k.time) < 1e-6);
          const value = dy ? legalValue(k.prop, start[j]! - dy * perPixel, perPixel) : start[j]!;
          if (q && q.value !== value) run("keyframe.set", { ...k, value, ease: q.ease }, history);
        });
        setUi({ selectedKeys: now });
        setTime(at);
      },
      () => setFrozen(null),
    );
  };

  const dragEase = (e: React.PointerEvent, c: Curve, i: number, side: "out" | "in") => {
    e.stopPropagation();
    if (e.button !== 0) return;
    setUi({ playing: false });
    setFrozen([lo, hi]);
    const history = `graph-${Date.now()}`;
    track(
      (ev) => {
        const ease = dragHandle(c.keys, i, side, xt(laneX(ev.clientX)), yv(ev.clientY - top()));
        if (ease) run("keyframe.setEase", { nodeId: c.nodeId, prop: c.prop, time: c.keys[i]!.time, ease }, history);
      },
      () => setFrozen(null),
    );
  };

  /** Drag over the empty area to select keys; a plain click clears the selection. */
  const marquee = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const x0 = laneX(e.clientX), y0 = e.clientY - top();
    const base = e.shiftKey ? liveKeys() : [];
    if (!e.shiftKey) setUi({ selectedKeys: [] });
    track(
      (ev) => {
        const x1 = laneX(ev.clientX), y1 = ev.clientY - top();
        const [l, r, t, b] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
        setBox({ x: l, y: t, w: r - l, h: b - t });
        const hit = shown.flatMap((c) => c.keys.filter((k) => tx(k.time) >= l && tx(k.time) <= r && vy(k.value) >= t && vy(k.value) <= b).map((k) => ({ nodeId: c.nodeId, prop: c.prop, time: k.time })));
        setUi({ selectedKeys: [...base, ...hit.filter((k) => !base.some((x) => sameKey(x, k)))] });
      },
      () => setBox(null),
    );
  };

  return (
    <div className="graph" style={{ height }}>
      <div className="tl-name">
        {curves.map((c, i) => {
          const on = shown.includes(c);
          const first = i === 0 || curves[i - 1]!.nodeId !== c.nodeId;
          return (
            <div key={idOf(c)} className={`gname ${on ? "on" : ""}`} style={{ "--k": colorOf(c) } as React.CSSProperties}>
              <button type="button" aria-pressed={on} title="Show only this curve. Shift+click adds or removes it." onClick={(e) => toggle(c, e.shiftKey)}>
                <span className="gthumb">{first && <Thumb id={c.nodeId} size={18} />}</span>
                <i className="swatch-line" />
                <span className="ellipsis">{propName(c.prop)}</span>
              </button>
              <RowKey row={rowOf(c)} />
            </div>
          );
        })}
      </div>
      <svg ref={svg} width={laneW} height={height} onPointerDown={marquee} role="group" aria-label="Value curves">
        {valueTicks(lo, hi, height / 36).map((v) => (
          <line key={v} className={`gline ${v === 0 ? "zero" : ""}`} x1={0} x2={laneW} y1={vy(v)} y2={vy(v)} />
        ))}
        {shown.map((c) => (
          <path key={idOf(c)} className="gcurve" style={{ stroke: colorOf(c) }} d={curvePath(c.keys, anim.duration, tx, vy)} />
        ))}
        {shown.map((c) =>
          c.keys.map((k, i) => {
            const h = handlesOf(c.keys, i);
            if (!h) return null;
            const a = isOn({ ...c, time: k.time }), b = isOn({ ...c, time: c.keys[i + 1]!.time });
            const arm = (side: "out" | "in", from: { time: number; value: number }) => {
              const [t, v] = h[side];
              // Handles beyond the view stay on its edge, so they can always be grabbed.
              const y = Math.min(height - 6, Math.max(6, vy(v)));
              return (
                <g key={side} className="garm" onPointerDown={(e) => dragEase(e, c, i, side)}>
                  <line x1={tx(from.time)} y1={vy(from.value)} x2={tx(t)} y2={y} />
                  <circle className="hit" cx={tx(t)} cy={y} r={9} />
                  <circle cx={tx(t)} cy={y} r={4} />
                </g>
              );
            };
            return (
              <g key={`${idOf(c)}${k.time}h`}>
                {a && arm("out", k)}
                {b && arm("in", c.keys[i + 1]!)}
              </g>
            );
          }),
        )}
        {shown.map((c) =>
          c.keys.map((k, i) => (
            <g key={`${idOf(c)}${k.time}`} className={`gkey ${isOn({ ...c, time: k.time }) ? "on" : ""}`} style={{ "--k": colorOf(c) } as React.CSSProperties} transform={`translate(${tx(k.time)} ${vy(k.value)})`} onPointerDown={(e) => dragKey(e, c, i)} onContextMenu={(e) => onKeyMenu(e, rowOf(c), k.time)}>
              <title>{`${propName(c.prop)} ${+k.value.toFixed(3)} at ${k.time.toFixed(2)}s`}</title>
              <circle className="hit" r={10} />
              <rect x={-4.5} y={-4.5} width={9} height={9} rx={1.5} transform="rotate(45)" />
            </g>
          )),
        )}
        {box && <rect className="gbox" x={box.x} y={box.y} width={box.w} height={box.h} />}
      </svg>
      <div className="gaxis" aria-hidden>
        {valueTicks(lo, hi, height / 36).map((v) => (
          <span key={v} style={{ top: vy(v) }}>{v}</span>
        ))}
      </div>
    </div>
  );
}

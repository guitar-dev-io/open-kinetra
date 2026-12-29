import { applyEase, easeToCubic, type AnimaDocument, type Animation, type Ease, type Keyframe, type Track } from "@kinetra/core";

// Pure timeline logic (rows, ruler, timecode, key dragging), kept out of the component so it can be tested.

export const PROP_LABEL: Record<string, string> = {
  "transform.x": "X", "transform.y": "Y", "transform.rotation": "Rotation", "transform.scaleX": "X", "transform.scaleY": "Y", "transform.originX": "X", "transform.originY": "Y",
  opacity: "Opacity", visible: "Visible", width: "Width", height: "Height", cornerRadius: "Corner radius", radius: "Radius", innerRadius: "Inner radius", points: "Path",
  "fill.color": "Fill", "stroke.width": "Stroke width", "stroke.paint.color": "Stroke", "stroke.dashOffset": "Dash offset", blur: "Blur", "shadow.x": "X", "shadow.y": "Y", "shadow.blur": "Softness", "shadow.color": "Color",
  trimStart: "Start", trimEnd: "End", trimOffset: "Offset", fontSize: "Font size", letterSpacing: "Letter spacing",
};
const FAMILIES: [string, string[]][] = [
  ["Position", ["transform.x", "transform.y"]],
  ["Scale", ["transform.scaleX", "transform.scaleY"]],
  ["Origin", ["transform.originX", "transform.originY"]],
  ["Size", ["width", "height"]],
  ["Shadow", ["shadow.x", "shadow.y", "shadow.blur", "shadow.color"]],
  ["Trim", ["trimStart", "trimEnd", "trimOffset"]],
];
/** "paints.1.dashOffset" -> "Paint 2 dash offset". */
const paintLabel = (prop: string) => {
  const m = /^paints\.(\d+)\.(.+)$/.exec(prop);
  if (!m) return null;
  const what: Record<string, string> = { "paint.color": "color", width: "width", dashOffset: "dash offset" };
  return `Paint ${Number(m[1]) + 1} ${what[m[2]!] ?? m[2]}`;
};
export const familyOf = (prop: string) => FAMILIES.find(([, props]) => props.includes(prop))?.[0] ?? PROP_LABEL[prop] ?? paintLabel(prop) ?? prop;
/** Full name of one property: "Position X", "Opacity". */
export const propName = (prop: string) => {
  const f = familyOf(prop), l = PROP_LABEL[prop] ?? paintLabel(prop) ?? prop;
  return f === l ? l : `${f} ${l}`;
};

export interface Row {
  key: string;
  nodeId: string;
  label: string;
  /** Tracks this row stands for; dragging a key moves it in all of them. */
  props: string[];
  times: number[];
  child: boolean;
  expandable: boolean;
  open: boolean;
}

export function buildRows(doc: AnimaDocument, anim: Animation | undefined, selection: string[], expanded: Record<string, boolean>): Row[] {
  if (!anim) return [];
  const byNode = new Map<string, Track[]>();
  for (const t of anim.tracks) byNode.set(t.nodeId, [...(byNode.get(t.nodeId) ?? []), t]);
  const rows: Row[] = [];
  const times = (tracks: Track[]) => [...new Set(tracks.flatMap((t) => t.keys.map((k) => k.time)))].sort((a, b) => a - b);
  const visit = (ids: string[]) => {
    for (const id of [...ids].reverse()) {
      const n = doc.nodes[id];
      if (!n) continue;
      const tracks = byNode.get(id) ?? [];
      if (!tracks.length && selection.includes(id)) rows.push({ key: id, nodeId: id, label: "", props: [], times: [], child: false, expandable: false, open: false });
      const fams = new Map<string, Track[]>();
      for (const t of tracks) fams.set(familyOf(t.prop), [...(fams.get(familyOf(t.prop)) ?? []), t]);
      for (const [name, ts] of fams) {
        const key = `${id}/${name}`;
        const many = ts.length > 1;
        const open = many && !!expanded[key];
        rows.push({ key, nodeId: id, label: many ? name : propName(ts[0]!.prop), props: ts.map((t) => t.prop), times: times(ts), child: false, expandable: many, open });
        if (open) for (const t of ts) rows.push({ key: `${key}/${t.prop}`, nodeId: id, label: propName(t.prop), props: [t.prop], times: times([t]), child: true, expandable: false, open: false });
      }
      if (n.type === "group") visit(n.children);
    }
  };
  visit(doc.root);
  return rows;
}

/** Ruler spacing that leaves labels at least `minPx` apart: [major, minor] seconds. */
export function rulerSteps(pxPerSecond: number, fps: number, minPx = 64): [number, number] {
  for (const s of [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]) {
    if (s * pxPerSecond < minPx) continue;
    const minor = s / (s === 0.2 || s === 2 ? 4 : s === 15 || s === 30 ? 3 : 5);
    // Zoomed in far enough, the small ticks are real frames.
    return [s, (1 / fps) * pxPerSecond >= 7 ? 1 / fps : minor];
  }
  return [600, 60];
}

/** 72.5 -> "01:12.50" */
export function timecode(t: number): string {
  const cs = Math.round(t * 100);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(cs / 6000))}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`;
}

/** "1:02.5", "2.5", "2.5s" or "36f" (frames) to seconds; null when it is none of these. */
export function parseTimecode(raw: string, fps: number): number | null {
  const s = raw.trim().toLowerCase();
  const f = /^(\d+)\s*f$/.exec(s);
  if (f) return Number(f[1]) / fps;
  const m = /^(?:(\d+):)?(\d*\.?\d+)\s*s?$/.exec(s);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
}

export interface KeyRef {
  nodeId: string;
  prop: string;
  time: number;
}
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * Steps that shift keys by `delta`, ordered so no key lands on one that has not moved yet.
 * Null when it would leave [0, duration] or overwrite a key that is not part of the selection.
 */
export function moveKeys(anim: Animation, keys: KeyRef[], delta: number): { from: KeyRef; to: number }[] | null {
  const steps = keys.map((from) => ({ from, to: from.time + delta }));
  for (const { from, to } of steps) {
    if (to < -1e-6 || to > anim.duration + 1e-6) return null;
    const track = anim.tracks.find((t) => t.nodeId === from.nodeId && t.prop === from.prop);
    if (!track) return null;
    if (track.keys.some((k) => same(k.time, to) && !keys.some((s) => s.nodeId === from.nodeId && s.prop === from.prop && same(s.time, k.time)))) return null;
  }
  return steps.map((s) => ({ ...s, to: Math.max(0, s.to) })).sort((a, b) => (delta > 0 ? b.from.time - a.from.time : a.from.time - b.from.time));
}

// ---------- graph editor ----------

export type NumKey = Omit<Keyframe, "value"> & { value: number };

export interface Curve {
  nodeId: string;
  prop: string;
  keys: NumKey[];
}

/** Tracks that can be drawn as a value over time. */
export function curvesOf(anim: Animation | undefined, nodeIds: string[]): Curve[] {
  const list = (anim?.tracks ?? []).filter((t) => nodeIds.includes(t.nodeId) && t.keys.length > 0 && t.keys.every((k) => typeof k.value === "number"));
  return list.sort((a, b) => nodeIds.indexOf(a.nodeId) - nodeIds.indexOf(b.nodeId)).map((t) => ({ nodeId: t.nodeId, prop: t.prop, keys: t.keys as NumKey[] }));
}

/** Bezier handles of the segment that leaves keys[i], in seconds and value units. Null for a hold, a flat segment or the last key. */
export function handlesOf(keys: NumKey[], i: number): { out: [number, number]; in: [number, number] } | null {
  const a = keys[i], b = keys[i + 1];
  const c = a && b && a.value !== b.value ? easeToCubic(a.ease) : null;
  if (!a || !b || !c) return null;
  const dt = b.time - a.time, dv = b.value - a.value;
  return { out: [a.time + c[0] * dt, a.value + c[1] * dv], in: [a.time + c[2] * dt, a.value + c[3] * dv] };
}

/** The easing after dragging one handle of the segment that leaves keys[i] to (time, value). */
export function dragHandle(keys: NumKey[], i: number, side: "out" | "in", time: number, value: number): Ease | null {
  const a = keys[i], b = keys[i + 1];
  const c = a && b ? easeToCubic(a.ease) : null;
  if (!a || !b || !c || a.value === b.value) return null;
  const round = (v: number) => Math.round(v * 100) / 100;
  const next = [...c] as [number, number, number, number];
  const o = side === "out" ? 0 : 2;
  next[o] = round(Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time))));
  next[o + 1] = round(Math.min(3, Math.max(-2, (value - a.value) / (b.value - a.value))));
  return { cubic: next };
}

/** SVG path of a curve from 0 to the end of the clip. Eases are cubic in time and value, so segments are exact. */
export function curvePath(keys: NumKey[], duration: number, tx: (t: number) => number, vy: (v: number) => number): string {
  const p = (t: number, v: number) => `${+tx(t).toFixed(2)} ${+vy(v).toFixed(2)}`;
  const first = keys[0]!, last = keys[keys.length - 1]!;
  let d = `M${p(0, first.value)}L${p(first.time, first.value)}`;
  for (let i = 0; i + 1 < keys.length; i++) {
    const a = keys[i]!, b = keys[i + 1]!;
    const h = handlesOf(keys, i);
    if (h) d += `C${p(...h.out)} ${p(...h.in)} ${p(b.time, b.value)}`;
    else d += `L${p(b.time, a.value)}L${p(b.time, b.value)}`;
  }
  return `${d}L${p(Math.max(duration, last.time), last.value)}`;
}

/** Lowest and highest value drawn, overshoot included, with a little air. */
export function valueRange(curves: Curve[]): [number, number] {
  const vs = curves.flatMap((c) => c.keys.flatMap((k, i) => {
    if (!handlesOf(c.keys, i)) return [k.value];
    const next = c.keys[i + 1]!.value;
    return Array.from({ length: 13 }, (_, s) => k.value + (next - k.value) * applyEase(k.ease, s / 12));
  }));
  if (!vs.length) return [0, 1];
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const pad = hi - lo > 1e-9 ? (hi - lo) * 0.12 : Math.max(Math.abs(hi) * 0.1, 0.5);
  return [lo - pad, hi + pad];
}

/** Round gridline values between lo and hi, about `count` of them. */
export function valueTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let i = Math.ceil(lo / step); i * step <= hi; i++) out.push(+(i * step).toPrecision(10));
  return out;
}

const UNIT = new Set(["opacity", "trimStart", "trimEnd"]);
const POSITIVE = new Set(["width", "height", "radius", "innerRadius", "cornerRadius", "stroke.width", "blur", "shadow.blur", "fontSize"]);
/** Keep a dragged value legal for its property, rounded to what one pixel can show. */
export function legalValue(prop: string, v: number, perPixel: number): number {
  const step = 10 ** Math.floor(Math.log10(Math.max(1e-6, perPixel)));
  const r = +(Math.round(v / step) * step).toFixed(6);
  return UNIT.has(prop) ? Math.min(1, Math.max(0, r)) : POSITIVE.has(prop) || /^paints\.\d+\.(width|dash\.\d+)$|^stroke\.dash\.\d+$/.test(prop) ? Math.max(0, r) : r;
}

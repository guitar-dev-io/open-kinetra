import { applyEase, EASE_PRESETS } from "./easing.js";
import { evaluate, sampleTrack } from "./animation.js";
import { formatColor } from "./color.js";
import { insertNode, makeNode, nextId, walkNodes } from "./doc.js";
import { apply, nodeBounds, nodeContours, textLayout, worldMatrix } from "./geometry.js";
import { bakeKeys } from "./instances.js";
import type { AnimaDocument, Animation, Contour, Ease, Keyframe, NodeType, Paint, PathPoint, Stroke, TextNode, Track, Transform } from "./types.js";

/*
 * Lottie (Bodymovin 5.x) -> Kinetra. Layers become groups, shapes become editable layers, keyframes keep their bezier
 * easing where both formats agree and are baked per frame where they do not (motion paths, time cut by the
 * composition). Everything that cannot be kept is reported in `warnings`, never dropped silently.
 */

type Json = Record<string, any>;

const MAX_NODES = 20000;

export function isLottie(v: unknown): v is Json {
  const o = v as Json | null;
  return !!o && typeof o === "object" && Array.isArray(o.layers) && typeof o.fr === "number" && typeof o.op === "number" && typeof o.w === "number" && typeof o.h === "number";
}

/** Track values by property path, e.g. "transform.x". */
type Tracks = Map<string, Keyframe[]>;

/** A layer being built, before it gets an id. */
interface Draft {
  type: NodeType;
  name: string;
  props: Json & { transform: Partial<Transform> };
  tracks: Tracks;
  children: Draft[]; // bottom -> top
  clip: boolean;
}

interface Comp {
  /** Frame of this composition -> seconds on the final timeline. */
  time(frame: number): number;
  w: number;
  h: number;
  /** Refs of the precomps we are inside of. */
  stack: string[];
}

export interface LottieImport {
  width: number;
  height: number;
  fps: number;
  duration: number;
  name: string;
  background: string | null;
  layers: Draft[];
  warnings: string[];
}

const DEG = Math.PI / 180;
const num = (v: unknown, or = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : or);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export function parseLottie(input: Json): LottieImport {
  if (!isLottie(input)) throw new Error("lottie: expected Lottie JSON with layers, w, h, fr, ip and op. A .lottie archive is opened as a file, or read with readDotLottie first");
  const fps = num(input.fr, 60) || 60;
  const ip = num(input.ip);
  const duration = Math.max(1 / fps, (num(input.op) - ip) / fps);
  const p = new Parser(input, fps, duration);
  const root: Comp = { time: (f) => (f - ip) / fps, w: num(input.w, 512), h: num(input.h, 512), stack: [] };
  const list = arr(input.layers);
  const background = p.background(list[list.length - 1], root);
  const layers = p.layers(background ? list.slice(0, -1) : list, root);
  return { width: root.w, height: root.h, fps, duration, name: typeof input.nm === "string" && input.nm ? input.nm : "Lottie", background, layers, warnings: [...p.warnings] };
}

class Parser {
  warnings = new Set<string>();
  private assets: Map<string, Json>;
  private fonts: Map<string, Json>;
  private count = 0;

  constructor(
    src: Json,
    private fps: number,
    private duration: number,
  ) {
    this.assets = new Map(arr(src.assets).map((a) => [String(a?.id), a]));
    this.fonts = new Map(arr(src.fonts?.list).map((f) => [String(f?.fName), f]));
  }

  private warn(name: string, text: string) {
    this.warnings.add(`"${name}": ${text}`);
  }

  private draft(type: NodeType, name: string, props: Json = {}, children: Draft[] = []): Draft {
    if (++this.count > MAX_NODES) throw new Error(`lottie: more than ${MAX_NODES} layers after expanding precomps`);
    return { type, name, props: { ...props, transform: props.transform ?? {} }, tracks: new Map(), children, clip: false };
  }

  // ---------- animated values ----------

  /** Keyframes of a Lottie property, one entry per output value, in seconds. Static properties give no keys. */
  private read(prop: any, c: Comp, name: string): { value: any; keys: { time: number; s: any; ease: (d: number) => Ease; to?: number[]; ti?: number[] }[] } {
    if (prop === undefined || prop === null) return { value: undefined, keys: [] };
    if (typeof prop !== "object" || Array.isArray(prop)) return { value: prop, keys: [] };
    if (typeof prop.x === "string") this.warn(name, "expressions are not run, the keyframes below them are used");
    const k = prop.k;
    if (!Array.isArray(k) || typeof k[0] !== "object" || k[0] === null || !("t" in k[0])) return { value: k, keys: [] };
    const keys: { time: number; s: any; ease: (d: number) => Ease; to?: number[]; ti?: number[] }[] = [];
    k.forEach((key: Json, i: number) => {
      // Old exports keep the end value of a segment in "e" and give the last key no value of its own.
      const s = key.s ?? k[i - 1]?.e ?? k[i - 1]?.s;
      if (s === undefined) return;
      const pick = (h: any, axis: "x" | "y", d: number, or: number) => {
        const v = arr(h?.[axis]);
        return num(v[Math.min(d, v.length - 1)], or);
      };
      keys.push({
        time: c.time(num(key.t)),
        s,
        to: key.to,
        ti: key.ti,
        ease: (d) => {
          if (key.h === 1) return "hold";
          if (!key.o || !key.i) return "linear";
          return namedEase([clamp01(pick(key.o, "x", d, 0)), pick(key.o, "y", d, 0), clamp01(pick(key.i, "x", d, 1)), pick(key.i, "y", d, 1)]);
        },
      });
    });
    if (!keys.length) return { value: undefined, keys };
    // Two keys at one time are a jump: the later one wins.
    const clean = keys.filter((key, i) => i === keys.length - 1 || keys[i + 1]!.time - key.time > 1e-6);
    if (clean.length === 1) return { value: clean[0]!.s, keys: [] };
    return { value: clean[0]!.s, keys: clean };
  }

  /** Put one number of a property on a draft: the rest value and its track. */
  private bind(d: Draft, path: string, prop: any, c: Comp, name: string, dim = 0, map: (v: number) => number = (v) => v, or = 0) {
    const r = this.read(prop, c, name);
    const at = (v: any) => r4(map(num(Array.isArray(v) ? v[dim] : dim === 0 || typeof v === "number" ? v : undefined, or)));
    const value = r.value === undefined ? r4(map(or)) : at(r.value);
    set(d.props, path, value);
    if (r.keys.length) this.track(d, path, r.keys.map((k) => ({ time: k.time, value: at(k.s), ease: k.ease(dim) })));
  }

  private track(d: Draft, path: string, keys: Keyframe[]) {
    const cut = this.cut(keys);
    if (cut.every((k) => JSON.stringify(k.value) === JSON.stringify(cut[0]!.value))) return void set(d.props, path, cut[0]!.value);
    d.tracks.set(path, cut);
    set(d.props, path, cut[0]!.value);
  }

  /** Keep keys inside [0, duration]; a segment that crosses an end is baked so its shape survives. */
  private cut(keys: Keyframe[]): Keyframe[] {
    const D = this.duration;
    const round = (k: Keyframe): Keyframe => ({ ...k, time: +Math.max(0, k.time).toFixed(4) });
    if (keys[0]!.time >= -1e-6 && keys[keys.length - 1]!.time <= D + 1e-6) return keys.map(round);
    const out: Keyframe[] = [];
    const bake = (a: number, b: number) => {
      const n = Math.max(1, Math.round((b - a) * this.fps));
      const vals = Array.from({ length: n + 1 }, (_, i) => sampleTrack(keys, a + ((b - a) * i) / n));
      return bakeKeys(vals, n / (b - a || 1)).map((k) => ({ ...k, time: k.time + a }));
    };
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!, next = keys[i + 1];
      const inside = k.time >= -1e-6 && k.time <= D + 1e-6;
      if (next && next.time > 1e-6 && k.time < D - 1e-6 && (k.time < -1e-6 || next.time > D + 1e-6)) {
        const a = Math.max(0, k.time), b = Math.min(D, next.time);
        if (k.ease === "hold" || JSON.stringify(k.value) === JSON.stringify(next.value)) out.push({ ...k, time: a });
        else out.push(...bake(a, b).filter((x) => next.time > D + 1e-6 || x.time < b - 1e-6));
      } else if (inside) out.push(k);
    }
    if (!out.length) out.push({ time: 0, value: sampleTrack(keys, 0), ease: "linear" });
    return out.map(round);
  }

  /** ks / tr -> transform and opacity. */
  private transform(d: Draft, ks: Json | undefined, c: Comp, name: string, opacity = true) {
    if (!ks) return;
    if (ks.p?.s === true || ks.p?.s === 1) {
      this.bind(d, "transform.x", ks.p.x, c, name);
      this.bind(d, "transform.y", ks.p.y, c, name);
    } else this.position(d, ks.p, c, name);
    this.bind(d, "transform.originX", ks.a, c, name, 0);
    this.bind(d, "transform.originY", ks.a, c, name, 1);
    this.bind(d, "transform.scaleX", ks.s, c, name, 0, (v) => v / 100, 100);
    this.bind(d, "transform.scaleY", ks.s, c, name, 1, (v) => v / 100, 100);
    this.bind(d, "transform.rotation", ks.r ?? ks.rz, c, name);
    if (opacity) this.bind(d, "opacity", ks.o, c, name, 0, (v) => clamp01(v / 100), 100);
    if (moves(ks.rx) || moves(ks.ry) || arr(ks.or?.k).some((v: unknown) => typeof v === "number" && v !== 0)) this.warn(name, "3D rotation is flattened");
    if (moves(ks.sk)) this.warn(name, "skew is not supported");
  }

  /** Position, following curved motion paths (to/ti) at constant arc-length speed like Lottie players. */
  private position(d: Draft, p: any, c: Comp, name: string) {
    const r = this.read(p, c, name);
    const curved = r.keys.some((k, i) => i < r.keys.length - 1 && [...arr(k.to), ...arr(k.ti)].some((v) => Math.abs(num(v)) > 1e-4));
    if (!curved) {
      this.bind(d, "transform.x", p, c, name, 0);
      this.bind(d, "transform.y", p, c, name, 1);
      return;
    }
    const segs = r.keys.slice(0, -1).map((k, i) => {
      const n = r.keys[i + 1]!;
      const a = k.s, b = n.s, to = arr(k.to), ti = arr(k.ti);
      const P = (axis: number, t: number) => {
        const u = 1 - t, p0 = num(a[axis]), p3 = num(b[axis]);
        return u * u * u * p0 + 3 * u * u * t * (p0 + num(to[axis])) + 3 * u * t * t * (p3 + num(ti[axis])) + t * t * t * p3;
      };
      const N = 100, len = [0];
      for (let j = 1; j <= N; j++) len.push(len[j - 1]! + Math.hypot(P(0, j / N) - P(0, (j - 1) / N), P(1, j / N) - P(1, (j - 1) / N)));
      const ease = k.ease(0);
      return (time: number): [number, number] => {
        const e = applyEase(ease, Math.min(1, Math.max(0, (time - k.time) / (n.time - k.time))));
        const want = Math.min(1, Math.max(0, e)) * len[N]!;
        let j = 1;
        while (j < N && len[j]! < want) j++;
        const t = (j - 1 + (want - len[j - 1]!) / (len[j]! - len[j - 1]! || 1)) / N;
        // Overshooting eases leave the path along its end tangents.
        return e < 0 || e > 1 ? [num(a[0]) + (num(b[0]) - num(a[0])) * e, num(a[1]) + (num(b[1]) - num(a[1])) * e] : [P(0, t), P(1, t)];
      };
    });
    const frames = Math.max(1, Math.round(this.duration * this.fps));
    const pts = Array.from({ length: frames + 1 }, (_, f) => {
      const t = Math.min(this.duration, f / this.fps);
      const i = r.keys.findIndex((k, j) => t >= k.time && (j === r.keys.length - 1 || t < r.keys[j + 1]!.time));
      const s = i < 0 ? r.keys[0]!.s : i >= segs.length ? r.keys[r.keys.length - 1]!.s : segs[i]!(t);
      return [r4(num(s[0])), r4(num(s[1]))] as const;
    });
    this.track(d, "transform.x", bakeKeys(pts.map((q) => q[0]), this.fps));
    this.track(d, "transform.y", bakeKeys(pts.map((q) => q[1]), this.fps));
  }

  // ---------- layers ----------

  /** The full-size solid our own exporter (and many others) put at the bottom. */
  background(l: Json | undefined, c: Comp): string | null {
    if (!l || l.parent !== undefined || l.hasMask || num(l.ip) > 0 || !/^background$/i.test(String(l.nm ?? ""))) return null;
    if (l.ty === 1 && num(l.sw) >= c.w && num(l.sh) >= c.h && !JSON.stringify(l.ks ?? {}).includes('"a":1')) return typeof l.sc === "string" ? l.sc : null;
    const it = arr(l.shapes)[0]?.it;
    const rect = arr(it).find((x) => x?.ty === "rc"), fill = arr(it).find((x) => x?.ty === "fl");
    if (l.ty !== 4 || arr(l.shapes).length !== 1 || arr(it).length !== 3 || !rect || !fill || rect.s?.a || fill.c?.a || fill.o?.a) return null;
    if (num(rect.s?.k?.[0]) < c.w || num(rect.s?.k?.[1]) < c.h) return null;
    return lottieColor(fill.c?.k, num(fill.o?.k, 100) / 100);
  }

  layers(list: Json[], c: Comp): Draft[] {
    const byInd = new Map(list.filter((l) => l?.ind !== undefined).map((l) => [l.ind, l]));
    const out: Draft[] = [];
    list.forEach((l, i) => {
      if (!l || l.hd === true || l.td === 1) return;
      let d = this.layer(l, c);
      if (!d) return;
      d = this.parents(d, l, c, byInd);
      if (l.tt) d = this.matte(d, l, (l.tp !== undefined ? byInd.get(l.tp) : list[i - 1]) as Json | undefined, c, byInd);
      out.unshift(d);
    });
    return out;
  }

  /** Lottie parents pass on their transform (not their opacity) without being the drawing parent. */
  private parents(d: Draft, l: Json, c: Comp, byInd: Map<unknown, Json>): Draft {
    const seen = new Set<unknown>([l.ind]);
    for (let p = l.parent; p !== undefined && p !== null && !seen.has(p); ) {
      seen.add(p);
      const pl = byInd.get(p);
      if (!pl) break;
      const g = this.draft("group", d.name, {}, [d]);
      this.transform(g, pl.ks, c, String(pl.nm ?? "Parent"), false);
      d = simplify(g);
      p = pl.parent;
    }
    return d;
  }

  private layer(l: Json, c: Comp): Draft | null {
    const name = String(l.nm || LAYER_NAMES[num(l.ty)] || "Layer");
    let kids: Draft[] = [];
    switch (l.ty) {
      case 0: {
        const comp = this.assets.get(String(l.refId));
        if (!comp?.layers) return this.warn(name, `precomp "${l.refId}" is missing`), null;
        if (c.stack.includes(String(l.refId))) return this.warn(name, "precomp contains itself, skipped"), null;
        const st = num(l.st), sr = num(l.sr, 1) || 1;
        const inner: Comp = { time: (f) => c.time(st + f * sr), w: num(l.w, c.w), h: num(l.h, c.h), stack: [...c.stack, String(l.refId)] };
        kids = l.tm ? this.remapped(arr(comp.layers), l, inner, c, name) : this.layers(arr(comp.layers), inner);
        break;
      }
      case 1:
        kids = [this.draft("rect", name, { width: num(l.sw, c.w), height: num(l.sh, c.h), fill: solidPaint(String(l.sc ?? "#000000")), stroke: null, transform: { x: num(l.sw, c.w) / 2, y: num(l.sh, c.h) / 2 } })];
        break;
      case 2: {
        const a = this.assets.get(String(l.refId));
        const src = String(a?.p ?? "");
        if (!a || !src) return this.warn(name, "image is missing"), null;
        const embedded = src.startsWith("data:");
        if (!embedded && !/^https?:/.test(src)) this.warn(name, `image "${src}" is not embedded in the file, replace it by hand`);
        kids = [this.draft("image", name, { src: embedded || /^https?:/.test(src) ? src : `${a.u ?? ""}${src}`, width: num(a.w, 100), height: num(a.h, 100), transform: { x: num(a.w, 100) / 2, y: num(a.h, 100) / 2 } })];
        break;
      }
      case 3:
        return null;
      case 4:
        kids = this.shapes(arr(l.shapes), c, name, []);
        break;
      case 5:
        kids = [this.text(l, c, name)].filter((t): t is Draft => !!t);
        break;
      default:
        this.warn(name, `${LAYER_NAMES[num(l.ty)] ?? `layer type ${l.ty}`} layers are not supported`);
        return null;
    }
    if (!kids.length) return null;
    kids = this.masks(kids, l, c, name);
    let clip = false;
    if (l.ty === 0 && !arr(l.masksProperties).length && this.overflows(kids, num(l.w, c.w), num(l.h, c.h))) {
      const w = num(l.w, c.w), h = num(l.h, c.h);
      kids = [this.draft("rect", "Clip", { width: w, height: h, transform: { x: w / 2, y: h / 2 } }), ...kids];
      clip = true;
    }
    const g = this.draft("group", name, {}, kids);
    g.clip = clip;
    this.transform(g, l.ks, c, name);
    this.window(g, l, c);
    this.effects(g, l, name);
    if (num(l.bm) !== 0) this.warn(name, "blend modes are not supported");
    if (l.ao === 1) this.warn(name, "auto-orient along the path is not supported");
    return simplify(g);
  }

  /** A precomp whose time is keyed: read it on its own clock, then sample it at the time each output frame shows. */
  private remapped(list: Json[], l: Json, inner: Comp, c: Comp, name: string): Draft[] {
    const D = this.duration;
    const r = this.read(l.tm, c, name);
    const keys = r.keys.map((k) => ({ time: k.time, value: num(first(k.s)), ease: k.ease(0) }));
    // Players show the last frame, not the empty one after it, when the time reaches the end of the layer.
    const end = num(l.op, Infinity) / this.fps, last = end - 1 / this.fps;
    const at = (t: number) => {
      const v = keys.length ? (sampleTrack(keys, t) as number) : num(first(r.value));
      return Math.max(0, Math.abs(v - end) < 1e-6 ? last : v);
    };
    const n = Math.max(1, Math.round(D * this.fps));
    const times = Array.from({ length: n + 1 }, (_, f) => at(Math.min(D, f / this.fps)));
    const speed = (times[n]! - times[0]!) / D;
    // Only shifted or stretched: the keyframes can stay as they are.
    if (speed > 1e-6 && times.every((t, f) => Math.abs(t - times[0]! - Math.min(D, f / this.fps) * speed) < 1e-4)) return this.layers(list, { ...inner, time: (f) => (f / this.fps - times[0]!) / speed });
    this.duration = Math.max(...times) + 1 / this.fps;
    const kids = this.layers(list, { ...inner, time: (f) => f / this.fps });
    this.duration = D;
    const visit = (d: Draft) => {
      for (const [path, track] of [...d.tracks]) {
        d.tracks.delete(path);
        this.track(d, path, this.baked(times.map((t) => sampleTrack(track, t))));
      }
      d.children.forEach(visit);
    };
    kids.forEach(visit);
    return kids;
  }

  /** One value per output frame as keyframes, without the frames a straight line already gives. */
  private baked(values: unknown[]): Keyframe[] {
    if (!Array.isArray(values[0])) return bakeKeys(values, this.fps);
    const flat = values.map(numbers);
    const keep = [0];
    for (let a = 0; a < values.length - 1; ) {
      let b = a + 1;
      // Lookahead is capped so long clips stay quick to import.
      while (b + 1 < values.length && b - a < 60 && between(flat, a, b + 1)) b++;
      keep.push(b);
      a = b;
    }
    return keep.map((f) => ({ time: r4(f / this.fps), value: values[f], ease: "linear" as const }));
  }

  /** Several layers as the contours of one path, following their motion. */
  private compound(parts: Draft[], name: string): Draft | null {
    const doc = emptyDoc();
    const anim: Animation = { id: "a", name: "", duration: this.duration, loop: "none", tracks: [] };
    doc.animations.push(anim);
    for (const p of parts) commit(doc, anim, p, null);
    const rest = contoursOf(doc);
    if (!rest.length) return null;
    const d = this.draft("path", name, { points: rest[0]!.points, closed: rest[0]!.closed, subpaths: rest.slice(1), fillRule: "nonzero" });
    if (!anim.tracks.length) return d;
    const n = Math.max(1, Math.round(this.duration * this.fps));
    const frames = Array.from({ length: n + 1 }, (_, f) => contoursOf(evaluate(doc, Math.min(this.duration, f / this.fps), "a")));
    this.track(d, "points", this.baked(frames.map((f) => f[0]!.points)));
    if (rest.length > 1) this.track(d, "subpaths", this.baked(frames.map((f) => f.slice(1))));
    return d;
  }

  /** Precomps clip to their size; only add a mask when something reaches outside at rest or moves. */
  private overflows(kids: Draft[], w: number, h: number): boolean {
    const doc = emptyDoc();
    for (const k of kids) commit(doc, null, k, null);
    return doc.root.some((id) => {
      const b = nodeBounds(doc, id);
      return !!b && (b.x < -0.5 || b.y < -0.5 || b.x + b.width > w + 0.5 || b.y + b.height > h + 0.5);
    });
  }

  /** In and out points become hold keys on `visible`. */
  private window(d: Draft, l: Json, c: Comp) {
    const a = c.time(num(l.ip)), b = c.time(num(l.op, Infinity));
    const D = this.duration;
    if (a <= 1e-6 && b >= D - 1e-6) return;
    const keys: Keyframe[] = [];
    if (a > 1e-6) keys.push({ time: 0, value: false, ease: "hold" });
    if (a < D) keys.push({ time: Math.max(0, r4(a)), value: true, ease: "hold" });
    if (b < D - 1e-6) keys.push({ time: Math.max(0, r4(b)), value: false, ease: "hold" });
    const uniq = keys.filter((k, i) => !(keys[i + 1] && keys[i + 1]!.time <= k.time));
    d.tracks.set("visible", uniq);
  }

  private effects(d: Draft, l: Json, name: string) {
    for (const e of arr(l.ef)) {
      if (e?.en === 0) continue;
      const v = (i: number, or: any) => {
        const p = arr(e.ef)[i]?.v;
        if (p?.a === 1) this.warn(name, `animated ${e.nm ?? "effect"} is imported as a still value`);
        return p?.a === 1 ? (p.k?.[0]?.s ?? or) : (p?.k ?? or);
      };
      if (e.ty === 29) d.props.blur = r4(num(first(v(0, 0))) / 2);
      else if (e.ty === 25) {
        const angle = num(first(v(2, 0))) * DEG, dist = num(first(v(3, 0)));
        d.props.shadow = { color: lottieColor(v(0, [0, 0, 0]), num(first(v(1, 255))) / 255), x: r4(Math.sin(angle) * dist), y: r4(-Math.cos(angle) * dist), blur: r4(num(first(v(4, 0)))) };
      } else this.warn(name, `effect "${e.nm ?? e.ty}" is not supported`);
    }
  }

  /** Layer masks as nested clip groups. Subtracting ones clip to "everything but" with an even-odd frame around them. */
  private masks(kids: Draft[], l: Json, c: Comp, name: string): Draft[] {
    const list = arr(l.masksProperties).filter((m) => m && m.mode !== "n");
    if (!list.length) return kids;
    if (list.some((m) => moves(m.x))) this.warn(name, "mask expansion is ignored");
    // Web players add difference masks too, so files look the same here as there.
    if (list.length > 1 && list.some((m) => !["a", "s", "i"].includes(m.mode))) this.warn(name, "lighten, darken and difference masks are treated as additive");
    const cut = list.filter((m) => (m.mode === "s") !== !!m.inv);
    const both = list.filter((m) => m.mode === "i" && !m.inv);
    const add = list.filter((m) => !cut.includes(m) && !both.includes(m));
    const shape = (m: Json) => {
      const d = this.path(m.pt, c, "Mask");
      this.bind(d, "opacity", m.o, c, name, 0, (v) => clamp01(v / 100), 100);
      return d;
    };
    // A clip is all or nothing: masks switched off by their opacity leave its outline, the rest count as solid.
    const outline = (ms: Json[]): Draft => {
      const parts = ms.map(shape);
      const seen = parts.flatMap((p) => [p.props.opacity as number, ...(p.tracks.get("opacity") ?? []).map((k) => k.value as number)]);
      if (seen.some((o) => o > 0 && o < 1)) this.warn(name, "see-through masks are treated as solid");
      const d = parts.length > 1 || seen.some((o) => o <= 0) ? this.compound(parts, "Mask")! : parts[0]!;
      d.props.opacity = 1;
      return d;
    };
    const solid = l.ty === 1 && kids.length === 1 ? kids[0]! : null;
    if (solid && add.length) {
      // A masked solid is how After Effects draws shapes: fill the masks instead, each keeps its own motion.
      kids = add.map((m) => Object.assign(shape(m), { name: String(m.nm ?? name) }));
      for (const k of kids) Object.assign(k.props, { fill: { ...solid.props.fill }, stroke: null, closed: true });
    } else if (add.length) {
      kids = [this.clip(name, outline(add), kids)];
    }
    for (const m of both) kids = [this.clip(name, outline([m]), kids)];
    for (const m of cut) kids = [this.clip(name, this.inverse(outline([m])), kids)];
    return kids;
  }

  private clip(name: string, mask: Draft, kids: Draft[]): Draft {
    Object.assign(mask.props, { fill: solidPaint("#000000"), stroke: null });
    const g = this.draft("group", name, {}, [mask, ...kids]);
    g.clip = true;
    return g;
  }

  private inverse(d: Draft): Draft {
    const B = 1e5, corner = (x: number, y: number): PathPoint => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });
    const frame: Contour = { closed: true, points: [corner(-B, -B), corner(B, -B), corner(B, B), corner(-B, B)] };
    d.props.subpaths = [...(d.props.subpaths ?? []), frame];
    const keys = d.tracks.get("subpaths");
    if (keys) d.tracks.set("subpaths", keys.map((k) => ({ ...k, value: [...(k.value as Contour[]), frame] })));
    d.props.fillRule = "evenodd";
    return d;
  }

  /** Track mattes clip to the outline of the matte layer. A single shape keeps its keyframes, anything else is traced frame by frame. */
  private matte(d: Draft, l: Json, src: Json | undefined, c: Comp, byInd: Map<unknown, Json>): Draft {
    const name = String(l.nm ?? "Layer");
    if (!src) return d;
    const m = src.hd === true ? null : this.layer({ ...src, td: 0, ip: undefined, op: undefined }, c);
    if (!m) return this.warn(name, "its matte is empty or unsupported and was ignored"), d;
    if (l.tt > 2) this.warn(name, "luma mattes are treated as alpha mattes");
    const invert = l.tt === 2 || l.tt === 4;
    const whole = this.parents(m, src, c, byInd);
    const single = SHAPES.has(whole.type) && !whole.tracks.has("trimEnd") && !whole.tracks.has("trimStart");
    if (single && !(invert && whole.type !== "path")) return this.clip(d.name, invert ? this.inverse(whole) : whole, [d]);
    const path = this.compound([whole], "Matte");
    if (!path) return this.warn(name, "its matte has no shapes and was ignored"), d;
    return this.clip(d.name, invert ? this.inverse(path) : path, [d]);
  }

  private text(l: Json, c: Comp, name: string): Draft | null {
    const keys = arr(l.t?.d?.k);
    const s = keys[0]?.s;
    if (!s || typeof s.t !== "string") return this.warn(name, "text has no content"), null;
    if (keys.length > 1) this.warn(name, "text that changes over time keeps its first value");
    if (arr(l.t?.a).length) this.warn(name, "text animators are not supported");
    const f = this.fonts.get(String(s.f));
    const size = num(s.s, 24);
    const style = String(f?.fStyle ?? s.f ?? "").toLowerCase();
    const weight = /black|heavy/.test(style) ? 900 : /semi|demi/.test(style) ? 600 : /bold/.test(style) ? 700 : /medium/.test(style) ? 500 : /light|thin/.test(style) ? 300 : 400;
    const align = s.j === 1 ? "right" : s.j === 2 ? "center" : "left";
    const text = s.t.replace(/\r\n?|\u0003/g, "\n");
    const lines = text.split("\n").length;
    const lh = num(s.lh, size * 1.2) || size * 1.2;
    const d = this.draft("text", name, {
      text,
      fontFamily: String(f?.fFamily ?? s.f ?? "sans-serif"),
      fontSize: size,
      fontWeight: weight,
      lineHeight: r4(lh / size),
      letterSpacing: r4((num(s.tr) / 1000) * size),
      align,
      fill: s.fc ? solidPaint(lottieColor(s.fc, 1)) : { type: "none" },
      stroke: s.sc && num(s.sw) > 0 ? { paint: solidPaint(lottieColor(s.sc, 1)), width: num(s.sw), join: "round", cap: "round" } : null,
    });
    // Lottie anchors the first baseline at the origin, Kinetra centres the block on it.
    const w = textLayout({ ...(d.props as object), type: "text" } as TextNode).width;
    d.props.transform = { x: align === "left" ? w / 2 : align === "right" ? -w / 2 : 0, y: r4(((lines - 1) * lh) / 2 - size * 0.35 - num(s.ls)) };
    return d;
  }

  // ---------- shapes ----------

  /**
   * One item list. A paint or trim applies to every path above it in the list, including paths in nested groups;
   * `outer` carries those down.
   */
  private shapes(list: Json[], c: Comp, name: string, outer: Json[]): Draft[] {
    const items = list.filter((x) => x && x.hd !== true);
    const styles = items.map((x, i) => ({ x, i })).filter(({ x }) => PAINTS.has(x.ty) || x.ty === "tm");
    const geo = items.map((x, i) => ({ x, i })).filter(({ x }) => GEOMETRY.has(x.ty));
    for (const x of items) {
      if (x.ty === "rp") this.warn(name, "repeaters are not supported, one copy is imported");
      else if (x.ty === "rd") this.warn(name, "rounded corners effect is not supported");
      else if (x.ty === "mm" && num(x.mm, 1) > 1) this.warn(name, "merge paths other than Merge are not supported");
      else if (["pb", "tw", "op", "zz"].includes(x.ty)) this.warn(name, `path effect "${x.nm ?? x.ty}" is not supported`);
    }
    const out: { at: number; d: Draft }[] = [];
    if (geo.length) {
      const paints = [...styles.filter((s) => PAINTS.has(s.x.ty)), ...outer.filter((x) => PAINTS.has(x.ty)).map((x, k) => ({ x, i: items.length + k }))];
      const trims = [...styles.filter((s) => s.x.ty === "tm").map((s) => ({ x: s.x, i: s.i })), ...outer.filter((x) => x.ty === "tm").map((x) => ({ x, i: Infinity }))];
      // Bottom -> top. A fill with a stroke right above it over the same paths is one layer here.
      const stack = [...paints].reverse();
      for (let k = 0; k < stack.length; k++) {
        const p = stack[k]!;
        const reach = (i: number) => geo.filter((g) => g.i < i);
        const paths = reach(p.i);
        if (!paths.length) continue;
        // Paints over the same paths share a layer. A fill closes open paths, so there it stays apart from strokes.
        const open = paths.some((g) => g.x.ty === "sh" && !this.contour(this.read(g.x.ks, c, name).value).closed);
        const over = [p.x];
        for (let q = stack[k + 1]; q && over.length < 16 && reach(q.i).length === paths.length && !(open && isFill(q.x) !== isFill(p.x)) && !(isFill(q.x) && over.some((x) => isFill(x) && x.r !== q!.x.r)); q = stack[k + 1]) {
          over.push(q.x);
          k++;
        }
        const trim = trims.filter((t) => t.i > paths[0]!.i);
        if (trim.length > 1) this.warn(name, "only one trim path per shape is supported");
        const made = this.geometry(paths.map((g) => g.x), c, name);
        for (const d of made) {
          this.paint(d, over, c, name);
          const tm = trim[0]?.x;
          if (tm) {
            if (tm.m === 2 && paths.length > 1) this.warn(name, "trimming paths one after another is not supported, they are trimmed together");
            this.bind(d, "trimStart", tm.s, c, name, 0, (v) => clamp01(v / 100), 0);
            this.bind(d, "trimEnd", tm.e, c, name, 0, (v) => clamp01(v / 100), 100);
            this.bind(d, "trimOffset", tm.o, c, name, 0, (v) => v / 360);
          }
          out.push({ at: paths[0]!.i, d });
        }
      }
    }
    items.forEach((x, i) => {
      if (x.ty !== "gr") return;
      const down = [...styles.filter((s) => s.i > i).map((s) => s.x), ...outer];
      const kids = this.shapes(arr(x.it), c, String(x.nm ?? name), down);
      if (!kids.length) return;
      const g = this.draft("group", String(x.nm ?? "Group"), {}, kids);
      const tr = arr(x.it).find((y) => y?.ty === "tr");
      this.transform(g, tr, c, g.name);
      if (num(x.bm) !== 0) this.warn(g.name, "blend modes are not supported");
      out.push({ at: i, d: simplify(g) });
    });
    // First in the list is on top; here children go bottom -> top. Equal positions keep the paint order.
    return out.map((o, k) => ({ ...o, k })).sort((a, b) => b.at - a.at || a.k - b.k).map((o) => o.d);
  }

  private contour(v: any): Contour {
    const s = Array.isArray(v) ? v[0] : v;
    const pts: PathPoint[] = arr(s?.v).map((p, i) => ({ x: r4(num(p?.[0])), y: r4(num(p?.[1])), inX: r4(num(s.i?.[i]?.[0])), inY: r4(num(s.i?.[i]?.[1])), outX: r4(num(s.o?.[i]?.[0])), outY: r4(num(s.o?.[i]?.[1])) }));
    return { points: pts, closed: s?.c === true || s?.c === 1 };
  }

  private path(ks: any, c: Comp, name: string): Draft {
    const r = this.read(ks, c, name);
    const base = this.contour(r.value);
    const d = this.draft("path", name, { points: base.points, closed: base.closed, subpaths: [], fillRule: "nonzero" });
    if (r.keys.length) {
      const keys = r.keys.map((k) => ({ time: k.time, value: this.contour(k.s).points, ease: k.ease(0) }));
      if (keys.some((k) => k.value.length !== keys[0]!.value.length)) this.warn(name, "a path changes its number of points, so it jumps instead of morphing");
      this.track(d, "points", keys);
    }
    return d;
  }

  /** One primitive as its own layer, geometry centred on transform.x/y. */
  private primitive(x: Json, c: Comp, name: string): Draft | null {
    const nm = String(x.nm ?? name);
    let d: Draft;
    if (x.ty === "sh") return this.path(x.ks, c, nm);
    if (x.ty === "rc" || x.ty === "el") {
      d = this.draft(x.ty === "rc" ? "rect" : "ellipse", nm);
      this.bind(d, "width", x.s, c, nm, 0, Math.abs);
      this.bind(d, "height", x.s, c, nm, 1, Math.abs);
      if (x.ty === "rc") this.bind(d, "cornerRadius", x.r, c, nm, 0, (v) => Math.max(0, v));
    } else {
      const star = num(x.sy, 1) === 1;
      d = this.draft(star ? "star" : "polygon", nm);
      const pt = this.read(x.pt, c, nm);
      if (pt.keys.length) this.warn(nm, "an animated number of points keeps its first value");
      d.props[star ? "points" : "sides"] = Math.max(star ? 2 : 3, Math.round(num(first(pt.value), 5)));
      this.bind(d, "radius", x.or, c, nm, 0, (v) => Math.max(0, v));
      if (star) this.bind(d, "innerRadius", x.ir, c, nm, 0, (v) => Math.max(0, v));
      this.bind(d, "transform.rotation", x.r, c, nm);
      if (moves(x.os) || moves(x.is)) this.warn(nm, "roundness of stars and polygons is not supported");
    }
    this.position(d, x.p, c, nm);
    return d;
  }

  /** Several paths under one paint are one compound shape (that is how holes work). */
  private geometry(list: Json[], c: Comp, name: string): Draft[] {
    const parts = list.map((x) => this.primitive(x, c, name)).filter((d): d is Draft => !!d && !(d.type === "path" && d.props.points.length < 2));
    if (parts.length < 2) return parts;
    // The first contour can morph; the others are static.
    const order = [...parts].sort((a, b) => Number(b.type === "path" && b.tracks.size > 0) - Number(a.type === "path" && a.tracks.size > 0));
    if (order.slice(1).some((d) => d.tracks.size > 0) || (order[0]!.tracks.size > 0 && order[0]!.type !== "path")) {
      const d = this.compound(parts, name);
      return d ? [d] : [];
    }
    // One of them morphs around still ones: its keyframes can stay.
    const keys = order[0]!.tracks.get("points");
    order[0]!.tracks.clear();
    const d = this.compound(order, name);
    if (d && keys) d.tracks.set("points", keys);
    return d ? [d] : [];
  }

  /** Paints over one shape, bottom to top: the first fill and stroke are the base ones, the rest go on top. */
  private paint(d: Draft, list: Json[], c: Comp, name: string) {
    d.props.fill = { type: "none" };
    d.props.stroke = null;
    const extra: Json[] = [];
    list.forEach((x, i) => {
      const base = isFill(x) ? i === 0 : i === 0 || (i === 1 && isFill(list[0]!));
      const path = !base ? `paints.${extra.length}` : isFill(x) ? "fill" : "stroke";
      if (!base) d.props.paints = extra;
      if (isFill(x)) {
        if (!base) extra.push({ kind: "fill" });
        const at = base ? path : `${path}.paint`;
        set(d.props, at, this.readPaint(d, x, at, c, name));
        if (d.type === "path" && x.r === 2) d.props.fillRule = "evenodd";
        // Lottie fills open paths as if they were closed.
        if (d.type === "path" && !list.some((y) => !isFill(y))) d.props.closed = true;
        return;
      }
      const s: Stroke = { paint: { type: "none" }, width: 0, cap: (["butt", "round", "square"] as const)[num(x.lc, 1) - 1] ?? "butt", join: (["miter", "round", "bevel"] as const)[num(x.lj, 1) - 1] ?? "miter", dash: [], dashOffset: 0 };
      if (base) d.props.stroke = s;
      else extra.push({ kind: "stroke", ...s });
      set(d.props, `${path}.paint`, this.readPaint(d, x, `${path}.paint`, c, name));
      this.bind(d, `${path}.width`, x.w, c, name, 0, (v) => Math.max(0, v));
      const dashes = arr(x.d).filter((y) => y?.n !== "o").slice(0, 12);
      dashes.forEach((y, n) => this.bind(d, `${path}.dash.${n}`, y.v, c, name, 0, (v) => Math.max(0, v)));
      const off = arr(x.d).find((y) => y?.n === "o");
      if (dashes.length && off) this.bind(d, `${path}.dashOffset`, off.v, c, name);
    });
  }

  private readPaint(d: Draft, x: Json, path: string, c: Comp, name: string): Paint {
    const o = this.read(x.o, c, name);
    const alpha = clamp01(num(first(o.value), 100) / 100);
    if (x.ty === "fl" || x.ty === "st") {
      const col = this.read(x.c, c, name);
      const paint: Paint = solidPaint(lottieColor(col.value, alpha));
      set(d.props, path, paint);
      if (col.keys.length && !o.keys.length) this.track(d, `${path}.color`, col.keys.map((k) => ({ time: k.time, value: lottieColor(k.s, alpha), ease: k.ease(0) })));
      else if (o.keys.length && !col.keys.length) this.track(d, `${path}.color`, o.keys.map((k) => ({ time: k.time, value: lottieColor(col.value, num(first(k.s), 100) / 100), ease: k.ease(0) })));
      else if (o.keys.length) {
        const ck = col.keys.map((k) => ({ time: k.time, value: lottieColor(k.s, 1), ease: k.ease(0) }));
        const ok = o.keys.map((k) => ({ time: k.time, value: num(first(k.s), 100) / 100, ease: k.ease(0) }));
        const n = Math.max(1, Math.round(this.duration * this.fps));
        const hex = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, "0");
        this.track(d, `${path}.color`, bakeKeys(Array.from({ length: n + 1 }, (_, f) => String(sampleTrack(ck, f / this.fps)) + hex(sampleTrack(ok, f / this.fps) as number)), this.fps));
      }
      return get(d.props, path) as Paint;
    }
    const count = Math.max(1, num(x.g?.p, 2));
    const g = this.read(x.g?.k, c, name);
    const stops = (k: any) => gradientStops(arr(k), count, alpha);
    if (o.keys.length) this.warn(name, "animated opacity of a gradient keeps its first value");
    const s = this.read(x.s, c, name), e = this.read(x.e, c, name);
    const P = (v: any) => ({ x: r4(num(v?.[0])), y: r4(num(v?.[1])) });
    const from = P(s.value), to = P(e.value);
    const paint: Paint = num(x.t, 1) === 2 ? { type: "radial", center: from, radius: r4(Math.hypot(to.x - from.x, to.y - from.y)) || 1, stops: stops(g.value) } : { type: "linear", from, to, stops: stops(g.value) };
    if (num(x.t) === 2 && moves(x.h)) this.warn(name, "off-centre gradient highlights are centred");
    set(d.props, path, paint);
    if (g.keys.length) {
      const list = g.keys.map((k) => stops(k.s));
      if (list.every((l) => l.length === list[0]!.length)) list[0]!.forEach((_, i) => {
        this.track(d, `${path}.stops.${i}.color`, g.keys.map((k, j) => ({ time: k.time, value: list[j]![i]!.color, ease: k.ease(0) })));
        this.track(d, `${path}.stops.${i}.offset`, g.keys.map((k, j) => ({ time: k.time, value: list[j]![i]!.offset, ease: k.ease(0) })));
      });
    }
    if (paint.type === "linear") {
      for (const [q, k] of [["from", x.s], ["to", x.e]] as const) {
        this.bind(d, `${path}.${q}.x`, k, c, name, 0);
        this.bind(d, `${path}.${q}.y`, k, c, name, 1);
      }
    } else {
      this.bind(d, `${path}.center.x`, x.s, c, name, 0);
      this.bind(d, `${path}.center.y`, x.s, c, name, 1);
      if (e.keys.length) this.warn(name, "an animated gradient radius keeps its first value");
    }
    return get(d.props, path) as Paint;
  }
}

const LAYER_NAMES: Record<number, string> = { 0: "Precomp", 1: "Solid", 2: "Image", 3: "Null", 4: "Shape", 5: "Text", 6: "Audio", 9: "Video", 13: "Camera", 15: "Data" };
const PAINTS = new Set(["fl", "st", "gf", "gs"]);
const SHAPES = new Set<NodeType>(["rect", "ellipse", "polygon", "star", "path"]);
const isFill = (x: Json) => x.ty === "fl" || x.ty === "gf";
const GEOMETRY = new Set(["sh", "rc", "el", "sr"]);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const first = (v: any) => (Array.isArray(v) ? v[0] : v);
const solidPaint = (color: string): Paint => ({ type: "solid", color });
/** Animated, or static with a value other than 0. */
const moves = (p: any): boolean => !!p && (p.a === 1 || arr(p.k).some((v: unknown) => typeof v === "number" && Math.abs(v) > 1e-6));

function namedEase(c: [number, number, number, number]): Ease {
  if (Math.abs(c[0] - c[1]) < 1e-3 && Math.abs(c[2] - c[3]) < 1e-3) return "linear";
  for (const [name, p] of Object.entries(EASE_PRESETS)) if (p.every((v, i) => Math.abs(v - c[i]!) < 1e-3)) return name as Ease;
  return { cubic: c.map(r4) as [number, number, number, number] };
}

/** [r, g, b] in 0..1 (0..255 in very old files) plus opacity to hex. Alpha inside the colour is ignored, as players do. */
function lottieColor(v: any, alpha: number): string {
  if (typeof v === "string") return v;
  const c = arr(v).slice(0, 3).map((x) => num(x));
  const k = c.some((x) => x > 1) ? 1 : 255;
  return formatColor({ r: (c[0] ?? 0) * k, g: (c[1] ?? 0) * k, b: (c[2] ?? 0) * k, a: clamp01(alpha) });
}

/** Colour stops are [offset, r, g, b] * count, then [offset, alpha] pairs with their own offsets. */
function gradientStops(k: any[], count: number, alpha: number) {
  const colors = Array.from({ length: count }, (_, i) => k.slice(i * 4, i * 4 + 4).map((x) => num(x))).filter((s) => s.length === 4);
  const alphas: [number, number][] = [];
  for (let i = count * 4; i + 1 < k.length; i += 2) alphas.push([num(k[i]), num(k[i + 1])]);
  const at = (list: number[][], t: number, d: number) => {
    let i = list.findIndex((s) => s[0]! >= t);
    if (i < 0) return list[list.length - 1]![d]!;
    if (i === 0) return list[0]![d]!;
    const a = list[i - 1]!, b = list[i]!;
    return a[d]! + ((b[d]! - a[d]!) * (t - a[0]!)) / (b[0]! - a[0]! || 1);
  };
  if (!colors.length) return [{ offset: 0, color: "#000000" }];
  const offsets = alphas.length ? [...new Set([...colors.map((s) => s[0]!), ...alphas.map((s) => s[0])])].sort((a, b) => a - b) : null;
  if (!offsets) return colors.map((s) => ({ offset: r4(s[0]!), color: lottieColor(s.slice(1), alpha) }));
  return offsets.map((t) => ({ offset: r4(t), color: lottieColor([at(colors, t, 1), at(colors, t, 2), at(colors, t, 3)], alpha * at(alphas, t, 1)) }));
}

function get(o: any, path: string): unknown {
  return path.split(".").reduce((cur, k) => cur?.[k], o);
}
function set(o: any, path: string, value: unknown) {
  const keys = path.split(".");
  let cur = o;
  for (const k of keys.slice(0, -1)) cur = cur[k] ??= {};
  cur[keys[keys.length - 1]!] = value;
}

const REST: Transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, originX: 0, originY: 0 };
const still = (d: Draft) => Object.entries(REST).every(([k, v]) => Math.abs((d.props.transform[k as keyof Transform] ?? v) - v) < 1e-6) && (d.props.opacity ?? 1) === 1 && ![...d.tracks.keys()].some((k) => k.startsWith("transform.") || k === "opacity" || k === "visible");

/** Drop wrappers that do nothing: a group around one layer when only one of them has a transform. */
function simplify(g: Draft): Draft {
  if (g.children.length !== 1 || g.clip || g.props.blur || g.props.shadow) return g;
  const c = g.children[0]!;
  if (still(g)) {
    if (c.type === "group" || g.name) c.name = g.name || c.name;
    return c;
  }
  if (!still(c)) return g;
  c.name = g.name;
  c.props.transform = g.props.transform;
  if (g.props.opacity !== undefined) c.props.opacity = g.props.opacity;
  for (const [k, v] of g.tracks) c.tracks.set(k, v);
  return c;
}

const numbers = (v: unknown): number[] => (typeof v === "number" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(numbers) : []);
/** Every frame from a to b lies within a twentieth of a pixel of the straight line between them. */
function between(flat: number[][], a: number, b: number): boolean {
  const A = flat[a]!, B = flat[b]!;
  if (A.length !== B.length) return false;
  for (let f = a + 1; f < b; f++) {
    const V = flat[f]!, t = (f - a) / (b - a);
    if (V.length !== A.length) return false;
    for (let i = 0; i < V.length; i++) if (Math.abs(V[i]! - A[i]! - (B[i]! - A[i]!) * t) > 0.05) return false;
  }
  return true;
}

/** Contours of every shape in a document, in document space. Hidden ones shrink to nothing, so the list keeps its shape over time. */
function contoursOf(doc: AnimaDocument): Contour[] {
  const out: Contour[] = [];
  const hidden = new Set<string>();
  walkNodes(doc, (n) => {
    if (!n.visible || n.opacity <= 0 || (n.parent && hidden.has(n.parent))) hidden.add(n.id);
    if (n.type === "group" || n.type === "instance" || n.type === "text" || n.type === "image") return;
    const w = worldMatrix(doc, n.id), s = hidden.has(n.id) ? 0 : 1;
    for (const c of nodeContours(n))
      out.push({
        closed: c.closed,
        points: c.points.map((p) => {
          const q = apply(w, p.x, p.y);
          return { x: r4(q.x * s), y: r4(q.y * s), inX: r4((w[0] * p.inX + w[2] * p.inY) * s), inY: r4((w[1] * p.inX + w[3] * p.inY) * s), outX: r4((w[0] * p.outX + w[2] * p.outY) * s), outY: r4((w[1] * p.outX + w[3] * p.outY) * s) };
        }),
      });
  });
  return out;
}

const emptyDoc = () => ({ seq: 0, nodes: {}, root: [], animations: [], stateMachines: [] }) as unknown as AnimaDocument;

/** Write a draft into a document; its tracks go to `anim`. */
function commit(doc: AnimaDocument, anim: Animation | null, d: Draft, parent: string | null): string {
  const n = makeNode(doc, d.type, { ...d.props, name: d.name, ...(d.type === "group" ? { clip: d.clip } : {}) });
  insertNode(doc, n, parent);
  for (const [prop, keys] of d.tracks) anim?.tracks.push({ nodeId: n.id, prop, keys } satisfies Track);
  for (const c of d.children) commit(doc, anim, c, n.id);
  return n.id;
}

/**
 * Add a parsed Lottie to a document. An empty document takes its size, frame rate, background and duration; otherwise
 * the animation lands in one group and its keyframes join the active animation.
 */
export function insertLottie(doc: AnimaDocument, l: LottieImport, opts: { parent?: string | null; x?: number; y?: number; width?: number; name?: string } = {}): { ids: string[]; animation: string } {
  const empty = !doc.root.length;
  if (empty) Object.assign(doc, { width: Math.max(1, Math.round(l.width)), height: Math.max(1, Math.round(l.height)), fps: Math.min(240, Math.max(1, Math.round(l.fps))), ...(l.background ? { background: l.background } : {}) });
  let anim = doc.animations.find((a) => a.id === doc.activeAnimation);
  if (!anim) {
    anim = { id: nextId(doc, "a"), name: opts.name ?? l.name, duration: r4(l.duration), loop: "loop", tracks: [] };
    doc.animations.push(anim);
    doc.activeAnimation = anim.id;
  } else anim.duration = Math.max(anim.duration, r4(l.duration));
  if (empty && opts.width === undefined && opts.x === undefined && opts.y === undefined && !opts.parent) return { ids: l.layers.map((d) => commit(doc, anim!, d, null)), animation: anim.id };
  const s = (opts.width ?? Math.min(l.width, doc.width)) / l.width;
  const g = makeNode(doc, "group", { name: opts.name ?? l.name, transform: { x: opts.x ?? doc.width / 2, y: opts.y ?? doc.height / 2, scaleX: s, scaleY: s, originX: l.width / 2, originY: l.height / 2 } });
  insertNode(doc, g, opts.parent ?? null);
  for (const d of l.layers) commit(doc, anim, d, g.id);
  return { ids: [g.id], animation: anim.id };
}

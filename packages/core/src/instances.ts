import { localTime, sampleTrack } from "./animation.js";
import { clone, nextId } from "./doc.js";
import { getProp, setProp } from "./props.js";
import type { AnimaDocument, AnimaNode, Animation, GroupNode, InstanceNode, Keyframe, Track } from "./types.js";

/*
 * Components: a group marked `component: true` is the main; `instance` nodes draw its children again with their own
 * transform, timing and overrides. Documents store only the reference. Before drawing, resolveInstances() adds the
 * copied layers (ids like "n9_n3") to a throwaway document; flattenInstances() writes them out as plain groups for
 * formats without instances (Lottie) and for detaching.
 */

/** Children to draw, for groups and resolved instances. */
export function childrenOf(node: AnimaNode): string[] {
  return node.type === "group" ? node.children : node.type === "instance" ? (node.children ?? []) : [];
}

/** What is playing, so instances with their own timing can sample the main at another moment. */
export interface InstanceClock {
  /** The document before any animation was applied. */
  rest: AnimaDocument;
  anim: Animation | null;
  time: number;
  /** Clock for instances that play an animation of their own. Defaults to `time`. */
  wall?: number;
}

interface Origin {
  source: string;
  /** Sampled at another moment than the playing animation. */
  timed: boolean;
  /** Property paths fixed by overrides. */
  fixed: string[];
}

interface Scope {
  look(id: string): AnimaNode | undefined;
  clock: InstanceClock | null;
  timed: boolean;
}

export const hasOwnTiming = (n: InstanceNode) => n.animation !== null || n.delay !== 0 || n.speed !== 1;

/** Copy the layers of every instance into the document. Returns the same object when there is nothing to do. */
export function resolveInstances(doc: AnimaDocument, clock: InstanceClock | null = null, origins?: Map<string, Origin>, only?: string): AnimaDocument {
  const todo = Object.values(doc.nodes).filter((n): n is InstanceNode => n.type === "instance" && !n.children && (!only || n.id === only));
  if (!todo.length) return doc;
  const out: AnimaDocument = { ...doc, nodes: { ...doc.nodes } };
  const fresh = (n: AnimaNode | undefined) => {
    if (!n) return undefined;
    const c = clone(n);
    if (c.type === "instance") delete c.children;
    return c;
  };
  const expand = (inst: InstanceNode, scope: Scope, stack: string[]) => {
    inst.children = [];
    const main = scope.look(inst.source);
    if (main?.type !== "group" || stack.includes(inst.source)) return;
    inst.clip = main.clip;
    const inner = scopeFor(inst, scope);
    const add = (srcId: string, parent: string): string | null => {
      const n = inner.look(srcId);
      if (!n) return null;
      const kids = n.type === "group" ? n.children : [];
      n.id = `${inst.id}_${srcId}`;
      n.parent = parent;
      const fixed = Object.entries(inst.overrides[srcId] ?? {});
      for (const [prop, value] of fixed) {
        try {
          setProp(n, prop, clone(value));
        } catch {
          /* the main changed and no longer has this property */
        }
      }
      out.nodes[n.id] = n;
      origins?.set(n.id, { source: srcId, timed: inner.timed, fixed: fixed.map(([p]) => p) });
      if (n.type === "group") n.children = kids.map((k) => add(k, n.id)).filter((k): k is string => !!k);
      else if (n.type === "instance") expand(n, inner, [...stack, inst.source]);
      return n.id;
    };
    inst.children = main.children.map((k) => add(k, inst.id)).filter((k): k is string => !!k);
  };
  const root: Scope = { look: (id) => fresh(doc.nodes[id]), clock, timed: false };
  for (const n of todo) {
    const inst = fresh(n) as InstanceNode;
    out.nodes[inst.id] = inst;
    expand(inst, root, []);
  }
  return out;
}

function scopeFor(inst: InstanceNode, scope: Scope): Scope {
  if (!hasOwnTiming(inst)) return scope;
  const c = scope.clock;
  if (!c) return { ...scope, timed: true };
  const own = inst.animation !== null ? (c.rest.animations.find((a) => a.id === inst.animation) ?? null) : null;
  const anim = own ?? c.anim;
  const time = ((own ? (c.wall ?? c.time) : c.time) - inst.delay) * inst.speed;
  const lt = anim ? localTime(anim, time) : 0;
  return {
    timed: true,
    clock: { rest: c.rest, anim, time },
    look: (id) => {
      const src = c.rest.nodes[id];
      if (!src) return undefined;
      const n = clone(src);
      if (n.type === "instance") delete n.children;
      for (const t of anim?.tracks ?? []) {
        if (t.nodeId !== id) continue;
        const v = sampleTrack(t.keys, lt);
        if (v === undefined) continue;
        try {
          setProp(n, t.prop, clone(v));
        } catch {
          /* property missing */
        }
      }
      return n;
    },
  };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Per-frame values as linear keys, without the keys a straight line already implies. */
export function bakeKeys(values: unknown[], fps: number): Keyframe[] {
  const keep = values.map((v, i) => {
    if (i === 0 || i === values.length - 1) return true;
    const a = values[i - 1], b = values[i + 1];
    if (typeof v === "number" && typeof a === "number" && typeof b === "number") return Math.abs(v - (a + b) / 2) > 1e-6;
    return !(same(a, v) && same(v, b));
  });
  return values.flatMap((value, i) => (keep[i] ? [{ time: +(i / fps).toFixed(4), value, ease: typeof value === "boolean" ? ("hold" as const) : ("linear" as const) }] : []));
}

function asGroup(n: InstanceNode): GroupNode {
  const { source: _s, animation: _a, delay: _d, speed: _sp, overrides: _o, children, clip, ...base } = n;
  return { ...base, type: "group", children: children ?? [], clip: clip ?? false, component: false };
}

/**
 * Replace instances by plain groups with real layers and tracks. Mirrored motion keeps its keyframes; instances with
 * their own delay, speed or animation are baked per frame. `anims` lists the animations to write tracks for.
 */
export function flattenInstances(doc: AnimaDocument, anims: Animation[], pose: (t: number, anim: Animation) => AnimaDocument, only?: string): AnimaDocument {
  const origins = new Map<string, Origin>();
  const resolved = resolveInstances(doc, null, origins, only);
  if (resolved === doc) return doc;
  const out = clone(resolved);
  for (const n of Object.values(out.nodes)) if (n.type === "instance" && n.children) out.nodes[n.id] = asGroup(n);
  for (const { id: animId } of anims) {
    const anim = out.animations.find((a) => a.id === animId)!;
    const src = doc.animations.find((a) => a.id === animId)!;
    const added: Track[] = [];
    const timed: { nodeId: string; prop: string; values: unknown[] }[] = [];
    for (const [nodeId, o] of origins) {
      if (!o.timed) {
        for (const t of src.tracks) if (t.nodeId === o.source && !o.fixed.includes(t.prop)) added.push({ ...clone(t), nodeId });
        continue;
      }
      const props = new Set(doc.animations.flatMap((a) => a.tracks.filter((t) => t.nodeId === o.source).map((t) => t.prop)));
      for (const prop of props) if (!o.fixed.includes(prop)) timed.push({ nodeId, prop, values: [] });
    }
    if (timed.length) {
      const frames = Math.max(1, Math.round(src.duration * doc.fps));
      for (let f = 0; f <= frames; f++) {
        // The last frame of a loop is the moment before it wraps, so the bake does not end on a jump.
        const t = f === frames && src.loop === "loop" ? src.duration - 1e-6 : f / doc.fps;
        const p = pose(t, src);
        for (const x of timed) x.values.push(getProp(p.nodes[x.nodeId], x.prop));
      }
      for (const { nodeId, prop, values } of timed) {
        if (values.some((v) => v === undefined)) continue;
        if (values.every((v) => same(v, values[0]))) {
          // Not moving here, but the held pose can differ from the rest pose.
          if (!same(values[0], getProp(out.nodes[nodeId], prop))) setProp(out.nodes[nodeId], prop, clone(values[0]));
        } else added.push({ nodeId, prop, keys: bakeKeys(values, doc.fps) });
      }
    }
    anim.tracks.push(...added);
  }
  return out;
}

/** Turn one instance into an ordinary group in place: same id, same look, same motion. */
export function detachInstance(doc: AnimaDocument, id: string, pose: (doc: AnimaDocument, t: number, anim: Animation) => AnimaDocument): void {
  const flat = flattenInstances(doc, doc.animations, (t, a) => pose(doc, t, a), id);
  const prefix = `${id}_`;
  const map = new Map<string, string>();
  for (const k of Object.keys(flat.nodes)) if (k.startsWith(prefix)) map.set(k, nextId(doc, "n"));
  const to = (k: string) => map.get(k) ?? k;
  for (const k of [id, ...map.keys()]) {
    const n = flat.nodes[k]!;
    n.id = to(k);
    if (n.parent) n.parent = to(n.parent);
    if (n.type === "group") n.children = n.children.map(to);
    doc.nodes[n.id] = n;
  }
  flat.animations.forEach((a, i) => {
    doc.animations[i]!.tracks.push(...a.tracks.filter((t) => map.has(t.nodeId)).map((t) => ({ ...t, nodeId: to(t.nodeId) })));
  });
}

/** Ids of instances that draw this main. */
export function instancesOf(doc: AnimaDocument, mainId: string): string[] {
  return Object.values(doc.nodes).flatMap((n) => (n.type === "instance" && n.source === mainId ? [n.id] : []));
}

/** Every main drawn, directly or through other instances, by a node's subtree. */
function mainsUsedBy(doc: AnimaDocument, id: string, seen = new Set<string>()): Set<string> {
  const n = doc.nodes[id];
  if (n?.type === "group") for (const c of n.children) mainsUsedBy(doc, c, seen);
  else if (n?.type === "instance" && !seen.has(n.source)) {
    seen.add(n.source);
    mainsUsedBy(doc, n.source, seen);
  }
  return seen;
}

/** A component that contains itself would never stop drawing: refuse it with a readable error. */
export function assertNoCycle(doc: AnimaDocument, id: string): void {
  let used: Set<string> | null = null;
  for (let p = doc.nodes[id]?.parent ?? null; p; p = doc.nodes[p]?.parent ?? null) {
    used ??= mainsUsedBy(doc, id);
    if (!used.size) return;
    if (used.has(p)) throw new Error(`"${doc.nodes[p]!.name}" (${p}) cannot contain an instance of itself. Place the instance outside that component`);
  }
}

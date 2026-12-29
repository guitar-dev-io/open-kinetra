import { evaluate } from "./animation.js";
import { assertNoCycle, detachInstance } from "./instances.js";
import type { AnimaDocument, AnimaNode, Animation, ArtboardContent, GroupNode, NodeType, Paint, PaintLayer, Stroke, Transform } from "./types.js";

export function createDocument(opts: Partial<Pick<AnimaDocument, "name" | "width" | "height" | "background" | "fps">> = {}): AnimaDocument {
  return {
    format: "anima",
    version: 1,
    name: opts.name ?? "Untitled",
    width: opts.width ?? 1080,
    height: opts.height ?? 1080,
    background: opts.background ?? "#ffffff",
    fps: opts.fps ?? 60,
    seq: 0,
    nodes: {},
    root: [],
    animations: [],
    activeAnimation: null,
    stateMachines: [],
    artboards: [],
  };
}

export function defaultTransform(t: Partial<Transform> = {}): Transform {
  return { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, originX: 0, originY: 0, ...t };
}

export function solid(color: string): Paint {
  return { type: "solid", color };
}

export function defaultStroke(s: Partial<Stroke> = {}): Stroke {
  return { paint: solid("#0a0a0b"), width: 2, join: "round", cap: "round", dash: [], dashOffset: 0, ...s };
}

export function nextId(doc: AnimaDocument, prefix: "n" | "a" | "s" | "st" | "t" | "l" | "b"): string {
  doc.seq += 1;
  return `${prefix}${doc.seq}`;
}

/** Everything a layer paints, bottom to top: the base fill, the base stroke, then the extra ones. */
export function paintStack(node: Pick<AnimaNode, "fill" | "stroke" | "paints">): PaintLayer[] {
  return [{ kind: "fill", paint: node.fill }, ...(node.stroke ? [{ kind: "stroke" as const, ...node.stroke }] : []), ...(node.paints ?? [])];
}

const TRIM = { trimStart: 0, trimEnd: 1, trimOffset: 0 };

/** Type-specific fields with their defaults. Also used to migrate older documents. */
export const TYPE_DEFAULTS: Record<NodeType, Record<string, unknown>> = {
  group: { children: [], clip: false, component: false },
  instance: { source: "", animation: null, delay: 0, speed: 1, overrides: {} },
  rect: { width: 200, height: 200, cornerRadius: 0, ...TRIM },
  ellipse: { width: 200, height: 200, ...TRIM },
  polygon: { radius: 100, sides: 6, ...TRIM },
  star: { radius: 100, innerRadius: 50, points: 5, ...TRIM },
  path: { points: [], closed: true, subpaths: [], fillRule: "nonzero", ...TRIM },
  text: { text: "Text", fontFamily: "SF Pro Display", fontSize: 64, fontWeight: 600, lineHeight: 1.2, letterSpacing: 0, align: "center" },
  image: { src: "", width: 400, height: 300 },
};

const BASE_DEFAULTS = { visible: true, locked: false, opacity: 1, blur: 0, shadow: null, paints: [] };

/** Build a node with every field filled in. `props` may override anything except id/type. */
export function makeNode(doc: AnimaDocument, type: NodeType, props: Record<string, unknown> = {}): AnimaNode {
  const id = nextId(doc, "n");
  const { transform, ...rest } = props as { transform?: Partial<Transform> };
  const stroke = props.stroke as Partial<Stroke> | null | undefined;
  const base = {
    id,
    name: `${type[0]!.toUpperCase()}${type.slice(1)} ${doc.seq}`,
    parent: null,
    ...structuredClone(BASE_DEFAULTS),
    transform: defaultTransform(transform),
    fill: type === "group" || type === "instance" || type === "path" || type === "image" ? ({ type: "none" } as Paint) : type === "text" ? solid("#0a0a0b") : solid("#FF3B2E"),
    stroke: type === "path" ? defaultStroke() : null,
  };
  return { ...base, type, ...structuredClone(TYPE_DEFAULTS[type]), ...rest, ...(stroke ? { stroke: defaultStroke(stroke) } : {}), id } as unknown as AnimaNode;
}

/** Fill in fields added in later versions so old files open and every prop is animatable. */
export function migrateDocument(doc: AnimaDocument): AnimaDocument {
  doc.artboards ??= [];
  migrateContent(doc);
  for (const b of doc.artboards) if (b.content) migrateContent(b.content);
  return doc;
}

function migrateContent(doc: ArtboardContent): void {
  doc.stateMachines ??= [];
  for (const n of Object.values(doc.nodes)) {
    const rec = n as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries({ ...BASE_DEFAULTS, ...TYPE_DEFAULTS[n.type] })) if (!(k in rec)) rec[k] = structuredClone(v);
    if (n.stroke) n.stroke = { ...n.stroke, dash: n.stroke.dash ?? [], dashOffset: n.stroke.dashOffset ?? 0 };
  }
}

export function getNode(doc: AnimaDocument, id: string): AnimaNode {
  const n = doc.nodes[id];
  if (!n) {
    const b = (doc.artboards ?? []).find((x) => x.content && id in x.content.nodes);
    throw new Error(b ? `Node "${id}" is on artboard "${b.name}", which is not open. Run artboard.select {"id":"${b.id}"} first` : `Node "${id}" not found`);
  }
  return n;
}

/** The id list that holds a node: its parent's children or the document root. */
export function siblingsOf(doc: AnimaDocument, node: AnimaNode): string[] {
  if (node.parent === null) return doc.root;
  return (getNode(doc, node.parent) as GroupNode).children;
}

export function insertNode(doc: AnimaDocument, node: AnimaNode, parent: string | null = null, index?: number): void {
  if (parent !== null) {
    const p = getNode(doc, parent);
    if (p.type !== "group") throw new Error(`Parent "${parent}" is a ${p.type}, only groups can hold children`);
  }
  node.parent = parent;
  doc.nodes[node.id] = node;
  const list = siblingsOf(doc, node);
  list.splice(index ?? list.length, 0, node.id);
  if (parent !== null) assertNoCycle(doc, node.id);
}

/** Turn instances of these mains into ordinary groups, so removing a main never changes the picture. */
export function detachInstancesOf(doc: AnimaDocument, mains: Set<string>, skip = new Set<string>()): string[] {
  const ids = Object.values(doc.nodes).flatMap((n) => (n.type === "instance" && mains.has(n.source) && !skip.has(n.id) ? [n.id] : []));
  for (const id of ids) detachInstance(doc, id, (d, t, a) => evaluate(d, t, a.id));
  return ids;
}

/** Removes a node, its subtree and every animation track that targets them. */
export function removeNode(doc: AnimaDocument, id: string): void {
  const node = getNode(doc, id);
  const gone = new Set<string>();
  const walk = (nid: string) => {
    gone.add(nid);
    const n = doc.nodes[nid];
    if (n?.type === "group") n.children.forEach(walk);
  };
  walk(id);
  const list = siblingsOf(doc, node);
  list.splice(list.indexOf(id), 1);
  // Instances inside the subtree go with it; the others keep their look as groups.
  detachInstancesOf(doc, gone, gone);
  for (const g of gone) delete doc.nodes[g];
  for (const n of Object.values(doc.nodes)) if (n.type === "instance") for (const g of gone) delete n.overrides[g];
  for (const a of doc.animations) a.tracks = a.tracks.filter((t) => !gone.has(t.nodeId));
  for (const sm of doc.stateMachines ?? []) sm.listeners = sm.listeners.filter((l) => !gone.has(l.nodeId));
}

export function isAncestor(doc: AnimaDocument, ancestor: string, id: string): boolean {
  let cur = doc.nodes[id]?.parent ?? null;
  while (cur !== null) {
    if (cur === ancestor) return true;
    cur = doc.nodes[cur]?.parent ?? null;
  }
  return false;
}

/** Depth-first, bottom to top: the order the renderer paints in. */
export function walkNodes(doc: AnimaDocument, fn: (node: AnimaNode, depth: number) => void): void {
  const visit = (ids: string[], depth: number) => {
    for (const id of ids) {
      const n = doc.nodes[id];
      if (!n) continue;
      fn(n, depth);
      if (n.type === "group") visit(n.children, depth + 1);
    }
  };
  visit(doc.root, 0);
}

export function getAnimation(doc: AnimaDocument, id?: string | null): Animation {
  const aid = id ?? doc.activeAnimation;
  const a = doc.animations.find((x) => x.id === aid || x.name === aid);
  if (!a) throw new Error(aid ? `Animation "${aid}" not found` : "Document has no active animation, run anim.new first");
  return a;
}

export function clone<T>(v: T): T {
  return structuredClone(v);
}

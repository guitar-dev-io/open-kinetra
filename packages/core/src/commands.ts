import { z } from "zod";
import { artboardSummary, withArtboard } from "./artboards.js";
import { evaluate, upsertKey } from "./animation.js";
import { clone, createDocument, defaultStroke, detachInstancesOf, getAnimation, migrateDocument, getNode, insertNode, isAncestor, makeNode, nextId, removeNode, siblingsOf, walkNodes } from "./doc.js";
import { defineCommand, type CommandDef } from "./editor.js";
import { apply, invert, localMatrix, multiply, nodeBounds, worldMatrix, type Mat } from "./geometry.js";
import { assertNoCycle } from "./instances.js";
import { exportLottie } from "./lottie.js";
import { ANIMATABLE_PROPS, getProp } from "./props.js";
import { exportSvg } from "./render.js";
import { ColorSchema, ContourSchema, EaseSchema, NODE_TYPES, NodePatch, PaintInput, PaintLayerPatch, PaintLayerSchema, PathPointSchema } from "./schema.js";
import type { AnimaDocument, AnimaNode, Animation, Ease, GroupNode, PaintLayer, Stroke, Track } from "./types.js";

const Id = z.string().min(1);
const Time = z.number().finite().min(0);

const TRIM_FIELDS = ["trimStart", "trimEnd", "trimOffset"];
/** Check a value against the layer's property and write the key; the clip grows to reach it. */
function putKey(doc: AnimaDocument, anim: Animation, nodeId: string, prop: string, key: { time: number; value?: unknown; ease: Ease }): Track {
  const node = getNode(doc, nodeId);
  if (node.type === "instance" && (prop === "delay" || prop === "speed" || prop.startsWith("overrides"))) throw new Error(`prop: "${prop}" of an instance cannot be animated. Set it with node.update or component.override`);
  const current = getProp(node, prop);
  if (current === undefined) throw new Error(`${node.type} node has no property "${prop}"`);
  let value = key.value === undefined ? clone(current) : key.value;
  if (typeof current === "number" && typeof value !== "number") throw new Error(`"${prop}" needs a number`);
  if (typeof current === "string" && typeof value !== "string") throw new Error(`"${prop}" needs a colour string`);
  if (prop === "points" && node.type === "path") value = z.array(PathPointSchema).parse(value);
  if (prop === "subpaths") value = z.array(ContourSchema).parse(value);
  let track = anim.tracks.find((t) => t.nodeId === nodeId && t.prop === prop);
  if (!track) {
    track = { nodeId, prop, keys: [] };
    anim.tracks.push(track);
  }
  upsertKey(track, { time: key.time, value, ease: key.ease });
  if (key.time > anim.duration) anim.duration = key.time;
  return track;
}

function paintAt(node: AnimaNode, index: number): PaintLayer {
  const p = node.paints[index];
  if (!p) throw new Error(`index: "${node.name}" has ${node.paints.length} extra paints, so ${index} does not exist. Indexes start at 0; the base fill and stroke are changed with node.update`);
  return p;
}

/** Keep keyframes and instance overrides on their paint when the list changes. `to` gives the new index, or null when it is gone. */
function remapPaints(doc: AnimaDocument, nodeId: string, to: (i: number) => number | null) {
  const move = (prop: string): string | null => {
    const m = /^paints\.(\d+)(\..*)$/.exec(prop);
    if (!m) return prop;
    const i = to(Number(m[1]));
    return i === null ? null : `paints.${i}${m[2]}`;
  };
  for (const a of doc.animations)
    a.tracks = a.tracks.flatMap((t) => {
      const prop = t.nodeId === nodeId ? move(t.prop) : t.prop;
      return prop === null ? [] : [{ ...t, prop }];
    });
  for (const n of Object.values(doc.nodes)) {
    const o = n.type === "instance" && n.overrides[nodeId];
    if (n.type === "instance" && o) n.overrides[nodeId] = Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (move(k) === null ? [] : [[move(k)!, v]])));
  }
}

/** Copied keyframes: times count from the first one. */
const KeyClip = z.object({
  format: z.literal("anima-keys"),
  keys: z.array(z.object({ nodeId: Id, prop: z.string().min(1), time: Time, value: z.unknown(), ease: EaseSchema })).min(1),
});

export const TYPE_FIELDS: Record<string, string[]> = {
  group: ["clip"],
  instance: ["source", "animation", "delay", "speed"],
  rect: ["width", "height", "cornerRadius", ...TRIM_FIELDS],
  ellipse: ["width", "height", ...TRIM_FIELDS],
  polygon: ["radius", "sides", ...TRIM_FIELDS],
  star: ["radius", "innerRadius", "points", ...TRIM_FIELDS],
  path: ["points", "closed", "subpaths", "fillRule", ...TRIM_FIELDS],
  text: ["text", "fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "align"],
  image: ["src", "width", "height"],
};

/** Apply a validated patch to a node, merging nested objects the way an agent expects. */
export function applyPatch(node: AnimaNode, patch: z.output<typeof NodePatch>): void {
  const allowed = new Set(["name", "visible", "locked", "opacity", "transform", "fill", "stroke", "paints", "blur", "shadow", ...TYPE_FIELDS[node.type]!]);
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (!allowed.has(key)) throw new Error(`"${key}" does not apply to a ${node.type} node (allowed: ${[...allowed].join(", ")})`);
    const n = node as unknown as Record<string, unknown>;
    if (key === "transform") Object.assign(node.transform, value);
    else if (key === "stroke") {
      if (value === null) node.stroke = null;
      else if (typeof value === "string") node.stroke = { ...(node.stroke ?? defaultStroke()), paint: { type: "solid", color: value } };
      else node.stroke = { ...(node.stroke ?? defaultStroke()), ...(value as Partial<Stroke>) };
    } else if (key === "shadow") {
      node.shadow = value === null ? null : { ...(node.shadow ?? { color: "#0a0a0b40", x: 0, y: 12, blur: 24 }), ...(value as object) };
    } else if (key === "points") {
      if (node.type === "star" && typeof value !== "number") throw new Error("star.points is the number of tips");
      if (node.type === "path" && !Array.isArray(value)) throw new Error("path.points is an array of {x,y,inX,inY,outX,outY}");
      n[key] = value;
    } else n[key] = value;
  }
}

/** References an instance holds must exist; animations may be given by name. */
export function checkInstance(doc: AnimaDocument, n: AnimaNode): void {
  if (n.type !== "instance") return;
  const main = doc.nodes[n.source];
  if (main?.type !== "group" || !main.component) throw new Error(`source: "${n.source}" is not a component. Use an id from component.list, or run component.create first`);
  if (n.animation !== null) n.animation = getAnimation(doc, n.animation).id;
  assertNoCycle(doc, n.id);
}

function summary(doc: AnimaDocument) {
  const tree: unknown[] = [];
  walkNodes(doc, (n, depth) => {
    const b = nodeBounds(doc, n.id);
    tree.push({
      id: n.id,
      type: n.type,
      name: n.name,
      depth,
      parent: n.parent,
      ...(n.type === "group" && n.component ? { component: true } : n.type === "instance" ? { source: n.source } : {}),
      visible: n.visible,
      bounds: b && { x: +b.x.toFixed(1), y: +b.y.toFixed(1), width: +b.width.toFixed(1), height: +b.height.toFixed(1) },
    });
  });
  return {
    name: doc.name,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    background: doc.background,
    ...(doc.artboards.length > 1 ? { artboards: artboardSummary(doc) } : {}),
    nodes: tree,
    animations: doc.animations.map((a) => ({
      id: a.id,
      name: a.name,
      duration: a.duration,
      loop: a.loop,
      active: a.id === doc.activeAnimation,
      tracks: a.tracks.map((t) => ({ nodeId: t.nodeId, prop: t.prop, keys: t.keys.length, times: t.keys.map((k) => k.time) })),
    })),
  };
}

function reorderIn(list: string[], id: string, to: number): void {
  const from = list.indexOf(id);
  list.splice(from, 1);
  list.splice(Math.max(0, Math.min(to, list.length)), 0, id);
}

/** Deep-copy a subtree with fresh ids. Returns the old -> new id map. */
function copySubtree(doc: AnimaDocument, id: string, parent: string | null, index?: number): Map<string, string> {
  const map = new Map<string, string>();
  const copy = (srcId: string, par: string | null, idx?: number) => {
    const src = getNode(doc, srcId);
    const n = clone(src);
    n.id = nextId(doc, "n");
    map.set(srcId, n.id);
    if (n.type === "group") {
      n.children = [];
      n.component = false; // a copy of a main is a plain group; component.place makes linked copies
    }
    insertNode(doc, n, par, idx);
    if (src.type === "group") for (const c of src.children) copy(c, n.id);
  };
  copy(id, parent, index);
  for (const a of doc.animations) {
    const extra = a.tracks.filter((t) => map.has(t.nodeId)).map((t) => ({ ...clone(t), nodeId: map.get(t.nodeId)! }));
    a.tracks.push(...extra);
  }
  return map;
}

const DocProps = z.strictObject({
  name: z.string().optional(),
  width: z.number().int().min(1).max(16384).optional(),
  height: z.number().int().min(1).max(16384).optional(),
  background: ColorSchema.optional(),
  fps: z.number().int().min(1).max(240).optional(),
});

export const coreCommands: CommandDef[] = [
  // ---------- document ----------
  defineCommand({
    id: "doc.new",
    title: "New document",
    description: "Replace the current document with an empty one. Clears undo history.",
    params: DocProps,
    mutates: false,
    run: ({ editor }, p) => {
      editor.load(createDocument(p));
      return summary(editor.doc);
    },
  }),
  defineCommand({
    id: "doc.load",
    title: "Load document",
    description: "Replace the current document with a full Kinetra JSON document (as returned by doc.json).",
    params: z.object({ document: z.record(z.string(), z.unknown()) }),
    mutates: false,
    run: ({ editor }, p) => {
      const d = p.document as unknown as AnimaDocument;
      if (d.format !== "anima" || d.version !== 1) throw new Error('Not a Kinetra v1 document (expected format:"anima", version:1)');
      editor.load(migrateDocument(clone(d)));
      return summary(editor.doc);
    },
  }),
  defineCommand({
    id: "doc.setProps",
    title: "Document settings",
    description: "Change document name, artboard size, background colour or frame rate.",
    params: DocProps,
    mutates: true,
    run: ({ doc }, p) => {
      Object.assign(doc, Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)));
      return summary(doc);
    },
  }),
  defineCommand({
    id: "doc.inspect",
    title: "Inspect document",
    description: "Compact overview: artboard, node tree with world bounds, animations and their tracks.",
    params: z.object({}),
    mutates: false,
    run: ({ doc }) => summary(doc),
  }),
  defineCommand({
    id: "doc.json",
    title: "Document JSON",
    description: "The full document as Kinetra JSON (what .anima files contain).",
    params: z.object({}),
    mutates: false,
    run: ({ doc }) => clone(doc),
  }),

  // ---------- nodes ----------
  defineCommand({
    id: "node.add",
    title: "Add shape",
    description:
      'Add a node: group, rect, ellipse, polygon, star or path. Shapes are centred on transform.x/y. props example: {"width":200,"height":120,"cornerRadius":16,"fill":"#FF3B2E","transform":{"x":540,"y":540}}. Path props: {"points":[{"x":0,"y":0,"outX":40,"outY":0},...],"closed":false,"stroke":{"width":4}}.',
    params: z.object({
      type: z.enum(NODE_TYPES),
      props: NodePatch.default({}),
      parent: Id.nullable().optional(),
      index: z.number().int().min(0).optional(),
      select: z.boolean().default(true),
    }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const node = makeNode(doc, p.type);
      applyPatch(node, p.props);
      insertNode(doc, node, p.parent ?? null, p.index);
      if (p.select) editor.state.selection = [node.id];
      return { id: node.id, node };
    },
  }),
  defineCommand({
    id: "node.update",
    title: "Edit node",
    description:
      'Change node properties; nested objects merge (transform, stroke). stroke.dash is a list of dash and gap lengths, e.g. {"stroke":{"dash":[12,8]}}. More fills and strokes: paint.add. fill accepts a colour string, a paint object or null. Example: {"id":"n3","props":{"opacity":0.5,"transform":{"rotation":45}}}. Edits the rest pose; use keyframe.set to animate.',
    params: z.object({ id: Id, props: NodePatch }),
    mutates: true,
    run: ({ doc }, p) => {
      const n = getNode(doc, p.id);
      applyPatch(n, p.props);
      checkInstance(doc, n);
      return { id: n.id, node: n };
    },
  }),
  defineCommand({
    id: "paint.add",
    title: "Add fill or stroke",
    description:
      'Add another fill or stroke on top of a shape or text layer (its base ones are node props "fill" and "stroke"). Example: {"id":"n3","kind":"stroke","paint":"#8295FF","width":12,"dash":[16,10]}. Animate with keyframe.set on paints.0.paint.color, paints.0.width, paints.0.dashOffset.',
    params: z.object({ id: Id, kind: z.enum(["fill", "stroke"]), index: z.number().int().min(0).optional().describe("Place in the extra paints, 0 = lowest. Default: on top"), paint: PaintInput.default({ type: "solid", color: "#8295FF" }), ...PaintLayerPatch.omit({ paint: true }).shape }),
    mutates: true,
    run: ({ doc }, { id, kind, index, paint, ...rest }) => {
      const n = getNode(doc, id);
      if (["group", "instance", "image"].includes(n.type)) throw new Error(`id: "${n.name}" is ${n.type === "group" ? "a" : "an"} ${n.type}, only shapes and text have fills and strokes`);
      if (n.paints.length >= 16) throw new Error("A layer holds at most 16 extra paints, remove one with paint.remove");
      if (kind === "fill" && Object.keys(rest).length) throw new Error(`"${Object.keys(rest)[0]}" does not apply to a fill, use kind "stroke"`);
      const at = Math.min(index ?? n.paints.length, n.paints.length);
      remapPaints(doc, id, (i) => (i >= at ? i + 1 : i));
      n.paints.splice(at, 0, PaintLayerSchema.parse({ kind, paint, ...rest }) as PaintLayer);
      return { index: at, paints: n.paints };
    },
  }),
  defineCommand({
    id: "paint.update",
    title: "Edit fill or stroke",
    description: 'Change an extra fill or stroke. Example: {"id":"n3","index":0,"props":{"width":4,"dash":[]}}.',
    params: z.object({ id: Id, index: z.number().int().min(0), props: PaintLayerPatch }),
    mutates: true,
    run: ({ doc }, p) => {
      const n = getNode(doc, p.id), layer = paintAt(n, p.index);
      const bad = layer.kind === "fill" && Object.keys(p.props).find((k) => k !== "paint");
      if (bad) throw new Error(`"${bad}" does not apply to a fill, only "paint" does`);
      Object.assign(layer, p.props);
      return { paints: n.paints };
    },
  }),
  defineCommand({
    id: "paint.remove",
    title: "Remove fill or stroke",
    description: "Remove an extra fill or stroke with its keyframes. The base ones are switched off with node.update (fill: null, stroke: null).",
    params: z.object({ id: Id, index: z.number().int().min(0) }),
    mutates: true,
    run: ({ doc }, p) => {
      const n = getNode(doc, p.id);
      paintAt(n, p.index);
      n.paints.splice(p.index, 1);
      remapPaints(doc, p.id, (i) => (i === p.index ? null : i > p.index ? i - 1 : i));
      return { paints: n.paints };
    },
  }),
  defineCommand({
    id: "paint.move",
    title: "Arrange fill or stroke",
    description: "Move an extra fill or stroke to another place in the list (0 = lowest). Its keyframes follow.",
    params: z.object({ id: Id, index: z.number().int().min(0), to: z.number().int().min(0) }),
    mutates: true,
    run: ({ doc }, p) => {
      const n = getNode(doc, p.id);
      paintAt(n, p.index);
      const order = n.paints.map((_, i) => i);
      const to = Math.min(p.to, order.length - 1);
      order.splice(to, 0, order.splice(p.index, 1)[0]!);
      n.paints = order.map((i) => n.paints[i]!);
      remapPaints(doc, p.id, (i) => (order.includes(i) ? order.indexOf(i) : null));
      return { index: to, paints: n.paints };
    },
  }),
  defineCommand({
    id: "node.updateMany",
    title: "Edit nodes",
    description: "Apply the same property patch to several nodes in one undo step.",
    params: z.object({ ids: z.array(Id).min(1), props: NodePatch }),
    mutates: true,
    run: ({ doc }, p) => {
      for (const id of p.ids) {
        applyPatch(getNode(doc, id), p.props);
        checkInstance(doc, getNode(doc, id));
      }
      return { ids: p.ids };
    },
  }),
  defineCommand({
    id: "node.get",
    title: "Get node",
    description: "Full node JSON plus its world bounds and world matrix.",
    params: z.object({ id: Id }),
    mutates: false,
    run: ({ doc }, p) => ({ node: getNode(doc, p.id), bounds: nodeBounds(doc, p.id), worldMatrix: worldMatrix(doc, p.id) }),
  }),
  defineCommand({
    id: "node.delete",
    title: "Delete",
    description: "Delete nodes (with their children and animation tracks). Instances of a deleted component stay as plain groups.",
    params: z.object({ ids: z.array(Id).min(1) }),
    mutates: true,
    run: ({ doc }, p) => {
      for (const id of p.ids) getNode(doc, id); // unknown ids are an error, before anything is removed
      // A listed child may already be gone with its listed parent.
      for (const id of p.ids) if (doc.nodes[id]) removeNode(doc, id);
      return { deleted: p.ids };
    },
  }),
  defineCommand({
    id: "node.duplicate",
    title: "Duplicate",
    description: "Copy nodes (and their animation tracks) right above the originals, optionally offset.",
    params: z.object({ ids: z.array(Id).min(1), offsetX: z.number().default(20), offsetY: z.number().default(20) }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const created: string[] = [];
      for (const id of p.ids) {
        const src = getNode(doc, id);
        const list = siblingsOf(doc, src);
        const newId = copySubtree(doc, id, src.parent, list.indexOf(id) + 1).get(id)!;
        const n = getNode(doc, newId);
        n.transform.x += p.offsetX;
        n.transform.y += p.offsetY;
        n.name = `${src.name} copy`;
        created.push(newId);
      }
      editor.state.selection = created;
      return { ids: created };
    },
  }),
  defineCommand({
    id: "node.reorder",
    title: "Arrange",
    description: "Move a node in its stacking order: up, down, top, bottom, or an explicit index (0 = bottom).",
    params: z.object({ id: Id, to: z.union([z.enum(["up", "down", "top", "bottom"]), z.number().int().min(0)]) }),
    mutates: true,
    run: ({ doc }, p) => {
      const list = siblingsOf(doc, getNode(doc, p.id));
      const i = list.indexOf(p.id);
      const to = p.to === "up" ? i + 1 : p.to === "down" ? i - 1 : p.to === "top" ? list.length - 1 : p.to === "bottom" ? 0 : p.to;
      reorderIn(list, p.id, to);
      return { index: list.indexOf(p.id) };
    },
  }),
  defineCommand({
    id: "node.reparent",
    title: "Move into group",
    description: "Move a node into a group (or to the root with parent null), keeping its position on screen.",
    params: z.object({ id: Id, parent: Id.nullable(), index: z.number().int().min(0).optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const n = getNode(doc, p.id);
      if (p.parent === p.id || (p.parent && isAncestor(doc, p.id, p.parent))) throw new Error("Cannot move a node into itself");
      const world = worldMatrix(doc, p.id);
      const list = siblingsOf(doc, n);
      list.splice(list.indexOf(p.id), 1);
      insertNode(doc, n, p.parent, p.index);
      keepWorld(doc, n, world);
      return { id: n.id, parent: n.parent };
    },
  }),
  defineCommand({
    id: "node.group",
    title: "Group",
    description: "Wrap nodes (siblings or not) in a new group placed where the topmost one was.",
    params: z.object({ ids: z.array(Id).min(1), name: z.string().optional() }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const first = getNode(doc, p.ids[p.ids.length - 1]!);
      const list = siblingsOf(doc, first);
      const g = makeNode(doc, "group", p.name ? { name: p.name } : {}) as GroupNode;
      insertNode(doc, g, first.parent, list.indexOf(first.id) + 1);
      const ordered: string[] = [];
      walkNodes(doc, (n) => p.ids.includes(n.id) && ordered.push(n.id));
      for (const id of ordered) {
        const n = getNode(doc, id);
        const world = worldMatrix(doc, id);
        const sib = siblingsOf(doc, n);
        sib.splice(sib.indexOf(id), 1);
        insertNode(doc, n, g.id);
        keepWorld(doc, n, world);
      }
      editor.state.selection = [g.id];
      return { id: g.id };
    },
  }),
  defineCommand({
    id: "node.ungroup",
    title: "Ungroup",
    description: "Dissolve a group, keeping its children where they are on screen.",
    params: z.object({ id: Id }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const g = getNode(doc, p.id);
      if (g.type !== "group") throw new Error(`"${p.id}" is not a group`);
      detachInstancesOf(doc, new Set([g.id]));
      const list = siblingsOf(doc, g);
      let at = list.indexOf(g.id);
      const kids = [...g.children];
      for (const id of kids) {
        const n = getNode(doc, id);
        const world = worldMatrix(doc, id);
        g.children.splice(g.children.indexOf(id), 1);
        insertNode(doc, n, g.parent, ++at);
        keepWorld(doc, n, world);
        n.opacity *= g.opacity;
      }
      removeNode(doc, g.id);
      editor.state.selection = kids;
      return { ids: kids };
    },
  }),

  // ---------- selection & playhead (view state, no undo) ----------
  defineCommand({
    id: "select.set",
    title: "Select",
    description: "Set the selection to these node ids (empty array clears it).",
    params: z.object({ ids: z.array(Id) }),
    mutates: false,
    run: ({ doc, editor }, p) => {
      editor.state.selection = p.ids.filter((id) => id in doc.nodes);
      return { selection: editor.state.selection };
    },
  }),
  defineCommand({
    id: "time.set",
    title: "Move playhead",
    description: "Move the timeline playhead (seconds).",
    params: z.object({ time: Time }),
    mutates: false,
    run: ({ editor }, p) => {
      editor.state.time = p.time;
      return { time: p.time };
    },
  }),

  // ---------- animations ----------
  defineCommand({
    id: "anim.new",
    title: "New animation",
    description: "Create a timeline (animation clip) and make it active. loop: none, loop or pingpong.",
    params: z.object({ name: z.string().default("Animation"), duration: z.number().positive().default(2), loop: z.enum(["none", "loop", "pingpong"]).default("loop") }),
    mutates: true,
    run: ({ doc }, p) => {
      const a = { id: nextId(doc, "a"), name: p.name, duration: p.duration, loop: p.loop, tracks: [] };
      doc.animations.push(a);
      doc.activeAnimation = a.id;
      return { id: a.id };
    },
  }),
  defineCommand({
    id: "anim.update",
    title: "Animation settings",
    description: "Rename an animation or change its duration / loop mode.",
    params: z.object({ id: Id.optional(), name: z.string().optional(), duration: z.number().positive().optional(), loop: z.enum(["none", "loop", "pingpong"]).optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const a = getAnimation(doc, p.id);
      if (p.name !== undefined) a.name = p.name;
      if (p.duration !== undefined) a.duration = p.duration;
      if (p.loop !== undefined) a.loop = p.loop;
      return { id: a.id };
    },
  }),
  defineCommand({
    id: "anim.delete",
    title: "Delete animation",
    description: "Delete an animation clip.",
    params: z.object({ id: Id }),
    mutates: true,
    run: ({ doc }, p) => {
      const a = getAnimation(doc, p.id);
      doc.animations = doc.animations.filter((x) => x !== a);
      for (const sm of doc.stateMachines) for (const st of sm.states) if (st.animation === a.id) st.animation = null;
      for (const n of Object.values(doc.nodes)) if (n.type === "instance" && n.animation === a.id) n.animation = null;
      if (doc.activeAnimation === a.id) doc.activeAnimation = doc.animations[0]?.id ?? null;
      return { deleted: a.id };
    },
  }),
  defineCommand({
    id: "anim.select",
    title: "Switch animation",
    description: "Make an animation the active one (by id or name).",
    params: z.object({ id: Id }),
    mutates: true,
    run: ({ doc }, p) => {
      doc.activeAnimation = getAnimation(doc, p.id).id;
      return { active: doc.activeAnimation };
    },
  }),
  defineCommand({
    id: "keyframe.set",
    title: "Set keyframe",
    description: `Add or replace a keyframe. value defaults to the node's current rest value. Common props: ${ANIMATABLE_PROPS.join(", ")}; any numeric or colour path works (e.g. fill.stops.0.color). ease controls the curve to the next key. Example: {"nodeId":"n1","prop":"transform.x","time":1,"value":800,"ease":"easeInOut"}.`,
    params: z.object({ nodeId: Id, prop: z.string().min(1), time: Time, value: z.unknown().optional(), ease: EaseSchema.default("easeInOut"), animation: Id.optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const anim = getAnimation(doc, p.animation);
      const track = putKey(doc, anim, p.nodeId, p.prop, { time: p.time, value: p.value, ease: p.ease });
      return { animation: anim.id, keys: track.keys.length };
    },
  }),
  defineCommand({
    id: "keyframe.delete",
    title: "Delete keyframe",
    description: "Remove the keyframe at this time (removes the track when it becomes empty).",
    params: z.object({ nodeId: Id, prop: z.string(), time: Time, animation: Id.optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const anim = getAnimation(doc, p.animation);
      const track = anim.tracks.find((t) => t.nodeId === p.nodeId && t.prop === p.prop);
      if (!track) throw new Error(`No track ${p.nodeId}.${p.prop}`);
      const before = track.keys.length;
      track.keys = track.keys.filter((k) => Math.abs(k.time - p.time) > 1e-6);
      if (track.keys.length === before) throw new Error(`No keyframe at ${p.time}s on ${p.nodeId}.${p.prop}`);
      if (track.keys.length === 0) anim.tracks = anim.tracks.filter((t) => t !== track);
      return { keys: track.keys.length };
    },
  }),
  defineCommand({
    id: "keyframe.setEase",
    title: "Set easing",
    description: "Change the easing of a keyframe (curve towards the next key).",
    params: z.object({ nodeId: Id, prop: z.string(), time: Time, ease: EaseSchema, animation: Id.optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const track = getAnimation(doc, p.animation).tracks.find((t) => t.nodeId === p.nodeId && t.prop === p.prop);
      const key = track?.keys.find((k) => Math.abs(k.time - p.time) < 1e-6);
      if (!key) throw new Error(`No keyframe at ${p.time}s on ${p.nodeId}.${p.prop}`);
      key.ease = p.ease;
      return { ok: true };
    },
  }),
  defineCommand({
    id: "keyframe.move",
    title: "Move keyframe",
    description: "Move a keyframe to another time.",
    params: z.object({ nodeId: Id, prop: z.string(), time: Time, to: Time, animation: Id.optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const anim = getAnimation(doc, p.animation);
      const track = anim.tracks.find((t) => t.nodeId === p.nodeId && t.prop === p.prop);
      const key = track?.keys.find((k) => Math.abs(k.time - p.time) < 1e-6);
      if (!track || !key) throw new Error(`No keyframe at ${p.time}s on ${p.nodeId}.${p.prop}`);
      track.keys = track.keys.filter((k) => k !== key);
      upsertKey(track, { ...key, time: p.to });
      if (p.to > anim.duration) anim.duration = p.to;
      return { ok: true };
    },
  }),
  defineCommand({
    id: "keyframe.copy",
    title: "Copy keyframes",
    description: "Read keyframes as a clip for keyframe.paste. keys lists {nodeId, prop, time}; or give nodeId (optionally prop) for all keys of a layer.",
    params: z.object({ keys: z.array(z.object({ nodeId: Id, prop: z.string(), time: Time })).min(1).optional(), nodeId: Id.optional(), prop: z.string().optional(), animation: Id.optional() }),
    mutates: false,
    run: ({ doc }, p) => {
      const anim = getAnimation(doc, p.animation);
      if (!p.keys && !p.nodeId) throw new Error("keys: give a list of {nodeId, prop, time}, or a nodeId to copy all its keyframes");
      const found = p.keys
        ? p.keys.map((r) => {
            const key = anim.tracks.find((t) => t.nodeId === r.nodeId && t.prop === r.prop)?.keys.find((k) => Math.abs(k.time - r.time) < 1e-6);
            if (!key) throw new Error(`No keyframe at ${r.time}s on ${r.nodeId}.${r.prop}`);
            return { nodeId: r.nodeId, prop: r.prop, ...clone(key) };
          })
        : anim.tracks.filter((t) => t.nodeId === p.nodeId && (p.prop === undefined || t.prop === p.prop)).flatMap((t) => t.keys.map((k) => ({ nodeId: t.nodeId, prop: t.prop, ...clone(k) })));
      if (!found.length) throw new Error(`nodeId: ${p.nodeId}${p.prop ? `.${p.prop}` : ""} has no keyframes in "${anim.name}"`);
      const start = Math.min(...found.map((k) => k.time));
      return { clip: { format: "anima-keys" as const, keys: found.map((k) => ({ ...k, time: +(k.time - start).toFixed(6) })) } };
    },
  }),
  defineCommand({
    id: "keyframe.paste",
    title: "Paste keyframes",
    description:
      "Paste a clip from keyframe.copy so its first key lands on time (default: the playhead). Without nodeIds the keys go back to their own layers; with nodeIds a clip of one layer goes to each of them, and a clip of several layers needs the same number, in order. Properties a target does not have are skipped. The animation grows when needed.",
    params: z.object({ clip: KeyClip, time: Time.optional(), nodeIds: z.array(Id).min(1).optional(), animation: Id.optional() }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const anim = getAnimation(doc, p.animation);
      const from = [...new Set(p.clip.keys.map((k) => k.nodeId))];
      if (p.nodeIds && from.length > 1 && from.length !== p.nodeIds.length) throw new Error(`nodeIds: the clip has keys of ${from.length} layers, give ${from.length} ids or leave nodeIds out`);
      const start = p.time ?? editor.state.time;
      const keys: { nodeId: string; prop: string; time: number }[] = [];
      const skipped = new Set<string>();
      for (const k of p.clip.keys) {
        const targets = !p.nodeIds ? [k.nodeId] : from.length > 1 ? [p.nodeIds[from.indexOf(k.nodeId)]!] : p.nodeIds;
        for (const nodeId of targets) {
          const node = getNode(doc, nodeId);
          const current = getProp(node, k.prop);
          if (current === undefined || typeof current !== typeof k.value || (Array.isArray(current) !== Array.isArray(k.value))) {
            skipped.add(`${nodeId}.${k.prop}`);
            continue;
          }
          const time = +(start + k.time).toFixed(4);
          putKey(doc, anim, nodeId, k.prop, { time, value: clone(k.value), ease: k.ease });
          keys.push({ nodeId, prop: k.prop, time });
        }
      }
      if (!keys.length) throw new Error(`nodeIds: none of these layers has ${[...new Set(p.clip.keys.map((k) => k.prop))].join(", ")}`);
      return { animation: anim.id, keys, ...(skipped.size ? { skipped: [...skipped] } : {}) };
    },
  }),
  defineCommand({
    id: "track.delete",
    title: "Delete track",
    description: "Remove all keyframes of one property.",
    params: z.object({ nodeId: Id, prop: z.string(), animation: Id.optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const anim = getAnimation(doc, p.animation);
      anim.tracks = anim.tracks.filter((t) => !(t.nodeId === p.nodeId && t.prop === p.prop));
      return { ok: true };
    },
  }),
  defineCommand({
    id: "anim.evaluate",
    title: "Evaluate animation",
    description: "Animated property values at a time: one node (nodeId) or every animated track.",
    params: z.object({ time: z.number().finite(), nodeId: Id.optional(), animation: Id.optional() }),
    mutates: false,
    run: ({ doc }, p) => {
      const d = evaluate(doc, p.time, p.animation);
      if (p.nodeId) return { node: getNode(d, p.nodeId), bounds: nodeBounds(d, p.nodeId) };
      const anim = getAnimation(doc, p.animation);
      return {
        time: p.time,
        values: anim.tracks.map((t) => ({ nodeId: t.nodeId, prop: t.prop, value: getProp(d.nodes[t.nodeId], t.prop) })),
      };
    },
  }),

  // ---------- history ----------
  defineCommand({
    id: "history.undo",
    title: "Undo",
    description: "Undo the last change.",
    params: z.object({}),
    mutates: false,
    run: ({ editor }) => ({ undone: editor.undo(), history: editor.history() }),
  }),
  defineCommand({
    id: "history.redo",
    title: "Redo",
    description: "Redo the last undone change.",
    params: z.object({}),
    mutates: false,
    run: ({ editor }) => ({ redone: editor.redo(), history: editor.history() }),
  }),
  defineCommand({
    id: "history.list",
    title: "History",
    description: "Labels of the undo and redo stacks.",
    params: z.object({}),
    mutates: false,
    run: ({ editor }) => editor.history(),
  }),

  // ---------- export (pure, returns data) ----------
  defineCommand({
    id: "export.svg",
    title: "Export SVG",
    description: "Static SVG markup of the frame at `time` seconds.",
    params: z.object({ time: z.number().finite().default(0), animation: Id.optional(), artboard: Id.optional() }),
    mutates: false,
    run: ({ doc }, p) => ({ svg: exportSvg(withArtboard(doc, p.artboard), p.time, p.animation) }),
  }),
  defineCommand({
    id: "export.lottie",
    title: "Export Lottie",
    description: "Lottie (Bodymovin) JSON of an animation, playable by lottie-web, lottie-ios, lottie-android and Skottie.",
    params: z.object({ animation: Id.optional(), artboard: Id.optional() }),
    mutates: false,
    run: ({ doc }, p) => {
      const warnings: string[] = [];
      const lottie = exportLottie(withArtboard(doc, p.artboard), p.animation, warnings);
      return { lottie, warnings: [...new Set(warnings)] };
    },
  }),
];

/** After reparenting, rewrite a node's local transform so its world placement is unchanged. */
function keepWorld(doc: AnimaDocument, node: AnimaNode, world: Mat): void {
  const parentWorld: Mat = node.parent ? worldMatrix(doc, node.parent) : [1, 0, 0, 1, 0, 0];
  const local = multiply(invert(parentWorld), world);
  const t = node.transform;
  const sx = Math.hypot(local[0], local[1]);
  const det = local[0] * local[3] - local[1] * local[2];
  const sy = det / (sx || 1);
  const rotation = (Math.atan2(local[1], local[0]) * 180) / Math.PI;
  // Solve the translation so that origin stays the pivot.
  const probe = localMatrix({ ...t, x: 0, y: 0, rotation, scaleX: sx, scaleY: sy });
  const o = apply(local, 0, 0);
  t.rotation = +rotation.toFixed(6);
  t.scaleX = +sx.toFixed(6);
  t.scaleY = +sy.toFixed(6);
  t.x = o.x - probe[4];
  t.y = o.y - probe[5];
}

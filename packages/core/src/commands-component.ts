import { z } from "zod";
import { evaluate } from "./animation.js";
import { checkInstance } from "./commands.js";
import { clone, detachInstancesOf, getNode, insertNode, isAncestor, makeNode } from "./doc.js";
import { defineCommand, type CommandDef } from "./editor.js";
import { apply, invert, localMatrix, nodeBounds, worldMatrix } from "./geometry.js";
import { detachInstance, instancesOf } from "./instances.js";
import { getProp } from "./props.js";
import { ColorSchema } from "./schema.js";
import type { AnimaDocument, GroupNode, InstanceNode } from "./types.js";

const Id = z.string().min(1);

function main(doc: AnimaDocument, ref: string): GroupNode {
  const all = Object.values(doc.nodes).filter((n): n is GroupNode => n.type === "group" && n.component);
  const hit = all.find((n) => n.id === ref) ?? all.find((n) => n.name === ref);
  if (!hit) throw new Error(`component: no component "${ref}". ${all.length ? `Available: ${all.map((n) => `${n.id} "${n.name}"`).join(", ")}` : "Run component.create first"}`);
  return hit;
}

function instance(doc: AnimaDocument, id: string): InstanceNode {
  const n = getNode(doc, id);
  if (n.type !== "instance") throw new Error(`id: "${id}" is a ${n.type}, not an instance`);
  return n;
}

/** Move a group's pivot to the centre of its content without moving the picture, so x/y mean its centre. */
function centrePivot(doc: AnimaDocument, g: GroupNode): void {
  const b = nodeBounds(doc, g.id);
  if (!b) return;
  const local = apply(invert(worldMatrix(doc, g.id)), b.x + b.width / 2, b.y + b.height / 2);
  const at = apply(localMatrix(g.transform), local.x, local.y);
  Object.assign(g.transform, { x: at.x, y: at.y, originX: local.x, originY: local.y });
}

export const componentCommands: CommandDef[] = [
  defineCommand({
    id: "component.create",
    title: "Create component",
    description: "Turn layers into a reusable component. One plain group becomes the main itself; anything else is wrapped in a new group. Edit the main and every instance follows. Then use component.place.",
    params: z.object({ ids: z.array(Id).min(1), name: z.string().min(1).optional() }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const only = p.ids.length === 1 ? getNode(doc, p.ids[0]!) : null;
      if (only?.type === "group" && only.component) throw new Error(`ids: "${only.id}" is already a component. Use component.place to add an instance`);
      // Motion on the group itself has to sit inside the component to be repeated by its instances.
      const moves = only && doc.animations.some((a) => a.tracks.some((t) => t.nodeId === only.id));
      let g: GroupNode;
      if (only?.type === "group" && !moves) g = only;
      else {
        const top = p.ids.map((id) => getNode(doc, id)).filter((n) => !p.ids.some((o) => o !== n.id && isAncestor(doc, o, n.id)));
        const parent = top[0]!.parent;
        if (top.some((n) => n.parent !== parent)) throw new Error("ids: layers must share the same parent. Run node.group first");
        const list = parent ? (getNode(doc, parent) as GroupNode).children : doc.root;
        const order = top.map((n) => n.id).sort((a, b) => list.indexOf(a) - list.indexOf(b));
        g = makeNode(doc, "group", { name: only?.name ?? "Component" }) as GroupNode;
        insertNode(doc, g, parent, list.indexOf(order[order.length - 1]!) + 1);
        for (const id of order) {
          const n = getNode(doc, id);
          list.splice(list.indexOf(id), 1);
          insertNode(doc, n, g.id);
        }
        // The new group sits at the parent's origin, so its children keep their coordinates and keyframes.
      }
      centrePivot(doc, g);
      if (p.name) g.name = p.name;
      g.component = true;
      editor.state.selection = [g.id];
      return { id: g.id, name: g.name };
    },
  }),
  defineCommand({
    id: "component.list",
    title: "Components",
    description: "Components in the document with their layers (ids for component.override) and instances.",
    params: z.object({}),
    mutates: false,
    run: ({ doc }) => {
      const layers = (id: string): unknown[] => {
        const n = doc.nodes[id]!;
        return [{ id, type: n.type, name: n.name }, ...(n.type === "group" ? n.children.flatMap(layers) : [])];
      };
      return {
        components: Object.values(doc.nodes).flatMap((n) => (n.type === "group" && n.component ? [{ id: n.id, name: n.name, layers: n.children.flatMap(layers), instances: instancesOf(doc, n.id) }] : [])),
      };
    },
  }),
  defineCommand({
    id: "component.place",
    title: "Place instance",
    description:
      'Add an instance of a component (id or name), centred on x,y (default: next to the main). The motion inside follows the playing animation; delay (seconds) staggers copies and wraps in loops, speed multiplies, animation (id or name) plays another one. Example: {"component":"n5","x":300,"y":200,"delay":0.2}.',
    params: z.object({
      component: Id,
      x: z.number().finite().optional(),
      y: z.number().finite().optional(),
      parent: Id.nullable().optional(),
      name: z.string().optional(),
      delay: z.number().finite().default(0),
      speed: z.number().positive().default(1),
      animation: Id.nullable().default(null),
    }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const m = main(doc, p.component);
      const b = nodeBounds(doc, m.id);
      const count = instancesOf(doc, m.id).length + 1;
      const n = makeNode(doc, "instance", {
        name: p.name ?? `${m.name} ${count + 1}`,
        source: m.id,
        delay: p.delay,
        speed: p.speed,
        animation: p.animation,
        transform: { ...m.transform, x: p.x ?? m.transform.x + (b?.width ?? 0) + 24, y: p.y ?? m.transform.y },
      });
      insertNode(doc, n, p.parent === undefined ? m.parent : p.parent);
      checkInstance(doc, n);
      editor.state.selection = [n.id];
      return { id: n.id };
    },
  }),
  defineCommand({
    id: "component.override",
    title: "Override in instance",
    description:
      'Fix one property of one layer inside an instance, for example its text or colour. nodeId is the layer id inside the main (component.list shows them); value null removes the override. Example: {"id":"n9","nodeId":"n3","prop":"text","value":"Buy"}.',
    params: z.object({ id: Id, nodeId: Id, prop: z.string().min(1), value: z.union([z.string(), z.number().finite(), z.boolean(), z.null()]) }),
    mutates: true,
    run: ({ doc }, p) => {
      const n = instance(doc, p.id);
      const layer = getNode(doc, p.nodeId);
      if (!isAncestor(doc, n.source, layer.id)) throw new Error(`nodeId: "${p.nodeId}" is not a layer of component "${n.source}". Run component.list to see its layers`);
      if (["id", "type", "parent", "children", "component", "source", "overrides"].includes(p.prop.split(".")[0]!)) throw new Error(`prop: "${p.prop}" cannot be overridden`);
      const current = getProp(layer, p.prop);
      if (p.value !== null) {
        if (current === undefined || current === null || typeof current === "object") throw new Error(`prop: a ${layer.type} has no single value at "${p.prop}". Use a path such as text, fill.color, opacity or transform.x`);
        if (typeof current !== typeof p.value) throw new Error(`value: "${p.prop}" needs a ${typeof current}`);
        if (/(^|\.)color$/.test(p.prop) && !ColorSchema.safeParse(p.value).success) throw new Error(`value: "${p.prop}" needs a colour like #3a2cff`);
        (n.overrides[layer.id] ??= {})[p.prop] = p.value;
      } else if (n.overrides[layer.id]) {
        delete n.overrides[layer.id]![p.prop];
        if (!Object.keys(n.overrides[layer.id]!).length) delete n.overrides[layer.id];
      }
      return { overrides: clone(n.overrides) };
    },
  }),
  defineCommand({
    id: "component.detach",
    title: "Detach instance",
    description: "Turn an instance into an ordinary group with its own layers and keyframes. The picture does not change.",
    params: z.object({ id: Id }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      instance(doc, p.id);
      detachInstance(doc, p.id, (d, t, a) => evaluate(d, t, a.id));
      editor.state.selection = [p.id];
      return { id: p.id, children: (doc.nodes[p.id] as GroupNode).children };
    },
  }),
  defineCommand({
    id: "component.release",
    title: "Turn back into group",
    description: "Make a component an ordinary group again. Its instances become groups too and keep their look.",
    params: z.object({ id: Id }),
    mutates: true,
    run: ({ doc }, p) => {
      const m = main(doc, p.id);
      const detached = detachInstancesOf(doc, new Set([m.id]));
      m.component = false;
      return { id: m.id, detached };
    },
  }),
];

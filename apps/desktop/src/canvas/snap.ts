import { nodeBounds, type AnimaDocument, type Bounds, type GroupNode } from "@kinetra/core";

export interface Guide {
  axis: "x" | "y";
  at: number; // world coordinate of the line
}

export interface SnapTargets {
  xs: number[];
  ys: number[];
  /** Grid step in document units, when the grid is shown. */
  grid?: number;
}

/** Spacing of the grid at a zoom level: coarser as you zoom out so lines never crowd. */
export function gridStep(zoom: number): number {
  let step = 10;
  while (step * zoom < 12) step *= step.toString()[0] === "2" ? 2.5 : 2;
  return step;
}

/** Edges and centres of the artboard, of visible top-level layers, and of the layers next to a nested one. */
export function snapTargets(doc: AnimaDocument, exclude: string[], grid?: number): SnapTargets {
  const xs = [0, doc.width / 2, doc.width];
  const ys = [0, doc.height / 2, doc.height];
  const skip = new Set(exclude);
  const lists = [doc.root];
  for (const id of exclude)
    for (let p = doc.nodes[id]?.parent; p; p = doc.nodes[p]?.parent ?? null) {
      if (skip.has(p)) break;
      // A group changes size with the layer being dragged inside it, so it is no fixed target.
      skip.add(p);
      lists.push((doc.nodes[p] as GroupNode).children);
    }
  for (const id of lists.flat()) {
    const n = doc.nodes[id];
    if (!n || !n.visible || skip.has(id)) continue;
    const b = nodeBounds(doc, id);
    if (!b) continue;
    xs.push(b.x, b.x + b.width / 2, b.x + b.width);
    ys.push(b.y, b.y + b.height / 2, b.y + b.height);
  }
  return { xs, ys, grid };
}

/** Closest target for any of the values. Layers and the artboard win over the grid. */
function pick(vals: number[], targets: number[], grid: number | undefined, tol: number): { d: number; at: number | null } | null {
  let best: { d: number; at: number | null } | null = null;
  const consider = (d: number, at: number | null) => {
    if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d) - 1e-9)) best = { d, at };
  };
  for (const v of vals) for (const at of targets) consider(at - v, at);
  if (!best && grid) for (const v of vals) consider(Math.round(v / grid) * grid - v, null);
  return best;
}

export interface Snap {
  dx: number;
  dy: number;
  guides: Guide[];
}

const result = (bx: ReturnType<typeof pick>, by: ReturnType<typeof pick>): Snap => {
  const guides: Guide[] = [];
  if (bx && bx.at !== null) guides.push({ axis: "x", at: bx.at });
  if (by && by.at !== null) guides.push({ axis: "y", at: by.at });
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, guides };
};

/** Best correction (dx, dy) that lands the moving box on a target within `tol` world units. */
export function snapBox(box: Bounds, t: SnapTargets, tol: number): Snap {
  return result(pick([box.x, box.x + box.width / 2, box.x + box.width], t.xs, t.grid, tol), pick([box.y, box.y + box.height / 2, box.y + box.height], t.ys, t.grid, tol));
}

/** The same for one point: a resize handle or a corner being drawn. */
export function snapPoint(p: { x: number; y: number }, t: SnapTargets, tol: number, axes = { x: true, y: true }): Snap {
  return result(axes.x ? pick([p.x], t.xs, t.grid, tol) : null, axes.y ? pick([p.y], t.ys, t.grid, tol) : null);
}

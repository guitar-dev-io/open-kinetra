import { describe, expect, it } from "vitest";
import { createEditor } from "@kinetra/core";
import { gridStep, snapBox, snapPoint, snapTargets } from "../src/canvas/snap";

describe("snapping", () => {
  const ed = createEditor();
  const add = (x: number, w: number) => ed.execute<{ id: string }>("node.add", { type: "rect", props: { width: w, height: 40, transform: { x, y: 100 } } }).id;
  const a = add(200, 100), b = add(500, 60), c = add(800, 40);
  const g = ed.execute<{ id: string }>("node.group", { ids: [a, b] }).id;

  it("offers siblings of a nested layer but not the group around it", () => {
    const t = snapTargets(ed.doc, [a]);
    expect(t.xs).toEqual([0, 540, 1080, 780, 800, 820, 470, 500, 530]);
    expect(snapTargets(ed.doc, [g]).xs).toEqual([0, 540, 1080, 780, 800, 820]);
    expect(c).toBeTruthy();
  });

  it("prefers layers to the grid and shows guides only for layers", () => {
    const t = { xs: [103], ys: [], grid: 10 };
    expect(snapPoint({ x: 101, y: 48 }, t, 6)).toEqual({ dx: 2, dy: 2, guides: [{ axis: "x", at: 103 }] });
    expect(snapPoint({ x: 101, y: 48 }, t, 6, { x: false, y: true })).toEqual({ dx: 0, dy: 2, guides: [] });
    expect(snapBox({ x: 11, y: 0, width: 30, height: 10 }, { xs: [], ys: [], grid: 10 }, 3).dx).toBe(-1);
  });

  it("spaces the grid by zoom", () => {
    expect([2, 1, 0.5, 0.2].map(gridStep)).toEqual([10, 20, 50, 100]);
  });
});

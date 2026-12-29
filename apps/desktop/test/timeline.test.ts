import { describe, expect, it } from "vitest";
import { createEditor, type Animation } from "@kinetra/core";
import { buildRows, curvePath, curvesOf, dragHandle, handlesOf, legalValue, moveKeys, valueRange, valueTicks, parseTimecode, rulerSteps, timecode } from "../src/timeline";

function scene() {
  const ed = createEditor();
  ed.execute("node.add", { type: "rect" });
  ed.execute("node.add", { type: "ellipse" });
  ed.execute("anim.new", { duration: 2 });
  const key = (nodeId: string, prop: string, time: number) => ed.execute("keyframe.set", { nodeId, prop, time });
  key("n1", "transform.x", 0);
  key("n1", "transform.x", 1);
  key("n1", "transform.y", 1);
  key("n1", "opacity", 0.5);
  return ed;
}
const anim = (ed: ReturnType<typeof scene>): Animation => ed.doc.animations[0]!;

describe("timeline rows", () => {
  it("folds X and Y into one Position row and expands on demand", () => {
    const ed = scene();
    const rows = buildRows(ed.doc, anim(ed), [], {});
    expect(rows.map((r) => r.label)).toEqual(["Position", "Opacity"]);
    expect(rows[0]).toMatchObject({ props: ["transform.x", "transform.y"], times: [0, 1], expandable: true });
    const open = buildRows(ed.doc, anim(ed), [], { [rows[0]!.key]: true });
    expect(open.map((r) => r.label)).toEqual(["Position", "Position X", "Position Y", "Opacity"]);
  });
  it("shows a selected layer that has no keys yet", () => {
    const ed = scene();
    expect(buildRows(ed.doc, anim(ed), ["n2"], {})[0]).toMatchObject({ nodeId: "n2", props: [] });
  });
});

describe("moving keys", () => {
  const x = (time: number) => ({ nodeId: "n1", prop: "transform.x", time });
  it("moves the leading key first so a group never overwrites itself", () => {
    const ed = scene();
    const steps = moveKeys(anim(ed), [x(0), x(1)], 1)!;
    expect(steps.map((s) => s.from.time)).toEqual([1, 0]);
    for (const s of steps) ed.execute("keyframe.move", { nodeId: s.from.nodeId, prop: s.from.prop, time: s.from.time, to: s.to }, { historyKey: "k" });
    expect(anim(ed).tracks[0]!.keys.map((k) => k.time)).toEqual([1, 2]);
    ed.undo();
    expect(anim(ed).tracks[0]!.keys.map((k) => k.time)).toEqual([0, 1]);
  });
  it("refuses to land on an unselected key or leave the animation", () => {
    const ed = scene();
    expect(moveKeys(anim(ed), [x(0)], 1)).toBeNull();
    expect(moveKeys(anim(ed), [x(0)], -0.1)).toBeNull();
    expect(moveKeys(anim(ed), [x(1)], 1.5)).toBeNull();
  });
});

describe("time", () => {
  it("formats and parses timecode", () => {
    expect(timecode(1.2)).toBe("00:01.20");
    expect(timecode(59.999)).toBe("01:00.00");
    expect(parseTimecode("1:02.5", 60)).toBe(62.5);
    expect(parseTimecode(".5s", 60)).toBe(0.5);
    expect(parseTimecode("90f", 60)).toBe(1.5);
    expect(parseTimecode("soon", 60)).toBeNull();
  });
  it("keeps ruler labels apart and shows frames when zoomed in", () => {
    for (const px of [2, 20, 100, 500, 4000]) expect(rulerSteps(px, 60)[0] * px).toBeGreaterThanOrEqual(64);
    expect(rulerSteps(600, 60)[1]).toBeCloseTo(1 / 60);
  });
});

describe("graph editor", () => {
  const keys = [{ time: 0, value: 0, ease: "easeInOut" as const }, { time: 2, value: 100, ease: "hold" as const }, { time: 3, value: 50, ease: "linear" as const }];

  it("lists number tracks only", () => {
    const ed = scene();
    ed.execute("keyframe.set", { nodeId: "n1", prop: "fill.color", time: 0, value: "#ff0000" });
    expect(curvesOf(anim(ed), ["n1"]).map((c) => c.prop)).toEqual(["transform.x", "transform.y", "opacity"]);
    expect(curvesOf(anim(ed), ["n2"])).toEqual([]);
  });

  it("puts handles where the easing says, and none on holds or the last key", () => {
    expect(handlesOf(keys, 0)).toEqual({ out: [0.84, 0], in: [1.16, 100] });
    expect(handlesOf(keys, 1)).toBeNull();
    expect(handlesOf(keys, 2)).toBeNull();
  });

  it("turns a dragged handle into an easing, inside legal bounds", () => {
    expect(dragHandle(keys, 0, "out", 1, 50)).toEqual({ cubic: [0.5, 0.5, 0.58, 1] });
    expect(dragHandle(keys, 0, "in", 9, 900)).toEqual({ cubic: [0.42, 0, 1, 3] });
    expect(dragHandle(keys, 1, "out", 1, 50)).toBeNull();
  });

  it("draws exact beziers and steps", () => {
    const id = (v: number) => v;
    expect(curvePath(keys, 4, id, id)).toBe("M0 0L0 0C0.84 0 1.16 100 2 100L3 100L3 50L4 50");
  });

  it("fits overshoot and picks round gridlines", () => {
    const [lo, hi] = valueRange([{ nodeId: "a", prop: "opacity", keys: [{ time: 0, value: 0, ease: "backOut" }, { time: 1, value: 10, ease: "linear" }] }]);
    expect(lo).toBeLessThan(0);
    expect(hi).toBeGreaterThan(10.9);
    expect(valueTicks(-12, 112, 5)).toEqual([0, 50, 100]);
    expect(valueRange([{ nodeId: "a", prop: "opacity", keys: [{ time: 0, value: 1, ease: "linear" }] }])).toEqual([0.5, 1.5]);
  });

  it("keeps dragged values legal", () => {
    expect(legalValue("opacity", 1.3, 0.01)).toBe(1);
    expect(legalValue("width", -4, 1)).toBe(0);
    expect(legalValue("transform.x", 123.456, 0.5)).toBe(123.5);
  });
});

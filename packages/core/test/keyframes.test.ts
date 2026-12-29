import { describe, expect, it } from "vitest";
import { createEditor } from "../src/index.js";

function setup() {
  const ed = createEditor();
  const add = (type: string) => ed.execute<{ id: string }>("node.add", { type }).id;
  const a = add("rect"), b = add("rect"), t = add("text");
  ed.execute("anim.new", { duration: 2 });
  ed.execute("keyframe.set", { nodeId: a, prop: "transform.x", time: 0.5, value: 10, ease: "backOut" });
  ed.execute("keyframe.set", { nodeId: a, prop: "transform.x", time: 1, value: 90 });
  ed.execute("keyframe.set", { nodeId: a, prop: "width", time: 1, value: 50 });
  const track = (nodeId: string, prop: string) => ed.doc.animations[0]!.tracks.find((x) => x.nodeId === nodeId && x.prop === prop)?.keys;
  return { ed, a, b, t, track };
}

describe("copy and paste keyframes", () => {
  it("repeats a move later, keeping values and easing, and grows the clip", () => {
    const { ed, a, track } = setup();
    const { clip } = ed.execute<{ clip: object }>("keyframe.copy", { nodeId: a, prop: "transform.x" });
    ed.execute("keyframe.paste", { clip, time: 2 });
    expect(track(a, "transform.x")).toMatchObject([{ time: 0.5 }, { time: 1 }, { time: 2, value: 10, ease: "backOut" }, { time: 2.5, value: 90 }]);
    expect(ed.doc.animations[0]!.duration).toBe(2.5);
    ed.undo();
    expect(track(a, "transform.x")).toHaveLength(2);
  });

  it("pastes at the playhead onto other layers and skips what they do not have", () => {
    const { ed, a, b, t, track } = setup();
    const { clip } = ed.execute<{ clip: object }>("keyframe.copy", { nodeId: a });
    const r = ed.execute<{ skipped: string[] }>("keyframe.paste", { clip, nodeIds: [b, t] });
    expect(track(b, "transform.x")).toMatchObject([{ time: 0, value: 10 }, { time: 0.5, value: 90 }]);
    expect(track(b, "width")).toHaveLength(1);
    expect(track(t, "transform.x")).toHaveLength(2);
    expect(r.skipped).toEqual([`${t}.width`]);
  });

  it("names the field and the fix when it cannot", () => {
    const { ed, a, b, t } = setup();
    expect(() => ed.execute("keyframe.copy", {})).toThrow(/keys: give a list/);
    expect(() => ed.execute("keyframe.copy", { nodeId: b })).toThrow(/has no keyframes/);
    const { clip } = ed.execute<{ clip: object }>("keyframe.copy", { keys: [{ nodeId: a, prop: "width", time: 1 }] });
    expect(() => ed.execute("keyframe.paste", { clip, nodeIds: [t] })).toThrow(/none of these layers has width/);
  });
});

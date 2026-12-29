import { describe, expect, it } from "vitest";
import { createEditor, evaluate, exportLottie, exportSvg, parseLottie } from "../src/index.js";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function setup() {
  const ed = createEditor();
  const id = (ed.execute("node.add", { type: "rect", props: { stroke: { width: 4, dash: [12, 8] } } }) as Any).id as string;
  return { ed, id };
}

describe("dashes and extra paints", () => {
  it("adds, edits, moves and removes paints, and keyframes follow", () => {
    const { ed, id } = setup();
    ed.execute("anim.new", {});
    ed.execute("paint.add", { id, kind: "fill", paint: "#00ff0080" });
    ed.execute("paint.add", { id, kind: "stroke", paint: "#0000ff", width: 10 });
    ed.execute("keyframe.set", { nodeId: id, prop: "paints.1.width", time: 0, value: 0, ease: "linear" });
    ed.execute("keyframe.set", { nodeId: id, prop: "paints.1.width", time: 1, value: 20 });
    expect((evaluate(ed.doc, 0.5).nodes[id]!.paints[1] as Any).width).toBe(10);
    ed.execute("paint.move", { id, index: 1, to: 0 });
    expect(ed.doc.animations[0]!.tracks[0]!.prop).toBe("paints.0.width");
    ed.execute("paint.remove", { id, index: 1 });
    expect(ed.doc.nodes[id]!.paints).toHaveLength(1);
    ed.execute("paint.remove", { id, index: 0 });
    expect(ed.doc.animations[0]!.tracks).toHaveLength(0);
    ed.undo();
    expect(ed.doc.animations[0]!.tracks).toHaveLength(1);
  });

  it("explains wrong input", () => {
    const { ed, id } = setup();
    expect(() => ed.execute("paint.update", { id, index: 3, props: {} })).toThrow(/index: .*0 extra paints/);
    expect(() => ed.execute("paint.add", { id, kind: "fill", width: 3 })).toThrow(/"width" does not apply to a fill/);
    const g = (ed.execute("node.add", { type: "group" }) as Any).id;
    expect(() => ed.execute("paint.add", { id: g, kind: "fill" })).toThrow(/only shapes and text/);
  });

  it("fills in the new fields of older documents", () => {
    const { ed, id } = setup();
    const old = structuredClone(ed.doc) as Any;
    delete old.nodes[id].paints;
    delete old.nodes[id].stroke.dash;
    delete old.nodes[id].stroke.dashOffset;
    ed.execute("doc.load", { document: old });
    expect(ed.doc.nodes[id]).toMatchObject({ paints: [], stroke: { dash: [], dashOffset: 0 } });
  });

  it("writes them to SVG and Lottie, and reads the Lottie back", () => {
    const { ed, id } = setup();
    ed.execute("anim.new", { duration: 1 });
    ed.execute("keyframe.set", { nodeId: id, prop: "stroke.dashOffset", time: 0, value: 0, ease: "linear" });
    ed.execute("keyframe.set", { nodeId: id, prop: "stroke.dashOffset", time: 1, value: 40 });
    ed.execute("paint.add", { id, kind: "fill", paint: "#00ff0080" });
    ed.execute("paint.add", { id, kind: "stroke", paint: "#0000ff", width: 1, dash: [3] });
    const svg = exportSvg(ed.doc);
    expect(svg).toContain('stroke-dasharray="12 8"');
    expect(svg.match(/<path /g)).toHaveLength(3);
    const back = parseLottie(JSON.parse(JSON.stringify(exportLottie(ed.doc))));
    const d = back.layers[0]!;
    expect(d.props.stroke).toMatchObject({ dash: [12, 8] });
    expect(d.tracks.get("stroke.dashOffset")!.map((k) => k.value)).toEqual([0, 40]);
    expect(d.props.paints).toMatchObject([{ kind: "fill", paint: { color: "#00ff0080" } }, { kind: "stroke", width: 1, dash: [3, 3] }]);
    expect(back.warnings).toEqual([]);
  });
});

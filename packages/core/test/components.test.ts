import { describe, expect, it } from "vitest";
import { createEditor, evaluate, exportLottie, exportSvg, nodeBounds, resolveInstances, StateMachineRuntime, type Fragment, type GroupNode, type InstanceNode } from "../src/index.js";

/** A dot that slides 0 -> 100 in 1 s, as component `main`. */
function setup(loop: "none" | "loop" = "loop") {
  const ed = createEditor();
  const add = (props: object, type = "rect") => ed.execute<{ id: string }>("node.add", { type, props }).id;
  const dot = add({ width: 20, height: 20, fill: "#ff0000", transform: { x: 100, y: 100 } });
  const label = add({ text: "Hi", transform: { x: 100, y: 140 } }, "text");
  ed.execute("anim.new", { duration: 1, loop });
  ed.execute("keyframe.set", { nodeId: dot, prop: "transform.x", time: 0, value: 100, ease: "linear" });
  ed.execute("keyframe.set", { nodeId: dot, prop: "transform.x", time: 1, value: 200, ease: "linear" });
  const main = ed.execute<{ id: string }>("component.create", { ids: [dot, label], name: "Dot" }).id;
  const place = (p: object = {}) => ed.execute<{ id: string }>("component.place", { component: "Dot", ...p }).id;
  return { ed, dot, label, main, place };
}

describe("components", () => {
  it("creating a component does not move anything", () => {
    const { ed, dot, main } = setup();
    expect(nodeBounds(ed.doc, dot)).toEqual({ x: 90, y: 90, width: 20, height: 20 });
    expect(nodeBounds(evaluate(ed.doc, 0.5), dot)!.x).toBeCloseTo(140);
    expect((ed.doc.nodes[main] as GroupNode).component).toBe(true);
  });

  it("instances follow the main, its motion and their own overrides", () => {
    const { ed, dot, label, place, main } = setup();
    const m = ed.doc.nodes[main]!.transform;
    const i = place({ x: m.x + 300, y: m.y });
    ed.execute("component.override", { id: i, nodeId: label, prop: "text", value: "Yo" });
    ed.execute("node.update", { id: dot, props: { fill: "#00ff00" } });
    const d = evaluate(ed.doc, 0.5);
    expect(d.nodes[`${i}_${dot}`]).toMatchObject({ fill: { color: "#00ff00" }, transform: { x: 150 } });
    expect(d.nodes[`${i}_${label}`]).toMatchObject({ text: "Yo" });
    expect(nodeBounds(d, `${i}_${dot}`)!.x).toBeCloseTo(440);
    // The document itself stores only the reference.
    expect((ed.doc.nodes[i] as InstanceNode).children).toBeUndefined();
    expect(nodeBounds(ed.doc, i)!.x).toBeCloseTo(nodeBounds(ed.doc, main)!.x + 300);
    expect(exportSvg(ed.doc, 0)).toContain("Yo");
  });

  it("delay wraps in loops and holds in one-shots", () => {
    for (const [loop, want] of [["loop", 180], ["none", 100]] as const) {
      const { ed, dot, place } = setup(loop);
      const i = place({ delay: 0.3 });
      expect(evaluate(ed.doc, 0.1).nodes[`${i}_${dot}`]!.transform.x).toBeCloseTo(want);
      expect(evaluate(ed.doc, 0.8).nodes[`${i}_${dot}`]!.transform.x).toBeCloseTo(150);
    }
  });

  it("plays its own animation at its own speed", () => {
    const { ed, dot, place } = setup();
    ed.execute("anim.new", { name: "Drop", duration: 2, loop: "none" });
    ed.execute("keyframe.set", { nodeId: dot, prop: "transform.y", time: 0, value: 0, ease: "linear" });
    ed.execute("keyframe.set", { nodeId: dot, prop: "transform.y", time: 2, value: 200, ease: "linear" });
    ed.execute("anim.select", { id: "Animation" });
    const i = place({ animation: "Drop", speed: 2 });
    const t = evaluate(ed.doc, 0.5).nodes[`${i}_${dot}`]!.transform;
    expect([t.x, t.y]).toEqual([100, 100]);
    ed.execute("anim.delete", { id: "Drop" });
    expect((ed.doc.nodes[i] as InstanceNode).animation).toBeNull();
  });

  it("nests, and refuses a component inside itself", () => {
    const { ed, dot, main, place } = setup();
    const i = place();
    const outer = ed.execute<{ id: string }>("component.create", { ids: [i], name: "Outer" }).id;
    const o = ed.execute<{ id: string }>("component.place", { component: outer }).id;
    expect(evaluate(ed.doc, 0.5).nodes[`${o}_${i}_${dot}`]!.transform.x).toBeCloseTo(150);
    expect(() => ed.execute("component.place", { component: outer, parent: main })).toThrow(/cannot contain an instance of itself/);
    expect(() => ed.execute("node.reparent", { id: outer, parent: main })).toThrow(/itself/);
    // A hand-edited file with a cycle still draws.
    const bad = structuredClone(ed.doc);
    (bad.nodes[main] as GroupNode).children.push(o);
    bad.nodes[o]!.parent = main;
    expect(() => resolveInstances(bad)).not.toThrow();
  });

  it("detaching keeps look, motion and stagger", () => {
    const { ed, place, dot } = setup();
    const ids = [place(), place({ delay: 0.3 })];
    ed.execute("component.override", { id: ids[1], nodeId: dot, prop: "fill.color", value: "#0000ff" });
    const at = (t: number) => ids.map((id) => nodeBounds(evaluate(ed.doc, t), id)!);
    const times = [0, 0.1, 0.25, 0.5, 0.9];
    const before = times.map(at);
    for (const id of ids) ed.execute("component.detach", { id });
    times.forEach((t, i) => at(t).forEach((b, j) => expect(b.x).toBeCloseTo(before[i]![j]!.x, 3)));
    const kids = (ed.doc.nodes[ids[1]!] as GroupNode).children;
    expect(ed.doc.nodes[kids[0]!]).toMatchObject({ fill: { color: "#0000ff" } });
    expect(Object.keys(ed.doc.nodes).some((k) => k.includes("_"))).toBe(false);
  });

  it("deleting, ungrouping or releasing the main leaves the picture alone", () => {
    for (const cmd of ["node.delete", "node.ungroup", "component.release"]) {
      const { ed, main, place } = setup();
      const i = place();
      ed.execute("component.create", { ids: [place()], name: "Outer" }); // nested user of the same main
      const b = nodeBounds(evaluate(ed.doc, 0.5), i);
      ed.execute(cmd, cmd === "node.delete" ? { ids: [main] } : { id: main });
      expect(ed.doc.nodes[i]!.type).toBe("group");
      expect(nodeBounds(evaluate(ed.doc, 0.5), i)!.x).toBeCloseTo(b!.x);
      expect(Object.values(ed.doc.nodes).some((n) => n.type === "instance")).toBe(false);
      ed.undo();
      expect(ed.doc.nodes[i]!.type).toBe("instance");
    }
  });

  it("copies link in the same document and bring the main to another", () => {
    const { ed, main, label, place } = setup();
    const i = place();
    ed.execute("component.override", { id: i, nodeId: label, prop: "text", value: "Yo" });
    const { fragment } = ed.execute<{ fragment: Fragment }>("node.copy", { ids: [i] });
    const same = ed.execute<{ ids: string[] }>("node.paste", { fragment }).ids[0]!;
    expect((ed.doc.nodes[same] as InstanceNode).source).toBe(main);
    const other = createEditor();
    other.execute("node.add", { type: "rect" });
    const id = other.execute<{ ids: string[] }>("node.paste", { fragment }).ids[0]!;
    const inst = resolveInstances(other.doc).nodes[id] as InstanceNode;
    expect(other.doc.nodes[inst.source]).toMatchObject({ component: true, visible: false, name: "Dot" });
    expect(inst.children!.map((c) => resolveInstances(other.doc).nodes[c])[1]).toMatchObject({ text: "Yo" });
  });

  it("exports instances to Lottie as shapes with their own timing", () => {
    const { ed, place } = setup();
    place();
    place({ delay: 0.3 });
    const before = JSON.stringify(ed.doc);
    const l = exportLottie(ed.doc) as { layers: { nm: string; shapes: { it: { nm: string; it?: { ty: string; p?: { a: number; k: { t: number; s: number[] }[] } }[] }[] }[] }[] };
    expect(l.layers).toHaveLength(4); // main, two instances, background
    const x = l.layers[0]!.shapes[0]!.it.find((g) => g.it)!.it!.find((i) => i.ty === "tr")!.p!;
    expect(x.a).toBe(1);
    expect(x.k[0]!.s[0]).toBeCloseTo(170);
    expect(JSON.stringify(ed.doc)).toBe(before);
  });

  it("works with state machines", () => {
    const { ed, dot, place } = setup();
    const i = place({ delay: 0.3 });
    const own = place({ animation: "Animation" });
    ed.execute("sm.new", { name: "S" });
    ed.execute("sm.addState", { name: "Go", animation: "Animation" });
    ed.execute("sm.addInput", { name: "go", type: "bool" });
    ed.execute("sm.addTransition", { from: "Idle", to: "Go", conditions: [{ input: "go", value: true }], duration: 0 });
    const rt = new StateMachineRuntime(ed.doc);
    rt.advance(0.2);
    rt.setInput("go", true);
    rt.advance(0.5);
    const d = rt.evaluate();
    expect(d.nodes[`${i}_${dot}`]!.transform.x).toBeCloseTo(120);
    expect(d.nodes[`${own}_${dot}`]!.transform.x).toBeCloseTo(170);
  });

  it("explains mistakes", () => {
    const { ed, main, place, label } = setup();
    const i = place();
    expect(() => ed.execute("component.place", { component: "Nope" })).toThrow(/Available: .*"Dot"/);
    expect(() => ed.execute("component.create", { ids: [main] })).toThrow(/already a component/);
    expect(() => ed.execute("component.override", { id: i, nodeId: label, prop: "fill.color", value: "blue" })).toThrow(/colour/);
    expect(() => ed.execute("component.override", { id: i, nodeId: main, prop: "opacity", value: 1 })).toThrow(/component.list/);
    expect(() => ed.execute("node.update", { id: i, props: { source: label } })).toThrow(/component.create/);
    expect(() => ed.execute("keyframe.set", { nodeId: i, prop: "delay", time: 0 })).toThrow(/cannot be animated/);
  });
});

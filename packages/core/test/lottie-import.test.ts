import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { createEditor, evaluate, exportLottie, isDotLottie, nodeBounds, readDotLottie, walkNodes, type AnimaDocument, type AnimaNode, type PathNode } from "../src/index.js";

const ks = (o: object = {}) => ({ o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [0, 0, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] }, ...o });
const LIN = { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };
const FILL = { ty: "fl", c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 };
const rect = (w: number, x = 0, y = 0) => ({ ty: "rc", s: { a: 0, k: [w, w] }, p: { a: 0, k: [x, y] }, r: { a: 0, k: 0 } });
const shape = (ind: number, shapes: object[], o: object = {}) => ({ ty: 4, ind, nm: `L${ind}`, ip: 0, op: 60, st: 0, ks: ks(), shapes, ...o });
const file = (layers: object[], assets: object[] = []) => ({ v: "5.7.4", fr: 30, ip: 0, op: 60, w: 200, h: 100, layers, assets });
const slide = (a: number, b: number, t0 = 0, t1 = 30) => ({ a: 1, k: [{ t: t0, s: [a, 0], ...LIN }, { t: t1, s: [b, 0] }] });

function load(json: object) {
  const ed = createEditor();
  const r = ed.execute<{ warnings: string[]; duration: number }>("import.lottie", { lottie: JSON.stringify(json) });
  const find = (name: string, doc: AnimaDocument = ed.doc) => Object.values(doc.nodes).find((n) => n.name === name)!;
  const x = (name: string, t: number) => {
    const b = nodeBounds(evaluate(ed.doc, t), find(name).id)!;
    return b.x + b.width / 2;
  };
  return { ed, r, find, x };
}

describe("Lottie import", () => {
  it("round-trips our own export", () => {
    const ed = createEditor();
    const add = (type: string, props: object) => ed.execute<{ id: string }>("node.add", { type, props }).id;
    ed.execute("doc.setProps", { width: 400, height: 300, background: "#102030", fps: 30 });
    const a = add("rect", { name: "A", width: 80, height: 40, cornerRadius: 6, fill: "#ff0000", stroke: { paint: "#00ff00", width: 4 }, transform: { x: 100, y: 100, rotation: 20 } });
    const b = add("star", { name: "B", radius: 40, fill: { type: "linear", from: { x: -40, y: 0 }, to: { x: 40, y: 0 }, stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#0000ff80" }] }, transform: { x: 250, y: 150 } });
    ed.execute("node.group", { ids: [a, b], name: "G" });
    ed.execute("anim.new", { duration: 2, loop: "loop" });
    for (const [time, value] of [[0, 100], [1, 300], [2, 100]]) ed.execute("keyframe.set", { nodeId: a, prop: "transform.x", time, value, ease: "easeInOut" });
    ed.execute("keyframe.set", { nodeId: b, prop: "opacity", time: 0.5, value: 0 });
    ed.execute("keyframe.set", { nodeId: b, prop: "opacity", time: 1, value: 1 });
    const { ed: two, r } = load(exportLottie(ed.doc));
    expect(r.warnings).toEqual([]);
    expect(two.doc).toMatchObject({ width: 400, height: 300, fps: 30, background: "#102030" });
    const flat = (doc: AnimaDocument) => {
      const out: AnimaNode[] = [];
      walkNodes(doc, (n) => out.push(n));
      return out;
    };
    expect(flat(two.doc).map((n) => [n.name, n.type])).toEqual(flat(ed.doc).map((n) => [n.name, n.type]));
    for (const t of [0, 0.3, 0.75, 1.4]) {
      const p = flat(evaluate(ed.doc, t)), q = flat(evaluate(two.doc, t));
      p.forEach((n, i) => {
        expect(q[i]!.opacity).toBeCloseTo(n.opacity, 3);
        expect(q[i]!.fill).toMatchObject(n.type === "star" ? { type: "linear" } : n.fill);
        for (const k of ["x", "y", "rotation"] as const) expect(q[i]!.transform[k]).toBeCloseTo(n.transform[k], 2);
      });
    }
  });

  it("keeps see-through colours and switched-off layers through an export", () => {
    const ed = createEditor();
    const id = ed.execute<{ id: string }>("node.add", { type: "rect", props: { name: "R", fill: "#ff000080", stroke: { paint: "#00ff00", width: 2 } } }).id;
    ed.execute("anim.new", { duration: 2 });
    ed.execute("keyframe.set", { nodeId: id, prop: "stroke.paint.color", time: 0, value: "#00ff00", ease: "linear" });
    ed.execute("keyframe.set", { nodeId: id, prop: "stroke.paint.color", time: 1, value: "#00ff0000" });
    ed.execute("keyframe.set", { nodeId: id, prop: "visible", time: 0, value: true });
    ed.execute("keyframe.set", { nodeId: id, prop: "visible", time: 1.5, value: false });
    const { ed: two, find } = load(exportLottie(ed.doc));
    const at = (t: number) => evaluate(two.doc, t).nodes[find("R").id]!;
    expect(at(0).fill).toMatchObject({ color: "#ff000080" });
    expect((at(0.5).stroke!.paint as { color: string }).color).toMatch(/^#00ff00(7f|80)$/);
    expect([at(1).opacity, at(1.6).opacity]).toEqual([1, 0]);
  });

  it("keeps keyframes editable, with named easing", () => {
    const { ed, find } = load(file([shape(1, [{ ty: "gr", nm: "Box", it: [rect(20), FILL, { ty: "tr", ...ks({ p: { a: 1, k: [{ t: 0, s: [0, 0], o: { x: 0.42, y: 0 }, i: { x: 0.58, y: 1 } }, { t: 30, s: [100, 0], h: 1 }, { t: 45, s: [50, 0] }] } }) }] }])]));
    const t = ed.doc.animations[0]!.tracks.find((x) => x.prop === "transform.x")!;
    expect(t.nodeId).toBe(find("L1").id);
    expect(t.keys.map((k) => [k.time, k.value, k.ease])).toEqual([[0, 0, "easeInOut"], [1, 100, "hold"], [1.5, 50, "linear"]]);
    expect(find("L1").type).toBe("rect");
    expect(ed.doc.animations[0]!.duration).toBe(2);
  });

  it("reads old keyframes with end values and split positions", () => {
    const old = { a: 1, k: [{ t: 0, s: [0], e: [90], ...LIN }, { t: 30 }] };
    const { x } = load(file([shape(1, [rect(20), FILL], { ks: ks({ p: { s: true, x: old, y: { a: 0, k: 50 } } }) })]));
    expect(x("L1", 0.5)).toBeCloseTo(45);
    expect(x("L1", 1.9)).toBeCloseTo(90);
  });

  it("applies parents without their opacity, and stacks top layers last", () => {
    const { ed, x } = load(file([shape(1, [rect(20), FILL], { parent: 9 }), shape(2, [rect(20), FILL]), { ty: 3, ind: 9, nm: "Null", ip: 0, op: 60, st: 0, ks: ks({ p: slide(0, 100), o: { a: 0, k: 0 } }) }]));
    expect(x("L1", 0.5)).toBeCloseTo(50);
    expect(ed.doc.root.map((id) => ed.doc.nodes[id]!.name)).toEqual(["L2", "L1"]);
    expect(ed.doc.nodes[ed.doc.root[1]!]!.opacity).toBe(1);
  });

  it("makes holes from several paths under one fill, and paints nested groups", () => {
    const { find } = load(file([shape(1, [{ ty: "gr", it: [rect(40), rect(20), { ty: "tr", ...ks() }] }, { ...FILL, r: 2 }])]));
    const p = find("L1") as PathNode;
    expect(p).toMatchObject({ type: "path", fillRule: "evenodd", fill: { color: "#ff0000" } });
    expect(p.subpaths).toHaveLength(1);
  });

  it("shifts and stretches precomps, cuts what plays before the start, and hides layers outside their span", () => {
    const inner = { id: "c", layers: [shape(1, [rect(20), FILL], { nm: "Dot", op: 30, ks: ks({ p: slide(0, 100) }) })] };
    const pre = (o: object) => ({ ty: 0, ind: 1, nm: "Pre", refId: "c", w: 200, h: 100, ip: 0, op: 60, st: 0, ks: ks({ p: { a: 0, k: [0, 50, 0] } }), ...o });
    expect(load(file([pre({ st: 15 })], [inner])).x("Dot", 1)).toBeCloseTo(50);
    expect(load(file([pre({ sr: 2 })], [inner])).x("Dot", 1)).toBeCloseTo(50);
    const early = load(file([pre({ st: -15 })], [inner]));
    expect(early.x("Dot", 0)).toBeCloseTo(50);
    expect(early.x("Dot", 0.25)).toBeCloseTo(75);
    expect(early.ed.doc.animations[0]!.tracks.every((t) => t.keys.every((k) => k.time >= 0 && k.time <= 2))).toBe(true);
    expect(evaluate(early.ed.doc, 0.4).nodes[early.find("Dot").id]!.visible).toBe(true);
    expect(evaluate(early.ed.doc, 0.6).nodes[early.find("Dot").id]!.visible).toBe(false);
  });

  it("follows curved motion paths", () => {
    const p = { a: 1, k: [{ t: 0, s: [0, 0], to: [0, 55], ti: [0, 55], ...LIN }, { t: 30, s: [100, 0] }] };
    const { ed, find } = load(file([shape(1, [rect(20), FILL], { ks: ks({ p }) })]));
    const mid = evaluate(ed.doc, 0.5).nodes[find("L1").id]!.transform;
    expect(mid.x).toBeCloseTo(50, 0);
    expect(mid.y).toBeCloseTo(41.25, 0);
  });

  it("turns masks and mattes into clip groups", () => {
    const sq = { a: 0, k: { v: [[0, 0], [10, 0], [10, 10]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]], c: true } };
    const masked = load(file([shape(1, [rect(20), FILL], { hasMask: true, masksProperties: [{ mode: "a", inv: false, pt: sq, o: { a: 0, k: 100 } }] })]));
    expect(masked.ed.doc.nodes[masked.ed.doc.root[0]!]).toMatchObject({ type: "group", clip: true });
    const matte = load(file([shape(1, [rect(20), FILL], { td: 1, ks: ks({ p: slide(0, 100) }) }), shape(2, [rect(50), FILL], { tt: 1 })]));
    expect(matte.ed.doc.root).toHaveLength(1);
    expect(matte.r.warnings).toEqual([]);
    expect(matte.x("L1", 0.5)).toBeCloseTo(50); // the matte still moves
  });

  it("joins an existing document as one group", () => {
    const ed = createEditor();
    ed.execute("node.add", { type: "rect" });
    ed.execute("anim.new", { duration: 1 });
    const r = ed.execute<{ ids: string[] }>("import.lottie", { lottie: file([shape(1, [rect(20), FILL])]), width: 100 });
    expect(ed.doc.width).toBe(1080);
    expect(ed.doc.nodes[r.ids[0]!]).toMatchObject({ type: "group", transform: { x: 540, scaleX: 0.5 } });
    expect(ed.doc.animations).toHaveLength(1);
    expect(ed.doc.animations[0]!.duration).toBe(2);
    ed.undo();
    expect(ed.doc.root).toHaveLength(1);
  });

  it("reports what it cannot keep and rejects other files", () => {
    const { r } = load(file([shape(1, [rect(20), FILL, { ty: "rp" }], { ao: 1 })]));
    expect(r.warnings.join()).toMatch(/repeaters.*auto-orient/);
    const ed = createEditor();
    expect(() => ed.execute("import.lottie", { lottie: "{}" })).toThrow(/expected Lottie JSON with layers/);
    expect(() => ed.execute("import.lottie", { lottie: "{oops" })).toThrow(/not valid JSON/);
    const loop = { id: "c", layers: [{ ty: 0, ind: 1, nm: "Loop", refId: "c", ip: 0, op: 60, st: 0, ks: ks() }] };
    expect(load(file(loop.layers, [loop])).r.warnings.join()).toMatch(/contains itself/);
  });

  it("follows time remapping: freeze, reverse and plain shifts", () => {
    const comp = { id: "c", layers: [shape(1, [{ ty: "gr", nm: "Box", it: [rect(10), FILL, { ty: "tr", ...ks({ p: slide(0, 100, 0, 30) }) }] }])] };
    const pre = (tm: object) => file([{ ty: 0, ind: 1, nm: "Pre", refId: "c", w: 200, h: 100, ip: 0, op: 60, st: 0, ks: ks(), tm }], [comp]);
    const at = (tm: object) => {
      const { ed, r } = load(pre(tm));
      const id = Object.values(ed.doc.nodes).find((n) => n.type === "rect" && n.width === 10)!.id;
      return { warnings: r.warnings, keys: Math.max(...ed.doc.animations[0]!.tracks.map((t) => t.keys.length)), x: (t: number) => { const b = nodeBounds(evaluate(ed.doc, t), id)!; return b.x + b.width / 2; } };
    };
    const back = at({ a: 1, k: [{ t: 0, s: [1], ...LIN }, { t: 30, s: [0] }] });
    expect([0, 0.25, 0.5, 1, 1.9].map((t) => Math.round(back.x(t)))).toEqual([100, 75, 50, 0, 0]);
    expect(back.warnings).toEqual([]);
    expect(at({ a: 0, k: 0.4 }).x(1.5)).toBeCloseTo(40, 1);
    const half = at({ a: 1, k: [{ t: 0, s: [0], ...LIN }, { t: 60, s: [1] }] });
    expect(half.x(1)).toBeCloseTo(50, 3);
    expect(half.keys).toBe(2);
  });

  it("keeps the motion of several masks, of mattes and of paths under one fill", () => {
    const sq = (x: number) => ({ i: Array(4).fill([0, 0]), o: Array(4).fill([0, 0]), v: [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]], c: true });
    const move = (a: number, b: number) => ({ a: 1, k: [{ t: 0, s: [sq(a)], ...LIN }, { t: 30, s: [sq(b)] }] });
    const mask = (a: number, b: number) => ({ mode: "a", inv: false, pt: move(a, b), o: { a: 0, k: 100 }, x: { a: 0, k: 0 } });
    const masked = load(file([shape(1, [rect(400), FILL], { hasMask: true, masksProperties: [mask(0, 100), mask(50, 90)] })]));
    expect(masked.r.warnings).toEqual([]);
    const m = Object.values(evaluate(masked.ed.doc, 0.5).nodes).find((n): n is PathNode => n.type === "path")!;
    expect([m.points[0]!.x, m.subpaths[0]!.points[0]!.x]).toEqual([50, 70]);
    expect(masked.ed.doc.animations[0]!.tracks.find((t) => t.prop === "subpaths")!.keys).toHaveLength(3);

    const twoRects = [{ ty: "gr", it: [rect(10), FILL, { ty: "tr", ...ks({ p: slide(0, 100) }) }] }, { ty: "gr", it: [rect(10, 0, 40), FILL, { ty: "tr", ...ks() }] }];
    const matte = load(file([shape(1, twoRects, { td: 1 }), shape(2, [rect(400), FILL], { tt: 1 })]));
    expect(matte.r.warnings).toEqual([]);
    const xs = (t: number) => (Object.values(evaluate(matte.ed.doc, t).nodes).find((n) => n.name === "Matte") as PathNode);
    const left = (t: number) => [xs(t).points, ...xs(t).subpaths.map((c) => c.points)].map((p) => Math.min(...p.map((q) => q.x))).sort((a, b) => a - b);
    expect(left(0.5)).toEqual([-5, 45]);

    const shared = load(file([shape(1, [{ ty: "sh", ks: move(0, 100) }, { ty: "sh", ks: move(50, 60) }, FILL])]));
    expect(Object.values(shared.ed.doc.nodes).filter((n) => n.type === "path")).toHaveLength(1);
    const lot = JSON.stringify(exportLottie(shared.ed.doc));
    const again = load(JSON.parse(lot));
    const p = Object.values(evaluate(again.ed.doc, 0.5).nodes).find((n): n is PathNode => n.type === "path")!;
    expect([p.points[0]!.x, p.subpaths[0]!.points[0]!.x].sort()).toEqual([50, 55]);
  });

  it("opens .lottie archives with embedded images", () => {
    const json = file([{ ty: 2, ind: 1, nm: "Pic", refId: "i", ip: 0, op: 60, st: 0, ks: ks() }], [{ id: "i", w: 4, h: 4, u: "/images/", p: "a.png", e: 0 }]);
    const zip = zipSync({ "manifest.json": strToU8(JSON.stringify({ animations: [{ id: "one" }, { id: "two" }] })), "animations/one.json": strToU8(JSON.stringify(json)), "animations/two.json": strToU8(JSON.stringify(json)), "images/a.png": new Uint8Array([1, 2, 3]) });
    expect(isDotLottie(zip)).toBe(true);
    const r = readDotLottie(zip);
    expect(r.json.assets[0]).toMatchObject({ p: "data:image/png;base64,AQID", e: 1 });
    expect(r.warnings[0]).toMatch(/2 animations \(one, two\)/);
    expect(() => readDotLottie(zip, "three")).toThrow(/animation: "three".*one, two/);
    expect(() => readDotLottie(new Uint8Array([80, 75, 3, 4, 0]))).toThrow(/Not a readable/);
  });
});

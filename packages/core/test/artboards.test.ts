import { describe, expect, it } from "vitest";
import { artboardsOf, createEditor, exportSvg, migrateDocument, withArtboard } from "../src/index";

type Id = { id: string };
const setup = () => {
  const ed = createEditor();
  const box = ed.execute<Id>("node.add", { type: "rect", props: { name: "Box", fill: "#ff0000" } }).id;
  ed.execute("anim.new", { name: "Move" });
  ed.execute("keyframe.set", { nodeId: box, prop: "opacity", time: 0, value: 0 });
  return { ed, box };
};

describe("artboards", () => {
  it("opens old files as one artboard and keeps the file shape", () => {
    const { ed } = setup();
    const old = structuredClone(ed.doc) as Partial<typeof ed.doc>;
    delete old.artboards;
    const doc = migrateDocument(old as typeof ed.doc);
    expect(doc.artboards).toEqual([]);
    expect(artboardsOf(doc)).toEqual([{ id: "b0", name: "Artboard 1", content: null }]);
  });

  it("keeps artboards apart, points at the right one in errors and undoes", () => {
    const { ed, box } = setup();
    const b = ed.execute<Id>("artboard.add", { width: 300, height: 200 });
    expect([ed.doc.width, ed.doc.root, ed.doc.animations]).toEqual([300, [], []]);
    expect(() => ed.execute("node.update", { id: box, props: { opacity: 0.5 } })).toThrow(/artboard "Artboard 1".*artboard\.select/);
    const other = ed.execute<Id>("node.add", { type: "ellipse" }).id;
    expect(other).not.toBe(box);
    ed.execute("artboard.select", { id: "Artboard 1" });
    expect(ed.doc.root).toEqual([box]);
    expect(ed.doc.width).toBe(1080);
    expect(() => ed.execute("artboard.select", { id: "nope" })).toThrow(/Available: b0 "Artboard 1"/);
    ed.undo();
    expect(ed.doc.root).toEqual([other]);
    expect((ed.execute("artboard.list") as any).artboards.map((x: any) => [x.id, x.open])).toEqual([["b0", false], [b.id, true]]);
    // Files survive a round trip with every artboard.
    expect(migrateDocument(JSON.parse(JSON.stringify(ed.doc)))).toEqual(ed.doc);
  });

  it("renders any artboard without opening it", () => {
    const { ed } = setup();
    ed.execute("artboard.add", { name: "Small", width: 10, height: 10 });
    const before = JSON.stringify(ed.doc);
    expect(exportSvg(withArtboard(ed.doc, "b0"), 0)).toMatch(/1080/);
    expect((ed.execute("export.svg", { artboard: "b0" }) as any).svg).toMatch(/1080/);
    expect((ed.execute("export.svg") as any).svg).not.toMatch(/1080/);
    expect(JSON.stringify(ed.doc)).toBe(before);
  });

  it("duplicates with new ids and all references following", () => {
    const { ed, box } = setup();
    const c = ed.execute<Id>("component.create", { ids: [box], name: "Card" }).id;
    ed.execute("component.place", { component: c, delay: 0.5 });
    ed.execute("component.override", { id: ed.state.selection[0], nodeId: box, prop: "fill.color", value: "#00ff00" });
    const sm = ed.execute<Id>("sm.new", { name: "M" }).id;
    const svg = exportSvg(ed.doc, 0.3);
    const old = JSON.stringify([ed.doc.nodes, ed.doc.animations, ed.doc.stateMachines]);
    ed.execute("artboard.duplicate", {});
    expect(ed.doc.stateMachines[0]!.id).not.toBe(sm);
    const strip = (s: string) => s.replace(/\b(n|a|s|st)\d+/g, "#");
    expect(strip(exportSvg(ed.doc, 0.3))).toBe(strip(svg));
    const ids = new Set(Object.keys(ed.doc.nodes));
    for (const id of Object.keys(ed.doc.artboards[0]!.content!.nodes)) expect(ids.has(id)).toBe(false);
    for (const a of ed.doc.animations) for (const t of a.tracks) expect(ids.has(t.nodeId)).toBe(true);
    ed.execute("artboard.delete", { id: ed.doc.artboards[1]!.id });
    expect(JSON.stringify([ed.doc.nodes, ed.doc.animations, ed.doc.stateMachines])).toBe(old);
    expect(() => ed.execute("artboard.delete", { id: "b0" })).toThrow(/at least one/);
  });

  it("renames and reorders, also in a file with one artboard", () => {
    const { ed } = setup();
    ed.execute("artboard.update", { name: "Hero" });
    ed.execute("artboard.add", { name: "Icon" });
    ed.execute("artboard.update", { id: "Icon", index: 0 });
    expect(ed.doc.artboards.map((b) => b.name)).toEqual(["Icon", "Hero"]);
    expect(ed.doc.artboards[0]!.content).toBeNull();
  });
});

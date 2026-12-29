import { describe, expect, it } from "vitest";
import { createEditor, planVideo } from "../src/index.js";

describe("video plan", () => {
  const ed = createEditor();
  ed.execute("doc.setProps", { width: 401, height: 300, fps: 30 });
  ed.execute("anim.new", { duration: 2 });

  it("covers the clip by default, with even sizes", () => {
    const p = planVideo(ed.doc, "mp4", { scale: 0.5 });
    expect([p.width, p.height, p.fps, p.frames]).toEqual([200, 150, 30, 60]);
    expect(planVideo(ed.doc, "mp4", { loops: 2 }).timeAt(90)).toBe(3);
  });

  it("repeats only the chosen part", () => {
    const p = planVideo(ed.doc, "mov", { from: 0.5, to: 1, loops: 3, fps: 10 });
    expect(p.frames).toBe(15);
    expect([0, 4, 5].map(p.timeAt)).toEqual([0.5, 0.9, 0.5]);
  });

  it("names the wrong field", () => {
    expect(() => planVideo(ed.doc, "mp4", { from: 1, to: 1 })).toThrow(/from\/to: .*0 to 2 seconds/);
    expect(() => planVideo(ed.doc, "mp4", { scale: 0 })).toThrow(/scale:/);
    expect(() => planVideo(ed.doc, "mp4", { loops: 1.5 })).toThrow(/loops:/);
  });
});

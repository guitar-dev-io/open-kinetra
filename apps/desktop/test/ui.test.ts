import { beforeAll, describe, expect, it, vi } from "vitest";
import { createEditor } from "@kinetra/core";
import { buildPrompt, MCP_CONFIG } from "../src/agentPrompt";
import { calc } from "../src/ui/calc";

describe("workspace layout", () => {
  let restore: typeof import("../src/workspace").restoreWorkspace;
  beforeAll(async () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false, addEventListener() {} }), innerWidth: 1440 });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
    ({ restoreWorkspace: restore } = await import("../src/workspace"));
  });
  it("restores a saved layout", () => {
    expect(restore(JSON.stringify({ leftW: 320, right: false, theme: "light" }))).toMatchObject({ leftW: 320, right: false, theme: "light", bottom: true });
  });
  it("falls back on corrupt, foreign or out of range values", () => {
    const d = restore(null);
    expect(restore("{oops")).toEqual(d);
    expect(restore("null")).toEqual(d);
    expect(restore(JSON.stringify({ leftW: "wide", theme: "neon", leftTab: 3, folded: null }))).toEqual(d);
    expect(restore(JSON.stringify({ leftW: 9999, bottomH: 1 }))).toMatchObject({ leftW: 480, bottomH: 120 });
  });
});

describe("agent prompt", () => {
  it("carries the person's words and what they are looking at", () => {
    const ed = createEditor();
    ed.execute("node.add", { type: "star", props: { name: "Spark" } });
    ed.execute("anim.new", { name: "Intro", duration: 3 });
    const p = buildPrompt("  spin it  ", { doc: ed.doc, selection: ["n1"], time: 1.25, mode: "animate" });
    expect(p.startsWith("spin it\n")).toBe(true);
    expect(p).toContain('"Spark" (n1, star)');
    expect(p).toContain("Playhead: 1.25s");
    expect(JSON.parse(MCP_CONFIG).mcpServers.kinetra.args).toContain("--live");
  });
});

describe("number fields", () => {
  it("evaluates small expressions", () => {
    expect(calc("(10+5)/3*2")).toBe(10);
    expect(calc("-4 + 6")).toBe(2);
    expect(() => calc("10 px")).toThrow();
  });
});

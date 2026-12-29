import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setupKiro } from "../src/setup.js";

let home: string, dir: string;
const cli = "/opt/kinetra/anima.js";
const read = (base: string) => JSON.parse(readFileSync(join(base, ".kiro/settings/mcp.json"), "utf8"));
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "kinetra-"));
  dir = join(home, "project");
  mkdirSync(join(dir, ".kiro/settings"), { recursive: true });
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("setup kiro", () => {
  it("writes the server and a steering file", () => {
    const r = setupKiro({ cli, dir, home });
    expect(read(dir)).toEqual({ mcpServers: { "kinetra-headless": { command: "node", args: [cli, "mcp"] } } });
    expect(readFileSync(r.steering, "utf8")).toMatch(/^---\ninclusion: auto\nname: kinetra\ndescription: .+\n---\n/);
  });

  it("keeps other servers, the person's own settings and an edited steering file", () => {
    writeFileSync(join(dir, ".kiro/settings/mcp.json"), JSON.stringify({ other: 1, mcpServers: { git: { command: "git-mcp" }, kinetra: { command: "old", args: [], autoApprove: ["doc_inspect"] } } }));
    const { steering } = setupKiro({ cli, dir, home, live: true });
    expect(read(dir)).toEqual({ other: 1, mcpServers: { git: { command: "git-mcp" }, kinetra: { command: "node", args: [cli, "mcp", "--live"], autoApprove: ["doc_inspect"] } } });
    writeFileSync(steering, "mine");
    expect(setupKiro({ cli, dir, home }).note).toMatch(/left unchanged/);
    expect(readFileSync(steering, "utf8")).toBe("mine");
  });

  it("allows a project outside the home folder, and can write for every project", () => {
    setupKiro({ cli, dir, home: join(home, "me") });
    expect(read(dir).mcpServers["kinetra-headless"].args).toEqual([cli, "mcp", "--root", dir]);
    setupKiro({ cli, dir, home, global: true });
    expect(read(home).mcpServers["kinetra-headless"].args).toEqual([cli, "mcp"]);
  });

  it("uses the npm package when started by npx", () => {
    const { steering } = setupKiro({ cli: "/me/.npm/_npx/ab12/node_modules/open-kinetra/dist/anima.js", dir, home });
    expect(read(dir).mcpServers["kinetra-headless"]).toEqual({ command: "npx", args: ["-y", "open-kinetra", "mcp"] });
    expect(readFileSync(steering, "utf8")).toContain("`npx -y open-kinetra guide`");
  });

  it("does not overwrite a config it cannot read", () => {
    const f = join(dir, ".kiro/settings/mcp.json");
    writeFileSync(f, "{oops");
    expect(() => setupKiro({ cli, dir, home })).toThrow(/not valid JSON, fix it/);
    expect(readFileSync(f, "utf8")).toBe("{oops");
  });
});

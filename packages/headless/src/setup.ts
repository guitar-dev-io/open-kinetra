import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

export const NPM_NAME = "open-kinetra";

/** Loaded by Kiro when a request matches the description. The full primer stays in `kinetra guide`, so it cannot go stale here. */
const steering = (cmd: string) => `---
inclusion: auto
name: kinetra
description: Create or edit vector graphics and animations with Kinetra. Use for .anima files, Lottie, animated logos, icons and motion.
---

# Kinetra

Kinetra is a 2D vector design and animation editor driven by typed commands.

- With the Kinetra MCP server: call \`anima_guide\` first, then \`doc_inspect\`. Group edits with \`command_batch\` so they are one undo step.
- Without MCP, use the CLI: \`${cmd} guide\` prints the primer, \`commands --json\` lists every command, \`run\` and \`batch\` edit a file.
- Check the motion with \`render_contact_sheet\` (CLI: \`sheet\`) before you call it done.
- Do not edit \`.anima\` files by hand. Commands validate their input and name the field to fix.
`;

export interface KiroOptions {
  /** Path of the CLI bundle the MCP server runs from. */
  cli: string;
  live?: boolean;
  /** Write to ~/.kiro instead of the project. */
  global?: boolean;
  dir?: string;
  home?: string;
}

/** Add Kinetra to Kiro (IDE and CLI share these files). Other servers and existing settings stay as they are. */
export function setupKiro({ cli, live = false, global = false, dir = process.cwd(), home = homedir() }: KiroOptions) {
  const project = resolve(dir);
  if (!global && !existsSync(project)) throw new Error(`--dir: ${project} does not exist`);
  const base = join(global ? home : project, ".kiro");
  const config = join(base, "settings", "mcp.json");
  const rules = join(base, "steering", "kinetra.md");

  let json: Record<string, unknown> = {};
  if (existsSync(config)) {
    try {
      json = JSON.parse(readFileSync(config, "utf8")) as Record<string, unknown>;
    } catch (e) {
      throw new Error(`${config} is not valid JSON, fix it and run this again (${(e as Error).message})`);
    }
  }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(json) || (json.mcpServers !== undefined && !isObject(json.mcpServers))) throw new Error(`${config}: mcpServers must be an object, fix it and run this again`);
  const servers = (json.mcpServers ?? {}) as Record<string, object>;
  const server = live ? "kinetra" : "kinetra-headless";
  // The server only opens files under the home folder unless told otherwise.
  const outside = !global && project !== resolve(home) && !project.startsWith(resolve(home) + sep);
  // npx runs from a cache folder that comes and goes, so point at the package instead of the file.
  const npx = /[\\/]_npx[\\/]/.test(cli);
  const args = [...(npx ? ["-y", NPM_NAME] : [cli]), "mcp", ...(live ? ["--live"] : []), ...(outside ? ["--root", project] : [])];
  json.mcpServers = { ...servers, [server]: { ...servers[server], command: npx ? "npx" : "node", args } };
  mkdirSync(dirname(config), { recursive: true });
  writeFileSync(config, JSON.stringify(json, null, 2) + "\n");

  const kept = existsSync(rules);
  if (!kept) {
    mkdirSync(dirname(rules), { recursive: true });
    writeFileSync(rules, steering(npx ? `npx -y ${NPM_NAME}` : `node "${cli}"`));
  }
  return { server, config, steering: rules, ...(kept ? { note: "The steering file already existed and was left unchanged" } : {}) };
}

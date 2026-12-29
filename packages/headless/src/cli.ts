import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { withArtboard, ANIMA_VERSION, ATTRIBUTION, PRODUCT_NAME, createDocument, createEditor } from "@kinetra/core";
import { z } from "zod";
import { BridgeBackend, DEFAULT_BRIDGE_PORT, DEFAULT_TOKEN_FILE, LocalBackend } from "./backend.js";
import { GUIDE } from "./guide.js";
import { exportTo, openAny, readDocument, writeDocument } from "./io.js";
import { runStdio } from "./mcp.js";
import { renderContactSheet } from "./render.js";
import { setupKiro } from "./setup.js";

const HELP = `${PRODUCT_NAME} ${ANIMA_VERSION}: 2D vector design and animation, for humans and AI agents

Usage ("anima" is an alias of "kinetra"):
  kinetra new <file.anima> [--width 1080] [--height 1080] [--background #ffffff] [--fps 60]
  kinetra inspect <file.anima>
  kinetra run <file.anima> <command> [json-params]      run one command and save the file
  kinetra batch <file.anima> <steps.json | ->           run [{command, params}] as one step and save
  kinetra export <file.anima> <out> [--time s] [--scale n] [--fps n] [--from s] [--to s] [--loops n] [--artboard name]
                                                          out: .json (Lottie) .html (interactive) .svg .png .mp4 .webm .mov .gif .anima
  kinetra export <lottie.json> <out>                      Lottie files (.lottie too) work as input for export, inspect and sheet
  kinetra sheet <file.anima> <out.png> [--frames 8] [--keys] [--artboard name]
                                                          contact sheet (--keys: sample around keyframes)
  kinetra commands [--filter text] [--json]
  kinetra guide                                         primer for agents
  kinetra mcp [--live] [--port ${DEFAULT_BRIDGE_PORT}] [--token-file path] [--root dir]...
                                                          MCP server on stdio (headless, or --live to drive the open window)
  kinetra prompt wait [--seconds 50]                    next prompt typed in the open window (JSON, or null)
  kinetra prompt done <id> [note]                       tell the person it is handled
  kinetra setup kiro [--live] [--global] [--dir project]
                                                          add Kinetra to Kiro: MCP server and steering file
  kinetra --version

${ATTRIBUTION}`;

function fail(msg: string): never {
  process.stderr.write(`kinetra: ${msg}\n`);
  process.exit(1);
}

function parseJson(s: string | undefined, what: string): unknown {
  if (s === undefined) return {};
  try {
    return JSON.parse(s);
  } catch {
    fail(`${what} is not valid JSON: ${s}`);
  }
}

function print(v: unknown) {
  process.stdout.write((typeof v === "string" ? v : JSON.stringify(v, null, 2)) + "\n");
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const { values: o, positionals: pos } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
      width: { type: "string" },
      height: { type: "string" },
      background: { type: "string" },
      fps: { type: "string" },
      time: { type: "string" },
      scale: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      loops: { type: "string" },
      frames: { type: "string" },
      filter: { type: "string" },
      json: { type: "boolean" },
      keys: { type: "boolean" },
      live: { type: "boolean" },
      port: { type: "string" },
      "token-file": { type: "string" },
      root: { type: "string", multiple: true },
      global: { type: "boolean" },
      dir: { type: "string" },
      seconds: { type: "string" },
      artboard: { type: "string" },
    },
  });
  const open = (file: string) => {
    const warnings: string[] = [];
    const doc = openAny(file, warnings);
    for (const w of warnings) process.stderr.write(`Lottie import: ${w}\n`);
    return doc;
  };
  const num = (v: string | undefined) => (v === undefined ? undefined : Number(v));
  const [cmd, ...rest] = pos;

  if (o.version) return print(`${PRODUCT_NAME} ${ANIMA_VERSION}\n${ATTRIBUTION}`);
  if (o.help || !cmd) return print(HELP);

  switch (cmd) {
    case "new": {
      const file = rest[0] ?? fail("new: missing <file.anima>");
      if (existsSync(file)) fail(`${file} already exists`);
      writeDocument(file, createDocument({ name: file.replace(/^.*\//, "").replace(/\.anima$/, ""), width: num(o.width), height: num(o.height), background: o.background, fps: num(o.fps) }));
      return print({ created: file });
    }
    case "inspect": {
      const ed = createEditor(open(rest[0] ?? fail("inspect: missing file")));
      return print(ed.execute("doc.inspect"));
    }
    case "run": {
      const [file, command, params] = rest;
      if (!file || !command) fail("run: usage kinetra run <file.anima> <command> [json-params]");
      const ed = createEditor(readDocument(file));
      const result = ed.execute(command, parseJson(params, "params"));
      const def = ed.command(command);
      if (def.mutates || command === "doc.new" || command === "doc.load") writeDocument(file, ed.doc);
      return print(result ?? { ok: true });
    }
    case "batch": {
      const [file, src] = rest;
      if (!file || !src) fail("batch: usage kinetra batch <file.anima> <steps.json | ->");
      const raw = src === "-" ? readFileSync(0, "utf8") : readFileSync(src, "utf8");
      const steps = z.array(z.object({ command: z.string(), params: z.unknown().optional() })).parse(parseJson(raw, "steps"));
      const ed = createEditor(readDocument(file));
      const results = ed.batch(steps);
      writeDocument(file, ed.doc);
      return print(results);
    }
    case "export": {
      const [file, out] = rest;
      if (!file || !out) fail("export: usage kinetra export <file.anima> <out>");
      return print(await exportTo(open(file), out, { artboard: o.artboard, time: num(o.time), scale: num(o.scale), fps: num(o.fps), from: num(o.from), to: num(o.to), loops: num(o.loops) }));
    }
    case "sheet": {
      const [file, out] = rest;
      if (!file || !out) fail("sheet: usage kinetra sheet <file.anima> <out.png>");
      writeFileSync(out, await renderContactSheet(withArtboard(open(file), o.artboard), { frames: num(o.frames), mode: o.keys ? "keys" : "even" }));
      return print({ path: out });
    }
    case "commands": {
      const list = createEditor().commands(o.filter);
      if (o.json) return print(list.map((c) => ({ id: c.id, title: c.title, description: c.description, mutates: c.mutates, params: z.toJSONSchema(c.params, { io: "input", unrepresentable: "any" }) })));
      return print(list.map((c) => `${c.id.padEnd(18)} ${c.description}`).join("\n"));
    }
    case "guide":
      return print(GUIDE);
    case "setup": {
      if (rest[0] !== "kiro") fail(`setup: ${rest[0] ? `unknown agent "${rest[0]}"` : "missing agent"}. Use: kinetra setup kiro`);
      try {
        return print(setupKiro({ cli: fileURLToPath(import.meta.url), live: o.live, global: o.global, dir: o.dir }));
      } catch (e) {
        fail(`setup: ${(e as Error).message}`);
      }
    }
    case "prompt": {
      const window = new BridgeBackend(`http://127.0.0.1:${o.port ?? DEFAULT_BRIDGE_PORT}`, o["token-file"] ?? DEFAULT_TOKEN_FILE);
      if (rest[0] === "wait") return print(JSON.stringify(await window.nextPrompt(num(o.seconds) ?? 50)));
      const id = Number(rest[1]);
      if (rest[0] !== "done" || !Number.isInteger(id)) fail("prompt: use kinetra prompt wait, or kinetra prompt done <id> [note]");
      return print(await window.promptDone(id, rest.slice(2).join(" ") || undefined));
    }
    case "mcp": {
      const backend = o.live ? new BridgeBackend(`http://127.0.0.1:${o.port ?? DEFAULT_BRIDGE_PORT}`, o["token-file"] ?? DEFAULT_TOKEN_FILE) : new LocalBackend();
      await runStdio({ backend, roots: o.root });
      return;
    }
    default:
      fail(`unknown command "${cmd}". Run kinetra --help`);
  }
}

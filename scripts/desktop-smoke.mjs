// Drives the real desktop app: a person's side through WebDriver, an agent's side through the real MCP server.
// node scripts/desktop-smoke.mjs <app binary> [--bridge-only]
// The full run needs tauri-driver and WebKitWebDriver (Linux). --bridge-only just starts the app and works on every OS.
import { spawn } from "node:child_process";
import { existsSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const app = resolve(process.argv[2]);
const bridgeOnly = process.argv.includes("--bridge-only");
const token = join(homedir(), ".config", "anima", "bridge.token");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];
const start = (cmd, args) => {
  const p = spawn(cmd, args, { stdio: "inherit" });
  p.on("error", (e) => fail(`${cmd}: ${e.message}`));
  children.push(p);
};
const stop = () => children.forEach((p) => p.kill());
function fail(msg) {
  console.error(`FAIL ${msg}`);
  stop();
  process.exit(1);
}
const check = (ok, name, info = "") => (ok ? console.log(`ok   ${name}`) : fail(`${name} ${info}`));
async function until(name, fn, ms = 30000) {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    try {
      last = await fn();
      if (last) {
        console.log(`ok   ${name}`);
        return last;
      }
    } catch (e) {
      last = e.message;
    }
  }
  if (session) {
    console.error("--- window text ---\n" + (await page().catch((e) => e.message)));
    await screenshot("failed").catch(() => {});
  }
  fail(`${name}: ${JSON.stringify(last)}`);
}

// ---------- WebDriver, only what this needs ----------
let session = null;
async function wd(method, path, body) {
  const r = await fetch(`http://127.0.0.1:4444${path}`, { method, body: body && JSON.stringify(body), headers: { "content-type": "application/json" } });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}
const js = (script, ...args) => wd("POST", `/session/${session}/execute/sync`, { script, args });
const find = async (xpath) => Object.values(await wd("POST", `/session/${session}/element`, { using: "xpath", value: xpath }))[0];
const click = async (xpath) => wd("POST", `/session/${session}/element/${await find(xpath)}/click`, {});
const type = async (xpath, text) => wd("POST", `/session/${session}/element/${await find(xpath)}/value`, { text });
const page = () => js("return document.body.innerText");
async function screenshot(name) {
  writeFileSync(join(process.env.SHOTS ?? tmpdir(), `${name}.png`), Buffer.from(await wd("GET", `/session/${session}/screenshot`), "base64"));
}

rmSync(token, { force: true });
if (bridgeOnly) start(app, []);
else {
  start("tauri-driver", []);
  await until("app opens", async () => (session = (await wd("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application: app } } } })).sessionId), 60000);
}

// ---------- the agent ----------
await until("app writes the bridge token where the CLI reads it", () => existsSync(token), 60000);
const agent = new Client({ name: "smoke", version: "1" });
await agent.connect(new StdioClientTransport({ command: process.execPath, args: ["packages/headless/dist/anima.js", "mcp", "--live"] }));
const tool = async (name, args = {}) => {
  const r = await agent.callTool({ name, arguments: args });
  if (r.isError) throw new Error(r.content[0].text);
  return JSON.parse(r.content[0].text);
};
await until("agent reaches the window", async () => (await tool("doc_inspect")).width > 0, 60000);
await tool("command_run", { command: "doc.new", params: { name: "Smoke", width: 400, height: 300 } });
await tool("command_batch", { steps: [{ command: "node.add", params: { type: "star", props: { name: "Agent star", transform: { x: 200, y: 150 } } } }] });
check((await tool("doc_inspect")).nodes.some((n) => n.name === "Agent star"), "agent edits the open document");

if (!bridgeOnly) {
  await until("the edit shows in the window", async () => (await page()).includes("Agent star"));

  // ---------- a prompt, from the panel to the agent and back ----------
  const words = "Make the star spin";
  await click("//button[@role='tab'][normalize-space()='AI Assistant']");
  const waiting = tool("prompt_wait", { seconds: 40 });
  await until("the panel sees an agent watching", async () => (await page()).includes("An agent is waiting for prompts"));
  await type("//textarea[@aria-label='Describe the change']", words);
  await click("//button[normalize-space()='Send to agent']");
  const got = await waiting;
  check(got.prompt?.startsWith(words), "agent receives the prompt", JSON.stringify(got));
  check(got.prompt.includes('"Agent star"'), "with the selected layer as context", got.prompt);
  await until("the panel says it was read", async () => (await page()).includes("Read by an agent"));

  const star = (await tool("doc_inspect")).nodes.find((n) => n.name === "Agent star").id;
  await tool("command_batch", { steps: [{ command: "anim.new", params: { name: "Spin", duration: 1 } }, ...[0, 1].map((time) => ({ command: "keyframe.set", params: { nodeId: star, prop: "transform.rotation", time, value: time * 360 } }))] });
  await tool("prompt_done", { id: got.id, note: "The star turns once per second." });
  await until("the panel shows the answer", async () => (await page()).includes("The star turns once per second."));
  await screenshot("prompt");
  await click("//button[starts-with(normalize-space(),'Undo AI changes')]");
  await until("the person can undo it", async () => (await tool("doc_inspect")).animations.length === 0);

  // ---------- video encoding through the Rust shell ----------
  const out = join(tmpdir(), "smoke.mp4");
  rmSync(out, { force: true });
  await js(
    `const { invoke } = window.__TAURI_INTERNALS__; window.__video = "running";
     (async () => {
       await invoke("video_start", { path: arguments[0], width: 64, height: 64, fps: 30, format: "mp4" });
       for (let f = 0; f < 15; f++) await invoke("video_frame", new Uint8Array(64 * 64 * 4).fill(f * 15));
       await invoke("video_finish");
     })().then(() => (window.__video = "done"), (e) => (window.__video = "error: " + e));`.replace("arguments[0]", JSON.stringify(out)),
  );
  await until("the app encodes a video", async () => (await js("return window.__video")) === "done");
  check(statSync(out).size > 500, "the video file has content");
  await wd("DELETE", `/session/${session}`);
}
await agent.close();
stop();
console.log("Desktop smoke test passed");
process.exit(0);

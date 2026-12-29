import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BridgeBackend, LocalBackend } from "../src/backend.js";
import { buildServer } from "../src/mcp.js";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let server: Server;
let backend: BridgeBackend;
const done: Any[] = [];
let queue: Any[] = [];

beforeAll(async () => {
  const token = join(mkdtempSync(join(tmpdir(), "kinetra-")), "token");
  writeFileSync(token, "t");
  // Stands in for the window: same replies as serveAgent in the app.
  server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { method, params } = JSON.parse(body);
    if (method === "prompt.done") done.push(params);
    const result = method === "prompt.next" ? (queue.shift() ?? null) : { id: params.id };
    res.end(JSON.stringify({ ok: true, result, ...(queue.length ? { prompts: queue.length } : {}) }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  backend = new BridgeBackend(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, token);
});
afterAll(() => void server.close());

async function connect(b: BridgeBackend | LocalBackend) {
  const [a, z] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([buildServer({ backend: b }).connect(a), client.connect(z)]);
  return client;
}

it("passes prompts from the window to an agent and reports back", async () => {
  const c = await connect(backend);
  const call = async (name: string, args: object = {}) => ((await c.callTool({ name, arguments: args as Any })) as Any).content.map((x: Any) => x.text) as string[];
  expect(JSON.parse((await call("prompt_wait", { seconds: 0 }))[0]!)).toEqual({ prompt: null });
  setTimeout(() => queue.push({ id: 7, prompt: "Spin it" }), 200);
  expect(JSON.parse((await call("prompt_wait", { seconds: 5 }))[0]!)).toEqual({ id: 7, prompt: "Spin it" });
  await call("prompt_done", { id: 7, note: "Spun" });
  expect(done).toEqual([{ id: 7, note: "Spun" }]);
  queue = [{ id: 8, prompt: "More" }];
  expect((await call("command_run", { command: "doc.inspect" }))[1]).toMatch(/1 prompt\(s\).*prompt_wait/);
});

it("offers the prompt tools only when there is a window", async () => {
  const names = (await (await connect(new LocalBackend())).listTools()).tools.map((t) => t.name);
  expect(names).not.toContain("prompt_wait");
});

import { HISTORY_LIMIT } from "@kinetra/core";
import { editor, refresh, run } from "./store";
import { UndoOrigins } from "./undoOrigins";

/** What the live bridge is really doing. "listening" means the port is open, not that an agent is connected. */
export interface Bridge {
  status: "browser" | "starting" | "listening" | "error";
  port: number | null;
  error: string | null;
  busy: boolean;
  /** When the last agent request arrived. */
  lastAt: number | null;
}

export interface AgentEntry {
  id: number;
  at: number;
  ms: number;
  label: string;
  /** Commands of a batch, in order. */
  steps: string[];
  status: "done" | "error";
  error?: string;
  /** Did it change the document (as opposed to reading it)? */
  changed: boolean;
}

export interface BridgeParams {
  command?: string;
  params?: unknown;
  steps?: { command: string; params?: unknown }[];
}

const LOG_LIMIT = 200;
export let bridge: Bridge = { status: "browser", port: null, error: null, busy: false, lastAt: null };
export let agentLog: AgentEntry[] = [];

export function setBridge(patch: Partial<Bridge>) {
  bridge = { ...bridge, ...patch };
  refresh();
}
export function clearAgentLog() {
  agentLog = [];
  refresh();
}

const origins = new UndoOrigins(HISTORY_LIMIT);
let request: number | null = null;
let seq = 0;
const mutates = (id: string) => editor.commands(id).some((c) => c.id === id && c.mutates);
editor.subscribe((e) => origins.onChange(e.command, mutates(e.command), editor.history().undo.length, request));

let idle: ReturnType<typeof setTimeout> | undefined;

/** Run one agent request on the same editor the person is using, and log what happened. */
export function serveAgent(method: string, params: BridgeParams): { ok: boolean; result?: unknown; error?: string } {
  const id = ++seq;
  const steps = method === "batch" ? (params.steps ?? []).map((s) => s.command) : [];
  const label = method === "batch" ? `batch x${steps.length}` : (params.command ?? method);
  const t0 = performance.now();
  let reply: { ok: boolean; result?: unknown; error?: string };
  request = id;
  try {
    let result: unknown;
    if (method === "execute") result = editor.execute(params.command!, params.params ?? {});
    else if (method === "batch") result = editor.batch(params.steps ?? []);
    else if (method === "ping") result = { app: "anima" };
    else throw new Error(`Unknown bridge method "${method}"`);
    reply = { ok: true, result: result ?? null };
  } catch (e) {
    reply = { ok: false, error: (e as Error).message };
  } finally {
    request = null;
  }
  const changed = reply.ok && (steps.length ? steps.some(mutates) : ["doc.load", "doc.new"].includes(label) || mutates(label));
  agentLog = [{ id, at: Date.now(), ms: performance.now() - t0, label, steps, status: reply.ok ? ("done" as const) : ("error" as const), error: reply.error, changed }, ...agentLog].slice(0, LOG_LIMIT);
  setBridge({ busy: true, lastAt: Date.now() });
  clearTimeout(idle);
  idle = setTimeout(() => setBridge({ busy: false }), 600);
  return reply;
}

export const agentSteps = () => origins.agentSteps();

/** Undo agent steps from the top of the history; stops at the first edit a person made. */
export function undoAgent(all: boolean) {
  const n = all ? agentSteps() : Math.min(1, agentSteps());
  for (let i = 0; i < n; i++) run("history.undo");
}

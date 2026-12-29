import { useEffect, useRef, useState } from "react";
import { evaluate, localTime, renderDocument, type Ctx2D } from "@kinetra/core";
import { agentLog, agentSteps, bridge, clearAgentLog, editPrompts, prompts, undoAgent, type AgentEntry } from "../agent";
import { buildPrompt, MCP_CONFIG } from "../agentPrompt";
import type { Prompt } from "../prompts";
import { editor, getUi, images, toast, useStructure } from "../store";
import { Icon, PlayIcon } from "../icons";
import { IconButton } from "../ui/controls";
import { tip } from "../ui/Tooltip";

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("The clipboard is blocked. Select the text and copy it by hand", true);
  }
}

/** Wording for what the bridge can actually see: an open port, or requests that arrived. */
export function bridgeStatus(): { tone: "off" | "ok" | "busy" | "error"; title: string; detail: string } {
  if (bridge.status === "browser") return { tone: "off", title: "Agent bridge: desktop app only", detail: "This is the browser build. Open the Kinetra desktop app to connect an agent." };
  if (bridge.status === "starting") return { tone: "off", title: "Starting the bridge", detail: "Opening the local port." };
  if (bridge.status === "error") return { tone: "error", title: "Bridge is off", detail: bridge.error ?? "Unknown error" };
  if (bridge.busy) return { tone: "busy", title: "Agent working", detail: agentLog[0]?.label ?? "" };
  if (prompts.watched) return { tone: "ok", title: "An agent is waiting for prompts", detail: "It reads what you send here within a second." };
  if (bridge.lastAt) return { tone: "ok", title: "Agent bridge ready", detail: `Last request at ${new Date(bridge.lastAt).toLocaleTimeString()}` };
  return { tone: "ok", title: "Waiting for an agent", detail: `Listening on 127.0.0.1:${bridge.port}. No requests yet.` };
}

export function Assistant() {
  useStructure();
  const [text, setText] = useState("");
  const [setup, setSetup] = useState(false);
  const s = bridgeStatus();
  const steps = agentSteps();
  const sel = editor.state.selection.map((id) => editor.doc.nodes[id]!).filter(Boolean);
  const anim = editor.doc.animations.find((a) => a.id === editor.doc.activeAnimation);
  const live = bridge.status === "listening";
  const full = () => buildPrompt(text, { doc: editor.doc, selection: editor.state.selection, time: editor.state.time, mode: getUi().mode });
  const copyPrompt = () => text.trim() && copy(full(), "Prompt copied. Paste it into your agent");
  const send = () => {
    if (!text.trim()) return;
    if (!live) return void copyPrompt();
    editPrompts((q) => q.send(text.trim(), full()));
    setText("");
  };
  return (
    <div className="assistant">
      <section className={`bridge ${s.tone}`} role="status">
        <i />
        <div>
          <b>{s.title}</b>
          <small>{s.detail}</small>
        </div>
        <button type="button" className="btn mini" aria-expanded={setup} onClick={() => setSetup(!setup)}>Set up</button>
      </section>
      {setup && (
        <section className="setup">
          <p>Works with any MCP client: Claude, Cursor, Kiro, or your own. Add this server and keep the desktop app open.</p>
          <pre>{MCP_CONFIG}</pre>
          <button type="button" className="btn mini" onClick={() => copy(MCP_CONFIG, "Config copied")}>
            <Icon name="copy" size={13} /> Copy config
          </button>
        </section>
      )}
      <MotionPreview />
      <section>
        <textarea
          className="area"
          rows={4}
          value={text}
          aria-label="Describe the change"
          placeholder={sel.length ? `Make ${sel[0]!.name} spin in, then settle` : "Describe an animation or an edit"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
          }}
        />
        <div className="context" title="Sent along with your prompt">
          <span>{sel.length ? (sel.length === 1 ? sel[0]!.name : `${sel.length} layers`) : "Whole document"}</span>
          {anim && <span>{anim.name}</span>}
        </div>
        {live ? (
          <div className="row">
            <button type="button" className="btn primary grow" disabled={!text.trim()} onClick={send}>
              <Icon name="arrowUp" size={15} /> Send to agent
            </button>
            <button type="button" className="btn" disabled={!text.trim()} onClick={copyPrompt} {...tip("Copy the prompt to paste it yourself")}>
              <Icon name="copy" size={15} /> Copy
            </button>
          </div>
        ) : (
          <button type="button" className="btn primary wide" disabled={!text.trim()} onClick={copyPrompt}>
            <Icon name="copy" size={15} /> Copy prompt for your agent
          </button>
        )}
        {prompts.list.length > 0 && <ol className="prompts" aria-label="Sent prompts">{prompts.list.map((p) => <PromptRow key={p.id} p={p} />)}</ol>}
        {prompts.waiting > 0 && !prompts.watched && (
          <p className="hint">
            No agent is watching right now. Tell yours once: <button type="button" className="linkish" onClick={() => copy(WATCH_PROMPT, "Copied. Paste it into your agent")}>{WATCH_PROMPT}</button>
          </p>
        )}
        <p className="hint">Kinetra has no built-in AI model. Your own agent does the work, and its edits appear here live.</p>
      </section>
      <section>
        <header className="row">
          <h3>Agent activity</h3>
          <span className="grow" />
          {agentLog.length > 0 && <button type="button" className="btn mini ghost" onClick={clearAgentLog}>Clear</button>}
        </header>
        <div className="row">
          <button type="button" className="btn" disabled={!steps} onClick={() => undoAgent(false)} {...tip("Undo the last agent step")}>
            <Icon name="undo" size={14} /> Undo last
          </button>
          <button type="button" className="btn" disabled={!steps} onClick={() => undoAgent(true)} {...tip("Undo agent steps, stopping at your own latest edit")}>
            Undo AI changes{steps ? ` (${steps})` : ""}
          </button>
        </div>
        {agentLog.length === 0 ? <p className="hint">Commands your agent runs are listed here with their result.</p> : <ol className="log">{agentLog.map((e) => <LogRow key={e.id} e={e} />)}</ol>}
      </section>
    </div>
  );
}

const WATCH_PROMPT = "Watch Kinetra for my prompts: call prompt_wait in a loop and do what each one asks.";

const clock = (t?: number) => (t ? new Date(t).toLocaleTimeString() : "");

function PromptRow({ p }: { p: Prompt }) {
  const state = p.state === "waiting" ? "Waiting for an agent" : p.state === "taken" ? `Read by an agent at ${clock(p.takenAt)}` : `Agent reported done at ${clock(p.doneAt)}`;
  return (
    <li className={p.state}>
      <div className="row">
        <span className="grow">{p.text}</span>
        {p.state === "taken" && <IconButton icon="loop" size={13} className="small" label="Send again" onClick={() => editPrompts((q) => q.again(p.id))} />}
        <IconButton icon="x" size={13} className="small" label="Remove prompt" onClick={() => editPrompts((q) => q.remove(p.id))} />
      </div>
      <small>{state}</small>
      {p.note && <p>{p.note}</p>}
    </li>
  );
}

function LogRow({ e }: { e: AgentEntry }) {
  const [open, setOpen] = useState(false);
  const more = e.steps.length > 0 || !!e.error;
  return (
    <li className={`${e.status} ${e.changed ? "" : "read"}`}>
      <button type="button" disabled={!more} aria-expanded={more ? open : undefined} onClick={() => setOpen(!open)}>
        <Icon name={e.status === "error" ? "x" : e.changed ? "check" : "eye"} size={13} />
        <code>{e.label}</code>
        <small>{e.status === "error" ? "Failed" : e.changed ? "Applied" : "Read"}</small>
        <time>{new Date(e.at).toLocaleTimeString()}</time>
      </button>
      {e.error && <p>{e.error}</p>}
      {open && e.steps.length > 0 && <pre>{e.steps.join("\n")}</pre>}
    </li>
  );
}

/** The active animation on its own small canvas. Idle until played, and capped at 30 fps to leave the editor alone. */
function MotionPreview() {
  const v = useStructure();
  const ref = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const anim = editor.doc.animations.find((a) => a.id === editor.doc.activeAnimation);
  const draw = (t: number) => {
    const c = ref.current;
    if (!c) return;
    const doc = editor.doc;
    const dpr = devicePixelRatio || 1;
    const s = Math.min(c.clientWidth / doc.width, c.clientHeight / doc.height) * dpr;
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const x = (w - doc.width * s) / 2, y = (h - doc.height * s) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, doc.width * s, doc.height * s);
    ctx.clip();
    renderDocument(ctx as unknown as Ctx2D, evaluate(doc, t), { scale: s, offsetX: x, offsetY: y, images });
    ctx.restore();
  };
  useEffect(() => {
    if (!playing) draw(editor.state.time);
  }, [v, playing]);
  useEffect(() => {
    if (!playing || !anim) return;
    let raf = 0, last = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 32) return;
      last = now;
      const a = editor.doc.animations.find((x) => x.id === editor.doc.activeAnimation);
      if (!a) return setPlaying(false);
      const t = (now - t0) / 1000;
      draw(a.loop === "none" ? t % (a.duration + 0.5) : localTime(a, t));
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, !anim]);
  return (
    <section className="motion">
      <canvas ref={ref} aria-label="Animation preview" />
      {anim && (
        <button type="button" className="ib" {...tip(playing ? "Pause preview" : "Play preview")} onClick={() => setPlaying(!playing)}>
          <PlayIcon playing={playing} />
        </button>
      )}
    </section>
  );
}

import { describe, expect, it } from "vitest";
import { createEditor, HISTORY_LIMIT } from "@kinetra/core";
import { UndoOrigins } from "../src/undoOrigins";

function session() {
  const ed = createEditor();
  const origins = new UndoOrigins(HISTORY_LIMIT);
  let request: number | null = null;
  let seq = 0;
  ed.subscribe((e) => origins.onChange(e.command, ed.commands(e.command).some((c) => c.id === e.command && c.mutates), ed.history().undo.length, request, e.batch));
  const agent = (fn: () => void) => {
    request = ++seq;
    try {
      fn();
    } catch {
      /* a failed command replies with an error */
    }
    request = null;
  };
  return { ed, origins, agent };
}
const add = { command: "node.add", params: { type: "rect" } };

describe("who made each undo step", () => {
  it("counts a batch as one agent step and stops at a person's edit", () => {
    const { ed, origins, agent } = session();
    ed.execute("node.add", { type: "rect" });
    agent(() => ed.batch([add, add, add]));
    agent(() => ed.execute("node.add", { type: "star" }));
    agent(() => ed.execute("doc.inspect"));
    agent(() => ed.execute("select.set", { ids: ["n1"] }));
    expect(origins.agentSteps()).toBe(2);
    ed.execute("node.update", { id: "n1", props: { opacity: 0.5 } });
    expect(origins.agentSteps()).toBe(0);
    ed.undo();
    expect(origins.agentSteps()).toBe(2);
  });
  it("survives undo, redo, coalesced drags and rolled back batches", () => {
    const { ed, origins, agent } = session();
    agent(() => ed.execute("node.add", { type: "rect" }));
    ed.undo();
    expect(origins.agentSteps()).toBe(0);
    ed.redo();
    expect(origins.agentSteps()).toBe(1);
    agent(() => ed.batch([add, { command: "node.update", params: { id: "missing", props: {} } }]));
    expect(ed.history().undo.length).toBe(1);
    expect(origins.agentSteps()).toBe(1);
    for (let i = 0; i < 5; i++) ed.execute("node.update", { id: "n1", props: { opacity: i / 10 } }, { historyKey: "drag" });
    expect(ed.history().undo.length).toBe(2);
    ed.undo();
    expect(origins.agentSteps()).toBe(1);
  });
  it("never claims a person's steps once history is full", () => {
    const { ed, origins, agent } = session();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) ed.execute("node.update", { id: (ed.doc.root[0] ?? ed.execute<{ id: string }>("node.add", { type: "rect" }).id), props: { opacity: (i % 10) / 10 } });
    agent(() => ed.batch([add, add]));
    agent(() => ed.execute("node.add", { type: "star" }));
    expect(ed.history().undo.length).toBe(HISTORY_LIMIT);
    expect(origins.agentSteps()).toBe(2);
    ed.execute("node.add", { type: "rect" });
    expect(origins.agentSteps()).toBe(0);
  });
  it("forgets a failed agent batch when history is full", () => {
    const { ed, origins, agent } = session();
    const { id } = ed.execute<{ id: string }>("node.add", { type: "rect" });
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) ed.execute("node.update", { id, props: { opacity: (i % 10) / 10 } });
    agent(() => ed.batch([add, { command: "node.update", params: { id: "missing", props: {} } }]));
    expect(origins.agentSteps()).toBe(0);
  });
  it("still knows who made a redone step after a failed batch", () => {
    const { ed, origins, agent } = session();
    ed.execute("node.add", { type: "rect" });
    ed.undo();
    agent(() => ed.batch([add, { command: "node.update", params: { id: "missing", props: {} } }]));
    ed.redo();
    agent(() => ed.execute("node.add", { type: "star" }));
    expect(ed.history().undo.length).toBe(2);
    expect(origins.agentSteps()).toBe(1);
  });
  it("resets when a document loads", () => {
    const { ed, origins, agent } = session();
    agent(() => ed.execute("node.add", { type: "rect" }));
    agent(() => ed.execute("doc.new", {}));
    expect(origins.agentSteps()).toBe(0);
  });
});

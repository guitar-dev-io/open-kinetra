import { describe, expect, it } from "vitest";
import { PromptQueue, WATCH_MS } from "../src/prompts";

describe("prompt queue", () => {
  it("hands prompts out in order, once, and records what the agent reported", () => {
    let t = 1000;
    const q = new PromptQueue(() => t);
    expect(q.watched).toBe(false);
    q.send("a", "a full");
    q.send("b", "b full");
    expect(q.waiting).toBe(2);
    expect(q.next()).toEqual({ id: 1, prompt: "a full" });
    expect(q.watched).toBe(true);
    t += WATCH_MS;
    expect(q.watched).toBe(false);
    expect(() => q.done(2, "")).toThrow(/not read yet/);
    q.done(1, " spun it ");
    expect(q.list.find((p) => p.id === 1)).toMatchObject({ state: "done", note: "spun it" });
    expect(q.next()?.id).toBe(2);
    expect(q.next()).toBeNull();
    q.again(2);
    expect(q.next()?.id).toBe(2);
    q.remove(2);
    expect(() => q.done(2, "")).toThrow(/no prompt 2/);
  });
});

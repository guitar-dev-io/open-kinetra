export type Origin = "agent" | "human";

/**
 * Remembers who made each undo step, so "Undo AI changes" can never eat a person's edits.
 * It mirrors the editor's undo and redo stacks from change events instead of touching the engine.
 */
export class UndoOrigins {
  private undo: Origin[] = [];
  private redo: Origin[] = [];
  private lastRequest: number | null = null;
  /** The state before the latest batch, to return to if it fails. */
  private beforeBatch: { id: string; undo: Origin[]; redo: Origin[]; lastRequest: number | null } | null = null;

  constructor(private limit: number) {}

  /** `depth` is the undo stack length after the event; `request` is the agent request being served, if any; `batch` is the batch the event belongs to. */
  onChange(command: string, mutates: boolean, depth: number, request: number | null, batch?: string) {
    if (batch && batch !== this.beforeBatch?.id) this.beforeBatch = { id: batch, undo: [...this.undo], redo: [...this.redo], lastRequest: this.lastRequest };
    if (command === "batch" && this.beforeBatch) {
      // A failed batch rolled back, and the editor restored both of its stacks.
      ({ undo: this.undo, redo: this.redo, lastRequest: this.lastRequest } = this.beforeBatch);
      this.beforeBatch = null;
      return;
    }
    if (command === "doc.load") {
      this.undo = [];
      this.redo = [];
      return;
    }
    if (command === "history.undo") {
      const o = this.undo.pop();
      if (o) this.redo.push(o);
      return;
    }
    if (command === "history.redo") {
      const o = this.redo.pop();
      if (o) this.undo.push(o);
      return;
    }
    if (depth < this.undo.length) {
      this.undo.length = depth;
      return;
    }
    if (!mutates) return;
    this.redo = [];
    const origin: Origin = request === null ? "human" : "agent";
    if (depth > this.undo.length) {
      while (this.undo.length < depth) this.undo.push(origin);
      this.lastRequest = request;
    } else if (depth === this.limit && (request === null || request !== this.lastRequest)) {
      // The stack is full, so its length no longer tells a new step from a coalesced one. Count it as new:
      // a person's drag may be over-counted, which only makes AI undo more cautious.
      this.undo.push(origin);
      this.undo.shift();
      this.lastRequest = request;
    }
  }

  /** Agent steps on top of the stack: how far undo can go without touching a person's work. */
  agentSteps(): number {
    let n = 0;
    while (n < this.undo.length && this.undo[this.undo.length - 1 - n] === "agent") n++;
    return n;
  }
}

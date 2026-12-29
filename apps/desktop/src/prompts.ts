/** What really happened to a prompt: it waits, an agent read it, or an agent reported it finished. Nothing is guessed. */
export interface Prompt {
  id: number;
  /** The person's words, shown in the list. */
  text: string;
  /** What the agent receives: the words plus the context at the moment of sending. */
  full: string;
  state: "waiting" | "taken" | "done";
  sentAt: number;
  takenAt?: number;
  doneAt?: number;
  /** What the agent said when it finished. */
  note?: string;
}

const LIMIT = 50;
/** An agent counts as watching while its last look at the queue is this recent (it looks every second). */
export const WATCH_MS = 4000;

/** Prompts written in the app for whichever agent is connected through the bridge. Never part of the document. */
export class PromptQueue {
  list: Prompt[] = [];
  /** When an agent last looked for a prompt. */
  watchedAt: number | null = null;
  private seq = 0;

  constructor(private now: () => number = Date.now) {}

  get waiting() {
    return this.list.filter((p) => p.state === "waiting").length;
  }
  get watched() {
    return this.watchedAt !== null && this.now() - this.watchedAt < WATCH_MS;
  }

  send(text: string, full: string): Prompt {
    const p: Prompt = { id: ++this.seq, text, full, state: "waiting", sentAt: this.now() };
    this.list = [p, ...this.list].slice(0, LIMIT);
    return p;
  }
  remove(id: number) {
    this.list = this.list.filter((p) => p.id !== id);
  }
  /** Put a prompt back in line, for example when the agent that read it went away. */
  again(id: number) {
    this.list = this.list.map((p) => (p.id === id ? { id, text: p.text, full: p.full, state: "waiting", sentAt: this.now() } : p));
  }

  /** Oldest waiting prompt, marked as read. */
  next(): { id: number; prompt: string } | null {
    this.watchedAt = this.now();
    const p = this.list.filter((x) => x.state === "waiting").pop();
    if (!p) return null;
    Object.assign(p, { state: "taken", takenAt: this.now() });
    return { id: p.id, prompt: p.full };
  }
  done(id: unknown, note: unknown): { id: number } {
    const p = this.list.find((x) => x.id === id);
    if (!p) throw new Error(`id: there is no prompt ${id}. Use the id that prompt_wait returned; the person may have removed it`);
    if (p.state === "waiting") throw new Error(`id: prompt ${p.id} was not read yet, call prompt_wait first`);
    Object.assign(p, { state: "done", doneAt: this.now(), note: typeof note === "string" && note.trim() ? note.trim().slice(0, 2000) : undefined });
    return { id: p.id };
  }
}

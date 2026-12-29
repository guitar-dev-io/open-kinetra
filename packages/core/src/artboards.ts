import { nextId } from "./doc.js";
import type { AnimaDocument, Artboard, ArtboardContent } from "./types.js";

/*
 * Several artboards in one file. The open artboard lives in the document's own fields (width, nodes, animations...),
 * exactly like a file with a single artboard, so every command, renderer and older player works on it unchanged. The
 * others are parked in `doc.artboards[].content`. Artboards are independent: layers, components, animations and state
 * machines belong to one of them. Ids stay unique in the whole file because they share `doc.seq`.
 */

const KEYS = ["width", "height", "background", "nodes", "root", "animations", "activeAnimation", "stateMachines"] as const;
/** Id and name of the only artboard of a file that never had a second one. */
const FIRST = { id: "b0", name: "Artboard 1" };

const contentOf = (d: ArtboardContent): ArtboardContent => Object.fromEntries(KEYS.map((k) => [k, d[k]])) as unknown as ArtboardContent;

export function emptyContent(p: Partial<Pick<ArtboardContent, "width" | "height" | "background">> = {}): ArtboardContent {
  return { width: p.width ?? 1080, height: p.height ?? 1080, background: p.background ?? "#ffffff", nodes: {}, root: [], animations: [], activeAnimation: null, stateMachines: [] };
}

/** Artboards in order. The open one has `content: null`. */
export function artboardsOf(doc: AnimaDocument): Artboard[] {
  return doc.artboards.length ? doc.artboards : [{ ...FIRST, content: null }];
}

export const openArtboardOf = (doc: AnimaDocument): Artboard => artboardsOf(doc).find((b) => !b.content)!;

export function findArtboard(doc: AnimaDocument, ref: string): Artboard {
  const all = artboardsOf(doc);
  const hit = all.find((b) => b.id === ref) ?? all.find((b) => b.name === ref);
  if (!hit) throw new Error(`artboard: no artboard "${ref}". Available: ${all.map((b) => `${b.id} "${b.name}"`).join(", ")}`);
  return hit;
}

export function artboardSummary(doc: AnimaDocument) {
  return artboardsOf(doc).map((b) => {
    const c = b.content ?? doc;
    return { id: b.id, name: b.name, width: c.width, height: c.height, layers: Object.keys(c.nodes).length, animations: c.animations.length, open: !b.content };
  });
}

/** The same document with another artboard open (id or name). Never changes `doc`; layers are shared, not copied. */
export function withArtboard(doc: AnimaDocument, ref?: string): AnimaDocument {
  if (ref === undefined) return doc;
  const to = findArtboard(doc, ref);
  if (!to.content) return doc;
  return { ...doc, ...to.content, artboards: doc.artboards.map((b) => (b === to ? { ...b, content: null } : b.content ? b : { ...b, content: contentOf(doc) })) };
}

/** Open an artboard in place. */
export function switchArtboard(doc: AnimaDocument, ref: string): void {
  Object.assign(doc, withArtboard(doc, ref));
}

export function addArtboard(doc: AnimaDocument, name: string | undefined, content: ArtboardContent, index?: number): Artboard {
  if (!doc.artboards.length) doc.artboards = [{ ...FIRST, content: null }];
  const taken = new Set(doc.artboards.map((b) => b.name));
  let n = doc.artboards.length + 1;
  while (taken.has(`Artboard ${n}`)) n++;
  const b: Artboard = { id: nextId(doc, "b"), name: name ?? `Artboard ${n}`, content };
  doc.artboards.splice(index ?? doc.artboards.length, 0, b);
  return b;
}

export function removeArtboard(doc: AnimaDocument, ref: string): Artboard {
  const b = findArtboard(doc, ref);
  const all = artboardsOf(doc);
  if (all.length < 2) throw new Error("id: a document needs at least one artboard. Add another one first");
  if (!b.content) switchArtboard(doc, (all[all.indexOf(b) + 1] ?? all[all.indexOf(b) - 1])!.id);
  doc.artboards = doc.artboards.filter((x) => x.id !== b.id);
  return b;
}

/** Deep copy of an artboard with fresh ids everywhere, so an id always means one thing in the file. */
export function copyContent(doc: AnimaDocument, src: ArtboardContent): ArtboardContent {
  const c = structuredClone(contentOf(src));
  const ids = new Map<string, string>();
  const fresh = (id: string, prefix: "n" | "a" | "s" | "st" | "t" | "l") => {
    const to = nextId(doc, prefix);
    ids.set(id, to);
    return to;
  };
  const to = (id: string) => ids.get(id) ?? id;
  for (const id of Object.keys(c.nodes)) fresh(id, "n");
  for (const a of c.animations) a.id = fresh(a.id, "a");
  c.nodes = Object.fromEntries(
    Object.values(c.nodes).map((n) => {
      n.id = to(n.id);
      if (n.parent) n.parent = to(n.parent);
      if (n.type === "group") n.children = n.children.map(to);
      if (n.type === "instance") {
        n.source = to(n.source);
        if (n.animation) n.animation = to(n.animation);
        n.overrides = Object.fromEntries(Object.entries(n.overrides).map(([k, v]) => [to(k), v]));
      }
      return [n.id, n];
    }),
  );
  c.root = c.root.map(to);
  if (c.activeAnimation) c.activeAnimation = to(c.activeAnimation);
  for (const a of c.animations) for (const t of a.tracks) t.nodeId = to(t.nodeId);
  for (const sm of c.stateMachines) {
    sm.id = fresh(sm.id, "s");
    for (const s of sm.states) {
      s.id = fresh(s.id, "st");
      if (s.animation) s.animation = to(s.animation);
    }
    sm.initial = to(sm.initial);
    for (const t of sm.transitions) Object.assign(t, { id: fresh(t.id, "t"), from: to(t.from), to: to(t.to) });
    for (const l of sm.listeners) Object.assign(l, { id: fresh(l.id, "l"), nodeId: to(l.nodeId) });
  }
  return c;
}

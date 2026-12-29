import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { nodeBounds, renderDocument, type AnimaDocument, type Ctx2D } from "@kinetra/core";
import { editor, images, useValue } from "../store";
import { Icon, NODE_ICON } from "../icons";

// Thumbnails follow the document lazily: one shared revision that settles after edits, so drags stay smooth.
let rev = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
editor.subscribe((e) => {
  if (e.command === "select.set" || e.command === "time.set") return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    rev++;
    for (const l of listeners) l();
  }, 220);
});
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** One layer drawn by the real renderer. Draws only while scrolled into view. */
export const Thumb = memo(function Thumb({ id, size = 22 }: { id: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(false);
  const [empty, setEmpty] = useState(false);
  const r = useSyncExternalStore(subscribe, () => rev);
  const loaded = useValue(() => images.size);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e!.isIntersecting));
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const node = editor.doc.nodes[id];
    if (!seen || !node) return;
    const doc: AnimaDocument = { ...editor.doc, root: [id], nodes: { ...editor.doc.nodes, [id]: { ...node, parent: null, visible: true, opacity: 1 } } };
    const b = nodeBounds(doc, id);
    const c = ref.current!;
    const px = Math.round(size * (devicePixelRatio || 1));
    c.width = c.height = px;
    if (!b || !(b.width + b.height)) return setEmpty(true);
    setEmpty(false);
    const s = (px * 0.8) / Math.max(b.width, b.height);
    renderDocument(c.getContext("2d") as unknown as Ctx2D, doc, { scale: s, offsetX: px / 2 - (b.x + b.width / 2) * s, offsetY: px / 2 - (b.y + b.height / 2) * s, background: false, images });
  }, [id, seen, r, loaded, size]);
  const type = editor.doc.nodes[id]?.type;
  return (
    <span className="thumb" style={{ width: size, height: size, background: empty ? undefined : editor.doc.background }}>
      <canvas ref={ref} />
      {empty && type && <Icon name={NODE_ICON[type]!} size={size - 6} />}
    </span>
  );
});

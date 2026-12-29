import { useMemo, useState } from "react";
import { imageSources, isColor } from "@kinetra/core";
import { editor, editProp, run, toast, useStructure } from "../store";
import { pickAndImport } from "../platform";
import { Icon } from "../icons";
import { Thumb } from "../ui/Thumb";
import { tip } from "../ui/Tooltip";
import { SearchBox } from "./Layers";

export const ASSET_MIME = "application/x-kinetra-image";
export const COMPONENT_MIME = "application/x-kinetra-component";

/** Add another layer that uses an image already embedded in this document. */
export function placeImage(src: string, at?: { x: number; y: number }) {
  const doc = editor.doc;
  const like = Object.values(doc.nodes).find((n) => n.type === "image" && n.src === src);
  if (like?.type !== "image") return;
  run("node.add", { type: "image", props: { name: like.name, src, width: like.width, height: like.height, transform: { x: at?.x ?? doc.width / 2, y: at?.y ?? doc.height / 2 } } });
}

/** Every colour in the artwork, most used first. */
function usedColors(): string[] {
  const count = new Map<string, number>();
  const visit = (v: unknown) => {
    if (typeof v === "string") {
      if (v.startsWith("#") && isColor(v)) count.set(v.toLowerCase(), (count.get(v.toLowerCase()) ?? 0) + 1);
    } else if (v && typeof v === "object") for (const x of Object.values(v)) visit(x);
  };
  for (const n of Object.values(editor.doc.nodes)) visit([n.type === "group" || n.type === "instance" || n.type === "image" ? null : n.fill, n.stroke?.paint, ...n.paints.map((p) => p.paint), n.shadow?.color]);
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** What the open document already contains. There is no library shared between files, so nothing else is listed. */
export function Assets() {
  const v = useStructure();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const all = useMemo(() => {
    const nodes = Object.values(editor.doc.nodes);
    return {
      images: imageSources(editor.doc).map((src) => {
        const uses = nodes.filter((n) => n.type === "image" && n.src === src);
        return { src, name: uses[0]!.name, uses: uses.map((n) => n.id) };
      }),
      components: nodes.flatMap((n) => (n.type === "group" && n.component ? [{ id: n.id, name: n.name }] : [])),
      colors: usedColors(),
    };
  }, [v]);
  const imgs = all.images.filter((i) => i.name.toLowerCase().includes(q));
  const comps = all.components.filter((c) => c.name.toLowerCase().includes(q));
  const cols = all.colors.filter((c) => c.includes(q));
  const applyColor = (c: string) => {
    const ids = editor.state.selection.filter((id) => !["group", "instance", "image"].includes(editor.doc.nodes[id]!.type));
    if (!ids.length) return toast("Select a shape or text layer first, then click a colour to fill it");
    for (const id of ids) {
      if (editor.doc.nodes[id]!.fill.type === "solid") editProp(id, "fill.color", c, `asset-${ids.join()}-${c}`);
      else run("node.update", { id, props: { fill: c } });
    }
  };
  return (
    <>
      <SearchBox value={query} onChange={setQuery} label="Search assets" />
      <div className="assets">
        <h3>
          Components <small>{comps.length}</small>
        </h3>
        {comps.length > 0 && (
          <div className="asset-grid">
            {comps.map((c) => (
              <button
                key={c.id}
                type="button"
                className="asset"
                draggable
                onDragStart={(e) => e.dataTransfer.setData(COMPONENT_MIME, c.id)}
                onClick={() => run("select.set", { ids: [c.id] })}
                onDoubleClick={() => run("component.place", { component: c.id })}
                {...tip("Click to select, drag to the canvas or double-click to place an instance")}
              >
                <Thumb id={c.id} size={64} />
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        )}
        {!all.components.length && <p className="hint">Right-click a layer and choose Create component to reuse it.</p>}
        <h3>
          Images <small>{imgs.length}</small>
        </h3>
        {imgs.length > 0 && (
          <div className="asset-grid">
            {imgs.map((i) => (
              <button
                key={i.src}
                type="button"
                className="asset"
                draggable
                onDragStart={(e) => e.dataTransfer.setData(ASSET_MIME, i.src)}
                onClick={() => run("select.set", { ids: i.uses })}
                onDoubleClick={() => placeImage(i.src)}
                {...tip("Click to select, drag to the canvas to place again")}
              >
                <img src={i.src} alt="" draggable={false} />
                <span>{i.name}</span>
              </button>
            ))}
          </div>
        )}
        {!all.images.length && <p className="hint">Images you import are embedded in the file and listed here.</p>}
        <button type="button" className="btn wide" onClick={pickAndImport}>
          <Icon name="photo" size={15} /> Import SVG, Lottie or image
        </button>
        <h3>
          Colors in use <small>{cols.length}</small>
        </h3>
        <div className="palette">
          {cols.slice(0, 96).map((c) => (
            <button key={c} type="button" className="swatch" onClick={() => applyColor(c)} {...tip(c.toUpperCase())}>
              <i style={{ background: c }} />
            </button>
          ))}
        </div>
        {!all.colors.length && <p className="hint">Colors from fills, strokes and shadows appear here.</p>}
      </div>
    </>
  );
}

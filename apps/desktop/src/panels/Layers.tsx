import { memo, useEffect, useRef, useState } from "react";
import type { AnimaNode } from "@kinetra/core";
import { editor, getUi, run, setUi, useStructure } from "../store";
import { loadExample } from "../example";
import { Icon } from "../icons";
import { IconButton, Tabs } from "../ui/controls";
import { openMenu } from "../ui/Menu";
import { tip } from "../ui/Tooltip";
import { Thumb } from "../ui/Thumb";
import { setWorkspace, useWorkspace } from "../workspace";
import { Assets } from "./Assets";
import { layerMenu } from "./layerMenu";

type Drop = { id: string; where: "above" | "below" | "in" } | null;

export const LeftPanel = memo(function LeftPanel() {
  const { leftTab } = useWorkspace();
  return (
    <aside className="panel left" aria-label="Layers and assets">
      <Tabs value={leftTab} tabs={[["layers", "Layers"], ["assets", "Assets"]]} onChange={(leftTab) => setWorkspace({ leftTab })} />
      {leftTab === "layers" ? <Layers /> : <Assets />}
    </aside>
  );
});

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="search">
      <Icon name="search" size={14} />
      <input
        value={value}
        placeholder={label}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") value ? onChange("") : e.currentTarget.blur();
        }}
      />
      {value && <IconButton icon="x" size={12} label="Clear search" onClick={() => onChange("")} />}
    </label>
  );
}

function Layers() {
  useStructure();
  const doc = editor.doc;
  const sel = editor.state.selection;
  const { renaming, collapsed } = getUi();
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop>(null);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);

  // Searching shows matches with the groups that lead to them.
  const q = query.trim().toLowerCase();
  const matches = (n: AnimaNode): boolean => n.name.toLowerCase().includes(q) || (n.type === "group" && n.children.some((c) => doc.nodes[c] && matches(doc.nodes[c]!)));
  // Groups start collapsed when large, so imported art and big scenes stay navigable.
  const isCollapsed = (n: AnimaNode) => !q && n.type === "group" && (collapsed[n.id] ?? n.children.length > 8);
  const rows: { node: AnimaNode; depth: number }[] = [];
  // Top of the list = top of the stack, like every design tool.
  const visit = (ids: string[], depth: number) => {
    for (const id of [...ids].reverse()) {
      const n = doc.nodes[id];
      if (!n || (q && !matches(n))) continue;
      rows.push({ node: n, depth });
      if (n.type === "group" && !isCollapsed(n)) visit(n.children, depth + 1);
    }
  };
  visit(doc.root, 0);

  const primary = sel[0];
  useEffect(() => {
    if (primary) list.current?.querySelector(`[data-id="${primary}"]`)?.scrollIntoView({ block: "nearest" });
  }, [primary]);

  const click = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) run("select.set", { ids: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] });
    else run("select.set", { ids: [id] });
  };

  const commitDrop = () => {
    if (!dragId || !drop || drop.id === dragId) return;
    const target = doc.nodes[drop.id]!;
    if (drop.where === "in" && target.type === "group") {
      run("node.reparent", { id: dragId, parent: target.id });
      return;
    }
    const parent = target.parent;
    const siblings = parent ? (doc.nodes[parent] as { children: string[] }).children : doc.root;
    const without = siblings.filter((x) => x !== dragId);
    const ti = without.indexOf(target.id);
    // The panel is drawn top-down, the stack bottom-up: "above" means a higher index.
    const index = drop.where === "above" ? ti + 1 : ti;
    if (doc.nodes[dragId]!.parent !== parent) run("node.reparent", { id: dragId, parent, index });
    else run("node.reorder", { id: dragId, to: index });
  };

  return (
    <>
      <SearchBox value={query} onChange={setQuery} label="Search layers" />
      <div
        className="layers"
        ref={list}
        role="tree"
        aria-label="Layers"
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return;
          run("select.set", { ids: [] });
          openMenu(e, layerMenu());
        }}
        onClick={(e) => e.target === e.currentTarget && run("select.set", { ids: [] })}
      >
        {rows.length === 0 &&
          (q ? (
            <p className="hint">No layer matches "{query.trim()}".</p>
          ) : (
            <div className="empty">
              <b>Empty artboard</b>
              Pick a shape tool (<kbd>R</kbd> <kbd>O</kbd> <kbd>P</kbd>) and drag on the canvas, or drop an SVG on it.
              <button type="button" className="btn" onClick={loadExample}>
                Open the example
              </button>
            </div>
          ))}
        {rows.map(({ node, depth }) => {
          const folded = isCollapsed(node);
          return (
            <div
              key={node.id}
              data-id={node.id}
              role="treeitem"
              aria-selected={sel.includes(node.id)}
              aria-expanded={node.type === "group" ? !folded : undefined}
              aria-level={depth + 1}
              className={`layer ${sel.includes(node.id) ? "sel" : ""} ${node.visible ? "" : "hidden"} ${drop?.id === node.id ? `drop-${drop.where}` : ""}`}
              style={{ paddingLeft: 4 + depth * 14 }}
              draggable={renaming !== node.id && !q}
              onDragStart={(e) => {
                setDragId(node.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => {
                setDragId(null);
                setDrop(null);
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                const where = node.type === "group" && y > 0.3 && y < 0.7 ? "in" : y < 0.5 ? "above" : "below";
                if (drop?.id !== node.id || drop.where !== where) setDrop({ id: node.id, where });
              }}
              onDrop={(e) => {
                e.preventDefault();
                commitDrop();
                setDrop(null);
                setDragId(null);
              }}
              onClick={(e) => click(e, node.id)}
              onDoubleClick={() => setUi({ renaming: node.id })}
              onContextMenu={(e) => {
                if (!sel.includes(node.id)) run("select.set", { ids: [node.id] });
                openMenu(e, layerMenu());
              }}
            >
              {node.type === "group" ? (
                <button
                  type="button"
                  className="twisty"
                  aria-label={folded ? "Expand group" : "Collapse group"}
                  onClick={(e) => {
                    e.stopPropagation();
                    setUi({ collapsed: { ...collapsed, [node.id]: !folded } });
                  }}
                >
                  <Icon name="chevron" size={12} rotate={folded ? -90 : 0} />
                </button>
              ) : (
                <span className="twisty" />
              )}
              <Thumb id={node.id} />
              {renaming === node.id ? (
                <input
                  className="lname"
                  autoFocus
                  defaultValue={node.name}
                  aria-label="Layer name"
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    if (getUi().renaming !== node.id) return; // cancelled with Escape
                    const name = e.target.value.trim();
                    if (name && name !== node.name) run("node.update", { id: node.id, props: { name } });
                    setUi({ renaming: null });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setUi({ renaming: null });
                    e.stopPropagation();
                  }}
                />
              ) : (
                <span className="lname">{node.name}</span>
              )}
              {(node.type === "instance" || (node.type === "group" && node.component)) && (
                <span className={`tag ${node.type === "instance" ? "inst" : ""}`} {...tip(node.type === "instance" ? "Instance" : "Main component")}>
                  <Icon name="component" size={13} />
                </span>
              )}
              <IconButton
                icon={node.visible ? "eye" : "eyeOff"}
                size={14}
                label={node.visible ? "Hide" : "Show"}
                className={node.visible ? "quiet" : ""}
                onClick={(e) => {
                  e.stopPropagation();
                  run("node.update", { id: node.id, props: { visible: !node.visible } });
                }}
              />
              <IconButton
                icon={node.locked ? "lock" : "unlock"}
                size={13}
                label={node.locked ? "Unlock" : "Lock"}
                className={node.locked ? "" : "quiet"}
                onClick={(e) => {
                  e.stopPropagation();
                  run("node.update", { id: node.id, props: { locked: !node.locked } });
                }}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

import type { MenuItem } from "../ui/Menu";
import { copySelection, editor, pasteClipboard, run, setUi } from "../store";
import { setWorkspace, showSide } from "../workspace";

/** Menu for the current selection, shared by the Layers panel and the canvas. */
export function layerMenu(): MenuItem[] {
  const ids = editor.state.selection;
  const nodes = ids.map((id) => editor.doc.nodes[id]!).filter(Boolean);
  if (!nodes.length)
    return [
      { label: "Paste", icon: "copy", keys: "Mod+V", onSelect: pasteClipboard },
      { label: "Select all", keys: "Mod+A", disabled: !editor.doc.root.length, onSelect: () => run("select.set", { ids: [...editor.doc.root] }) },
    ];
  const one = nodes.length === 1 ? nodes[0]! : null;
  const order = (to: "up" | "down" | "top" | "bottom") => () => ids.forEach((id) => run("node.reorder", { id, to }));
  const locked = nodes.every((n) => n.locked), hidden = nodes.every((n) => !n.visible);
  return [
    ...(one ? [{ label: "Rename", icon: "pen", onSelect: () => (showSide("left", true), setWorkspace({ leftTab: "layers" }), setUi({ renaming: one.id, focus: false })) } as MenuItem] : []),
    { label: "Copy", icon: "copy", keys: "Mod+C", onSelect: () => copySelection() },
    { label: "Paste", keys: "Mod+V", onSelect: pasteClipboard },
    { label: "Duplicate", keys: "Mod+D", onSelect: () => run("node.duplicate", { ids }) },
    "-",
    { label: "Group", icon: "group", keys: "Mod+G", onSelect: () => run("node.group", { ids }) },
    ...(one?.type === "group" ? [{ label: "Ungroup", keys: "Mod+Shift+G", onSelect: () => run("node.ungroup", { id: one.id }) } as MenuItem] : []),
    ...(one?.type === "instance"
      ? ([
          { label: "Select main component", icon: "component", onSelect: () => run("select.set", { ids: [one.source] }) },
          { label: "Detach instance", onSelect: () => run("component.detach", { id: one.id }) },
        ] as MenuItem[])
      : one?.type === "group" && one.component
        ? ([
            { label: "Place instance", icon: "component", onSelect: () => run("component.place", { component: one.id }) },
            { label: "Turn back into group", onSelect: () => run("component.release", { id: one.id }) },
          ] as MenuItem[])
        : [{ label: "Create component", icon: "component", onSelect: () => run("component.create", { ids }) } as MenuItem]),
    ...(one && ["rect", "ellipse", "polygon", "star"].includes(one.type) ? [{ label: "Convert to path", icon: "nib", onSelect: () => run("node.convertToPath", { id: one.id }) } as MenuItem] : []),
    "-",
    { label: "Bring to front", keys: "Mod+Shift+]", onSelect: order("top") },
    { label: "Bring forward", keys: "Mod+]", onSelect: order("up") },
    { label: "Send backward", keys: "Mod+[", onSelect: order("down") },
    { label: "Send to back", keys: "Mod+Shift+[", onSelect: order("bottom") },
    "-",
    { label: hidden ? "Show" : "Hide", icon: hidden ? "eye" : "eyeOff", onSelect: () => run("node.updateMany", { ids, props: { visible: hidden } }) },
    { label: locked ? "Unlock" : "Lock", icon: locked ? "unlock" : "lock", onSelect: () => run("node.updateMany", { ids, props: { locked: !locked } }) },
    "-",
    { label: "Delete", icon: "trash", keys: "Del", danger: true, onSelect: () => run("node.delete", { ids }) },
  ];
}

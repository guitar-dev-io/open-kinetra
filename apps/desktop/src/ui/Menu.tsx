import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../icons";
import { keyLabel } from "./keys";

export type MenuItem =
  | "-"
  | { heading: string }
  | { label: string; icon?: IconName; keys?: string; checked?: boolean; danger?: boolean; disabled?: boolean; onSelect: () => void };

interface MenuState {
  x: number;
  y: number;
  /** Set for dropdowns: flip above this edge when there is no room below. */
  top?: number;
  align?: "start" | "end";
  items: MenuItem[];
  from: Element | null;
}

let show: ((m: MenuState | null) => void) | null = null;

/** Context menu at the pointer. */
export function openMenu(e: { clientX: number; clientY: number; preventDefault(): void }, items: MenuItem[]) {
  e.preventDefault();
  show?.({ x: e.clientX, y: e.clientY, items, from: document.activeElement });
}

/** Dropdown under a button. */
export function openDropdown(el: Element, items: MenuItem[], align: "start" | "end" = "start") {
  const r = el.getBoundingClientRect();
  show?.({ x: align === "end" ? r.right : r.left, y: r.bottom + 4, top: r.top - 4, align, items, from: el });
}

export function Dropdown({ items, align, className = "btn ghost", children, ...rest }: { items: () => MenuItem[]; align?: "start" | "end" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={className} aria-haspopup="menu" onClick={(e) => openDropdown(e.currentTarget, items(), align)} {...rest}>
      {children}
    </button>
  );
}

/** The one place menus render, so panels with overflow never clip them. */
export function MenuHost() {
  const [m, setM] = useState<MenuState | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useEffect(() => {
    show = setM;
    return () => void (show = null);
  }, []);
  useLayoutEffect(() => {
    if (!m) return;
    const r = ref.current!.getBoundingClientRect();
    const left = Math.max(8, Math.min(m.align === "end" ? m.x - r.width : m.x, innerWidth - r.width - 8));
    const below = m.y + r.height <= innerHeight - 8;
    const top = below ? m.y : m.top !== undefined && m.top - r.height >= 8 ? m.top - r.height : Math.max(8, innerHeight - r.height - 8);
    setPos({ left, top });
    ref.current!.focus({ preventScroll: true });
  }, [m]);
  useEffect(() => {
    if (!m) return;
    const close = () => setM(null);
    const key = (e: KeyboardEvent) => {
      const btns = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown") btns[(i + 1) % btns.length]?.focus();
      else if (e.key === "ArrowUp") btns[(i <= 0 ? btns.length : i) - 1]?.focus();
      else if (e.key === "Enter" || e.key === " ") btns[i]?.click();
      else if (e.key === "Escape" || e.key === "Tab") {
        close();
        if (m.from instanceof HTMLElement) m.from.focus();
      }
      // While a menu is open it owns the keyboard: no tool switches or deletes underneath.
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [m]);
  if (!m) return null;
  const marks = m.items.some((i) => typeof i === "object" && "checked" in i);
  return (
    <div className="menu" ref={ref} role="menu" tabIndex={-1} style={pos} onContextMenu={(e) => e.preventDefault()}>
      {m.items.map((it, i) =>
        it === "-" ? (
          <hr key={i} />
        ) : "heading" in it ? (
          <div key={i} className="menu-head">{it.heading}</div>
        ) : (
          <button
            key={i}
            type="button"
            role={it.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={it.checked}
            className={it.danger ? "danger" : ""}
            disabled={it.disabled}
            onPointerEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              setM(null);
              it.onSelect();
            }}
          >
            {marks && <span className="tick">{it.checked && <Icon name="check" size={14} />}</span>}
            {it.icon && <Icon name={it.icon} size={15} />}
            <span className="grow">{it.label}</span>
            {it.keys && <kbd>{keyLabel(it.keys)}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}

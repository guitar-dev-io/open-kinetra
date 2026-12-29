import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { keyLabel } from "./keys";

/** Spread on a control: a tooltip, its shortcut, and the accessible name in one go. */
export const tip = (label: string, keys?: string) => ({ "data-tip": label, "data-keys": keys, "aria-label": label });

/** One tooltip for the whole window, driven by data-tip attributes. */
export function TooltipHost() {
  const [t, setT] = useState<{ label: string; keys?: string; r: DOMRect } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cur: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      cur = null;
      setT(null);
    };
    const enter = (e: Event) => {
      const el = (e.target as Element).closest?.("[data-tip]") ?? null;
      if (el === cur) return;
      hide();
      if (!el || (e.type === "focusin" && !el.matches(":focus-visible"))) return;
      cur = el;
      timer = setTimeout(() => el.isConnected && setT({ label: el.getAttribute("data-tip")!, keys: el.getAttribute("data-keys") ?? undefined, r: el.getBoundingClientRect() }), 450);
    };
    document.addEventListener("pointerover", enter);
    document.addEventListener("focusin", enter);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("pointerleave", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", enter);
      document.removeEventListener("focusin", enter);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("pointerleave", hide);
    };
  }, []);
  useLayoutEffect(() => {
    if (!t) return;
    const el = ref.current!;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(t.r.left + t.r.width / 2 - w / 2, innerWidth - w - 8))}px`;
    el.style.top = `${t.r.bottom + 6 + h > innerHeight ? t.r.top - h - 6 : t.r.bottom + 6}px`;
  }, [t]);
  return t ? (
    <div className="tooltip" ref={ref} role="tooltip">
      {t.label}
      {t.keys && <kbd>{keyLabel(t.keys)}</kbd>}
    </div>
  ) : null;
}

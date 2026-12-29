import { Icon, type IconName } from "../icons";
import { tip } from "./Tooltip";

export function IconButton({ icon, label, keys, on, size = 16, className = "", ...rest }: { icon: IconName; label: string; keys?: string; on?: boolean; size?: number } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`ib ${on ? "on" : ""} ${className}`} aria-pressed={on} {...tip(label, keys)} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} className={value === id ? "on" : ""} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className={`switch ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

/** Drag handle between two panels. Double click restores the default size; arrow keys resize too. */
export function Splitter({ axis, value, dir, onChange, onReset, area, label }: { axis: "x" | "y"; value: number; dir: 1 | -1; onChange: (v: number) => void; onReset: () => void; area: string; label: string }) {
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const p0 = axis === "x" ? e.clientX : e.clientY;
    const move = (ev: PointerEvent) => onChange(value + ((axis === "x" ? ev.clientX : ev.clientY) - p0) * dir);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div
      className={`splitter ${axis} ${area}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-valuenow={value}
      onPointerDown={down}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(value + d * dir * 16);
      }}
    />
  );
}

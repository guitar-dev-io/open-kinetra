import { onThemeChange } from "../workspace";

/** Overlay colours for the canvas, resolved from the design tokens once per theme change. */
export const colors = { accent: "#8295ff", soft: "#8295ff2b", grid: "#8295ff" };

export function syncColors() {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  colors.accent = read("--accent", colors.accent);
  colors.soft = read("--accent-soft", colors.soft);
  colors.grid = read("--canvas-grid", colors.grid);
}
onThemeChange(syncColors);

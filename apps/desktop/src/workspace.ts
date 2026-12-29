import { useSyncExternalStore } from "react";

/** Window layout and view preferences. Never part of the document, remembered between launches. */
export interface Workspace {
  theme: "dark" | "light" | "system";
  left: boolean;
  right: boolean;
  bottom: boolean;
  leftW: number;
  rightW: number;
  bottomH: number;
  leftTab: "layers" | "assets";
  rightTab: "properties" | "assistant";
  grid: boolean;
  /** Dragging sticks to layers, the artboard and the grid when it is shown. */
  snap: boolean;
  /** Inspector sections the user folded. */
  folded: Record<string, boolean>;
  lockSize: boolean;
  lockScale: boolean;
  /** Side panel open as a drawer in a narrow window. */
  drawer: "" | "left" | "right";
}

export const LIMITS = { leftW: [200, 480], rightW: [264, 480], bottomH: [120, 640] } as const;
/** Below this window width the side panels become drawers over the canvas, one at a time. */
export const NARROW = 960;

const DEFAULTS: Workspace = {
  theme: "dark",
  left: true,
  right: true,
  bottom: true,
  leftW: 260,
  rightW: 300,
  bottomH: 264,
  leftTab: "layers",
  rightTab: "properties",
  grid: false,
  snap: true,
  folded: {},
  lockSize: false,
  lockScale: false,
  drawer: "",
};
const KEY = "anima.workspace";

const clamp = (v: number, [min, max]: readonly [number, number]) => Math.round(Math.min(max, Math.max(min, v)));

/** Merge a stored layout over the defaults, dropping anything with the wrong type. */
export function restoreWorkspace(raw: string | null): Workspace {
  const out: Workspace = { ...DEFAULTS };
  try {
    const saved = JSON.parse(raw ?? "{}") as Record<string, unknown>;
    for (const k of Object.keys(DEFAULTS) as (keyof Workspace)[]) {
      if (saved && saved[k] !== null && typeof saved[k] === typeof DEFAULTS[k]) (out as unknown as Record<string, unknown>)[k] = saved[k];
    }
  } catch {
    /* corrupt entry: use the defaults */
  }
  for (const k of ["leftW", "rightW", "bottomH"] as const) out[k] = Number.isFinite(out[k]) ? clamp(out[k], LIMITS[k]) : DEFAULTS[k];
  if (!["dark", "light", "system"].includes(out.theme)) out.theme = DEFAULTS.theme;
  if (!["layers", "assets"].includes(out.leftTab)) out.leftTab = DEFAULTS.leftTab;
  if (!["properties", "assistant"].includes(out.rightTab)) out.rightTab = DEFAULTS.rightTab;
  out.drawer = "";
  return out;
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let ws: Workspace = restoreWorkspace(read());
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const getWorkspace = () => ws;

export function setWorkspace(patch: Partial<Workspace>) {
  ws = { ...ws, ...patch };
  for (const k of ["leftW", "rightW", "bottomH"] as const) ws[k] = clamp(ws[k], LIMITS[k]);
  if (patch.theme) applyTheme();
  for (const l of listeners) l();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(ws));
    } catch {
      /* storage full or unavailable */
    }
  }, 200);
}

/** Is a side panel on screen right now? */
export const sideShown = (side: "left" | "right", narrow = window.innerWidth < NARROW) => (narrow ? ws.drawer === side : ws[side]);

export function showSide(side: "left" | "right", on: boolean) {
  if (window.innerWidth < NARROW) setWorkspace({ drawer: on ? side : "" });
  else setWorkspace({ [side]: on });
}

export const resetLayout = () => {
  const { left, right, bottom, leftW, rightW, bottomH } = DEFAULTS;
  setWorkspace({ left, right, bottom, leftW, rightW, bottomH, folded: {} });
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useWorkspace = () => useSyncExternalStore(subscribe, getWorkspace);

const themeListeners = new Set<() => void>();
export const onThemeChange = (l: () => void) => {
  themeListeners.add(l);
  return () => void themeListeners.delete(l);
};
const systemLight = window.matchMedia("(prefers-color-scheme: light)");

export function applyTheme() {
  const t = ws.theme === "system" ? (systemLight.matches ? "light" : "dark") : ws.theme;
  document.documentElement.dataset.theme = t;
  for (const l of themeListeners) l();
}
systemLight.addEventListener("change", () => ws.theme === "system" && applyTheme());

const subscribeWidth = (l: () => void) => {
  window.addEventListener("resize", l);
  return () => window.removeEventListener("resize", l);
};
export const useWindowWidth = () => useSyncExternalStore(subscribeWidth, () => window.innerWidth);
export const useNarrow = () => useSyncExternalStore(subscribeWidth, () => window.innerWidth < NARROW);

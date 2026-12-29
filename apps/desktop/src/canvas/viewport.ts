import { editor, getUi, setUi } from "../store";
import { toWorld } from "./geometry";

// Pan and zoom, shared by the canvas, toolbar, status bar and shortcuts. The stage element registers itself here.
let stage: HTMLElement | null = null;
export const setStage = (el: HTMLElement | null) => void (stage = el);

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;

let fitted: { zoom: number; panX: number; panY: number } | null = null;
/** Still showing the last fit? Then a resize should fit again instead of cropping the artwork. */
export const isFitted = () => {
  const u = getUi();
  return !!fitted && fitted.zoom === u.zoom && fitted.panX === u.panX && fitted.panY === u.panY;
};

export function fitView() {
  const d = editor.doc;
  const w = stage?.clientWidth ?? 0, h = stage?.clientHeight ?? 0;
  if (!w || !h) return;
  const margin = getUi().preview ? 180 : Math.min(120, w * 0.15, h * 0.2);
  const zoom = Math.min((w - margin) / d.width, (h - margin) / d.height, 2);
  fitted = { zoom, panX: (w - d.width * zoom) / 2, panY: (h - d.height * zoom) / 2 };
  setUi(fitted);
}

/** Zoom keeping the stage point (sx, sy) in place; defaults to the centre. */
export function zoomTo(value: number, sx = (stage?.clientWidth ?? 0) / 2, sy = (stage?.clientHeight ?? 0) / 2) {
  const { zoom: z0, panX, panY } = getUi();
  const w = toWorld({ zoom: z0, panX, panY }, sx, sy);
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  setUi({ zoom, panX: sx - w.x * zoom, panY: sy - w.y * zoom });
}
export const zoomBy = (f: number, sx?: number, sy?: number) => zoomTo(getUi().zoom * f, sx, sy);

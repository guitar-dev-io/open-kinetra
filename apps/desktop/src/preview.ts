import { editor, getUi, setTime, setUi, type UiState } from "./store";
import { fitView } from "./canvas/viewport";

let before: Partial<UiState> | null = null;
let time = 0;
/** Two frames: one for React to lay out the new workspace, one for the stage to report its size. */
const settled = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** Play the artwork clean and full size, on the same canvas and renderer. */
export function enterPreview() {
  const u = getUi();
  if (u.preview) return;
  before = { mode: u.mode, playing: false, focus: u.focus, zoom: u.zoom, panX: u.panX, panY: u.panY };
  time = editor.state.time;
  const animated = !!editor.doc.activeAnimation;
  setUi({ preview: true, focus: true, tool: "select", editPath: null, smPreview: false, ...(animated ? { mode: "animate", playing: true } : {}) });
  setTime(0);
  settled(fitView);
}

export function exitPreview() {
  if (!before) return;
  const { zoom, panX, panY, ...rest } = before;
  before = null;
  setUi({ preview: false, smPreview: false, ...rest });
  setTime(time);
  settled(() => setUi({ zoom, panX, panY } as Partial<UiState>));
}

export function toggleFocus() {
  setUi({ focus: !getUi().focus });
}

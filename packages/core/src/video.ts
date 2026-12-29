import { getAnimation } from "./doc.js";
import type { AnimaDocument } from "./types.js";

/**
 * Frame rate to render a video format at. GIF stores each frame's delay in whole 1/100 s and browsers slow a 1/100 s
 * delay down to 1/10 s, so GIF uses the nearest rate with an even delay of at least 2/100 s (60 -> 50, 30 -> 33.3).
 */
export function videoFps(format: string, fps: number): number {
  return format === "gif" ? 100 / Math.max(2, Math.round(100 / fps)) : fps;
}

export interface VideoSettings {
  animation?: string | null;
  fps?: number;
  scale?: number;
  /** Part of the clip to export, in seconds. Default: all of it. */
  from?: number;
  to?: number;
  /** Repeat the clip this many times. */
  loops?: number;
}

export interface VideoPlan {
  width: number;
  height: number;
  fps: number;
  frames: number;
  /** Clip time shown by each output frame. */
  timeAt: (frame: number) => number;
}

/** Size, rate and frame times of a video export: one answer for the app, the CLI and agents. */
export function planVideo(doc: AnimaDocument, format: string, o: VideoSettings = {}): VideoPlan {
  const animated = doc.animations.length > 0 && !!(o.animation ?? doc.activeAnimation);
  const end = animated ? getAnimation(doc, o.animation ?? doc.activeAnimation).duration || 1 : 1;
  const scale = o.scale ?? 1, loops = o.loops ?? 1;
  if (!(scale > 0)) throw new Error("scale: must be more than 0, for example 0.5 or 2");
  if (!Number.isInteger(loops) || loops < 1) throw new Error("loops: must be a whole number from 1");
  if (o.fps !== undefined && !(o.fps >= 1 && o.fps <= 240)) throw new Error("fps: must be between 1 and 240");
  const from = o.from ?? 0, to = Math.min(o.to ?? end, end);
  if (!(from >= 0) || !(to > from)) throw new Error(`from/to: pick a range inside the clip, 0 to ${+end.toFixed(3)} seconds, with "to" after "from"`);
  const fps = videoFps(format, o.fps ?? doc.fps);
  const part = Math.max(1, Math.round((to - from) * fps));
  const whole = from === 0 && to === end;
  // Even dimensions keep yuv420p encoders happy.
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  const frames = whole ? Math.max(1, Math.round(end * loops * fps)) : part * loops;
  // Playing the whole clip runs on, so ping-pong clips come back on the second loop.
  return { width: even(doc.width), height: even(doc.height), fps, frames, timeAt: (f) => (whole ? f / fps : from + (f % part) / fps) };
}

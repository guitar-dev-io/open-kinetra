/**
 * Frame rate to render a video format at. GIF stores each frame's delay in whole 1/100 s and browsers slow a 1/100 s
 * delay down to 1/10 s, so GIF uses the nearest rate with an even delay of at least 2/100 s (60 -> 50, 30 -> 33.3).
 */
export function videoFps(format: string, fps: number): number {
  return format === "gif" ? 100 / Math.max(2, Math.round(100 / fps)) : fps;
}

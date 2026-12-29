import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { withArtboard, createDocument, embedHtml, exportLottie, exportSvg, insertLottie, isDotLottie, isLottie, migrateDocument, parseLottie, readDotLottie, type AnimaDocument } from "@kinetra/core";

declare const __PLAYER_JS__: string;
import { renderPng, renderVideo } from "./render.js";

export function readDocument(path: string): AnimaDocument {
  const doc = JSON.parse(readFileSync(path, "utf8")) as AnimaDocument;
  if (doc.format !== "anima") throw new Error(`${path} is not a Kinetra document`);
  return migrateDocument(doc);
}

/** An .anima file, or a Lottie .json / .lottie converted to a new document. Read-only uses: export, inspect, sheet, doc_open. */
export function openAny(path: string, warnings: string[] = []): AnimaDocument {
  const bytes = readFileSync(path);
  let json: unknown;
  if (isDotLottie(bytes)) {
    const r = readDotLottie(bytes);
    json = r.json;
    warnings.push(...r.warnings);
  } else json = JSON.parse(bytes.toString("utf8"));
  if (!isLottie(json)) return readDocument(path);
  const l = parseLottie(json);
  const doc = createDocument({ name: basename(path).replace(/\.(json|lottie)$/i, "") });
  insertLottie(doc, l);
  warnings.push(...l.warnings);
  return doc;
}

export function writeDocument(path: string, doc: AnimaDocument): void {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  writeFileSync(path, JSON.stringify(doc, null, 2) + "\n");
}

export type ExportFormat = "anima" | "lottie" | "svg" | "png" | "mp4" | "webm" | "mov" | "gif" | "html";

export function formatFromPath(path: string): ExportFormat {
  const ext = extname(path).slice(1).toLowerCase();
  if (ext === "json") return "lottie";
  if (["anima", "svg", "png", "mp4", "webm", "mov", "gif", "html"].includes(ext)) return ext as ExportFormat;
  throw new Error(`Cannot tell the format from "${path}". Use .anima, .json (Lottie), .html (interactive web page), .svg, .png, .mp4, .webm, .mov or .gif`);
}

export interface ExportOptions {
  time?: number;
  animation?: string;
  /** Artboard to export (id or name), default the open one. */
  artboard?: string;
  scale?: number;
  fps?: number;
  /** Part of the clip for video formats, seconds. */
  from?: number;
  to?: number;
  loops?: number;
}

/** Write the document in the format implied by the file extension. */
export async function exportTo(file: AnimaDocument, path: string, opts: ExportOptions = {}): Promise<{ path: string; format: ExportFormat; bytes?: number; frames?: number; fps?: number }> {
  const format = formatFromPath(path);
  const doc = withArtboard(file, opts.artboard);
  mkdirSync(dirname(resolve(path)), { recursive: true });
  const write = (data: string | Buffer) => {
    writeFileSync(path, data);
    return { path, format, bytes: Buffer.byteLength(data) };
  };
  switch (format) {
    case "anima":
      writeDocument(path, file);
      return { path, format };
    case "lottie":
      return write(JSON.stringify(exportLottie(doc, opts.animation)));
    case "svg":
      return write(exportSvg(doc, opts.time ?? 0, opts.animation));
    case "html":
      return write(embedHtml(file, __PLAYER_JS__, { artboard: opts.artboard }));
    case "png":
      return write(await renderPng(doc, { time: opts.time, animation: opts.animation, scale: opts.scale }));
    default: {
      const r = await renderVideo(doc, path, { animation: opts.animation, fps: opts.fps, scale: opts.scale, from: opts.from, to: opts.to, loops: opts.loops });
      return { path, format, frames: r.frames, fps: r.fps };
    }
  }
}

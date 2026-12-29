import { strFromU8, unzipSync } from "fflate";
import { isLottie } from "./lottie-import.js";

type Json = Record<string, any>;

const MAX_BYTES = 200 * 1024 * 1024;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" };

/** .lottie files are zip archives. */
export const isDotLottie = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;

export interface DotLottie {
  json: Json;
  /** Ids of every animation in the archive; the first one, or the manifest's initial one, is read by default. */
  animations: string[];
  warnings: string[];
}

function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Read one animation of a .lottie archive (versions 1 and 2) as Lottie JSON with its images embedded. */
export function readDotLottie(bytes: Uint8Array, animation?: string): DotLottie {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_BYTES) throw new Error("it unpacks to more than 200 MB");
        return true;
      },
    });
  } catch (e) {
    throw new Error(`Not a readable .lottie archive: ${(e as Error).message}`);
  }
  const parse = (path: string): Json => {
    try {
      return JSON.parse(strFromU8(files[path]!)) as Json;
    } catch {
      throw new Error(`${path} inside the .lottie file is not valid JSON`);
    }
  };
  const manifest: Json = files["manifest.json"] ? parse("manifest.json") : {};
  const at = new Map<string, string>();
  for (const p of Object.keys(files)) {
    const m = /^(?:a|animations)\/(.+)\.json$/.exec(p);
    if (m) at.set(m[1]!, p);
  }
  if (!at.size) throw new Error("This .lottie file holds no animations");
  const listed = (Array.isArray(manifest.animations) ? manifest.animations : []).map((a: Json) => String(a?.id)).filter((id: string) => at.has(id));
  const ids = [...new Set<string>([...listed, ...at.keys()])];
  const first = String(manifest.initial?.animation ?? manifest.activeAnimationId ?? "");
  const id = animation ?? (at.has(first) ? first : ids[0]!);
  if (!at.has(id)) throw new Error(`animation: "${id}" is not in this .lottie file, it has ${ids.join(", ")}`);
  const json = parse(at.get(id)!);
  if (!isLottie(json)) throw new Error(`Animation "${id}" in this .lottie file is not Lottie JSON`);
  const warnings: string[] = [];
  for (const a of (json.assets ?? []) as Json[]) {
    if (typeof a?.p !== "string" || a.p.startsWith("data:")) continue;
    const name = a.p.split("/").pop()!;
    const path = [`i/${name}`, `images/${name}`].find((p) => files[p]);
    const mime = MIME[name.split(".").pop()!.toLowerCase()];
    if (!path || !mime) continue;
    a.p = `data:${mime};base64,${base64(files[path]!)}`;
    a.u = "";
    a.e = 1;
  }
  if (ids.length > 1) warnings.push(`This .lottie file holds ${ids.length} animations (${ids.join(", ")}), "${id}" was opened`);
  if (Object.keys(files).some((p) => /^(s|states|t|themes)\//.test(p))) warnings.push("State machines and themes in the .lottie file are not imported");
  return { json, animations: ids, warnings };
}

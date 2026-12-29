import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export interface FindEnv {
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  home: string;
  runnable: (path: string) => boolean;
}

function runnable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Where ffmpeg is: KINETRA_FFMPEG, then PATH, then the folders package managers use. Apps and agents started from a
 * desktop often get a PATH without Homebrew. Keep in step with `find_ffmpeg` in apps/desktop/src-tauri/src/main.rs.
 */
export function findFfmpeg({ env, platform, home, runnable: ok }: FindEnv = { env: process.env, platform: process.platform, home: homedir(), runnable }): string {
  if (env.KINETRA_FFMPEG) {
    if (ok(env.KINETRA_FFMPEG)) return env.KINETRA_FFMPEG;
    throw new Error(`KINETRA_FFMPEG: ${env.KINETRA_FFMPEG} is not a program that can run. Point it at the ffmpeg binary or unset it`);
  }
  const win = platform === "win32";
  const known = win
    ? [
        env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
        join(home, "scoop", "shims"),
        env.ProgramData && join(env.ProgramData, "chocolatey", "bin"),
        env.ProgramFiles && join(env.ProgramFiles, "ffmpeg", "bin"),
        "C:\\ffmpeg\\bin",
      ]
    : ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin", "/snap/bin", "/home/linuxbrew/.linuxbrew/bin", join(home, ".local", "bin")];
  const dirs = [...(env.PATH ?? env.Path ?? "").split(delimiter), ...known].filter((d): d is string => !!d);
  for (const d of dirs) {
    const p = join(d, win ? "ffmpeg.exe" : "ffmpeg");
    if (ok(p)) return p;
  }
  const how = win ? "winget install Gyan.FFmpeg" : platform === "darwin" ? "brew install ffmpeg" : "sudo apt install ffmpeg";
  throw new Error(`ffmpeg was not found, video and GIF export need it. Install it (${how}) or set KINETRA_FFMPEG to its full path`);
}

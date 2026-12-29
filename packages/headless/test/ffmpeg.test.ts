import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { findFfmpeg } from "../src/ffmpeg.js";

const find = (have: string[], env: Record<string, string> = {}, platform: NodeJS.Platform = "darwin") => findFfmpeg({ env, platform, home: "/me", runnable: (p) => have.includes(p) });

describe("finding ffmpeg", () => {
  it("prefers the override, then PATH, then package manager folders", () => {
    const brew = join("/opt/homebrew/bin", "ffmpeg"), own = join("/a", "ffmpeg");
    expect(find([brew, own, "/x/ff"], { KINETRA_FFMPEG: "/x/ff", PATH: "/a" })).toBe("/x/ff");
    expect(find([brew, own], { PATH: ["/z", "/a"].join(delimiter) })).toBe(own);
    expect(find([brew], { PATH: "/usr/bin" })).toBe(brew);
  });

  it("says how to install it, or what is wrong with the override", () => {
    expect(() => find([])).toThrow(/brew install ffmpeg/);
    expect(() => find([], {}, "win32")).toThrow(/winget install/);
    expect(() => find([], { KINETRA_FFMPEG: "/nope" })).toThrow(/KINETRA_FFMPEG: \/nope/);
  });
});

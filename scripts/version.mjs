// Every place that carries the version. `node scripts/version.mjs` checks that they agree (and match a tag when given
// one), `node scripts/version.mjs set 0.3.0` writes them.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const json = /("version":\s*")([^"]+)(")/;
const PLACES = [
  ["package.json", json],
  ["packages/core/package.json", json],
  ["packages/headless/package.json", json],
  ["packages/player/package.json", json],
  ["apps/desktop/package.json", json],
  ["apps/desktop/src-tauri/tauri.conf.json", json],
  ["apps/desktop/src-tauri/Cargo.toml", /(\nversion = ")([^"]+)(")/],
  ["apps/desktop/src-tauri/Cargo.lock", /(name = "anima"\r?\nversion = ")([^"]+)(")/],
  ["packages/core/src/index.ts", /(ANIMA_VERSION = ")([^"]+)(")/],
  ["packages/player/src/player.ts", /(PLAYER_VERSION = ")([^"]+)(")/],
];
const [cmd, arg] = process.argv.slice(2);
const read = (f) => readFileSync(new URL(f, root), "utf8");

if (cmd === "set") {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(arg ?? "")) throw new Error("usage: node scripts/version.mjs set 1.2.3");
  for (const [f, re] of PLACES) {
    const s = read(f);
    if (!re.test(s)) throw new Error(`${f}: no version found`);
    writeFileSync(new URL(f, root), s.replace(re, `$1${arg}$3`));
  }
  console.log(`Version ${arg} written to ${PLACES.length} files. Run npm install to refresh package-lock.json`);
} else {
  const found = PLACES.map(([f, re]) => [f, re.exec(read(f))?.[2]]);
  const want = (cmd ?? found[0][1]).replace(/^v/, "");
  const off = found.filter(([, v]) => v !== want);
  if (off.length) {
    console.error(`Expected version ${want}:\n${off.map(([f, v]) => `  ${f}: ${v}`).join("\n")}`);
    process.exit(1);
  }
  console.log(want);
}

# Kinetra

Kinetra (repo `guitar-dev-io/open-kinetra`, MIT): desktop 2D vector design + animation editor that AI agents can drive.
Fork of RaveAnima (`vibecoderkz/raveanima`), a clean-room alternative to Rive.
Research log: [RESEARCH.md](RESEARCH.md). Recon of Rive: [replica/recon.md](replica/recon.md), [replica/features.csv](replica/features.csv).

## Architecture
- `packages/core` (TS, no DOM): `types.ts` document model (plain JSON, ids `n1`, `a1`), `editor.ts` command registry
  + snapshot undo (`historyKey` coalesces drags, `batch` is atomic), `commands.ts` every command (zod params, they are
  the API for UI, CLI, MCP and bridge), `animation.ts` evaluate/loop, `easing.ts`, `geometry.ts`, `render.ts`
  (Canvas2D subset + SVG), `artboards.ts` (open artboard = the document's own fields, others parked in `artboards[].content`), `lottie.ts` (export), `lottie-import.ts`, `dotlottie.ts`, `video.ts` (export plan), `instances.ts` (components: instances resolve to copies at evaluate time).
- `packages/headless`: `render.ts` (@napi-rs/canvas PNG, contact sheet, ffmpeg video), `mcp.ts`, `cli.ts`, `backend.ts`
  (LocalBackend in-process, BridgeBackend -> desktop window). Build: `node build.mjs` -> `dist/anima.js`.
- `apps/desktop`: React UI (`src/store.ts` is the hub: `editProp` = design edit or auto-key in Animate mode),
  `src/canvas/Canvas.tsx` (tools, selection, handles, pen; no layout), `src/canvas/viewport.ts` (pan and zoom), `src/panels/*`,
  `src/ui/*` (menus, tooltips, fields), `src/workspace.ts` (remembered layout and theme), `src/timeline.ts` (pure timeline and graph editor logic),
  `src/agent.ts` (serves and logs bridge requests), `src/prompts.ts` (prompts waiting for an agent), `src/platform.ts` (Tauri IPC, export). Rust `src-tauri/src/main.rs`: files, video_start/frame/finish -> ffmpeg, bridge HTTP on 127.0.0.1:47900.

## Rules
- Clean-room: learn Rive from public docs and the MIT runtime only. Never decompile or copy the Rive editor.
- New features = new commands in `core/commands.ts` first, UI second. Agents must be able to do everything the UI does.
- Error messages are part of the agent UX: name the field and the fix.
- Look: tokens in `apps/desktop/src/styles/tokens.css` only (dark `#171A21`, accent `#8295FF`, light theme too), heroicons outline, no emoji, no em-dash in UI copy.
- Panels that show no live values use `useStructure()`, not `useStore()`, so playback does not re-render them.
- Never show fake AI or connection state: the app has no model, agents connect through MCP.
- Attribution "Based on RaveAnima by Dias Zhumagaliyev: https://dias.now" (`ATTRIBUTION` in core): About dialog, `kinetra --version`, README. Keep the original copyright line in LICENSE.
- Names: user-facing name is Kinetra (`PRODUCT_NAME` in core). Internal ids keep "anima" on purpose: `anima` and `raveanima` CLI aliases, `.anima` files and `format:"anima"`, MCP tool names, `<anima-player>`, `packages/headless/dist/anima.js`, `~/.config/anima/bridge.token`, port 47900, Cargo crate name.
- SF Pro font files are gitignored (Apple license forbids redistribution); never commit them.
- Before done: `npm run build` clean (tests + typecheck + bundles).

<p align="center">
  <img src="brand/kinetra-mark.svg" alt="" width="88">
</p>
<h1 align="center">Kinetra</h1>
<p align="center"><b>Open Source. Infinite Motion.</b></p>

Open-source, AI-powered vector animation and Lottie design studio. People and AI agents use the same tools: every
action in the window is a typed command that an agent can run over MCP or the CLI.

![Kinetra with the owl example open](docs/screenshot.png)

> Kinetra is a fork of [RaveAnima](https://github.com/vibecoderkz/raveanima) by Dias Zhumagaliyev, under the same MIT
> License. The engine, renderer, file format, MCP server and CLI come from that project.

- **Draw**: rectangles, ellipses, polygons, stars, pen paths with editable points, text, images, groups, several solid or gradient fills and strokes per layer, dashed strokes, trim paths, snapping to layers, artboard and grid. SVG import turns files into native editable shapes. Reusable components with linked instances. Several artboards per file.
- **Animate**: timelines with loop / ping-pong, keyframes on any numeric or colour property, path morphing, easing presets, a cubic-bezier editor and a value graph editor, copy and paste keyframes, auto-key in Animate mode, animation presets.
- **Import Lottie**: opens Lottie `.json` and `.lottie` files as editable layers with keyframes, including time remapping and moving masks, and lists what it had to approximate.
- **Interact**: state machines with inputs, states, transitions and pointer listeners, played by the `<anima-player>` web component.
- **Export**: Lottie JSON (lottie-web, iOS, Android, Flutter, Skottie), a self-contained interactive HTML page, MP4, GIF, WebM with alpha, MOV, SVG, PNG. Size, frame rate, range and loops are adjustable.
- **For agents**: every action is a typed command with undo. Agents drive the open window live and pick up prompts you write in it, or work headless without any window, through MCP or the CLI.

Documents are plain JSON (`.anima`), easy to diff, review and generate.

## Requirements

- Node.js 22.12 or newer and npm.
- `ffmpeg` for video and GIF export (CLI and desktop). It is found on `PATH` and in the usual Homebrew, Snap, Scoop, Chocolatey and WinGet folders; set `KINETRA_FFMPEG` to use another one.
- For the desktop app only: Rust (stable) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. Each OS builds its own installers.

## Quick start

```bash
git clone https://github.com/guitar-dev-io/open-kinetra.git
cd open-kinetra
npm install
npm test                       # core tests
npm run build                  # tests + typecheck + player, CLI and desktop web bundles (no Rust needed)
npm run desktop                # Tauri dev window (needs Rust)
npm run desktop:build          # installers for the OS you run it on
```

## CLI

```bash
npx kinetra new hello.anima --width 1080 --height 1080
npx kinetra run hello.anima node.add '{"type":"rect","props":{"width":200,"height":200,"fill":"#FF3B2E"}}'
npx kinetra export hello.anima hello.png
npx kinetra export hello.anima hello.json     # Lottie
npx kinetra commands                          # every command with its description
npx kinetra --help
```

Commands: `new | inspect | run | batch | export | sheet | commands | guide | prompt | mcp | setup`. The CLI bundle is committed at
`packages/headless/dist/anima.js`, so it works right after `npm install`; `npm run build` regenerates it.

`npx kinetra` works inside this repository only: the npm package named `kinetra` is a different project. This CLI is
prepared for npm as `open-kinetra` (not published yet).

## Agents (MCP)

```bash
# Drive the open window (you watch every step, Ctrl+Z undoes it)
claude mcp add kinetra -- node /path/to/open-kinetra/packages/headless/dist/anima.js mcp --live

# No window: in-memory document, render previews as images
claude mcp add kinetra-headless -- node /path/to/open-kinetra/packages/headless/dist/anima.js mcp
```

For [Kiro](https://kiro.dev) (IDE and CLI), run this in your project:

```bash
node /path/to/open-kinetra/packages/headless/dist/anima.js setup kiro
```

It adds the server to `.kiro/settings/mcp.json`, keeping the ones already there, and writes `.kiro/steering/kinetra.md`.
Add `--live` to drive the open window, or `--global` to write to `~/.kiro` for every project. The config holds the
absolute path of this checkout, so run it again if you move the folder.

MCP tools: `anima_guide`, `command_list`, `command_run`, `command_batch`, `doc_inspect`, `doc_open`, `doc_import`,
`export`, `render_preview`, `render_contact_sheet`, and in live mode `prompt_wait` and `prompt_done`.

### Prompts from the window

Kinetra has no AI model of its own. In the AI Assistant panel, **Send to agent** puts your prompt in a queue inside the
app. Tell your agent once "Watch Kinetra for my prompts: call prompt_wait in a loop and do what each one asks" and it
picks them up, with the open artboard and selection as context. The panel shows only what happened: waiting, read by an
agent, or reported done. Agents without MCP can use `kinetra prompt wait` and `kinetra prompt done <id>`.

The live bridge listens on `127.0.0.1:47900` only, needs the bearer token the app writes to
`~/.config/anima/bridge.token` (mode 600) on launch, and refuses any request that carries a browser `Origin`.

## Web player

`kinetra export file.anima page.html` writes one self-contained page with the player inside. To embed it yourself,
build the player (`npm run build -w @kinetra/player`) and load `packages/player/dist/anima-player.iife.js`:

```html
<script src="anima-player.iife.js"></script>
<anima-player src="owl-interactive.anima" state-machine="Owl"></anima-player>
```

Attributes: `src`, `artboard` (id or name), `state-machine`, `animation`, `fit` (`contain` or `cover`), `paused`.

## Examples

`examples/` holds scripts that build documents only through commands, the same way an agent does over MCP:

```bash
npx tsx examples/owl.ts               # writes examples/owl.anima
npx tsx examples/owl-interactive.ts   # adds hover and click states
```

## Layout

| Path | What |
| --- | --- |
| `packages/core` | Document model, command registry with undo, animation evaluation, state machines, renderer (Canvas2D API), SVG and Lottie import and export. Pure TypeScript, no DOM needed. |
| `packages/headless` | Skia rendering (`@napi-rs/canvas`), ffmpeg video, the `kinetra` CLI and the MCP server. |
| `packages/player` | `<anima-player>` web component for any web page. |
| `apps/desktop` | Tauri 2 app: React UI in the webview, Rust shell for files, video export and the agent bridge. |
| `replica/` | Clean-room recon of Rive (public docs and the MIT runtime only) and the feature matrix. |

## Releases

1. `node scripts/version.mjs set 0.4.0` writes the version everywhere; run `npm install` and merge it to `main`.
2. On GitHub: Actions, **Release**, **Run workflow**. It builds installers for Linux, Windows and macOS into a draft release.
   Tick the npm box to publish the CLI as `open-kinetra` too (needs an `NPM_TOKEN` secret).
3. Try the installers, then press Publish on the draft. That creates the tag.

Installers are unsigned until certificates are added.

## Names kept for compatibility

The engine was called Anima during development. These identifiers keep that name so existing files, scripts and
agent setups keep working: the `anima` CLI command (and `raveanima`, both aliases of `kinetra`), the `.anima` file extension and its
`"format": "anima"` field, MCP tool names such as `anima_guide`, the `<anima-player>` element, the bundle path
`packages/headless/dist/anima.js`, and the bridge token path above.

## Fonts

The UI is designed for SF Pro. Apple's font license does not allow redistribution, so this repository ships no font
files. If SF Pro is installed on your system it is used automatically; you can also place `SF-Pro-Text-Regular.otf`,
`SF-Pro-Text-Semibold.otf`, `SF-Pro-Display-Semibold.otf` and `SF-Pro-Display-Bold.otf` from
[developer.apple.com/fonts](https://developer.apple.com/fonts/) into `apps/desktop/public/fonts/`. Without them the
UI falls back to the system sans-serif.

## Clean room

The engine is an independent implementation. Rive was studied only through its public documentation and its
MIT-licensed runtime sources; no Rive editor binary, code, assets or file was used. Rive is a trademark of its owner,
and this project is not affiliated with it.

## Interface

The design tokens for both themes live in `apps/desktop/src/styles/tokens.css`. What the redesign covers and what is
still missing: [docs/UI.md](docs/UI.md).

## License

[MIT](LICENSE). Copyright (c) 2026 Dias Zhumagaliyev.

---

Based on RaveAnima by Dias Zhumagaliyev: https://dias.now · hello@dias.now

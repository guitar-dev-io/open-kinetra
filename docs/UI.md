# Interface notes

## Audit of the original app

| Area | Finding | Decision |
| --- | --- | --- |
| Command registry, undo, `.anima`, renderer, Lottie | Solid, shared by UI, CLI and MCP | Kept as is |
| Playback | Every panel re-rendered on each frame | Split into `useStore` (live values) and `useStructure` |
| `Canvas.tsx` | Mixed drawing, input and floating controls | Layout moved to `Stage.tsx`, pan and zoom to `viewport.ts` |
| Styles | Colours hardcoded in components and canvas | Tokens in `styles/tokens.css`, two themes |
| Live MCP on macOS and Windows | The app wrote its token to the OS config folder, the CLI read `~/.config/anima` | The app now writes the documented path |
| Agent status | Showed "connected" as soon as the port opened | Shows the port, and the last real request |

## Not built yet

These need new engine or bridge features. The UI does not pretend to have them.

1. **Send a prompt from the window to the agent.** MCP clients call Kinetra, not the other way round, so the panel copies the prompt with its context. A `prompt.*` inbox command that agents poll, or MCP sampling, would close the gap.
2. **Shared asset library and reusable components.** The document has no symbols. Assets lists images and colours already in the file.
3. **Width and height for paths, groups and text.** The model only stores scale for them.
4. **Multiple artboards**, and grid snapping (the grid is a visual guide).
5. **Keyframing gradient stops from the inspector.** The engine supports `fill.stops.0.color` through `keyframe.set`.
6. **Copy and paste keyframes**, and a value graph editor.
7. **Export settings** (scale, fps, range) and MOV in the dialog. The CLI already has scale, fps, loops and MOV.
8. **ffmpeg discovery.** Apps started from Finder may not see a Homebrew ffmpeg on `PATH`.

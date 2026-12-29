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

## How newer parts work

- **Snapping** (toolbar magnet, `Shift+G`): moving, resizing and drawing snap to the artboard, to layers beside the edited one, and to the grid while it is visible. Hold `Ctrl` or `Cmd` to skip it once.
- **Paints**: the base fill and stroke keep their sections; "More paints" stacks extra ones on top (`paint.*` commands).
- **Artboards**: the menu at the top left of the canvas switches, adds, copies, reorders and deletes them. The open one lives in the document's own fields and the others are parked in `artboards[].content`, so files with one artboard are unchanged. Exports use the open one.
- **Prompts**: the panel owns a queue; agents read it with `prompt_wait`. "An agent is waiting" shows only while one looked within the last 4 seconds, and "done" only when an agent reported it.

## Not built yet

These need new engine features. The UI does not pretend to have them.

1. **Artboards side by side** on the canvas, and components shared between artboards.
2. **Shared asset library.** Components, images and colours live in one file and cannot be shared between documents.
3. **Width and height for paths, groups and text.** The model only stores scale for them.
4. **Keyframing gradient stops from the inspector.** The engine supports `fill.stops.0.color` through `keyframe.set`.
5. **Lottie expressions and text animators** on import. They are reported as notes.

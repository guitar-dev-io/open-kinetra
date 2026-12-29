import { withArtboard } from "./artboards.js";
import type { AnimaDocument } from "./types.js";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A single self-contained HTML page that plays the document with <anima-player>
 * (state machine and pointer interaction included). `playerJs` is the IIFE player bundle.
 */
export function embedHtml(doc: AnimaDocument, playerJs: string, opts: { stateMachine?: string; artboard?: string; title?: string } = {}): string {
  const json = JSON.stringify(doc).replace(/</g, "\\u003c");
  const board = opts.artboard ? ` artboard="${esc(opts.artboard)}"` : "";
  const { width, height, background } = withArtboard(doc, opts.artboard);
  const sm = opts.stateMachine ? ` state-machine="${esc(opts.stateMachine)}"` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title ?? doc.name)}</title>
<meta name="generator" content="Kinetra, based on RaveAnima by Dias Zhumagaliyev: https://dias.now">
<style>html,body{margin:0;height:100%;background:${background}}body{display:grid;place-items:center}anima-player{width:min(100vw,calc(100vh * ${width} / ${height}));}</style>
</head>
<body>
<anima-player${board}${sm}><script type="application/anima+json">${json}</script></anima-player>
<script>${playerJs.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>
`;
}

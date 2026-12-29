import { openArtboardOf, type AnimaDocument } from "@kinetra/core";

export interface PromptContext {
  doc: AnimaDocument;
  selection: string[];
  time: number;
  mode: "design" | "animate";
}

/** A request any MCP agent can act on: the person's words plus what they are looking at right now. */
export function buildPrompt(text: string, { doc, selection, time, mode }: PromptContext): string {
  const anim = doc.animations.find((a) => a.id === doc.activeAnimation);
  const layers = selection.map((id) => doc.nodes[id]).filter((n) => !!n);
  return [
    text.trim(),
    "",
    "Context from the open Kinetra window:",
    `- Document: "${doc.name}", ${doc.width} x ${doc.height} px, ${doc.fps} fps, ${Object.keys(doc.nodes).length} layers`,
    ...(doc.artboards.length > 1 ? [`- Open artboard: "${openArtboardOf(doc).name}" (${openArtboardOf(doc).id}), one of ${doc.artboards.length}`] : []),
    anim ? `- Active animation: "${anim.name}" (${anim.id}), ${anim.duration}s, loop: ${anim.loop}` : "- No animation yet",
    ...(mode === "animate" && anim ? [`- Playhead: ${+time.toFixed(3)}s`] : []),
    layers.length ? `- Selected: ${layers.map((n) => `"${n.name}" (${n.id}, ${n.type})`).join(", ")}` : "- Nothing selected",
    "",
    "Use the Kinetra MCP server in live mode. Start with anima_guide and doc_inspect, apply the edits with command_batch so they are one undo step, then check the motion with render_contact_sheet.",
  ].join("\n");
}

export const MCP_CONFIG = JSON.stringify({ mcpServers: { kinetra: { command: "node", args: ["/path/to/open-kinetra/packages/headless/dist/anima.js", "mcp", "--live"] } } }, null, 2);

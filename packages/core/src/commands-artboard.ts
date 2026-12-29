import { z } from "zod";
import { addArtboard, artboardSummary, artboardsOf, copyContent, emptyContent, findArtboard, openArtboardOf, removeArtboard, switchArtboard } from "./artboards.js";
import { defineCommand, type CommandDef, type Editor } from "./editor.js";
import { ColorSchema } from "./schema.js";
import type { AnimaDocument } from "./types.js";

const Ref = z.string().min(1);
const Name = z.string().trim().min(1);
const Size = z.number().int().min(1).max(16384);

function open(doc: AnimaDocument, editor: Editor, ref: string) {
  if (!findArtboard(doc, ref).content) return;
  switchArtboard(doc, ref);
  editor.state.selection = [];
  editor.state.time = 0;
}

export const artboardCommands: CommandDef[] = [
  defineCommand({
    id: "artboard.list",
    title: "Artboards",
    description: "Artboards of the file in order, with size and layer count. Commands edit the open one; artboard.select opens another.",
    params: z.object({}),
    mutates: false,
    run: ({ doc }) => ({ artboards: artboardSummary(doc) }),
  }),
  defineCommand({
    id: "artboard.add",
    title: "New artboard",
    description: "Add an empty artboard and open it. Size and background default to the open one. Each artboard has its own layers, components, animations and state machines.",
    params: z.object({ name: Name.optional(), width: Size.optional(), height: Size.optional(), background: ColorSchema.optional() }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const b = addArtboard(doc, p.name, emptyContent({ width: p.width ?? doc.width, height: p.height ?? doc.height, background: p.background ?? doc.background }));
      const r = { id: b.id, name: b.name };
      open(doc, editor, b.id);
      return r;
    },
  }),
  defineCommand({
    id: "artboard.select",
    title: "Open artboard",
    description: "Open an artboard (id or name): every other command then works on it.",
    params: z.object({ id: Ref }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      open(doc, editor, p.id);
      const b = openArtboardOf(doc);
      return { id: b.id, name: b.name, width: doc.width, height: doc.height };
    },
  }),
  defineCommand({
    id: "artboard.update",
    title: "Artboard settings",
    description: "Rename an artboard or move it in the list (index 0 is first). Default: the open one. Size and background of the open artboard: doc.setProps.",
    params: z.object({ id: Ref.optional(), name: Name.optional(), index: z.number().int().min(0).optional() }),
    mutates: true,
    run: ({ doc }, p) => {
      const at = artboardsOf(doc).indexOf(p.id === undefined ? openArtboardOf(doc) : findArtboard(doc, p.id));
      // A file with a single artboard keeps no list until something needs one.
      const id = artboardsOf(doc)[Math.max(0, at)]!.id;
      doc.artboards = [...artboardsOf(doc)];
      const b = findArtboard(doc, id);
      if (p.name !== undefined) b.name = p.name;
      if (p.index !== undefined) {
        doc.artboards.splice(doc.artboards.indexOf(b), 1);
        doc.artboards.splice(p.index, 0, b);
      }
      return { artboards: artboardSummary(doc) };
    },
  }),
  defineCommand({
    id: "artboard.duplicate",
    title: "Duplicate artboard",
    description: "Copy an artboard with its layers and animations (new ids) and open the copy. Default: the open one.",
    params: z.object({ id: Ref.optional(), name: Name.optional() }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const src = p.id === undefined ? openArtboardOf(doc) : findArtboard(doc, p.id);
      const at = artboardsOf(doc).findIndex((b) => b.id === src.id);
      const b = addArtboard(doc, p.name ?? `${src.name} copy`, copyContent(doc, src.content ?? doc), at + 1);
      const r = { id: b.id, name: b.name };
      open(doc, editor, b.id);
      return r;
    },
  }),
  defineCommand({
    id: "artboard.delete",
    title: "Delete artboard",
    description: "Delete an artboard with everything on it. When it was open, its neighbour opens.",
    params: z.object({ id: Ref }),
    mutates: true,
    run: ({ doc, editor }, p) => {
      const was = openArtboardOf(doc).id;
      const gone = removeArtboard(doc, p.id);
      if (gone.id === was) Object.assign(editor.state, { selection: [], time: 0 });
      return { deleted: gone.id, open: openArtboardOf(doc).id };
    },
  }),
];

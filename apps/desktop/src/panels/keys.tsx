import { currentValue, editor, setUi, useValue, type SelectedKey } from "../store";
import type { Row } from "../timeline";
import { IconButton } from "../ui/controls";
import { findKey, liveKeys } from "./EaseEditor";

// Keyframe selection shared by the timeline and the graph editor.

export const sameKey = (a: SelectedKey, b: SelectedKey) => a.nodeId === b.nodeId && a.prop === b.prop && Math.abs(a.time - b.time) < 1e-6;
export const refsAt = (row: Row, time: number): SelectedKey[] => row.props.map((prop) => ({ nodeId: row.nodeId, prop, time })).filter((k) => findKey(k));

export const deleteSelectedKeys = () => {
  const keys = liveKeys();
  if (keys.length) editor.batch(keys.map((k) => ({ command: "keyframe.delete", params: { ...k } })));
  setUi({ selectedKeys: [] });
};

/** The selection a press on `refs` leads to; null when Shift only changed the selection and nothing should drag. */
export function pressKeys(refs: SelectedKey[], shift: boolean): SelectedKey[] | null {
  const cur = liveKeys();
  const inSel = refs.every((k) => cur.some((x) => sameKey(x, k)));
  const rest = cur.filter((x) => !refs.some((k) => sameKey(x, k)));
  if (shift) {
    setUi({ selectedKeys: inSel ? rest : [...rest, ...refs] });
    return null;
  }
  return inSel ? [...rest, ...refs] : refs;
}

/** Follow the pointer until it is released. */
export function track(move: (e: PointerEvent) => void, done?: () => void) {
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    done?.();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/** Keyframe toggle for a track. Re-renders only when the playhead lands on or leaves a key. */
export function RowKey({ row }: { row: Row }) {
  const here = useValue(() => row.times.some((t) => Math.abs(t - editor.state.time) < 1e-3));
  return (
    <IconButton
      icon="keyframe"
      size={11}
      className={`small rowkey ${here ? "here" : ""}`}
      label={here ? "Remove keyframe" : "Add keyframe at the playhead"}
      onClick={(e) => {
        e.stopPropagation();
        const time = here ? row.times.find((t) => Math.abs(t - editor.state.time) < 1e-3)! : +editor.state.time.toFixed(4);
        if (here) editor.batch(refsAt(row, time).map((k) => ({ command: "keyframe.delete", params: { ...k } })));
        else editor.batch(row.props.map((prop) => ({ command: "keyframe.set", params: { nodeId: row.nodeId, prop, time, value: currentValue(row.nodeId, prop) } })));
      }}
    />
  );
}

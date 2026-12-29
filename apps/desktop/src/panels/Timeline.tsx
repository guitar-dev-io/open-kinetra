import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ANIMATABLE_PROPS, EASE_NAMES, getProp } from "@kinetra/core";
import { currentValue, editor, getUi, run, setTime, setUi, useStore, useStructure, useValue, type SelectedKey } from "../store";
import { buildRows, moveKeys, parseTimecode, propName, rulerSteps, timecode, type Row } from "../timeline";
import { Icon, PlayIcon, TransportIcon } from "../icons";
import { IconButton, Switch } from "../ui/controls";
import { CommitInput } from "../ui/fields";
import { Dropdown, openDropdown, openMenu, type MenuItem } from "../ui/Menu";
import { Thumb } from "../ui/Thumb";
import { tip } from "../ui/Tooltip";
import { BottomTabs } from "./BottomTabs";
import { easeLabel, findKey, liveKeys, setEase } from "./EaseEditor";

const PAD = 28;
const ROW = 30;
const HEAD = 28;
const MAX_ZOOM = 40;

const activeAnim = () => editor.doc.animations.find((a) => a.id === editor.doc.activeAnimation);
const sameKey = (a: SelectedKey, b: SelectedKey) => a.nodeId === b.nodeId && a.prop === b.prop && Math.abs(a.time - b.time) < 1e-6;
const refsAt = (row: Row, time: number): SelectedKey[] => row.props.map((prop) => ({ nodeId: row.nodeId, prop, time })).filter((k) => findKey(k));

export function togglePlay() {
  if (activeAnim()) setUi({ playing: !getUi().playing, mode: "animate" });
}

export const deleteSelectedKeys = () => {
  const keys = liveKeys();
  if (keys.length) editor.batch(keys.map((k) => ({ command: "keyframe.delete", params: { ...k } })));
  setUi({ selectedKeys: [] });
};

function animationMenu(rename: () => void): MenuItem[] {
  const { animations, activeAnimation } = editor.doc;
  const anim = activeAnim();
  return [
    ...(animations.length ? [{ heading: "Animations" } as MenuItem] : []),
    ...animations.map((a) => ({
      label: a.name,
      checked: a.id === activeAnimation,
      onSelect: () => {
        if (a.id !== activeAnimation) run("anim.select", { id: a.id });
        setUi({ mode: "animate", selectedKeys: [] });
        setTime(editor.state.time);
      },
    })),
    ...(animations.length ? ["-" as const] : []),
    { label: "New animation", icon: "plus", onSelect: newAnimation },
    ...(anim
      ? ([
          { label: "Rename", icon: "pen", onSelect: rename },
          { label: "Delete", icon: "trash", danger: true, onSelect: () => run("anim.delete", { id: anim.id }) },
        ] as MenuItem[])
      : []),
  ];
}

function newAnimation() {
  run("anim.new", { name: `Animation ${editor.doc.animations.length + 1}`, duration: 2 });
  setUi({ mode: "animate", selectedKeys: [] });
  setTime(0);
}

function TimeField() {
  useStore();
  return (
    <div className="field time">
      <CommitInput
        label="Current time"
        title="Type 1.5, 0:01.50 or 90f"
        value={timecode(editor.state.time)}
        onCommit={(raw) => {
          const t = parseTimecode(raw, editor.doc.fps);
          if (t !== null) setTime(t);
        }}
        onStep={(dir, big) => setTime(editor.state.time + (dir * (big ? 10 : 1)) / editor.doc.fps)}
      />
    </div>
  );
}

function Controls({ zoom, onZoom }: { zoom: number; onZoom: (z: number) => void }) {
  useStructure();
  const [renaming, setRenaming] = useState(false);
  const { playing } = getUi();
  const anim = activeAnim();
  const { fps } = editor.doc;
  const step = (d: number) => setTime(Math.round(editor.state.time * fps + d) / fps);
  if (!anim)
    return (
      <div className="tbar">
        <BottomTabs />
        <button type="button" className="btn" onClick={newAnimation}>
          <Icon name="plus" size={14} /> New animation
        </button>
      </div>
    );
  return (
    <div className="tbar">
      <BottomTabs />
      <button type="button" className="btn primary play" onClick={togglePlay} {...tip(playing ? "Pause" : "Play", "Space")}>
        <PlayIcon playing={playing} />
      </button>
      <span className="transport">
        <button type="button" className="ib" onClick={() => setTime(0)} {...tip("Go to start", "Home")}><TransportIcon kind="start" /></button>
        <button type="button" className="ib" onClick={() => step(-1)} {...tip("Previous frame", ",")}><TransportIcon kind="prev" /></button>
        <button type="button" className="ib" onClick={() => step(1)} {...tip("Next frame", ".")}><TransportIcon kind="next" /></button>
        <button type="button" className="ib" onClick={() => setTime(anim.duration)} {...tip("Go to end", "End")}><TransportIcon kind="end" /></button>
      </span>
      <TimeField />
      <div className="field dur" title="Duration in seconds">
        <span className="scrub off">/</span>
        <CommitInput
          label="Duration"
          value={`${+anim.duration.toFixed(3)}s`}
          onCommit={(raw) => {
            const v = parseTimecode(raw, fps);
            if (v !== null && v > 0) run("anim.update", { duration: v });
          }}
        />
      </div>
      <Dropdown items={() => [...new Set([12, 24, 25, 30, 50, 60, 120, fps])].sort((a, b) => a - b).map((f) => ({ label: `${f} FPS`, checked: f === fps, onSelect: () => run("doc.setProps", { fps: f }) }))} {...tip("Frame rate")}>
        {fps} FPS <Icon name="chevron" size={11} />
      </Dropdown>
      <span className="loop">
        <Switch on={anim.loop !== "none"} label="Loop" onChange={(on) => run("anim.update", { loop: on ? "loop" : "none" })} />
        {anim.loop === "none" ? (
          <span>Loop</span>
        ) : (
          <Dropdown items={() => [{ label: "Loop", checked: anim.loop === "loop", onSelect: () => run("anim.update", { loop: "loop" }) }, { label: "Ping-pong", checked: anim.loop === "pingpong", onSelect: () => run("anim.update", { loop: "pingpong" }) }]}>
            {anim.loop === "loop" ? "Loop" : "Ping-pong"} <Icon name="chevron" size={11} />
          </Dropdown>
        )}
      </span>
      <span className="grow" />
      {renaming ? (
        <div className="field">
          <input
            autoFocus
            aria-label="Animation name"
            defaultValue={anim.name}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") e.currentTarget.value = anim.name;
              if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== anim.name) run("anim.update", { name });
              setRenaming(false);
            }}
          />
        </div>
      ) : (
        <Dropdown align="end" items={() => animationMenu(() => setRenaming(true))} {...tip("Animations")}>
          <Icon name="film" size={14} /> <span className="ellipsis">{anim.name}</span> <Icon name="chevron" size={11} />
        </Dropdown>
      )}
      <input className="tzoom" type="range" min={0} max={1} step={0.01} value={Math.log(zoom) / Math.log(MAX_ZOOM)} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => onZoom(MAX_ZOOM ** Number(e.target.value))} {...tip("Timeline zoom", "Mod+Wheel")} />
    </div>
  );
}

/** Moves on every playback frame; everything else in the timeline stays still. */
function Playhead({ tx, cap, scroller, names }: { tx: (t: number) => number; cap?: boolean; scroller?: React.RefObject<HTMLDivElement | null>; names?: number }) {
  useStore();
  const x = tx(editor.state.time);
  const { playing } = getUi();
  useEffect(() => {
    const el = scroller?.current;
    if (!el || !playing) return;
    const view = el.clientWidth - names!;
    if (x < el.scrollLeft || x > el.scrollLeft + view - PAD) el.scrollLeft = Math.max(0, x - PAD);
  });
  return cap ? (
    <span className="cap" style={{ transform: `translateX(${x}px)` }}>
      <b>{editor.state.time.toFixed(2)}s</b>
    </span>
  ) : (
    <span className="playhead" style={{ transform: `translateX(${names! + x}px)` }} />
  );
}

export const Timeline = memo(function Timeline() {
  useStructure();
  const doc = editor.doc;
  const anim = activeAnim();
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoomState] = useState(1);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(scroller.current!);
    return () => ro.disconnect();
  }, []);

  const names = width < 700 ? 200 : 300;
  const laneW = Math.max(120, (width - names) * zoom);
  const dur = anim?.duration ?? 1;
  const scale = (laneW - PAD * 2) / dur;
  const tx = (t: number) => PAD + t * scale;
  const xt = (x: number) => (x - PAD) / scale;
  const snap = (t: number) => Math.max(0, Math.min(dur, Math.round(t * doc.fps) / doc.fps));
  const rows = buildRows(doc, anim, editor.state.selection, expanded);
  const selected = getUi().selectedKeys;
  const colorOf = useMemo(() => {
    const seen = new Map<string, number>();
    for (const r of rows) if (!seen.has(r.nodeId)) seen.set(r.nodeId, seen.size);
    return (id: string) => (seen.get(id)! % 2 ? "var(--accent-2)" : "var(--accent)");
  }, [rows.map((r) => r.nodeId).join()]);

  /** Zoom around a lane position so what is under the pointer stays there. */
  const pending = useRef<number | null>(null);
  const setZoom = (z: number, at?: number) => {
    const el = scroller.current!;
    const next = Math.min(MAX_ZOOM, Math.max(1, z));
    const viewX = at ?? Math.min(el.clientWidth - names, Math.max(0, tx(editor.state.time) - el.scrollLeft));
    const t = xt(el.scrollLeft + viewX);
    const nextScale = (Math.max(120, (width - names) * next) - PAD * 2) / dur;
    pending.current = PAD + t * nextScale - viewX;
    setZoomState(next);
  };
  useEffect(() => {
    if (pending.current !== null) scroller.current!.scrollLeft = pending.current;
    pending.current = null;
  }, [zoom]);
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    if (!(e.ctrlKey || e.metaKey) || !anim) return;
    e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY * 0.01), Math.max(0, e.clientX - scroller.current!.getBoundingClientRect().left - names));
  };
  useEffect(() => {
    const el = scroller.current!;
    const on = (e: WheelEvent) => wheel.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);

  const laneX = (clientX: number) => clientX - scroller.current!.getBoundingClientRect().left + scroller.current!.scrollLeft - names;
  const track = (move: (e: PointerEvent) => void, done?: () => void) => {
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      done?.();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const scrub = (e: React.PointerEvent) => {
    if (!anim || e.button !== 0) return;
    setUi({ playing: false, ...(e.shiftKey ? {} : { selectedKeys: [] }) });
    if (e.shiftKey) return marquee(e);
    setTime(snap(xt(laneX(e.clientX))));
    track((ev) => setTime(snap(xt(laneX(ev.clientX)))));
  };

  /** Shift+drag over the lanes selects the keys inside. */
  const marquee = (e: React.PointerEvent) => {
    const el = scroller.current!;
    const yOf = (cy: number) => cy - el.getBoundingClientRect().top + el.scrollTop - HEAD;
    const x0 = laneX(e.clientX), y0 = yOf(e.clientY);
    const base = liveKeys();
    track(
      (ev) => {
        const x1 = laneX(ev.clientX), y1 = yOf(ev.clientY);
        const [l, r, t, b] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
        setBox({ x: l, y: t, w: r - l, h: b - t });
        const hit = rows.flatMap((row, i) => (i * ROW + ROW / 2 >= t && i * ROW + ROW / 2 <= b ? row.times.filter((k) => tx(k) >= l && tx(k) <= r).flatMap((k) => refsAt(row, k)) : []));
        setUi({ selectedKeys: [...base, ...hit.filter((k, i) => !base.some((x) => sameKey(x, k)) && hit.findIndex((x) => sameKey(x, k)) === i)] });
      },
      () => setBox(null),
    );
  };

  const grabKey = (e: React.PointerEvent, row: Row, time: number) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const refs = refsAt(row, time);
    const cur = liveKeys();
    const inSel = refs.every((k) => cur.some((x) => sameKey(x, k)));
    if (e.shiftKey) {
      const rest = cur.filter((x) => !refs.some((k) => sameKey(x, k)));
      return setUi({ selectedKeys: inSel ? rest : [...rest, ...refs] });
    }
    const keys = inSel ? [...cur.filter((x) => !refs.some((k) => sameKey(x, k))), ...refs] : refs;
    if (editor.state.selection.length !== 1 || editor.state.selection[0] !== row.nodeId) run("select.set", { ids: [row.nodeId] });
    setUi({ playing: false, selectedKeys: keys });
    setTime(time);
    const x0 = laneX(e.clientX);
    const history = `kmove-${Date.now()}`;
    let now = keys, at = time;
    track((ev) => {
      if (Math.abs(laneX(ev.clientX) - x0) < 3 && at === time) return;
      const target = snap(time + (laneX(ev.clientX) - x0) / scale);
      const a = activeAnim();
      const steps = a && Math.abs(target - at) > 1e-6 ? moveKeys(a, now, target - at) : null;
      if (!steps) return;
      for (const s of steps) run("keyframe.move", { nodeId: s.from.nodeId, prop: s.from.prop, time: s.from.time, to: s.to }, history);
      now = now.map((k) => ({ ...k, time: steps.find((s) => s.from === k)!.to }));
      at = target;
      setUi({ selectedKeys: now });
      setTime(target);
    });
  };

  const keyMenu = (e: React.MouseEvent, row: Row, time: number) => {
    const refs = refsAt(row, time);
    if (!refs.every((k) => liveKeys().some((x) => sameKey(x, k)))) setUi({ selectedKeys: refs });
    const ease = findKey(refs[0])?.ease;
    openMenu(e, [
      { heading: "Easing to the next key" },
      ...EASE_NAMES.map((n) => ({ label: easeLabel(n), checked: ease === n, onSelect: () => setEase(n) })),
      "-",
      { label: "Delete keyframe", icon: "trash", keys: "Del", danger: true, onSelect: deleteSelectedKeys },
    ]);
  };

  const [major, minor] = rulerSteps(scale, doc.fps);
  const ticks = useMemo(() => {
    const out: { t: number; major: boolean }[] = [];
    if (dur / minor > 4000) return out;
    for (let i = 0; i * minor <= dur + 1e-6; i++) if (Math.abs((i * minor) / major - Math.round((i * minor) / major)) > 1e-3) out.push({ t: i * minor, major: false });
    for (let i = 0; i * major <= dur + 1e-6; i++) out.push({ t: i * major, major: true });
    return out;
  }, [dur, major, minor]);

  return (
    <section className="time-panel" aria-label="Timeline">
      <Controls zoom={zoom} onZoom={setZoom} />
      <div className="tl" ref={scroller}>
        {!anim ? (
          <div className="tl-empty">
            <b>Bring it to life</b>
            <span>Press <kbd>Tab</kbd> for Animate mode, move the playhead, then change anything.</span>
          </div>
        ) : (
          <div className="tl-inner" style={{ width: names + laneW, "--names": `${names}px` } as React.CSSProperties}>
            <div className="tl-head">
              <div className="tl-name">
                <span className="c1">Track</span>
                <span className="c2">Property</span>
              </div>
              <div className="ruler" style={{ width: laneW }} onPointerDown={scrub}>
                {ticks.map((k) => (
                  <span key={`${k.t}${k.major}`} className={k.major ? "major" : ""} style={{ left: tx(k.t) }}>
                    {k.major && `${+k.t.toFixed(2)}s`}
                  </span>
                ))}
                <Playhead tx={tx} cap />
              </div>
            </div>
            <Playhead tx={tx} scroller={scroller} names={names} />
            {rows.length === 0 && <p className="hint pad">Select a layer and press <kbd>K</kbd>, or edit it in Animate mode, to add keyframes.</p>}
            {rows.map((r) => (
              <TrackRow
                key={r.key}
                row={r}
                color={colorOf(r.nodeId)}
                laneW={laneW}
                tx={tx}
                selected={selected}
                active={editor.state.selection.includes(r.nodeId)}
                onToggle={() => setExpanded({ ...expanded, [r.key]: !r.open })}
                onScrub={scrub}
                onKey={grabKey}
                onKeyMenu={keyMenu}
              />
            ))}
            {box && <span className="tl-box" style={{ left: names + box.x, top: HEAD + box.y, width: box.w, height: box.h }} />}
          </div>
        )}
      </div>
    </section>
  );
});

function trackMenu(row: Row): MenuItem[] {
  const id = row.nodeId;
  const node = editor.doc.nodes[id];
  const has = new Set(activeAnim()?.tracks.filter((t) => t.nodeId === id).map((t) => t.prop));
  const time = +editor.state.time.toFixed(4);
  const key = (props: string[]) => editor.batch(props.map((prop) => ({ command: "keyframe.set", params: { nodeId: id, prop, time, value: currentValue(id, prop) } })));
  const free = ANIMATABLE_PROPS.filter((p) => !has.has(p) && getProp(node, p) !== undefined && !(p === "points" && node?.type !== "path"));
  return [
    ...(row.props.length
      ? ([
          { label: "Key at the playhead", icon: "plus", onSelect: () => key(row.props) },
          { label: `Remove ${row.label.toLowerCase()} track`, icon: "trash", danger: true, onSelect: () => editor.batch(row.props.map((prop) => ({ command: "track.delete", params: { nodeId: id, prop } }))) },
        ] as MenuItem[])
      : []),
    { heading: "Add property" },
    ...free.map((p) => ({ label: propName(p), onSelect: () => key([p]) })),
  ];
}

function TrackRow({ row, color, laneW, tx, selected, active, onToggle, onScrub, onKey, onKeyMenu }: {
  row: Row;
  color: string;
  laneW: number;
  tx: (t: number) => number;
  selected: SelectedKey[];
  active: boolean;
  onToggle: () => void;
  onScrub: (e: React.PointerEvent) => void;
  onKey: (e: React.PointerEvent, row: Row, t: number) => void;
  onKeyMenu: (e: React.MouseEvent, row: Row, t: number) => void;
}) {
  const node = editor.doc.nodes[row.nodeId];
  const easeAt = (t: number) => findKey(refsAt(row, t)[0])?.ease;
  return (
    <div className={`track ${active ? "sel" : ""} ${row.child ? "child" : ""}`} style={{ "--k": color } as React.CSSProperties}>
      <div className="tl-name" onClick={() => run("select.set", { ids: [row.nodeId] })}>
        <span className="c1">
          {row.expandable ? (
            <button type="button" className="twisty" aria-expanded={row.open} aria-label={row.open ? "Collapse" : "Expand"} onClick={(e) => (e.stopPropagation(), onToggle())}>
              <Icon name="chevron" size={12} rotate={row.open ? 0 : -90} />
            </button>
          ) : (
            <span className="twisty" />
          )}
          {!row.child && <Thumb id={row.nodeId} size={20} />}
          {!row.child && <span className="ellipsis">{node?.name}</span>}
        </span>
        <span className="c2">
          <span className="ellipsis">{row.label || "No keyframes"}</span>
          {row.props.length > 0 && <RowKey row={row} />}
          <button type="button" className="ib small" {...tip("Track options")} onClick={(e) => (e.stopPropagation(), openDropdown(e.currentTarget, trackMenu(row), "end"))}>
            <Icon name="chevron" size={11} />
          </button>
        </span>
      </div>
      <div className="lane" style={{ width: laneW }} onPointerDown={onScrub}>
        {row.times.slice(0, -1).map((t, i) => (
          <span key={`s${t}`} className={`seg ${easeAt(t) === "hold" ? "hold" : ""}`} style={{ left: tx(t), width: tx(row.times[i + 1]!) - tx(t) }} />
        ))}
        {row.times.map((t) => {
          const refs = refsAt(row, t);
          const on = refs.length > 0 && refs.every((k) => selected.some((s) => sameKey(s, k)));
          return (
            <button
              key={t}
              type="button"
              className={`key ${on ? "on" : ""} ${refs.length < row.props.length ? "part" : ""}`}
              style={{ left: tx(t) }}
              aria-label={`${node?.name} ${row.label} at ${t.toFixed(2)}s, ${easeLabel(easeAt(t) ?? "linear")}`}
              title={`${t.toFixed(2)}s, ${easeLabel(easeAt(t) ?? "linear")}`}
              onPointerDown={(e) => onKey(e, row, t)}
              onContextMenu={(e) => onKeyMenu(e, row, t)}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Keyframe toggle for a track. Re-renders only when the playhead lands on or leaves a key. */
function RowKey({ row }: { row: Row }) {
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

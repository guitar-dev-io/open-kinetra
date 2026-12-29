import { memo } from "react";
import { openArtboardOf, ATTRIBUTION, type AnimaNode } from "@kinetra/core";
import { currentValue, editor, editProp, getUi, run, setUi, useStore } from "../store";
import { Icon, type IconName } from "../icons";
import { IconButton, Tabs } from "../ui/controls";
import { ColorField, CommitInput, KeyButton, LinkToggle, NumField } from "../ui/fields";
import { Thumb } from "../ui/Thumb";
import { tip } from "../ui/Tooltip";
import { setWorkspace, useWorkspace } from "../workspace";
import { Assistant } from "./Assistant";
import { EaseEditor } from "./EaseEditor";
import { PaintEditor, PaintType, StrokeOptions } from "./PaintEditor";

export const RightPanel = memo(function RightPanel() {
  const { rightTab } = useWorkspace();
  return (
    <aside className="panel right" aria-label="Properties and AI assistant">
      <Tabs value={rightTab} tabs={[["properties", "Properties"], ["assistant", "AI Assistant"]]} onChange={(rightTab) => setWorkspace({ rightTab })} />
      <div className="scroll">{rightTab === "properties" ? <Properties /> : <Assistant />}</div>
    </aside>
  );
});

function Section({ id, title, extra, children }: { id: string; title: string; extra?: React.ReactNode; children?: React.ReactNode }) {
  const { folded } = useWorkspace();
  const open = !folded[id];
  return (
    <section className="sec">
      <header>
        {!children ? (
          <span className="fold bare">{title}</span>
        ) : (
        <button type="button" className="fold" aria-expanded={open} onClick={() => setWorkspace({ folded: { ...folded, [id]: open } })}>
          <Icon name="chevron" size={11} rotate={open ? 0 : -90} /> {title}
        </button>
        )}
        {extra}
      </header>
      {open && children && <div className="sec-body">{children}</div>}
    </section>
  );
}

function Prop({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="row prop">
      <span>{label}</span>
      {children}
    </div>
  );
}

function Properties() {
  useStore();
  const ws = useWorkspace();
  const doc = editor.doc;
  const ui = getUi();
  const sel = editor.state.selection.filter((id) => doc.nodes[id]);
  const easing = ui.mode === "animate" && doc.activeAnimation && (
    <Section id="easing" title="Easing">
      <EaseEditor />
    </Section>
  );
  if (sel.length === 0)
    return (
      <>
        <DocProperties />
        {easing}
      </>
    );
  if (sel.length > 1)
    return (
      <>
        <Section id="layer" title={`${sel.length} layers`}>
          <div className="row">
            <button type="button" className="btn" onClick={() => run("node.group", { ids: sel })}>
              <Icon name="group" size={15} /> Group
            </button>
            <button type="button" className="btn" onClick={() => run("node.duplicate", { ids: sel })}>Duplicate</button>
            <span className="grow" />
            <IconButton icon="trash" label="Delete" keys="Del" onClick={() => run("node.delete", { ids: sel })} />
          </div>
        </Section>
        <AlignSection ids={sel} />
        {easing}
      </>
    );
  const id = sel[0]!;
  const node = doc.nodes[id]!;
  const N = (label: string, prop: string, o: Partial<React.ComponentProps<typeof NumField>> = {}) => <NumField key={prop} label={label} nodeId={id} prop={prop} {...o} />;
  const pct = { factor: 100, unit: "%", step: 0.01 };
  const paintable = node.type !== "group" && node.type !== "instance" && node.type !== "image";
  const sized = node.type === "rect" || node.type === "ellipse" || node.type === "image";
  const shape = node.type === "rect" || node.type === "ellipse" || node.type === "polygon" || node.type === "star";
  const opacity = Number(currentValue(id, "opacity") ?? node.opacity);
  return (
    <>
      <div className="sec layer-head">
        <Thumb id={id} size={28} />
        <div className="field">
          <CommitInput label="Layer name" value={node.name} onCommit={(v) => v.trim() && run("node.update", { id, props: { name: v.trim() } })} />
        </div>
        <small title="Layer type and id, as commands and agents refer to it">{node.type} {node.id}</small>
      </div>
      <Section id="transform" title="Transform">
        <Prop label="Position">
          {N("X", "transform.x")}
          {N("Y", "transform.y")}
          <i className="slot" />
        </Prop>
        {sized && (
          <Prop label="Size">
            {N("W", "width", { min: node.type === "image" ? 1 : 0, linked: ws.lockSize ? "height" : undefined })}
            {N("H", "height", { min: node.type === "image" ? 1 : 0, linked: ws.lockSize ? "width" : undefined })}
            <LinkToggle which="lockSize" label="Keep proportions" />
          </Prop>
        )}
        {(node.type === "polygon" || node.type === "star") && (
          <Prop label={node.type === "star" ? "Radius" : "Size"}>
            {N("R", "radius", { min: 0, title: "Radius" })}
            {node.type === "star" ? N("In", "innerRadius", { min: 0, title: "Inner radius" }) : <i className="grow" />}
            <i className="slot" />
          </Prop>
        )}
        <Prop label="Rotation">
          {N("R", "transform.rotation", { unit: "°" })}
          <i className="grow" />
          <i className="slot" />
        </Prop>
        <Prop label="Scale">
          {N("X", "transform.scaleX", { ...pct, linked: ws.lockScale ? "transform.scaleY" : undefined })}
          {N("Y", "transform.scaleY", { ...pct, linked: ws.lockScale ? "transform.scaleX" : undefined })}
          <LinkToggle which="lockScale" label="Scale both axes together" />
        </Prop>
        <Prop label="Origin">
          {N("X", "transform.originX")}
          {N("Y", "transform.originY")}
          <i className="slot" />
        </Prop>
        <Prop label="Opacity">
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(opacity * 100)}
            aria-label="Opacity"
            style={{ "--p": `${opacity * 100}%` } as React.CSSProperties}
            onKeyDown={(e) => e.stopPropagation()}
            onPointerDown={() => (opacityDrag = `opacity-${Date.now()}`)}
            onChange={(e) => editProp(id, "opacity", Number(e.target.value) / 100, opacityDrag)}
          />
          {N("", "opacity", { ...pct, min: 0, max: 1, title: "Opacity" })}
          <i className="slot" />
        </Prop>
      </Section>
      {shape && (
        <Section id="shape" title="Shape" extra={<IconButton icon="nib" size={14} className="small" label="Convert to an editable path" onClick={() => run("node.convertToPath", { id })} />}>
          {node.type === "ellipse" ? null : node.type === "rect" ? <Prop label="Corners">{N("R", "cornerRadius", { min: 0, title: "Corner radius" })}</Prop> : node.type === "polygon" ? <Prop label="Sides">{N("N", "sides", { min: 3, max: 64, keyable: false, title: "Sides" })}</Prop> : <Prop label="Points">{N("N", "points", { min: 2, max: 64, keyable: false, title: "Points" })}</Prop>}
        </Section>
      )}
      {node.type === "path" && (
        <Section id="path" title="Path" extra={<KeyButton nodeId={id} prop="points" />}>
          <div className="row">
            <button type="button" className={`btn ${ui.editPath === id ? "on" : ""}`} onClick={() => setUi({ editPath: ui.editPath === id ? null : id, tool: "select" })}>
              Edit {node.points.length} points
            </button>
            <button type="button" className="btn" onClick={() => run("node.update", { id, props: { closed: !node.closed } })}>
              {node.closed ? "Closed" : "Open"}
            </button>
            {node.subpaths.length > 0 && (
              <button type="button" className={`btn ${node.fillRule === "evenodd" ? "on" : ""}`} onClick={() => run("node.update", { id, props: { fillRule: node.fillRule === "evenodd" ? "nonzero" : "evenodd" } })}>
                Even-odd
              </button>
            )}
          </div>
        </Section>
      )}
      {node.type === "text" && <TextSection node={node} />}
      {node.type === "image" && (
        <Section id="image" title="Image">
          <button type="button" className="btn wide" onClick={() => replaceImage(id)}>Replace image</button>
        </Section>
      )}
      {node.type === "group" && (
        <Section id="group" title="Group">
          <button type="button" className={`btn wide ${node.clip ? "on" : ""}`} aria-pressed={node.clip} {...tip("The bottom layer becomes a mask for the rest")} onClick={() => run("node.update", { id, props: { clip: !node.clip } })}>
            Clip to bottom layer
          </button>
        </Section>
      )}
      {node.type === "instance" && <InstanceSection node={node} />}
      {node.type === "group" && node.component && (
        <Section id="component" title="Component">
          <button type="button" className="btn wide" onClick={() => run("component.place", { component: id })}>
            <Icon name="component" size={15} /> Place instance
          </button>
          <p className="hint">Edit this main and every instance follows.</p>
        </Section>
      )}
      {paintable && (
        <Section id="fill" title="Fill" extra={<PaintType node={node} which="fill" />}>
          {node.fill.type !== "none" && <PaintEditor node={node} which="fill" />}
        </Section>
      )}
      {paintable && (
        <Section id="stroke" title="Stroke" extra={<PaintType node={node} which="stroke" />}>
          {node.stroke && (
            <>
              <PaintEditor node={node} which="stroke" />
              <StrokeOptions node={node} which="stroke" />
            </>
          )}
        </Section>
      )}
      {paintable && (
        <Section
          id="paints"
          title="More paints"
          extra={
            <>
              <button type="button" className="btn mini" {...tip("Add a fill on top")} onClick={() => run("paint.add", { id, kind: "fill", paint: "#8295ff80" })}>Fill</button>
              <button type="button" className="btn mini" {...tip("Add a stroke on top")} onClick={() => run("paint.add", { id, kind: "stroke" })}>Stroke</button>
            </>
          }
        >
          {node.paints.length > 0 && [...node.paints.keys()].reverse().map((i) => (
            <div key={i} className="paint-layer">
              <div className="row">
                <span className="grow">{node.paints[i]!.kind === "fill" ? "Fill" : "Stroke"} {i + 1}</span>
                <PaintType node={node} which={i} />
                <IconButton icon="arrowUp" size={13} className="small" label="Move up" disabled={i === node.paints.length - 1} onClick={() => run("paint.move", { id, index: i, to: i + 1 })} />
                <IconButton icon="arrowDown" size={13} className="small" label="Move down" disabled={i === 0} onClick={() => run("paint.move", { id, index: i, to: i - 1 })} />
                <IconButton icon="trash" size={13} className="small" label="Remove paint" onClick={() => run("paint.remove", { id, index: i })} />
              </div>
              <PaintEditor node={node} which={i} />
              <StrokeOptions node={node} which={i} />
            </div>
          ))}
        </Section>
      )}
      {easing}
      {"trimStart" in node && (
        <Section id="trim" title="Trim path">
          <div className="row">
            {N("Start", "trimStart", { ...pct, min: 0 })}
            {N("End", "trimEnd", { ...pct, min: 0 })}
          </div>
          <div className="row">
            {N("Offset", "trimOffset", pct)}
            <i className="grow" />
          </div>
        </Section>
      )}
      <Section
        id="effects"
        title="Effects"
        extra={
          <button type="button" className={`btn mini ${node.shadow ? "on" : ""}`} aria-pressed={!!node.shadow} onClick={() => run("node.update", { id, props: { shadow: node.shadow ? null : { color: "#0a0a0b40", x: 0, y: 16, blur: 32 } } })}>
            Shadow
          </button>
        }
      >
        <Prop label="Blur">{N("R", "blur", { min: 0, title: "Blur radius" })}</Prop>
        {node.shadow && (
          <>
            <div className="row">
              <ColorField value={String(currentValue(id, "shadow.color") ?? node.shadow.color)} onChange={(c, k) => editProp(id, "shadow.color", c, k && `${k}-${id}-sh`)}>
                <KeyButton nodeId={id} prop="shadow.color" />
              </ColorField>
            </div>
            <div className="row">
              {N("X", "shadow.x")}
              {N("Y", "shadow.y")}
              {N("Soft", "shadow.blur", { min: 0 })}
            </div>
          </>
        )}
      </Section>
      {ui.mode === "animate" && doc.activeAnimation && <PresetSection id={id} trimmable={"trimStart" in node} />}
      <AlignSection ids={[id]} />
    </>
  );
}
let opacityDrag = "opacity";

const SIZES: [string, number, number][] = [["Square", 1080, 1080], ["Story", 1080, 1920], ["Video", 1920, 1080], ["Icon", 512, 512]];

function DocProperties() {
  const doc = editor.doc;
  const set = (p: Record<string, unknown>, key?: string) => run("doc.setProps", p, key);
  const num = (label: string, key: "width" | "height" | "fps", title: string) => (
    <div className="field">
      <span className="scrub off">{label}</span>
      <CommitInput
        label={title}
        inputMode="numeric"
        value={String(doc[key])}
        onCommit={(raw) => {
          const v = Math.round(Number(raw));
          if (Number.isFinite(v) && v > 0) set({ [key]: v });
        }}
      />
    </div>
  );
  return (
    <>
      <Section id="artboard" title="Artboard">
        <Prop label="Name">
          <div className="field">
            <CommitInput label="Document name" value={doc.name} onCommit={(v) => v.trim() && set({ name: v.trim() })} />
          </div>
        </Prop>
        {doc.artboards.length > 1 && (
          <Prop label="Artboard">
            <div className="field">
              <CommitInput label="Artboard name" value={openArtboardOf(doc).name} onCommit={(v) => v.trim() && run("artboard.update", { name: v.trim() })} />
            </div>
          </Prop>
        )}
        <Prop label="Size">
          {num("W", "width", "Artboard width")}
          {num("H", "height", "Artboard height")}
        </Prop>
        <Prop label="Frame rate">{num("FPS", "fps", "Frames per second")}</Prop>
        <div className="chips">
          {SIZES.map(([n, width, height]) => (
            <button key={n} type="button" className={`btn mini ${doc.width === width && doc.height === height ? "on" : ""}`} title={`${width} x ${height}`} onClick={() => set({ width, height })}>
              {n}
            </button>
          ))}
        </div>
      </Section>
      <Section id="background" title="Background">
        <div className="row">
          <ColorField value={doc.background} onChange={(c, k) => set({ background: c }, k)} />
        </div>
      </Section>
      <p className="hint pad">Select a layer to edit it.</p>
      <p className="attrib">{ATTRIBUTION}</p>
    </>
  );
}

const ALIGN: { a: string; label: string; icon: IconName; rotate?: number }[] = [
  { a: "left", label: "Align left", icon: "alignStart" },
  { a: "center", label: "Align horizontal centers", icon: "alignMid" },
  { a: "right", label: "Align right", icon: "alignEnd" },
  { a: "top", label: "Align top", icon: "alignStart", rotate: 90 },
  { a: "middle", label: "Align vertical centers", icon: "alignMid", rotate: 90 },
  { a: "bottom", label: "Align bottom", icon: "alignEnd", rotate: 90 },
];

function AlignSection({ ids }: { ids: string[] }) {
  return (
    <Section id="align" title={ids.length > 1 ? "Align" : "Align to artboard"}>
      <div className="row align">
        {ALIGN.map((x) => (
          <button key={x.a} type="button" className="ib" {...tip(x.label)} onClick={() => run("node.align", { ids, align: x.a })}>
            <Icon name={x.icon} rotate={x.rotate} />
          </button>
        ))}
        {ids.length > 2 && (
          <>
            <IconButton icon="distribute" label="Space evenly, horizontal" onClick={() => run("node.distribute", { ids, axis: "horizontal" })} />
            <button type="button" className="ib" {...tip("Space evenly, vertical")} onClick={() => run("node.distribute", { ids, axis: "vertical" })}>
              <Icon name="distribute" rotate={90} />
            </button>
          </>
        )}
      </div>
    </Section>
  );
}

const PRESET_LABELS: [string, string][] = [
  ["fadeIn", "Fade in"], ["popIn", "Pop in"], ["slideInUp", "Slide up"], ["slideInLeft", "Slide right"], ["bounce", "Bounce"], ["pulse", "Pulse"],
  ["heartbeat", "Heartbeat"], ["float", "Float"], ["wiggle", "Wiggle"], ["shake", "Shake"], ["spin", "Spin"], ["blink", "Blink"], ["fadeOut", "Fade out"], ["popOut", "Pop out"],
];

function PresetSection({ id, trimmable }: { id: string; trimmable: boolean }) {
  return (
    <Section id="presets" title="Motion presets">
      <div className="chips">
        {[...(trimmable ? [["draw", "Draw on"]] : []), ...PRESET_LABELS].map(([p, l]) => (
          <button key={p} type="button" className="btn mini" onClick={() => run("anim.preset", { nodeId: id, preset: p, time: +editor.state.time.toFixed(3) })}>
            {l}
          </button>
        ))}
      </div>
      <p className="hint">Starts at the playhead, relative to the current pose.</p>
    </Section>
  );
}

const FONTS = ["SF Pro Display", "SF Pro Text", "Georgia", "Times New Roman", "Helvetica", "Courier New", "monospace"];

function TextSection({ node }: { node: Extract<AnimaNode, { type: "text" }> }) {
  const id = node.id;
  const set = (props: Record<string, unknown>) => run("node.update", { id, props });
  return (
    <Section id="text" title="Text">
      <textarea
        key={id + node.text}
        className="area"
        aria-label="Text content"
        defaultValue={node.text}
        rows={Math.min(6, node.text.split("\n").length + 1)}
        onBlur={(e) => e.target.value !== node.text && set({ text: e.target.value })}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <div className="row">
        <select className="sel" aria-label="Font" value={node.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
          {[...new Set([...FONTS, node.fontFamily])].map((f) => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
        <select className="sel" aria-label="Font weight" style={{ flex: "0 0 72px" }} value={node.fontWeight} onChange={(e) => set({ fontWeight: Number(e.target.value) })}>
          {[...new Set([300, 400, 500, 600, 700, 800, 900, node.fontWeight])].sort((a, b) => a - b).map((w) => (
            <option key={w} value={w}>{w}</option>
          ))}
        </select>
      </div>
      <div className="row">
        <NumField label="Size" nodeId={id} prop="fontSize" min={1} title="Font size" />
        <NumField label="LS" nodeId={id} prop="letterSpacing" step={0.1} title="Letter spacing" />
        <NumField label="LH" nodeId={id} prop="lineHeight" step={0.05} min={0.5} title="Line height" keyable={false} />
      </div>
      <div className="mode small" role="radiogroup" aria-label="Text alignment">
        {(["left", "center", "right"] as const).map((a) => (
          <button key={a} type="button" role="radio" aria-checked={node.align === a} className={node.align === a ? "on" : ""} onClick={() => set({ align: a })}>
            {a[0]!.toUpperCase() + a.slice(1)}
          </button>
        ))}
      </div>
    </Section>
  );
}

/** Timing of an instance and the text and colours it changes from its main. */
function InstanceSection({ node }: { node: Extract<AnimaNode, { type: "instance" }> }) {
  const doc = editor.doc;
  const id = node.id;
  const main = doc.nodes[node.source];
  const fields: { layer: AnimaNode; prop: string; value: string }[] = [];
  const visit = (nid: string) => {
    const n = doc.nodes[nid];
    if (!n) return;
    if (n.type === "text") fields.push({ layer: n, prop: "text", value: n.text });
    if (n.type !== "group" && n.fill.type === "solid") fields.push({ layer: n, prop: "fill.color", value: n.fill.color });
    if (n.type !== "group" && n.stroke?.paint.type === "solid") fields.push({ layer: n, prop: "stroke.paint.color", value: n.stroke.paint.color });
    n.paints.forEach((p, i) => p.paint.type === "solid" && fields.push({ layer: n, prop: `paints.${i}.paint.color`, value: p.paint.color }));
    if (n.type === "group") n.children.forEach(visit);
  };
  if (main?.type === "group") main.children.forEach(visit);
  const set = (nodeId: string, prop: string, value: string | null, key?: string) => run("component.override", { id, nodeId, prop, value }, key);
  return (
    <Section id="instance" title="Instance">
      <div className="row">
        <button type="button" className="btn" onClick={() => run("select.set", { ids: [node.source] })}>
          <Icon name="component" size={15} /> <span className="ellipsis">{main?.name}</span>
        </button>
        <button type="button" className="btn" onClick={() => run("component.detach", { id })}>Detach</button>
      </div>
      <Prop label="Timing">
        <NumField label="Delay" nodeId={id} prop="delay" unit="s" step={0.05} title="Delay in seconds" keyable={false} />
        <NumField label="Speed" nodeId={id} prop="speed" unit="%" factor={100} step={0.05} min={0.05} title="Speed" keyable={false} />
      </Prop>
      <Prop label="Plays">
        <select className="sel" aria-label="Animation this instance plays" value={node.animation ?? ""} onChange={(e) => run("node.update", { id, props: { animation: e.target.value || null } })}>
          <option value="">Same as document</option>
          {doc.animations.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </Prop>
      {fields.slice(0, 24).map(({ layer, prop, value }) => {
        const own = node.overrides[layer.id]?.[prop];
        const now = String(own ?? value);
        return (
          <div key={`${layer.id}${prop}`} className="override">
            <span className="ellipsis" title={layer.name}>{layer.name}{prop === "stroke.paint.color" ? " stroke" : prop.startsWith("paints.") ? ` paint ${Number(prop.split(".")[1]) + 1}` : ""}</span>
            {prop === "text" ? (
              <div className="field">
                <CommitInput label={`Text of ${layer.name}`} value={now} onCommit={(v) => v !== now && set(layer.id, prop, v)} />
              </div>
            ) : (
              <div className="ocolor">
                <ColorField value={now} onChange={(c, k) => set(layer.id, prop, c, k && `${k}-${id}-${layer.id}`)} />
              </div>
            )}
            {own === undefined ? <i className="slot" /> : <IconButton icon="undo" size={13} label="Use the main's value" onClick={() => set(layer.id, prop, null)} />}
          </div>
        );
      })}
    </Section>
  );
}

function replaceImage(id: string) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => run("node.update", { id, props: { src: String(r.result), name: f.name } });
    r.readAsDataURL(f);
  };
  input.click();
}

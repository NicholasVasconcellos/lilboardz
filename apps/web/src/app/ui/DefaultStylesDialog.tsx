/**
 * "Default styles…" (Preferences): how new sticky notes, shapes, text, arrows and pen
 * strokes look, on this device or for everyone on this board. Built from the context
 * bar's own controls so it looks like the rest of the app.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { getShapeDef, hasShape } from "@open-board/shapes";
import {
  FONTS, defaultGeoSize, getTheme, patchStyleDefaults, resolveStyleDefaults,
  type ResolvedStyleDefaults, type StyleDefaults, type StyleType,
} from "@open-board/schema";
import type { Editor } from "../engine/editor";
import { FONT_LABEL, FONT_STACKS, type FontName } from "../engine/textStyle";
import { CbIcon } from "./contextbar/icons";
import { ColorGrid, PopLabel, Stepper } from "./contextbar/parts";
import { DASHES, HEADS, HeadIcon, SIZES, TYPES } from "./contextbar/sections/ArrowSection";
import { Icon } from "./icons";
import { useUi } from "./useEditor";

export type DefaultsScope = "device" | "board";

const TYPE_TABS: Array<{ id: StyleType; label: string }> = [
  { id: "sticky", label: "Sticky note" },
  { id: "geo", label: "Shape" },
  { id: "text", label: "Text" },
  { id: "arrow", label: "Arrow" },
  { id: "draw", label: "Pen" },
];
const ALIGNS = [
  { id: "start", label: "Align left" },
  { id: "middle", label: "Align center" },
  { id: "end", label: "Align right" },
] as const;
const TEXT_SIZES = [
  { id: "s", label: "S" }, { id: "m", label: "M" }, { id: "l", label: "L" }, { id: "xl", label: "XL" },
] as const;
const HINT: Record<DefaultsScope, string> = {
  device: "Saved on this device only.",
  board: "Shared with everyone on this board. Your device defaults win on this device.",
};
/** Border width set when picking a border color where the theme's default is no border. */
const BORDER_WIDTH = 2;
/** Starting size for the font size stepper while it shows "Auto". */
const AUTO_FONT = 24;

type Patch = Record<string, unknown>;

export function DefaultStylesDialog({ editor, onClose, initialScope = "device" }: { editor: Editor; onClose(): void; initialScope?: DefaultsScope }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [scope, setScope] = useState<DefaultsScope>(initialScope);
  const [type, setType] = useState<StyleType>("sticky");
  const ui = useUi(editor);
  const user = useSyncExternalStore(editor.styleDefaults.subscribe, editor.styleDefaults.get);
  // parseStyleDefaults makes a new object per read: snapshot as a string so React sees a stable value.
  const boardJson = useSyncExternalStore((l) => editor.store.subscribeMeta(l), () => JSON.stringify(editor.store.getStyleDefaults()));
  const board = useMemo(() => JSON.parse(boardJson) as StyleDefaults, [boardJson]);
  const shown = useMemo(
    () => resolveStyleDefaults(getTheme(ui.themeId), board, scope === "device" ? user : null),
    [ui.themeId, board, user, scope],
  );
  const own = scope === "device" ? user : board;
  // What the layers under the chosen scope give (to undo a "no border" the theme sets).
  const belowStroke = useMemo(
    () => resolveStyleDefaults(getTheme(ui.themeId), scope === "device" ? board : null).geo.strokeWidth,
    [ui.themeId, board, scope],
  );

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const esc = (e: KeyboardEvent) => {
      // Escape in a number field cancels the typing (Stepper), not the dialog.
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("keydown", esc, true);
      prev?.focus?.();
    };
  }, [onClose]);

  /** Write one type's keys to the chosen scope (null clears a key). */
  const set = (patch: Patch) => {
    const p = { [type]: patch };
    if (scope === "device") editor.styleDefaults.set(p);
    else editor.store.setStyleDefaults(patchStyleDefaults(editor.store.getStyleDefaults(), p));
  };
  const reset = () => {
    if (scope === "device") editor.styleDefaults.reset();
    else editor.store.setStyleDefaults({});
  };
  const empty = Object.keys(own).length === 0;

  return (
    <div className="ob-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ob-island ob-dialog ob-ds" role="dialog" aria-modal="true" aria-labelledby="ob-ds-title">
        <div className="ob-dialog-head">
          <h2 id="ob-ds-title">Default styles</h2>
          <button ref={closeRef} className="ob-btn ob-btn-sm" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="ob-cb-seg ob-ds-tabs" role="group" aria-label="Save for">
          <button type="button" aria-pressed={scope === "device"} onClick={() => setScope("device")}>This device</button>
          <button type="button" aria-pressed={scope === "board"} onClick={() => setScope("board")}>This board</button>
        </div>
        <div className="ob-theme-note">{HINT[scope]}</div>
        <div className="ob-cb-seg ob-ds-tabs" role="group" aria-label="Object">
          {TYPE_TABS.map((t) => (
            <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(t.id)}>{t.label}</button>
          ))}
        </div>
        <div className="ob-ds-rows">
          <Rows type={type} d={shown} belowStroke={belowStroke} set={set} />
        </div>
        <div className="ob-theme-actions">
          <button type="button" className="ob-pill" disabled={empty} onClick={reset}>
            {scope === "device" ? "Clear my defaults" : "Reset to theme"}
          </button>
          <button type="button" className="ob-pill ob-pill-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ob-ds-row">
      <PopLabel>{label}</PopLabel>
      {children}
    </div>
  );
}

function Seg<T extends string>({ label, value, options, onPick }: {
  label: string; value: T | undefined; options: ReadonlyArray<{ id: T; label: string; icon?: ReactNode; style?: CSSProperties }>; onPick(v: T): void;
}) {
  return (
    <div className="ob-cb-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} aria-label={o.icon ? o.label : undefined} title={o.label} style={o.style} onClick={() => onPick(o.id)}>
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}

const dashIcon = (id: string) => (
  <svg width="40" height="12" viewBox="0 0 40 12" aria-hidden="true">
    <line x1="3" y1="6" x2="37" y2="6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
      strokeDasharray={id === "dashed" ? "6 5" : id === "dotted" ? "0.1 5" : id === "dashdot" ? "6 3.5 0.1 3.5" : undefined} />
  </svg>
);
const DASH_OPTS = DASHES.map((d) => ({ ...d, icon: dashIcon(d.id) }));
const THICK_OPTS = SIZES.map((s, i) => ({ ...s, icon: <span className="ob-cb-thick" style={{ height: 1.5 + i * 1.5 }} /> }));
const ALIGN_OPTS = ALIGNS.map((a) => ({ ...a, icon: <CbIcon name={`align-${a.id}`} /> }));
const FONT_OPTS: Array<{ id: FontName | "theme"; label: string; style?: CSSProperties }> = [
  { id: "theme", label: "Theme" },
  ...FONTS.map((f) => ({ id: f, label: FONT_LABEL[f], style: { fontFamily: FONT_STACKS[f] } })),
];

function TextRows({ d, set }: { d: { font?: FontName; fontSize?: number; align?: string }; set(p: Patch): void }) {
  return (
    <>
      <Row label="Font">
        <Seg label="Font" value={d.font ?? "theme"} options={FONT_OPTS} onPick={(f) => set({ font: f === "theme" ? null : f })} />
      </Row>
      <Row label="Font size">
        <Stepper label="Font size" value={d.fontSize ?? null} min={4} max={400} onChange={(v) => set({ fontSize: v })}
          auto={AUTO_FONT} onAuto={() => set({ fontSize: null })} />
      </Row>
      <Row label="Text align">
        <Seg label="Text align" value={d.align} options={ALIGN_OPTS} onPick={(a) => set({ align: a })} />
      </Row>
    </>
  );
}

function Rows({ type, d, belowStroke, set }: { type: StyleType; d: ResolvedStyleDefaults; belowStroke?: number; set(p: Patch): void }) {
  switch (type) {
    case "sticky": {
      const s = d.sticky;
      return (
        <>
          <Row label="Note color"><ColorGrid kind="note" value={s.color} onPick={(c) => c && set({ color: c })} /></Row>
          <Row label="Size">
            <div className="ob-ds-pair">
              <span aria-hidden="true">W</span>
              <Stepper label="Width" value={s.w} min={40} max={2000} step={10} onChange={(v) => set({ w: v })} />
              <span aria-hidden="true">H</span>
              <Stepper label="Height" value={s.h} min={40} max={2000} step={10} onChange={(v) => set({ h: v })} />
            </div>
          </Row>
          <TextRows d={s} set={set} />
        </>
      );
    }
    case "geo": {
      const g = d.geo;
      const fillValue = g.fill === "none" ? null : g.fill === "white" ? "white" : (g.fillColor ?? g.color);
      // Size applies to the default kind (rectangle unless saved from another shape, maybe a pack
      // shape not loaded here); both sides go together.
      const [w, h] = defaultGeoSize(d, g.geo) ?? (hasShape(g.geo) ? getShapeDef(g.geo).size : undefined) ?? [160, 110];
      const noBorder = g.strokeWidth === 0;
      return (
        <>
          <Row label="Fill">
            <ColorGrid kind={g.fill === "semi" ? "semi" : "solid"} none="No fill" value={fillValue}
              onPick={(c) => set(c ? { fillColor: c, fill: g.fill === "semi" ? "semi" : "solid" } : { fill: "none" })} />
            <Seg label="Fill strength" value={g.fill === "semi" || g.fill === "solid" ? g.fill : undefined}
              options={[{ id: "semi", label: "Light" }, { id: "solid", label: "Solid" }] as const} onPick={(f) => set({ fill: f })} />
          </Row>
          <Row label="Border color">
            <ColorGrid value={noBorder ? null : g.color} none="No border"
              onPick={(c) => set(c ? { color: c, ...(noBorder ? { strokeWidth: belowStroke === 0 ? BORDER_WIDTH : null } : {}) } : { strokeWidth: 0 })} />
          </Row>
          <Row label="Border style">
            <div className="ob-ds-pair">
              <Seg label="Border style" value={g.dash} options={DASH_OPTS} onPick={(v) => set({ dash: v })} />
              <Stepper label="Border width" value={g.strokeWidth ?? null} min={0} max={40} onChange={(v) => set({ strokeWidth: v })}
                auto={2} onAuto={() => set({ strokeWidth: null })} />
            </div>
          </Row>
          <Row label="Size">
            <div className="ob-ds-pair">
              <span aria-hidden="true">W</span>
              <Stepper label="Width" value={w} min={20} max={4000} step={10} onChange={(v) => set({ w: v, h })} />
              <span aria-hidden="true">H</span>
              <Stepper label="Height" value={h} min={20} max={4000} step={10} onChange={(v) => set({ w, h: v })} />
            </div>
          </Row>
          <TextRows d={g} set={set} />
        </>
      );
    }
    case "text": {
      const t = d.text;
      return (
        <>
          <Row label="Color"><ColorGrid value={t.color} onPick={(c) => c && set({ color: c })} /></Row>
          <Row label="Size"><Seg label="Text size" value={t.size} options={TEXT_SIZES} onPick={(v) => set({ size: v })} /></Row>
          <TextRows d={t} set={set} />
        </>
      );
    }
    case "arrow": {
      const a = d.arrow;
      return (
        <>
          <Row label="Line type">
            <Seg label="Line type" value={a.kind} options={TYPES.map((t) => ({ ...t, icon: <Icon name={`line-${t.id}`} size={20} /> }))} onPick={(v) => set({ kind: v })} />
          </Row>
          <Row label="Start">
            <Seg label="Start" value={a.arrowheadStart} options={HEADS.map((x) => ({ ...x, icon: <HeadIcon head={x.id} atStart size={22} /> }))} onPick={(v) => set({ arrowheadStart: v })} />
          </Row>
          <Row label="End">
            <Seg label="End" value={a.arrowheadEnd} options={HEADS.map((x) => ({ ...x, icon: <HeadIcon head={x.id} atStart={false} size={22} /> }))} onPick={(v) => set({ arrowheadEnd: v })} />
          </Row>
          <Row label="Color"><ColorGrid value={a.color} onPick={(c) => c && set({ color: c })} /></Row>
          <Row label="Style"><Seg label="Line style" value={a.dash} options={DASH_OPTS} onPick={(v) => set({ dash: v })} /></Row>
          <Row label="Thickness"><Seg label="Line thickness" value={a.size} options={THICK_OPTS} onPick={(v) => set({ size: v })} /></Row>
        </>
      );
    }
    case "draw": {
      const p = d.draw;
      return (
        <>
          <Row label="Color"><ColorGrid value={p.color} onPick={(c) => c && set({ color: c })} /></Row>
          <Row label="Thickness"><Seg label="Pen thickness" value={p.size} options={THICK_OPTS} onPick={(v) => set({ size: v })} /></Row>
        </>
      );
    }
  }
}

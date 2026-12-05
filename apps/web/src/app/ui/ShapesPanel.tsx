import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { listCategories, onShapesChanged, registryVersion, searchShapes, getShapeDef, type CategoryInfo } from "@open-board/shapes";
import { SHAPE_DRAG_TYPE, type Editor, type FillKind } from "../engine/editor";
import { COLOR_ORDER, PALETTE, swatch, type ColorName } from "../engine/theme";
import { ShapeIcon } from "./ShapeIcon";
import { Icon } from "./icons";
import { AddShapes, PackSections } from "./PackSections";

// ---- open/close state, shared with the toolbar ("More shapes") ----
let open = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function setShapesPanelOpen(v: boolean) {
  open = v;
  emit();
}
export const toggleShapesPanel = () => setShapesPanelOpen(!open);
export function useShapesPanelOpen() {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => open);
}

/** "Apply colors": off = shapes take the current style; on = they take this color. */
type ApplyColors = { on: false } | { on: true; color: ColorName; fill: FillKind };
const APPLY_KEY = "lilboardz.applyColors";
function loadApply(): ApplyColors {
  try {
    const v = JSON.parse(localStorage.getItem(APPLY_KEY) ?? "null") as { color?: string; fill?: string } | null;
    if (v && v.color && v.color in PALETTE && (v.fill === "semi" || v.fill === "solid" || v.fill === "white" || v.fill === "none")) {
      return { on: true, color: v.color as ColorName, fill: v.fill };
    }
  } catch {
    /* ignore */
  }
  return { on: false };
}

const COLLAPSED_PREVIEW = 18;

export function ShapesPanel({ editor }: { editor: Editor }) {
  const isOpen = useShapesPanelOpen();
  const version = useSyncExternalStore(onShapesChanged, registryVersion);
  const [query, setQuery] = useState("");
  const [apply, setApply] = useState<ApplyColors>(loadApply);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelPick = useSyncExternalStore(editor.subscribeUi, () => editor.panelPick);

  // A shape picked here and then placed on the board closes the panel.
  useEffect(() => editor.onPlaced(() => {
    if (editor.panelPick) setShapesPanelOpen(false);
  }), [editor]);

  useEffect(() => {
    if (isOpen) searchRef.current?.focus();
  }, [isOpen]);
  useEffect(() => {
    localStorage.setItem(APPLY_KEY, JSON.stringify(apply.on ? { color: apply.color, fill: apply.fill } : null));
  }, [apply]);

  const categories = useMemo(() => listCategories(), [version]);
  const results = useMemo(() => (query.trim() ? searchShapes(query) : null), [query, version]);

  if (!isOpen) return null;

  const colorOpts = apply.on ? { color: apply.color, fill: apply.fill } : {};
  const iconFill = apply.on ? (apply.fill === "solid" ? swatch(apply.color).solid : apply.fill === "semi" ? swatch(apply.color).semi : apply.fill === "white" ? "#fff" : "none") : "none";
  const iconStroke = apply.on ? (apply.color === "white" ? "#9a978f" : swatch(apply.color).solid) : "currentColor";

  const pick = (geo: string) => {
    // Tool first: it clears the selection, so the colors below don't restyle selected shapes.
    editor.setTool("geo", geo);
    if (apply.on) {
      editor.setStyle("color", apply.color);
      editor.setStyle("fill", apply.fill);
    }
    editor.setPanelPick(`geo:${geo}`);
  };
  const place = (geo: string) => editor.createGeo(geo, editor.viewCenter(), colorOpts);

  const tile = (id: string) => {
    const d = getShapeDef(id);
    return (
      <button
        key={id}
        className="ob-shape-tile"
        title={d.label}
        aria-label={d.label}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(SHAPE_DRAG_TYPE, JSON.stringify({ geo: id, ...colorOpts }));
          e.dataTransfer.effectAllowed = "copy";
        }}
        aria-pressed={panelPick === `geo:${id}`}
        onClick={() => pick(id)}
        onDoubleClick={() => place(id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) place(id);
        }}
      >
        <ShapeIcon geo={id} size={30} fill={iconFill} color={iconStroke} />
      </button>
    );
  };

  const section = (c: CategoryInfo) => {
    const isCollapsed = collapsed[c.id];
    const many = c.shapes.length > COLLAPSED_PREVIEW && !expanded[c.id] && !!c.pack;
    const shown = many ? c.shapes.slice(0, COLLAPSED_PREVIEW) : c.shapes;
    return (
      <section key={c.id} className="ob-shapes-section">
        <button className="ob-shapes-head" aria-expanded={!isCollapsed} onClick={() => setCollapsed({ ...collapsed, [c.id]: !isCollapsed })}>
          <span>{c.label}</span>
          {c.pack?.license && <span className="ob-shapes-license" title={c.pack.source ?? ""}>{c.pack.license}</span>}
          <span className="ob-shapes-caret" aria-hidden="true">{isCollapsed ? "▸" : "▾"}</span>
        </button>
        {!isCollapsed && (
          <>
            <div className="ob-shapes-grid" role="group" aria-label={c.label}>{shown.map(tile)}</div>
            {many && (
              <button className="ob-shapes-more" onClick={() => setExpanded({ ...expanded, [c.id]: true })}>
                +{c.shapes.length - COLLAPSED_PREVIEW} shapes
              </button>
            )}
          </>
        )}
      </section>
    );
  };

  return (
    <aside className="ob-island ob-shapes" aria-label="Shapes"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setShapesPanelOpen(false);
          editor.overlayCanvas.focus();
        }
      }}>
      <div className="ob-shapes-top">
        <strong>Shapes</strong>
        <button className="ob-btn ob-btn-sm" aria-label="Add your own shapes" title="Add your own shapes" aria-pressed={adding} onClick={() => setAdding((a) => !a)}>
          <Icon name="plus" />
        </button>
        <button className="ob-btn ob-btn-sm" aria-label="Close shapes" title="Close" onClick={() => setShapesPanelOpen(false)}>✕</button>
      </div>
      <input
        ref={searchRef}
        className="ob-input"
        type="search"
        placeholder="Search shapes and icons"
        aria-label="Search shapes"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="ob-shapes-apply">
        <button className="ob-shapes-apply-btn" aria-expanded={colorsOpen} onClick={() => setColorsOpen(!colorsOpen)}>
          <span className="ob-shapes-apply-dot" style={{ background: apply.on ? swatch(apply.color).solid : "conic-gradient(#d93838,#d9a400,#2b8a4b,#2f5fd0,#7a4fd6,#d93838)" }} />
          Apply colors{apply.on ? "" : ": off"} <span aria-hidden="true">▾</span>
        </button>
        {colorsOpen && (
          <div className="ob-shapes-apply-pop" role="group" aria-label="Apply colors">
            <label className="ob-shapes-check">
              <input type="checkbox" checked={apply.on} onChange={(e) => setApply(e.target.checked ? { on: true, color: "blue", fill: "semi" } : { on: false })} />
              Color new shapes
            </label>
            {apply.on && (
              <>
                <div className="ob-pop-swatches">
                  {COLOR_ORDER.map((c) => (
                    <button key={c} className="ob-swatch" aria-label={c} title={c} aria-pressed={apply.color === c}
                      style={{ background: swatch(c).solid }} onClick={() => setApply({ ...apply, color: c })} />
                  ))}
                </div>
                <div className="ob-group" role="group" aria-label="Fill">
                  {(["none", "semi", "solid"] as const).map((f) => (
                    <button key={f} className="ob-btn ob-btn-sm ob-text-btn" aria-pressed={apply.fill === f} onClick={() => setApply({ ...apply, fill: f })}>
                      {f === "none" ? "Outline" : f === "semi" ? "Light" : "Solid"}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <p className="ob-pop-help">Click a shape, then click the board. Or drag it in.</p>
      <div className="ob-shapes-scroll">
        {adding && <AddShapes editor={editor} onDone={() => setAdding(false)} />}
        {results ? (
          results.length ? <div className="ob-shapes-grid" role="group" aria-label="Search results">{results.map((d) => tile(d.id))}</div>
            : <p className="ob-pop-help">No shapes match “{query}”.</p>
        ) : categories.map(section)}
        <PackSections editor={editor} query={query} />
      </div>
    </aside>
  );
}

export function MoreShapesButton() {
  const isOpen = useShapesPanelOpen();
  return (
    <button className="ob-btn" aria-pressed={isOpen} title="More shapes" aria-label="More shapes" onClick={toggleShapesPanel}>
      <Icon name="shapes" />
    </button>
  );
}

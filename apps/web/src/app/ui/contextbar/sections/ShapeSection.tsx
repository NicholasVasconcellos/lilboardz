/** Shape kind picker, fill and border controls. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GeoKind } from "../../../engine/editor";
import { PALETTE, swatch, STROKE_WIDTH, type ColorName, type SizeName } from "../../../engine/theme";
import type { SectionProps } from "../ContextBar";
import { CbIcon } from "../icons";
import { BarGroup, ColorDot, ColorGrid, MenuItem, Popover, PopLabel, Stepper, usePopover } from "../parts";
import { ShapeGlyph } from "../ShapeGlyph";
import { getShapeDef, onShapesChanged, registryVersion } from "@open-board/shapes";
import { shapePickerSections } from "../shapePickerSections";

type Kind = "text" | "sticky" | "sticky-wide" | GeoKind;

const MAIN: Array<{ id: Kind; label: string }> = [
  { id: "text", label: "Text" },
  { id: "sticky", label: "Sticky note" },
  { id: "sticky-wide", label: "Wide sticky note" },
  { id: "rectangle", label: "Rectangle" },
  { id: "rounded", label: "Rounded rectangle" },
  { id: "ellipse", label: "Circle" },
  { id: "triangle", label: "Triangle" },
  { id: "diamond", label: "Diamond" },
  { id: "speech", label: "Speech bubble" },
  { id: "parallelogram", label: "Parallelogram" },
  { id: "star", label: "Star" },
  { id: "hexagon", label: "Hexagon" },
];
const labelOf = (k: Kind) => MAIN.find((m) => m.id === k)?.label ?? getShapeDef(k).label;

const DASHES = [
  { id: "solid", label: "Solid" },
  { id: "dashed", label: "Dashed" },
  { id: "dotted", label: "Dotted" },
  { id: "dashdot", label: "Dash-dot" },
] as const;
const WIDTHS = [1, 2, 4, 6, 8, 12];

export function ShapeSection({ editor, sel }: SectionProps) {
  const p = sel.props;
  const only = sel.types.length === 1 ? sel.types[0]! : null;
  const current: Kind | null =
    only === "geo" ? (sel.geo as GeoKind | null) :
    only === "sticky" ? (p.w !== undefined && p.h !== undefined && p.w !== p.h ? "sticky-wide" : "sticky") :
    only === "text" ? "text" : null;
  const hasGeo = sel.types.includes("geo");
  const hasSticky = sel.types.includes("sticky");
  const allGeo = only === "geo";
  const allSticky = only === "sticky";

  // Fill: sticky paper color, or shape fill color.
  const fillKind = sel.fill;
  const fillColor = (allGeo ? (p.fillColor ?? sel.color) : allSticky ? sel.color : null) as ColorName | null;
  const fillPreview = allSticky
    ? (fillColor ? swatch(fillColor).note : null)
    : fillKind === "none" ? null : fillKind === "white" ? "#ffffff" : fillColor ? swatch(fillColor)[fillKind === "semi" ? "semi" : "solid"] : null;
  const strokeW = (typeof p.strokeWidth === "number" ? p.strokeWidth : sel.size ? STROKE_WIDTH[sel.size as SizeName] : null) as number | null;

  return (
    <>
      <BarGroup label="Shape">
        <ShapePicker current={current} onPick={(k) => editor.convertSelection(k)} />
      </BarGroup>
      {(hasGeo || hasSticky) && (
        <BarGroup label="Fill and border">
          <Popover id="fill" label={allSticky ? "Note color" : "Fill color"} button={<ColorDot color={fillPreview} />}>
            <PopLabel>{allSticky ? "Note color" : "Fill"}</PopLabel>
            {allSticky || !hasGeo ? (
              <ColorGrid kind="note" value={fillColor} onPick={(c) => c && editor.setProps({ color: c }, ["sticky"])} />
            ) : (
              <>
                <ColorGrid
                  kind={fillKind === "semi" ? "semi" : "solid"}
                  none="No fill"
                  value={fillKind === "none" ? null : fillKind === "white" ? "white" : fillColor}
                  onPick={(c) => {
                    if (!c) editor.setProps({ fill: "none" }, ["geo"]);
                    else editor.setProps({ fillColor: c, fill: fillKind === "semi" ? "semi" : "solid" }, ["geo"]);
                    if (c && hasSticky) editor.setProps({ color: c }, ["sticky"]);
                  }}
                />
                <div className="ob-cb-seg" role="group" aria-label="Fill strength">
                  <button type="button" aria-pressed={fillKind === "semi"} onClick={() => editor.setProps({ fill: "semi" }, ["geo"])}>Light</button>
                  <button type="button" aria-pressed={fillKind === "solid"} onClick={() => editor.setProps({ fill: "solid" }, ["geo"])}>Solid</button>
                </div>
              </>
            )}
          </Popover>
          {hasGeo && (
            <Popover id="border" label="Border" button={<ColorDot ring color={strokeW === 0 ? null : sel.color ? swatch(sel.color).solid : null} />} width={300}>
              <PopLabel>Border color</PopLabel>
              <ColorGrid
                value={strokeW === 0 ? null : sel.color}
                none="No border"
                onPick={(c) => {
                  if (!c) editor.setProps({ strokeWidth: 0 }, ["geo"]);
                  else editor.setProps({ color: c, ...(strokeW === 0 ? { strokeWidth: undefined } : {}) }, ["geo"]);
                }}
              />
              <PopLabel>Style</PopLabel>
              <div className="ob-cb-seg" role="group" aria-label="Border style">
                {DASHES.map((d) => (
                  <button key={d.id} type="button" aria-pressed={sel.dash === d.id} aria-label={d.label} title={d.label} onClick={() => editor.setProps({ dash: d.id }, ["geo"])}>
                    <svg width="40" height="12" viewBox="0 0 40 12" aria-hidden="true">
                      <line x1="3" y1="6" x2="37" y2="6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
                        strokeDasharray={d.id === "dashed" ? "6 5" : d.id === "dotted" ? "0.1 5" : d.id === "dashdot" ? "6 3.5 0.1 3.5" : undefined} />
                    </svg>
                  </button>
                ))}
              </div>
              <PopLabel>Thickness</PopLabel>
              <div className="ob-cb-row">
                <div className="ob-cb-seg" role="group" aria-label="Border thickness presets">
                  {WIDTHS.map((w) => (
                    <button key={w} type="button" aria-pressed={strokeW === w} aria-label={`${w} px`} title={`${w} px`} onClick={() => editor.setProps({ strokeWidth: w }, ["geo"])}>
                      <span className="ob-cb-thick" style={{ height: Math.max(1, Math.min(w, 10)) }} />
                    </button>
                  ))}
                </div>
                <Stepper label="Border width" value={strokeW} min={0} max={40} onChange={(v) => editor.setProps({ strokeWidth: v }, ["geo"])} />
              </div>
            </Popover>
          )}
        </BarGroup>
      )}
    </>
  );
}

function ShapePicker({ current, onPick }: { current: Kind | null; onPick: (k: Kind) => void }) {
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const pop = usePopover("shape");
  const search = useRef<HTMLInputElement>(null);
  const version = useSyncExternalStore(onShapesChanged, registryVersion);
  const sections = useMemo(() => (more ? shapePickerSections(MAIN, query) : []), [more, query, version]);
  useEffect(() => {
    if (more && pop.isOpen) search.current?.focus();
    if (!pop.isOpen) setQuery("");
  }, [more, pop.isOpen]);
  const cell = (k: { id: string; label: string }) => (
    <button
      key={k.id}
      type="button"
      className="ob-cb-cell"
      aria-pressed={current === k.id}
      aria-label={k.label}
      title={k.label}
      onClick={() => {
        onPick(k.id as Kind);
        pop.close();
      }}
    >
      <ShapeGlyph kind={k.id} size={24} />
    </button>
  );
  return (
    <Popover
      id="shape"
      label={current ? `Shape: ${labelOf(current)}. Change shape` : "Change shape"}
      button={
        <>
          <ShapeGlyph kind={current ?? "rectangle"} size={22} />
          <CbIcon name="chevron" size={14} />
        </>
      }
      width={more ? 420 : 212}
    >
      {more ? (
        <>
          <input
            ref={search}
            className="ob-cb-search"
            type="search"
            placeholder="Search shapes"
            aria-label="Search shapes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="ob-cb-shapes-scroll">
            {sections.map((s) => (
              <section key={s.id} className="ob-cb-shapes-section">
                <h3 className="ob-cb-shapes-head">{s.label}</h3>
                <div className="ob-cb-grid ob-cb-grid-wide" role="group" aria-label={s.label}>{s.items.map(cell)}</div>
              </section>
            ))}
            {!sections.length && <p className="ob-cb-shapes-empty">No shapes match "{query}"</p>}
          </div>
        </>
      ) : (
        <div className="ob-cb-grid" role="group" aria-label="Shapes">{MAIN.map(cell)}</div>
      )}
      <hr className="ob-cb-hr" />
      <MenuItem label={more ? "Fewer shapes" : "More shapes"} onClick={() => setMore(!more)} />
    </Popover>
  );
}

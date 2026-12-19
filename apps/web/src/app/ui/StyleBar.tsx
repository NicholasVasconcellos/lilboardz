import { getShapeDef } from "@open-board/shapes";
import { ShapeIcon } from "./ShapeIcon";
import { keepCanvasFocus } from "./canvasFocus";
import type { Arrowhead, ArrowKind, DashKind, Editor, FillKind, GeoKind } from "../engine/editor";
import { COLOR_ORDER, PALETTE, swatch, type ColorName, type SizeName } from "../engine/theme";
import type { NamedColor } from "@open-board/schema";
import { Icon } from "./icons";
import { useUi } from "./useEditor";

const FILLS: Array<{ id: FillKind; label: string }> = [
  { id: "white", label: "White" },
  { id: "none", label: "None" },
  { id: "semi", label: "Light" },
  { id: "solid", label: "Solid" },
];
const DASHES: Array<{ id: DashKind; label: string }> = [
  { id: "solid", label: "Solid" },
  { id: "dashed", label: "Dashed" },
  { id: "dotted", label: "Dotted" },
  { id: "dashdot", label: "Dash-dot" },
];
const SIZES: SizeName[] = ["s", "m", "l", "xl"];
const SIZE_LABEL: Record<SizeName, string> = { s: "Thin", m: "Medium", l: "Thick", xl: "Extra thick" };
const ROUTES: Array<{ id: ArrowKind; label: string }> = [
  { id: "straight", label: "Straight line" },
  { id: "elbow", label: "Elbow line" },
  { id: "curved", label: "Curved line" },
];
const HEADS: Array<{ id: Arrowhead; label: string }> = [
  { id: "none", label: "None" },
  { id: "arrow", label: "Arrow" },
  { id: "dot", label: "Dot" },
];

/** Line with a head drawn at the right end (mirrored for the start end). */
function HeadIcon({ head, atStart }: { head: Arrowhead; atStart: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" style={atStart ? { transform: "scaleX(-1)" } : undefined}>
      <line x1="3" y1="11" x2={head === "none" ? 19 : 16} y2="11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      {head === "arrow" && <path d="M13 6.5L19.5 11 13 15.5z" fill="currentColor" />}
      {head === "dot" && <circle cx="17" cy="11" r="3" fill="currentColor" />}
    </svg>
  );
}
const GEOS: GeoKind[] = ["rectangle", "rounded", "ellipse", "triangle", "diamond"];

const COLOR_LABEL: Record<NamedColor, string> = {
  yellow: "Yellow", orange: "Orange", red: "Red", pink: "Pink", violet: "Violet", blue: "Blue",
  "light-blue": "Light blue", green: "Green", "light-green": "Light green", grey: "Grey", black: "Black", white: "White",
};

const TOOL_TYPE: Record<string, string> = { sticky: "sticky", text: "text", geo: "geo", arrow: "arrow", draw: "draw" };

export function StyleBar({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  // A selection gets the floating context toolbar instead (contextbar/).
  if (ui.selectionStyle && ui.tool === "select") return null;
  const sel = ui.selectionStyle;
  const types = sel ? sel.types : TOOL_TYPE[ui.tool] ? [TOOL_TYPE[ui.tool]!] : [];
  if (!types.length) return null;
  // Frames, emoji, GIFs, embeds and engage cards (activity, join card) have no color.
  const onlyFrames = types.every((t) => t === "frame" || t === "emoji" || t === "gif" || t === "embed" || t === "activity" || t === "joincard");
  const has = (...t: string[]) => types.some((x) => t.includes(x));
  const stickyOnly = types.every((t) => t === "sticky");
  const color = sel ? sel.color : stickyOnly ? ui.styles.stickyColor : ui.styles.color;
  const fill = sel ? sel.fill : ui.styles.fill;
  const dash = sel ? sel.dash : ui.styles.dash;
  const size = sel ? sel.size : ui.styles.size;
  const geo = sel ? sel.geo : ui.styles.geo;
  const kind = sel ? sel.kind : ui.styles.kind;
  const headStart = sel ? sel.arrowheadStart : ui.styles.arrowheadStart;
  const headEnd = sel ? sel.arrowheadEnd : ui.styles.arrowheadEnd;
  const arrowsOnly = types.every((t) => t === "arrow");

  return (
    <div className="ob-island ob-stylebar" role="toolbar" aria-label="Style" onMouseDown={keepCanvasFocus}>
      {!onlyFrames && (
        <div className="ob-group" role="group" aria-label="Color">
          {COLOR_ORDER.map((c) => (
            <button
              key={c}
              className="ob-swatch"
              aria-pressed={color === c}
              aria-label={COLOR_LABEL[c]}
              title={COLOR_LABEL[c]}
              style={{ background: stickyOnly ? swatch(c).note : swatch(c).solid }}
              onClick={() => editor.setStyle("color", c)}
            />
          ))}
        </div>
      )}
      {has("geo") && sel && (
        <div className="ob-group" role="group" aria-label="Shape">
          {(geo && !GEOS.includes(geo) ? [...GEOS, geo] : GEOS).map((g) => (
            <button key={g} className="ob-btn ob-btn-sm" aria-pressed={geo === g} aria-label={getShapeDef(g).label} title={getShapeDef(g).label} onClick={() => editor.setStyle("geo", g)}>
              <ShapeIcon geo={g} size={18} />
            </button>
          ))}
        </div>
      )}
      {arrowsOnly && (
        <>
          <div className="ob-group" role="group" aria-label="Line style">
            {ROUTES.map((r) => (
              <button key={r.id} className="ob-btn ob-btn-sm" aria-pressed={kind === r.id} aria-label={r.label} title={r.label} onClick={() => editor.setStyle("kind", r.id)}>
                <Icon name={`line-${r.id}`} size={18} />
              </button>
            ))}
          </div>
          <div className="ob-group" role="group" aria-label="Start arrowhead">
            {HEADS.map((h) => (
              <button key={h.id} className="ob-btn ob-btn-sm" aria-pressed={headStart === h.id} aria-label={`Start: ${h.label}`} title={`Start: ${h.label}`} onClick={() => editor.setStyle("arrowheadStart", h.id)}>
                <HeadIcon head={h.id} atStart />
              </button>
            ))}
          </div>
          <div className="ob-group" role="group" aria-label="End arrowhead">
            {HEADS.map((h) => (
              <button key={h.id} className="ob-btn ob-btn-sm" aria-pressed={headEnd === h.id} aria-label={`End: ${h.label}`} title={`End: ${h.label}`} onClick={() => editor.setStyle("arrowheadEnd", h.id)}>
                <HeadIcon head={h.id} atStart={false} />
              </button>
            ))}
          </div>
          {sel && (
            <div className="ob-group" role="group" aria-label="Direction">
              <button className="ob-btn ob-btn-sm" aria-label="Reverse direction" title="Reverse direction" onClick={() => editor.reverseArrows()}>
                <Icon name="reverse" size={18} />
              </button>
            </div>
          )}
        </>
      )}
      {has("geo") && (
        <div className="ob-group" role="group" aria-label="Fill">
          {FILLS.map((f) => (
            <button key={f.id} className="ob-btn ob-btn-sm ob-text-btn" aria-pressed={fill === f.id} onClick={() => editor.setStyle("fill", f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      )}
      {has("geo", "arrow") && (
        <div className="ob-group" role="group" aria-label="Stroke">
          {DASHES.map((d) => (
            <button key={d.id} className="ob-btn ob-btn-sm" aria-pressed={dash === d.id} aria-label={d.label} title={d.label} onClick={() => editor.setStyle("dash", d.id)}>
              <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                <line x1="3" y1="11" x2="19" y2="11" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                  strokeDasharray={d.id === "dashed" ? "5 4" : d.id === "dotted" ? "0.1 4" : d.id === "dashdot" ? "5 3 0.1 3" : undefined} />
              </svg>
            </button>
          ))}
        </div>
      )}
      {has("geo", "arrow", "draw", "text", "sticky") && (
        <div className="ob-group" role="group" aria-label={arrowsOnly ? "Thickness" : "Size"}>
          {SIZES.map((s, i) =>
            arrowsOnly ? (
              <button key={s} className="ob-btn ob-btn-sm" aria-pressed={size === s} aria-label={SIZE_LABEL[s]} title={SIZE_LABEL[s]} onClick={() => editor.setStyle("size", s)}>
                <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                  <line x1="4" y1="11" x2="18" y2="11" stroke="currentColor" strokeWidth={1.5 + i * 1.5} strokeLinecap="round" />
                </svg>
              </button>
            ) : (
              <button key={s} className="ob-btn ob-btn-sm ob-text-btn" aria-pressed={size === s} onClick={() => editor.setStyle("size", s)}>
                {s.toUpperCase()}
              </button>
            ),
          )}
        </div>
      )}
      {!sel && ui.stylesChanged && (
        <div className="ob-group" role="group" aria-label="Default style">
          <button className="ob-btn ob-btn-sm ob-text-btn" title="Back to your default style" onClick={() => editor.resetStyles(editor.toolStyleType())}>
            Reset
          </button>
        </div>
      )}
      {sel && (
        <div className="ob-group" role="group" aria-label="Arrange">
          <button className="ob-btn ob-btn-sm" title="Bring to front · ]" aria-label="Bring to front" onClick={() => editor.bringToFront()}>
            <Icon name="front" size={18} />
          </button>
          <button className="ob-btn ob-btn-sm" title="Send to back · [" aria-label="Send to back" onClick={() => editor.sendToBack()}>
            <Icon name="back" size={18} />
          </button>
          <button className="ob-btn ob-btn-sm" title="Duplicate · Ctrl+D" aria-label="Duplicate" onClick={() => editor.duplicate()}>
            <Icon name="duplicate" size={18} />
          </button>
          <button className="ob-btn ob-btn-sm" title="Delete · Del" aria-label="Delete" onClick={() => editor.deleteSelection()}>
            <Icon name="trash" size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

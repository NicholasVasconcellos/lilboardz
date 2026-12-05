import { keepCanvasFocus } from "./Toolbar";
import type { DashKind, Editor, FillKind, GeoKind } from "../engine/editor";
import { COLOR_ORDER, PALETTE, type ColorName, type SizeName } from "../engine/theme";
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
];
const SIZES: SizeName[] = ["s", "m", "l", "xl"];
const GEOS: GeoKind[] = ["rectangle", "rounded", "ellipse", "triangle", "diamond"];

const COLOR_LABEL: Record<ColorName, string> = {
  yellow: "Yellow", orange: "Orange", red: "Red", pink: "Pink", violet: "Violet", blue: "Blue",
  "light-blue": "Light blue", green: "Green", "light-green": "Light green", grey: "Grey", black: "Black", white: "White",
};

const TOOL_TYPE: Record<string, string> = { sticky: "sticky", text: "text", geo: "geo", arrow: "arrow", draw: "draw" };

export function StyleBar({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  const sel = ui.selectionStyle;
  const types = sel ? sel.types : TOOL_TYPE[ui.tool] ? [TOOL_TYPE[ui.tool]!] : [];
  if (!types.length) return null;
  const onlyFrames = types.every((t) => t === "frame");
  const has = (...t: string[]) => types.some((x) => t.includes(x));
  const stickyOnly = types.every((t) => t === "sticky");
  const color = sel ? sel.color : stickyOnly ? ui.styles.stickyColor : ui.styles.color;
  const fill = sel ? sel.fill : ui.styles.fill;
  const dash = sel ? sel.dash : ui.styles.dash;
  const size = sel ? sel.size : ui.styles.size;
  const geo = sel ? sel.geo : ui.styles.geo;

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
              style={{ background: stickyOnly ? PALETTE[c].note : PALETTE[c].solid }}
              onClick={() => editor.setStyle("color", c)}
            />
          ))}
        </div>
      )}
      {has("geo") && sel && (
        <div className="ob-group" role="group" aria-label="Shape">
          {GEOS.map((g) => (
            <button key={g} className="ob-btn ob-btn-sm" aria-pressed={geo === g} aria-label={g} title={g} onClick={() => editor.setStyle("geo", g)}>
              <Icon name={g} size={18} />
            </button>
          ))}
        </div>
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
                  strokeDasharray={d.id === "dashed" ? "5 4" : d.id === "dotted" ? "0.1 4" : undefined} />
              </svg>
            </button>
          ))}
        </div>
      )}
      {has("geo", "arrow", "draw", "text", "sticky") && (
        <div className="ob-group" role="group" aria-label="Size">
          {SIZES.map((s) => (
            <button key={s} className="ob-btn ob-btn-sm ob-text-btn" aria-pressed={size === s} onClick={() => editor.setStyle("size", s)}>
              {s.toUpperCase()}
            </button>
          ))}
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

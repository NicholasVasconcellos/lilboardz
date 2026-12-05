import type { Editor, GeoKind, ToolId } from "../engine/editor";
import { Icon } from "./icons";
import { useUi } from "./useEditor";

const TOOLS: Array<{ id: ToolId; icon: string; label: string; key: string }> = [
  { id: "select", icon: "select", label: "Select", key: "V" },
  { id: "hand", icon: "hand", label: "Hand", key: "H" },
  { id: "sticky", icon: "sticky", label: "Sticky note", key: "N" },
  { id: "text", icon: "text", label: "Text", key: "T" },
  { id: "geo", icon: "rectangle", label: "Shape", key: "R" },
  { id: "arrow", icon: "arrow", label: "Connector", key: "A" },
  { id: "draw", icon: "draw", label: "Pen", key: "P" },
  { id: "eraser", icon: "eraser", label: "Eraser", key: "E" },
  { id: "frame", icon: "frame", label: "Frame", key: "F" },
];

const GEOS: Array<{ id: GeoKind; label: string; key?: string }> = [
  { id: "rectangle", label: "Rectangle", key: "R" },
  { id: "rounded", label: "Rounded rectangle" },
  { id: "ellipse", label: "Ellipse", key: "O" },
  { id: "triangle", label: "Triangle" },
  { id: "diamond", label: "Diamond", key: "D" },
];

/** Stop mouse clicks on chrome buttons from taking focus away from the board. */
export function keepCanvasFocus(e: { preventDefault(): void; target: EventTarget }) {
  const el = e.target as HTMLElement;
  if (el.closest?.("input, textarea, select")) return;
  e.preventDefault();
}

export function Toolbar({ editor, shapesOpen, onShapes }: { editor: Editor; shapesOpen?: boolean; onShapes?: () => void }) {
  const ui = useUi(editor);
  return (
    // Mouse clicks don't move focus off the canvas, so single-key shortcuts
    // keep working; keyboard users still tab into the buttons.
    <div className="ob-toolbar-wrap" onMouseDown={keepCanvasFocus}>
      {ui.tool === "geo" && (
        <div className="ob-island ob-subbar" role="toolbar" aria-label="Shapes">
          {GEOS.map((g) => (
            <button
              key={g.id}
              className="ob-btn"
              aria-pressed={ui.styles.geo === g.id}
              title={g.key ? `${g.label} · ${g.key}` : g.label}
              aria-label={g.label}
              onClick={() => editor.setTool("geo", g.id)}
            >
              <Icon name={g.id} />
            </button>
          ))}
        </div>
      )}
      <div className="ob-island ob-toolbar" role="toolbar" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className="ob-btn"
            aria-pressed={ui.tool === t.id}
            title={`${t.label} · ${t.key}`}
            aria-label={t.label}
            onClick={() => editor.setTool(t.id, t.id === "geo" ? ui.styles.geo : undefined)}
          >
            <Icon name={t.id === "geo" ? ui.styles.geo : t.icon} />
          </button>
        ))}
        {onShapes && (
          <>
            <span className="ob-sep" aria-hidden="true" />
            <button className="ob-btn" aria-pressed={!!shapesOpen} title="Shapes and icons · S" aria-label="Shapes and icons" onClick={onShapes}>
              <Icon name="shapes" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

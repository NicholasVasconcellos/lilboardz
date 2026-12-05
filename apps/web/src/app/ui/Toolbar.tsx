import { RecordingBar } from "./collab/RecordingBar";
import type { ScreenRecorder } from "./collab/recorder";
import { useEffect, useRef, useState } from "react";
import type { Editor, GeoKind, ToolId } from "../engine/editor";
import { EmojiPicker } from "./EmojiPicker";
import { Icon } from "./icons";
import { ShapeIcon } from "./ShapeIcon";
import { MoreShapesButton, toggleShapesPanel, useShapesPanelOpen } from "./ShapesPanel";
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
  { id: "comment", icon: "comment", label: "Comment", key: "C" },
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

export function Toolbar({ editor, recorder }: { editor: Editor; recorder?: ScreenRecorder }) {
  const shapesOpen = useShapesPanelOpen();
  const ui = useUi(editor);
  const [picker, setPicker] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pickerBtn = useRef<HTMLButtonElement>(null);
  const closePicker = (refocus = true) => {
    setPicker(false);
    if (refocus) pickerBtn.current?.focus();
  };
  // Click anywhere outside closes the picker.
  useEffect(() => {
    if (!picker) return;
    const on = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setPicker(false);
    };
    document.addEventListener("pointerdown", on, true);
    return () => document.removeEventListener("pointerdown", on, true);
  }, [picker]);
  return (
    // Mouse clicks don't move focus off the canvas, so single-key shortcuts
    // keep working; keyboard users still tab into the buttons.
    <div className="ob-toolbar-wrap" ref={wrapRef} onMouseDown={keepCanvasFocus}>
      {recorder && <RecordingBar recorder={recorder} />}
      {picker && (
        <EmojiPicker
          onClose={() => closePicker()}
          onPick={(item, { keepOpen }) => {
            editor.insertMedia(item);
            if (!keepOpen) {
              setPicker(false);
              editor.focus();
            }
          }}
        />
      )}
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
              <ShapeIcon geo={g.id} />
            </button>
          ))}
          <MoreShapesButton />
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
            {t.id === "geo" ? <ShapeIcon geo={ui.styles.geo} /> : <Icon name={t.icon} />}
          </button>
        ))}
        <button
          ref={pickerBtn}
          className="ob-btn"
          aria-pressed={picker}
          aria-haspopup="dialog"
          aria-expanded={picker}
          title="Emoji, stickers & GIFs"
          aria-label="Emoji, stickers and GIFs"
          onClick={() => (picker ? closePicker(false) : setPicker(true))}
        >
          <Icon name="cat-people" />
        </button>
        <span className="ob-sep" aria-hidden="true" />
        <button className="ob-btn" aria-pressed={shapesOpen} title="Shapes and icons · S" aria-label="Shapes and icons" onClick={toggleShapesPanel}>
          <Icon name="shapes" />
        </button>
      </div>
    </div>
  );
}

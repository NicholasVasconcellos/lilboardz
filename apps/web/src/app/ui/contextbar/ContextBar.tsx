/**
 * Floating context toolbar: sits above the selection and shows the controls
 * that fit what's selected. Sections live in ./sections and are built from
 * ./parts. Position updates per frame by writing styles directly (no React
 * re-render per frame).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Editor, SelectionStyle } from "../../engine/editor";
import { useUi } from "../useEditor";
import { keepCanvasFocus } from "../Toolbar";
import { PopoverContext } from "./parts";
import { IconSection } from "./sections/IconSection";
import { ArrowSection } from "./sections/ArrowSection";
import { CommonSection } from "./sections/CommonSection";
import { ShapeSection } from "./sections/ShapeSection";
import { TextSection } from "./sections/TextSection";

export interface SectionProps {
  editor: Editor;
  sel: SelectionStyle;
}

/** Gap between the selection and the bar, in screen px. */
const GAP = 40; // room for link/comment badges above the shape
/** Keep clear of the top bar. */
const TOP_SAFE = 64;

export function ContextBar({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  const sel = ui.selectionStyle;
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);

  // Close popovers when the selection changes kind.
  const selKey = sel ? `${ui.selectionCount}|${sel.types.join(",")}` : "";
  useEffect(() => setOpen(null), [selKey]);

  // Badge clicks on the canvas ask for a panel.
  const req = ui.panelRequest;
  useEffect(() => {
    if (req) setOpen(req.name);
  }, [req?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = () => {
    const el = ref.current;
    if (!el) return;
    const b = editor.selectionScreenBounds();
    if (!b || editor.isInteracting) {
      el.style.visibility = "hidden";
      return;
    }
    const stage = el.offsetParent as HTMLElement | null;
    const vw = stage?.clientWidth ?? window.innerWidth;
    const vh = stage?.clientHeight ?? window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = b.x + b.w / 2 - w / 2;
    x = Math.max(8, Math.min(vw - w - 8, x));
    let y = b.y - h - GAP;
    if (y < TOP_SAFE) {
      // No room above: go under the selection, or pin to the top if it fills the view.
      const below = b.y + b.h + GAP;
      y = below + h < vh - 80 ? below : TOP_SAFE;
    }
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.style.visibility = "visible";
  };

  // Click elsewhere closes the open popover.
  useEffect(() => {
    if (!open) return;
    const on = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener("pointerdown", on, true);
    return () => window.removeEventListener("pointerdown", on, true);
  }, [open]);

  useLayoutEffect(place);
  useTextShortcuts(editor);
  useEffect(() => editor.subscribeFrame(place), [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sel || ui.tool !== "select") return null;
  const has = (...t: string[]) => !sel.locked && sel.types.some((x) => t.includes(x));
  const sections: ReactNode[] = [];
  if (has("geo", "sticky", "text")) sections.push(<ShapeSection key="shape" editor={editor} sel={sel} />);
  if (has("geo", "sticky", "text")) sections.push(<TextSection key="text" editor={editor} sel={sel} />);
  if (has("icon") && sel.types.every((t) => t === "icon")) {
    const tintable = editor.selectedShapes().some((s) => s.type === "icon" && /currentColor/i.test(s.props.svg));
    sections.push(<IconSection key="icon" editor={editor} sel={sel} tintable={tintable} />);
  }
  if (has("arrow") && sel.types.every((t) => t === "arrow")) sections.push(<ArrowSection key="arrow" editor={editor} sel={sel} />);
  sections.push(<CommonSection key="common" editor={editor} sel={sel} />);

  return (
    <PopoverContext.Provider value={{ open, setOpen }}>
      <div
        ref={ref}
        className="ob-island ob-contextbar"
        role="toolbar"
        aria-label="Selection"
        style={{ visibility: "hidden" }}
        onMouseDown={keepCanvasFocus}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {sections}
      </div>
    </PopoverContext.Provider>
  );
}

/** Ctrl/Cmd+B, I, U toggle bold, italic, underline on selected text shapes (also while typing). */
function useTextShortcuts(editor: Editor) {
  useEffect(() => {
    const keys: Record<string, string> = { b: "bold", i: "italic", u: "underline" };
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const prop = keys[e.key.toLowerCase()];
      if (!prop) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== editor.textEditor.el && t.closest?.("input, textarea, [contenteditable]")) return;
      const sel = editor.getUi().selectionStyle;
      if (!sel || sel.locked || !sel.types.some((x) => x === "sticky" || x === "text" || x === "geo")) return;
      e.preventDefault();
      editor.setProps({ [prop]: sel.props[prop] === true ? undefined : true }, ["sticky", "text", "geo"]);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [editor]);
}

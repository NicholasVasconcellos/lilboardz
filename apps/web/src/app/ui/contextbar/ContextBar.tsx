/**
 * Floating context toolbar: sits above the selection and shows the controls
 * that fit what's selected. Sections live in ./sections and are built from
 * ./parts. Position updates per frame by writing styles directly (no React
 * re-render per frame).
 *
 * The move handle at the start of the bar drags it anywhere on screen. A
 * dragged bar stays put while anything is selected and goes back to
 * following the selection once the selection is cleared (or on double-click
 * of the handle).
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Editor, SelectionStyle } from "../../engine/editor";
import { useAction, useUi } from "../useEditor";
import { keepCanvasFocus } from "../canvasFocus";
import { PopoverContext } from "./parts";
import { LiveEditContext } from "./ColorPicker";
import { CbIcon } from "./icons";
import { IconSection } from "./sections/IconSection";
import { ArrowSection } from "./sections/ArrowSection";
import { ArrangeSection } from "./sections/ArrangeSection";
import { CommonSection } from "./sections/CommonSection";
import { EmbedSection } from "./sections/EmbedSection";
import { ConnectSection } from "./sections/ConnectSection";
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
/** Keyboard nudge for the move handle, in screen px (Shift: x4). */
const NUDGE = 16;

/** Keep a bar of size w x h fully inside a vw x vh view (8px margin). */
export function clampToView(x: number, y: number, w: number, h: number, vw: number, vh: number) {
  return {
    x: Math.max(8, Math.min(vw - w - 8, x)),
    y: Math.max(8, Math.min(vh - h - 8, y)),
  };
}

export function ContextBar({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  const sel = ui.selectionStyle;
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** Where the user dropped the bar (screen px), or null to follow the selection. */
  const pinned = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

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
    if (!b) pinned.current = null; // selection cleared: follow the next one
    if (!b || editor.isInteracting) {
      el.style.visibility = "hidden";
      return;
    }
    const stage = el.offsetParent as HTMLElement | null;
    const vw = stage?.clientWidth ?? window.innerWidth;
    const vh = stage?.clientHeight ?? window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (pinned.current) {
      const p = clampToView(pinned.current.x, pinned.current.y, w, h, vw, vh);
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      el.style.visibility = "visible";
      return;
    }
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

  /** Current top-left of the bar in stage px. */
  const current = () => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const s = (el.offsetParent as HTMLElement | null)?.getBoundingClientRect();
    return { x: r.left - (s?.left ?? 0), y: r.top - (s?.top ?? 0) };
  };
  const onGripDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const c = current();
    const s = (ref.current!.offsetParent as HTMLElement | null)?.getBoundingClientRect();
    drag.current = { id: e.pointerId, dx: e.clientX - (s?.left ?? 0) - c.x, dy: e.clientY - (s?.top ?? 0) - c.y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setOpen(null);
  };
  const onGripMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const s = (ref.current!.offsetParent as HTMLElement | null)?.getBoundingClientRect();
    pinned.current = { x: e.clientX - (s?.left ?? 0) - d.dx, y: e.clientY - (s?.top ?? 0) - d.dy };
    place();
  };
  const onGripUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onGripKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step = e.shiftKey ? NUDGE * 4 : NUDGE;
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === "Home") {
      pinned.current = null;
    } else if (delta[e.key]) {
      const [dx, dy] = delta[e.key]!;
      const p = pinned.current ?? current();
      pinned.current = { x: p.x + dx, y: p.y + dy };
    } else return;
    e.preventDefault();
    e.stopPropagation();
    place();
  };
  const resetPin = () => {
    pinned.current = null;
    place();
  };

  useLayoutEffect(place);
  useTextShortcuts(editor);
  useEffect(() => editor.subscribeFrame(place), [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sel || ui.tool !== "select") return null;
  const has = (...t: string[]) => !sel.locked && sel.types.some((x) => t.includes(x));
  const sections: ReactNode[] = [];
  // Engage cards (activity, join card) get only the common section (lock, order, delete).
  const engageOnly = sel.types.every((t) => t === "activity" || t === "joincard");
  if (engageOnly) sections.push(<CommonSection key="common" editor={editor} sel={sel} />);
  else {
    if (has("geo", "sticky", "text")) sections.push(<ShapeSection key="shape" editor={editor} sel={sel} />);
    if (has("geo", "sticky", "text")) sections.push(<TextSection key="text" editor={editor} sel={sel} />);
    if (has("icon") && sel.types.every((t) => t === "icon")) {
      const tintable = editor.selectedShapes().some((s) => s.type === "icon" && /currentColor/i.test(s.props.svg));
      sections.push(<IconSection key="icon" editor={editor} sel={sel} tintable={tintable} />);
    }
    if (has("arrow") && sel.types.every((t) => t === "arrow")) sections.push(<ArrowSection key="arrow" editor={editor} sel={sel} />);
    // Not has(): Open must show for locked embeds too.
    if (sel.types.length === 1 && sel.types[0] === "embed" && editor.selectedShapes().length === 1) sections.push(<EmbedSection key="embed" editor={editor} sel={sel} openId={ui.embedOpenId} />);
    // Not gated by has(): connecting and grouping are allowed on locked shapes.
    if (editor.selection.size >= 2) sections.push(<ConnectSection key="connect" editor={editor} sel={sel} />);
    if (!sel.locked && ui.selectionCount >= 2) sections.push(<ArrangeSection key="arrange" editor={editor} sel={sel} />);
    sections.push(<CommonSection key="common" editor={editor} sel={sel} />);
  }

  return (
    <PopoverContext.Provider value={{ open, setOpen }}>
     <LiveEditContext.Provider value={{ begin: () => editor.beginLiveEdit(), end: () => editor.endLiveEdit() }}>
      <div
        ref={ref}
        className="ob-island ob-contextbar"
        data-tour="contextbar"
        role="toolbar"
        aria-label="Selection"
        style={{ visibility: "hidden" }}
        onMouseDown={keepCanvasFocus}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="ob-cb-grip"
          aria-label="Move toolbar"
          title="Drag to move · double-click to snap back"
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
          onPointerCancel={onGripUp}
          onDoubleClick={resetPin}
          onKeyDown={onGripKey}
        >
          <CbIcon name="move" size={16} />
        </button>
        {sections}
      </div>
     </LiveEditContext.Provider>
    </PopoverContext.Provider>
  );
}

/** Ctrl/Cmd+B, I, U toggle bold, italic, underline on selected text shapes (also while typing). */
function useTextShortcuts(editor: Editor) {
  const toggle = (prop: "bold" | "italic" | "underline") => () => {
    const sel = editor.getUi().selectionStyle;
    if (!sel || sel.locked || !sel.types.some((x) => x === "sticky" || x === "text" || x === "geo")) return false;
    editor.setProps({ [prop]: sel.props[prop] === true ? undefined : true }, ["sticky", "text", "geo"]);
  };
  useAction(editor, "text.bold", toggle("bold"));
  useAction(editor, "text.italic", toggle("italic"));
  useAction(editor, "text.underline", toggle("underline"));
}

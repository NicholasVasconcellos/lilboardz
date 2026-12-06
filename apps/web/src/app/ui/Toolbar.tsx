import { RecordingBar } from "./collab/RecordingBar";
import { FlowPlayerBar } from "./FlowPlayerBar";
import { keepCanvasFocus } from "./canvasFocus";
import type { ScreenRecorder } from "./collab/recorder";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import type { Editor, GeoKind, ToolId } from "../engine/editor";
import {
  DEFAULT_LAYOUT, LOCKED, hiddenItems, hideItem, isDefault, moveItem, setToolbarEditing, showItem, toolbarLayout,
  useToolbarEditing, useToolbarLayout, visibleItems, type ToolbarItemId, type ToolbarLayout,
} from "../prefs/toolbarLayout";
import { EmojiPicker } from "./EmojiPicker";
import { Icon } from "./icons";
import { MenuList, useDismiss } from "./MenuList";
import { clampCenter, edgeScroll, flip, slideFor, targetIndex } from "./toolbarDrag";
import { ShapeIcon } from "./ShapeIcon";
import { MoreShapesButton, toggleShapesPanel, useShapesPanelOpen } from "./ShapesPanel";
import { useUi, useKeymapVersion } from "./useEditor";
import type { ActionId } from "@open-board/schema/keymap";
import { ariaKbd, kbd, withKey } from "../engine/keymap";

const TOOLS: Array<{ id: ToolId; icon: string; label: string; action: ActionId }> = [
  { id: "select", icon: "select", label: "Select", action: "tool.select" },
  { id: "hand", icon: "hand", label: "Hand", action: "tool.hand" },
  { id: "sticky", icon: "sticky", label: "Sticky note", action: "tool.sticky" },
  { id: "text", icon: "text", label: "Text", action: "tool.text" },
  { id: "geo", icon: "rectangle", label: "Shape", action: "tool.rectangle" },
  { id: "arrow", icon: "arrow", label: "Connector", action: "tool.arrow" },
  { id: "draw", icon: "draw", label: "Pen", action: "tool.pen" },
  { id: "eraser", icon: "eraser", label: "Eraser", action: "tool.eraser" },
  { id: "frame", icon: "frame", label: "Frame", action: "tool.frame" },
  { id: "comment", icon: "comment", label: "Comment", action: "tool.comment" },
];

const GEOS: Array<{ id: GeoKind; label: string; action?: ActionId }> = [
  { id: "rectangle", label: "Rectangle", action: "tool.rectangle" },
  { id: "rounded", label: "Rounded rectangle" },
  { id: "ellipse", label: "Ellipse", action: "tool.ellipse" },
  { id: "triangle", label: "Triangle" },
  { id: "diamond", label: "Diamond", action: "tool.diamond" },
];

const LABELS: Record<ToolbarItemId, string> = {
  ...(Object.fromEntries(TOOLS.map((t) => [t.id, t.label])) as Record<ToolId, string>),
  emoji: "Emoji, stickers & GIFs",
  shapes: "Shapes and icons",
} as Record<ToolbarItemId, string>;
const TOOL_BY_ID = new Map(TOOLS.map((t) => [t.id as string, t]));
const isTool = (id: ToolbarItemId): id is ToolbarItemId & ToolId => TOOL_BY_ID.has(id);

interface Drag {
  id: ToolbarItemId;
  source: "bar" | "tray";
  el: HTMLElement;
  pointerId: number;
  pointerType: string;
  x0: number;
  y0: number;
  started: boolean;
  /** Bar items at rest, in order (the dragged one included when it comes from the bar). */
  items: HTMLElement[];
  /** Separator and Customize button after the items: they slide with the end of the bar. */
  tail: HTMLElement[];
  /** Copy of a bar item drawn over the wrap while the bar scrolls (a scrolling bar clips a lifted item). */
  ghost: HTMLElement | null;
  /** Bar scroll at drag start; auto-scroll shifts the items by the difference. */
  scroll0: number;
  from: number | null;
  to: number | null;
  mids: number[];
  w: number;
  rect: DOMRect;
  barTop: number;
  raf: number;
  x: number;
  y: number;
  /** Removes the window listeners. */
  detach: () => void;
}

/** Width of the item menu (.ob-tb-menu-anchor > .ob-menu in app.css). */
const MENU_W = 220;
/** The bar is narrower than its items and scrolls sideways. */
const scrolls = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1;

/** Vertical follow: damped near the bar (floaty, stays on the bar), 1:1 once clearly lifted. */
const liftY = (dy: number) => (Math.abs(dy) < 30 ? dy * 0.4 : Math.sign(dy) * (12 + Math.abs(dy) - 30));

/**
 * `layoutOverride` replaces the saved layout (tutorial sandbox); `customizable={false}`
 * turns off the item menu and Customize mode, so the saved layout is never read for edits or written.
 */
export function Toolbar({ editor, recorder, layoutOverride, customizable = true }: {
  editor: Editor; recorder?: ScreenRecorder; layoutOverride?: ToolbarLayout; customizable?: boolean;
}) {
  useKeymapVersion(); // labels follow custom shortcuts
  const shapesOpen = useShapesPanelOpen();
  const ui = useUi(editor);
  const stored = useToolbarLayout();
  const layout = layoutOverride ?? stored;
  const globalEditing = useToolbarEditing();
  const editing = customizable && globalEditing;
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState<{ id: ToolbarItemId; x: number } | null>(null);
  const [said, say] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pickerBtn = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const justDragged = useRef(false);
  const visible = visibleItems(layout);
  const hidden = hiddenItems(layout);
  const closePicker = (refocus = true) => {
    setPicker(false);
    if (refocus) pickerBtn.current?.focus();
  };
  const closeMenu = useCallback(() => setMenu(null), []);
  useDismiss(!!menu, menuRef, closeMenu);
  // Click anywhere outside closes the picker.
  useEffect(() => {
    if (!picker) return;
    const on = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setPicker(false);
    };
    document.addEventListener("pointerdown", on, true);
    return () => document.removeEventListener("pointerdown", on, true);
  }, [picker]);
  // Edit mode: Escape or a click outside the toolbar ends it.
  useEffect(() => {
    if (!editing) return;
    setPicker(false);
    setMenu(null);
    const down = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setToolbarEditing(false);
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // An open dialog or menu keeps its own Escape.
      const t = e.target as Element | null;
      if (t?.closest?.("[role=dialog], [role=menu]")) return;
      // Captured first and stopped here, so the board doesn't also deselect or switch tools.
      e.preventDefault();
      e.stopPropagation();
      // First Escape drops a drag in progress; the next one leaves edit mode.
      if (drag.current?.started) abortDrag();
      else setToolbarEditing(false);
    };
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      // Leaving edit mode (or unmounting) mid-drag: drop the drag, nothing is committed.
      abortDrag();
    };
  }, [editing]);
  useEffect(() => () => setToolbarEditing(false), []);

  /** Cancel a drag without changing the layout: listeners off, items glide back. */
  const abortDrag = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach();
    if (d.raf) cancelAnimationFrame(d.raf);
    if (!d.started) return;
    if (d.el.hasPointerCapture?.(d.pointerId)) d.el.releasePointerCapture(d.pointerId);
    unghost(d);
    const root = wrapRef.current;
    if (root) flip(root, () => {}, d.id);
    else for (const el of [d.el, ...d.items, ...d.tail]) {
      el.style.transform = "";
      el.classList.remove("is-dragging", "is-leaving", "is-ghosted");
    }
  };

  /** Drop the ghost, drawing the real item where the ghost was so the FLIP glide starts there. */
  const unghost = (d: Drag) => {
    const g = d.ghost;
    if (!g) return;
    d.ghost = null;
    const a = g.getBoundingClientRect();
    const b = d.el.getBoundingClientRect();
    g.remove();
    d.el.style.transform = `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px)`;
  };

  /** Change the layout with a FLIP glide from where items are drawn now. */
  const commit = (f: (l: ToolbarLayout) => ToolbarLayout, lifted?: string) =>
    flip(wrapRef.current, () => flushSync(() => toolbarLayout.update(f)), lifted);

  const hide = (id: ToolbarItemId) => {
    commit((l) => hideItem(l, id), id);
    say(`${LABELS[id]} hidden`);
  };

  // ---- drag ----
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, id: ToolbarItemId, source: Drag["source"]) => {
    if (!editing || e.button !== 0 || drag.current) return;
    if ((e.target as HTMLElement).closest(".ob-tb-x")) return;
    const el = e.currentTarget;
    // Pointer capture waits until the drag starts, so a plain tap still clicks the button.
    // Window listeners: the pointer may leave the item before the drag starts.
    const move = (ev: PointerEvent) => onPointerMove(ev);
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      detach();
      finish(ev, ev.type === "pointercancel");
    };
    const detach = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    drag.current = {
      id, source, el, pointerId: e.pointerId, pointerType: e.pointerType, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
      started: false, items: [], tail: [], ghost: null, scroll0: 0, from: null, to: null, mids: [], w: 0,
      rect: el.getBoundingClientRect(), barTop: 0, raf: 0, detach,
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const start = (d: Drag) => {
    const bar = barRef.current;
    if (!bar) return;
    const items = [...bar.querySelectorAll<HTMLElement>(":scope > [data-tb-id]")];
    d.items = items;
    d.from = d.source === "bar" ? items.indexOf(d.el) : null;
    d.to = d.from;
    d.rect = d.el.getBoundingClientRect();
    d.mids = items.filter((el) => el !== d.el).map((el) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    d.tail = [...bar.querySelectorAll<HTMLElement>(":scope > [data-tb-flip]")];
    // Others make room for the dragged item: its own width plus the bar's gap.
    d.w = d.rect.width + (parseFloat(getComputedStyle(bar).columnGap) || 0);
    d.barTop = bar.getBoundingClientRect().top;
    d.scroll0 = bar.scrollLeft;
    d.el.setPointerCapture?.(d.pointerId);
    const wrap = wrapRef.current;
    if (d.source === "bar" && wrap && scrolls(bar)) {
      // A scrolling bar clips anything above it, so drag a copy drawn on the wrap instead.
      const g = d.el.cloneNode(true) as HTMLElement;
      g.removeAttribute("data-tb-id");
      g.setAttribute("aria-hidden", "true");
      g.inert = true;
      g.classList.add("ob-tb-ghost", "is-dragging");
      const w = wrap.getBoundingClientRect();
      g.style.left = `${d.rect.left - w.left}px`;
      g.style.top = `${d.rect.top - w.top}px`;
      wrap.appendChild(g);
      d.ghost = g;
      d.el.classList.add("is-ghosted");
    } else d.el.classList.add("is-dragging");
    d.started = true;
  };

  const paint = (d: Drag) => {
    d.raf = 0;
    const dx = d.x - d.x0;
    const dy = d.y - d.y0;
    const moved = d.ghost ?? d.el;
    moved.style.transform = `translate(${dx}px, ${d.source === "bar" ? liftY(dy) : dy}px)`;
    // Over a scrolling bar near its edge: scroll it, and keep going while the pointer rests there.
    const bar = barRef.current;
    if (bar && d.y > d.barTop - 12 && scrolls(bar)) {
      const r = bar.getBoundingClientRect();
      const step = edgeScroll(d.x, r.left, r.right);
      if (step) {
        bar.scrollLeft += step;
        if (drag.current === d && !d.raf) d.raf = requestAnimationFrame(() => paint(d));
      }
    }
    // Slots were measured at the start; scrolling since then moves the items, not the pointer.
    const cx = d.rect.left + d.rect.width / 2 + dx + (bar ? bar.scrollLeft - d.scroll0 : 0);
    let to: number | null;
    if (d.source === "bar") {
      const leaving = d.y < d.barTop - 8 && !LOCKED.has(d.id);
      moved.classList.toggle("is-leaving", leaving);
      to = leaving ? null : targetIndex(cx, d.mids);
    } else {
      to = d.y > d.barTop - 12 ? targetIndex(cx, d.mids) : null;
    }
    if (to === d.to) return;
    d.to = to;
    d.items.forEach((el, k) => {
      if (el === d.el) return;
      const s = slideFor(k, d.from, to);
      el.style.transform = s ? `translateX(${s * d.w}px)` : "";
    });
    const t = slideFor(d.items.length, d.from, to);
    for (const el of d.tail) el.style.transform = t ? `translateX(${t * d.w}px)` : "";
  };

  type PointerLike = Pick<PointerEvent, "pointerId" | "clientX" | "clientY">;
  const onPointerMove = (e: PointerLike) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.started) {
      if (Math.hypot(d.x - d.x0, d.y - d.y0) < 5) return;
      // Touch on a scrolling bar: a sideways swipe scrolls it (pan-x); lift an item up to drag it.
      const bar = barRef.current;
      if (d.pointerType === "touch" && d.source === "bar" && bar && scrolls(bar) && Math.abs(d.x - d.x0) > Math.abs(d.y - d.y0)) {
        drag.current = null;
        d.detach();
        return;
      }
      start(d);
    }
    if (!d.raf) d.raf = requestAnimationFrame(() => paint(d));
  };

  const finish = (e: PointerLike, cancel: boolean) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    drag.current = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    if (!d.started) return;
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 0);
    if (!cancel) paint(d);
    unghost(d);
    const to = cancel ? (d.source === "bar" ? d.from : null) : d.to;
    if (d.source === "bar" && to === null) return hide(d.id);
    if (to === null) return commit((l) => l, d.id); // glide back to the tray / its slot
    commit((l) => moveItem(l, d.id, to), d.id);
    say(`${LABELS[d.id]} ${d.source === "tray" ? "added at" : "moved to"} position ${to + 1}`);
  };

  const dragProps = (id: ToolbarItemId, source: Drag["source"]) =>
    editing
      ? {
          onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onPointerDown(e, id, source),
        }
      : {};

  // ---- keyboard (edit mode) ----
  const focusItem = (id: ToolbarItemId | undefined) =>
    id && requestAnimationFrame(() => wrapRef.current?.querySelector<HTMLElement>(`[data-tb-id="${id}"] > .ob-btn`)?.focus());
  const onItemKey = (e: KeyboardEvent, id: ToolbarItemId) => {
    if (!editing || drag.current) return;
    const i = visible.indexOf(id);
    const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (dir && (e.altKey || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      const to = Math.max(0, Math.min(visible.length - 1, i + dir));
      if (to === i) return;
      commit((l) => moveItem(l, id, to), id);
      focusItem(id);
      say(`${LABELS[id]} moved to position ${to + 1} of ${visible.length}`);
    } else if ((e.key === "Delete" || e.key === "Backspace") && !LOCKED.has(id)) {
      e.preventDefault();
      e.stopPropagation();
      hide(id);
      focusItem(visible[i + 1] ?? visible[i - 1]);
    }
  };

  const icon = (id: ToolbarItemId) =>
    id === "geo" ? <ShapeIcon geo={ui.styles.geo} /> : <Icon name={id === "emoji" ? "cat-people" : id === "shapes" ? "shapes" : TOOL_BY_ID.get(id)!.icon} />;

  const barButton = (id: ToolbarItemId) => {
    const label = LABELS[id];
    if (isTool(id)) {
      const t = TOOL_BY_ID.get(id)!;
      return (
        <button
          className="ob-btn"
          aria-pressed={ui.tool === id}
          title={editing ? label : withKey(label, t.action)}
          aria-label={label}
          aria-keyshortcuts={editing ? undefined : ariaKbd(t.action)}
          onClick={() => !editing && editor.setTool(id, id === "geo" ? ui.styles.geo : undefined)}
        >
          {icon(id)}
        </button>
      );
    }
    if (id === "emoji") {
      return (
        <button
          ref={pickerBtn}
          className="ob-btn"
          aria-pressed={picker}
          aria-haspopup="dialog"
          aria-expanded={picker}
          title={label}
          aria-label="Emoji, stickers and GIFs"
          onClick={() => !editing && (picker ? closePicker(false) : setPicker(true))}
        >
          {icon(id)}
        </button>
      );
    }
    return (
      <button className="ob-btn" aria-pressed={shapesOpen} title={editing ? label : withKey(label, "view.shapesPanel")} aria-label={label} aria-keyshortcuts={editing ? undefined : ariaKbd("view.shapesPanel")} onClick={() => !editing && toggleShapesPanel()}>
        {icon(id)}
      </button>
    );
  };

  return (
    // Mouse clicks don't move focus off the canvas, so single-key shortcuts
    // keep working; keyboard users still tab into the buttons.
    <div className="ob-toolbar-wrap" ref={wrapRef} onMouseDown={keepCanvasFocus}>
      <FlowPlayerBar editor={editor} stacked />
      {recorder && <RecordingBar recorder={recorder} />}
      {picker && !editing && (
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
      {menu && (
        <div className="ob-tb-menu-anchor" ref={menuRef} style={{ left: menu.x }}>
          <MenuList
            label="Toolbar item"
            className="ob-tb-menu"
            autoFocus
            onClose={closeMenu}
            items={[
              {
                kind: "action", label: "Hide from toolbar", icon: "eyeoff", disabled: LOCKED.has(menu.id),
                onSelect: () => {
                  const i = visible.indexOf(menu.id);
                  hide(menu.id);
                  focusItem(visible[i + 1] ?? visible[i - 1]);
                },
              },
              { kind: "action", label: "Customize toolbar…", icon: "dots", onSelect: () => setToolbarEditing(true) },
            ]}
          />
        </div>
      )}
      {editing && (
        <div className="ob-island ob-tb-tray" role="toolbar" aria-label="Hidden tools">
          {hidden.length ? (
            hidden.map((id) => (
              <div key={id} className="ob-tb-item" data-tb-id={id} {...dragProps(id, "tray")}>
                <button
                  className="ob-btn"
                  title={`Add ${LABELS[id]}`}
                  aria-label={`Add ${LABELS[id]} to toolbar`}
                  onClick={() => {
                    if (justDragged.current) return;
                    commit((l) => showItem(l, id), id);
                    say(`${LABELS[id]} added`);
                  }}
                >
                  {icon(id)}
                </button>
              </div>
            ))
          ) : (
            <span className="ob-tb-hint">Drag tools up here to hide them</span>
          )}
          <span className="ob-sep" aria-hidden="true" />
          <button className="ob-btn ob-text-btn" disabled={isDefault(layout)} onClick={() => commit(() => ({ ...DEFAULT_LAYOUT, order: [...DEFAULT_LAYOUT.order] }))}>
            Reset
          </button>
          <button className="ob-btn ob-text-btn ob-tb-done" onClick={() => setToolbarEditing(false)}>
            Done
          </button>
        </div>
      )}
      {ui.tool === "geo" && !editing && (
        <div className="ob-island ob-subbar" data-tour="geo-subbar" role="toolbar" aria-label="Shapes">
          {GEOS.map((g) => (
            <button
              key={g.id}
              className="ob-btn"
              aria-pressed={ui.styles.geo === g.id}
              title={g.action ? withKey(g.label, g.action) : g.label}
              aria-label={g.label}
              aria-keyshortcuts={g.action ? ariaKbd(g.action) : undefined}
              onClick={() => editor.setTool("geo", g.id)}
            >
              <ShapeIcon geo={g.id} />
            </button>
          ))}
          <MoreShapesButton />
        </div>
      )}
      <div className={`ob-island ob-toolbar${editing ? " is-editing" : ""}`} ref={barRef} role="toolbar" aria-label="Tools" aria-describedby={editing ? "ob-tb-help" : undefined}>
        {visible.map((id) => (
          <div
            key={id}
            className="ob-tb-item"
            data-tb-id={id}
            {...dragProps(id, "bar")}
            onKeyDown={(e) => onItemKey(e, id)}
            onContextMenu={(e) => {
              if (editing || !customizable) return e.preventDefault();
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              const w = wrapRef.current!.getBoundingClientRect();
              // Centred on the item, but kept on screen for items near the edges.
              setMenu({ id, x: clampCenter(r.left + r.width / 2, MENU_W, window.innerWidth) - w.left });
            }}
          >
            {barButton(id)}
            {editing && !LOCKED.has(id) && (
              <button className="ob-tb-x" tabIndex={-1} aria-label={`Hide ${LABELS[id]}`} title="Hide" onClick={() => hide(id)}>
                <Icon name="close" size={10} />
              </button>
            )}
          </div>
        ))}
        {customizable && (
          <>
            <span className="ob-sep" aria-hidden="true" data-tb-flip="sep" />
            <button
              className="ob-btn"
              data-tb-flip="customize"
              aria-pressed={editing}
              title={editing ? "Done customizing" : "Customize toolbar"}
              aria-label="Customize toolbar"
              onClick={() => setToolbarEditing(!editing)}
            >
              <Icon name="dots" />
            </button>
          </>
        )}
      </div>
      {editing && (
        <span id="ob-tb-help" className="ob-sr-only">
          Customizing. Alt plus Left or Right arrow moves a tool, Delete hides it. Escape when done.
        </span>
      )}
      <span className="ob-sr-only" aria-live="polite">
        {said}
      </span>
    </div>
  );
}

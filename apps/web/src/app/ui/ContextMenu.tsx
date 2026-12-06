import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ArrowKind } from "@open-board/schema";
import type { ActionId } from "@open-board/schema/keymap";
import type { ContextMenuRequest, Editor } from "../engine/editor";
import { ariaKbd, kbd } from "../engine/keymap";
import { isMac } from "../engine/platform";
import * as cmd from "../engine/commands";
import { isMacSecondaryClick } from "../engine/modifiers";
import { Icon } from "./icons";
import { useAction, useUi, useKeymapVersion } from "./useEditor";

export interface ContextActions {
  exportCsv(): void;
  /** Show "Save as template" / "Insert template" (device templates). Default true; off on the practice board. */
  templates?: boolean;
}

interface Item {
  label: string;
  action?: ActionId;
  disabled?: boolean;
  run?: () => void;
  submenu?: Entry[];
  /** Extra button at the end of the row (e.g. remove a template). */
  aside?: { label: string; icon: string; run: () => void };
}
type Entry = Item | "sep";

const LINES: Array<{ id: ArrowKind; label: string }> = [
  { id: "straight", label: "Straight" },
  { id: "elbow", label: "Elbow" },
  { id: "curved", label: "Curved" },
];

function selectionEntries(editor: Editor, actions: ContextActions): Entry[] {
  const shapes = editor.selectedShapes();
  const n = shapes.length;
  const locked = cmd.allLocked(editor);
  const arrows = shapes.filter((s) => s.type === "arrow" && !s.isLocked);
  const info = cmd.arrangeInfo(editor);
  const entries: Entry[] = [
    { label: "Copy", action: "edit.copy", run: () => cmd.copySelection(editor) },
    { label: "Copy link", action: "edit.copyLink", run: () => void cmd.copyLink(editor) },
    { label: "Copy as image (PNG)", action: "edit.copyImage", run: () => void cmd.copyAsImage(editor) },
    { label: "Duplicate", action: "edit.duplicate", disabled: locked, run: () => editor.duplicate() },
    { label: "Delete", action: "edit.delete", disabled: locked, run: () => editor.deleteSelection() },
    "sep",
    { label: "Copy style", action: "edit.copyStyle", run: () => cmd.copyStyle(editor) },
    { label: "Paste style", action: "edit.pasteStyle", disabled: !cmd.hasCopiedStyle(editor) || locked, run: () => cmd.pasteStyle(editor) },
    { label: "Clear content", action: "edit.clearText", disabled: !cmd.hasText(editor), run: () => cmd.clearContent(editor) },
    "sep",
  ];
  if (arrows.length) {
    const kinds = new Set(arrows.map((a) => (a.type === "arrow" ? a.props.kind ?? "straight" : "")));
    entries.push({
      label: "Line type",
      submenu: [
        ...LINES.map((l): Item => ({
          label: `${kinds.size === 1 && kinds.has(l.id) ? "✓ " : ""}${l.label}`,
          run: () => editor.setStyle("kind", l.id),
        })),
        "sep",
        { label: "Reverse direction", run: () => editor.reverseArrows() },
      ],
    });
  }
  // Play flow: shapes (no arrows), one arrow, or one frame.
  const flowSel = shapes.every((s) => s.type !== "arrow") || (n === 1 && shapes[0]?.type === "arrow");
  if (flowSel) entries.push({ label: "Play flow from here", action: "flow.play", disabled: !editor.getUi().canPlayFlow, run: () => void editor.playFlow() });
  entries.push(
    selectMenu(editor),
    {
      label: "Arrange",
      submenu: [
        { label: "Bring to front", action: "arrange.front", run: () => editor.bringToFront() },
        { label: "Bring forward", action: "arrange.forward", run: () => cmd.shiftZ(editor, 1) },
        { label: "Send backward", action: "arrange.backward", run: () => cmd.shiftZ(editor, -1) },
        { label: "Send to back", action: "arrange.back", run: () => editor.sendToBack() },
        "sep",
        { label: "Align left", action: "arrange.align.left", disabled: info.units < 2, run: () => cmd.align(editor, "left") },
        { label: "Align center", action: "arrange.align.center", disabled: info.units < 2, run: () => cmd.align(editor, "center") },
        { label: "Align right", action: "arrange.align.right", disabled: info.units < 2, run: () => cmd.align(editor, "right") },
        { label: "Align top", action: "arrange.align.top", disabled: info.units < 2, run: () => cmd.align(editor, "top") },
        { label: "Align middle", action: "arrange.align.middle", disabled: info.units < 2, run: () => cmd.align(editor, "middle") },
        { label: "Align bottom", action: "arrange.align.bottom", disabled: info.units < 2, run: () => cmd.align(editor, "bottom") },
        "sep",
        { label: "Distribute horizontally", action: "arrange.distribute.h", disabled: info.units < 3, run: () => cmd.distribute(editor, "x") },
        { label: "Distribute vertically", action: "arrange.distribute.v", disabled: info.units < 3, run: () => cmd.distribute(editor, "y") },
        "sep",
        { label: "Tidy up", action: "arrange.tidy", disabled: info.units < 2, run: () => cmd.tidy(editor) },
        { label: "Auto-layout right", action: "arrange.layout.right", disabled: !info.canLayout, run: () => cmd.autoLayout(editor, "right") },
        { label: "Auto-layout down", action: "arrange.layout.down", disabled: !info.canLayout, run: () => cmd.autoLayout(editor, "down") },
      ],
    },
    rotateMenu(editor),
    { label: "Reset aspect ratio", disabled: !cmd.canResetAspect(editor), run: () => cmd.resetAspect(editor) },
    "sep",
  );
  entries.push({ label: "Connect", action: "arrange.connect", disabled: !cmd.canConnect(editor), run: () => void cmd.connectShapes(editor) });
  if (cmd.isSingleGroup(editor)) entries.push({ label: "Ungroup", action: "arrange.ungroup", run: () => cmd.ungroup(editor) });
  else {
    entries.push({ label: "Group", action: "arrange.group", disabled: n < 2, run: () => cmd.group(editor) });
    if (cmd.hasGroup(editor)) entries.push({ label: "Ungroup", action: "arrange.ungroup", run: () => cmd.ungroup(editor) });
  }
  entries.push(
    { label: locked ? "Unlock" : "Lock", action: "arrange.lock", run: () => cmd.toggleLock(editor) },
    { label: "Create frame", disabled: shapes.every((s) => s.type === "frame"), run: () => cmd.createFrame(editor) },
    "sep",
  );
  if (actions.templates !== false) entries.push({ label: "Save as template", run: () => cmd.saveTemplate(editor) });
  entries.push({ label: "Export to CSV (Excel)", run: actions.exportCsv });
  return entries;
}

/** Selection queries: grow or swap the selection from what is selected. */
export function selectMenu(editor: Editor): Item {
  return {
    label: "Select",
    submenu: [
      { label: "Same type", action: "select.sameType", run: () => cmd.selectSameType(editor) },
      { label: "Frame contents", disabled: !cmd.hasFrameSelected(editor), run: () => cmd.selectFrameContents(editor) },
      { label: "Connected", disabled: !cmd.hasConnections(editor), run: () => cmd.selectConnected(editor, "both") },
      { label: "Downstream", disabled: !cmd.hasConnections(editor), run: () => cmd.selectConnected(editor, "down") },
      { label: "Invert", action: "select.invert", run: () => cmd.invertSelection(editor) },
      "sep",
      { label: "Select all", action: "edit.selectAll", run: () => editor.selectAll() },
    ],
  };
}

/** Rotate and flip. Frames and locked shapes don't turn. */
function rotateMenu(editor: Editor): Item {
  const items = editor.turnable();
  const none = !items.length;
  const upright = items.every(({ rec }) => rec.type === "arrow" || !rec.rotation);
  return {
    label: "Rotate & flip",
    disabled: none,
    submenu: [
      { label: "Rotate 90° right", action: "arrange.rotateRight", run: () => editor.rotateSelection(90) },
      { label: "Rotate 90° left", action: "arrange.rotateLeft", run: () => editor.rotateSelection(-90) },
      { label: "Rotate 180°", run: () => editor.rotateSelection(180) },
      { label: "Rotate 45° right", run: () => editor.rotateSelection(45) },
      { label: "Rotate 45° left", run: () => editor.rotateSelection(-45) },
      { label: "Rotate freely…", run: () => editor.startFreeRotate() },
      { label: "Reset rotation", disabled: upright, run: () => editor.setRotation(0) },
      "sep",
      { label: "Flip horizontal", action: "arrange.flipH", run: () => editor.flipSelection("horizontal") },
      { label: "Flip vertical", action: "arrange.flipV", run: () => editor.flipSelection("vertical") },
    ],
  };
}

function canvasEntries(editor: Editor, page: { x: number; y: number }, refresh: () => void, actions: ContextActions): Entry[] {
  const ui = editor.getUi();
  const showTemplates = actions.templates !== false;
  const templates = showTemplates ? cmd.listTemplates() : [];
  const entries: Entry[] = [
    { label: "Paste", action: "edit.paste", run: () => void cmd.pasteFromClipboard(editor, page) },
    { label: "Select all", action: "edit.selectAll", disabled: ui.isEmpty, run: () => editor.selectAll() },
    { label: "Play flow from the start", disabled: !editor.canPlayFlowFromStart(), run: () => void editor.playFlow() },
    "sep",
    { label: "Undo", action: "edit.undo", disabled: !ui.canUndo, run: () => editor.undo() },
    { label: "Redo", action: "edit.redo", disabled: !ui.canRedo, run: () => editor.redo() },
    "sep",
    ...(showTemplates ? [{
      label: "Insert template",
      disabled: !templates.length,
      submenu: templates.map((t): Item => ({
        label: t.name,
        run: () => cmd.insertTemplate(editor, t.id, page),
        aside: { label: `Remove template ${t.name}`, icon: "trash", run: () => { cmd.deleteTemplate(t.id); refresh(); } },
      })),
    }] : []),
    { label: "Zoom to fit", action: "view.zoomFit", disabled: ui.isEmpty, run: () => editor.zoomToFit() },
  ];
  return entries;
}

/** Keep a menu inside the window. */
function useClamp(ref: React.RefObject<HTMLElement | null>, x: number, y: number, flipFrom?: number) {
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const m = 8;
    let left = x;
    if (left + r.width > innerWidth - m) left = flipFrom !== undefined ? flipFrom - r.width : innerWidth - m - r.width;
    left = Math.max(m, left);
    const top = Math.max(m, Math.min(y, innerHeight - m - r.height));
    setPos({ left, top, ready: true });
  }, [ref, x, y, flipFrom]);
  return pos;
}

function MenuList({
  entries, x, y, flipFrom, onRun, onClose, autoFocus, level,
}: {
  entries: Entry[]; x: number; y: number; flipFrom?: number;
  onRun: (fn: () => void) => void; onClose: () => void; autoFocus: boolean; level: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pos = useClamp(ref, x, y, flipFrom);
  const [openSub, setOpenSub] = useState<{ index: number; x: number; y: number; flip: number; focus: boolean } | null>(null);
  const hoverTimer = useRef(0);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const buttons = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>(":scope > .ob-cm-row > button[role=menuitem]:not(:disabled)") ?? [])];
  useEffect(() => {
    if (autoFocus && pos.ready) buttons()[0]?.focus({ preventScroll: true });
  }, [autoFocus, pos.ready]);

  const openAt = (index: number, el: HTMLElement, focus: boolean) => {
    const r = el.getBoundingClientRect();
    setOpenSub({ index, x: r.right + 2, y: r.top - 6, flip: r.left - 2, focus });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = buttons();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const d = e.key === "ArrowDown" ? 1 : -1;
      list[(i + d + list.length) % list.length]?.focus();
    } else if (e.key === "ArrowRight") {
      const el = document.activeElement as HTMLElement;
      const idx = Number(el?.dataset.index);
      if (el?.getAttribute("aria-haspopup") && list.includes(el as HTMLButtonElement)) {
        e.preventDefault();
        e.stopPropagation();
        openAt(idx, el, true);
      }
    } else if (e.key === "ArrowLeft" && level > 0) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      e.preventDefault();
    }
  };

  const sub = openSub ? entries[openSub.index] : null;
  return (
    <>
      <div
        ref={ref}
        className="ob-island ob-cm"
        role="menu"
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? "visible" : "hidden" }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {entries.map((it, index) => {
          if (it === "sep") return <hr key={`s${index}`} />;
          const hasSub = !!it.submenu;
          const active = openSub?.index === index;
          return (
            <div key={`${index}-${it.label}`} className="ob-cm-row">
              <button
                role="menuitem"
                data-index={index}
                aria-haspopup={hasSub ? "menu" : undefined}
                aria-expanded={hasSub ? active : undefined}
                aria-keyshortcuts={it.action ? ariaKbd(it.action) : undefined}
                className={active ? "ob-cm-active" : undefined}
                disabled={it.disabled || (hasSub && !it.submenu!.length)}
                onPointerEnter={(e) => {
                  clearTimeout(hoverTimer.current);
                  const el = e.currentTarget;
                  if (hasSub) hoverTimer.current = window.setTimeout(() => openAt(index, el, false), 120);
                  else if (openSub) hoverTimer.current = window.setTimeout(() => setOpenSub(null), 200);
                }}
                onClick={(e) => {
                  if (hasSub) openAt(index, e.currentTarget, e.detail === 0);
                  else if (it.run) onRun(it.run);
                }}
              >
                <span className="ob-cm-label">{it.label}</span>
                {it.action && kbd(it.action) && <kbd>{kbd(it.action)}</kbd>}
                {hasSub && <span className="ob-cm-chevron" aria-hidden="true">›</span>}
              </button>
              {it.aside && (
                <button
                  className="ob-cm-aside"
                  aria-label={it.aside.label}
                  title={it.aside.label}
                  onClick={it.aside.run}
                >
                  <Icon name={it.aside.icon} size={16} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {sub && sub !== "sep" && sub.submenu && openSub && (
        <MenuList
          key={openSub.index}
          entries={sub.submenu}
          x={openSub.x}
          y={openSub.y}
          flipFrom={openSub.flip}
          onRun={onRun}
          onClose={() => {
            const idx = openSub.index;
            setOpenSub(null);
            ref.current?.querySelector<HTMLButtonElement>(`button[data-index="${idx}"]`)?.focus();
          }}
          autoFocus={openSub.focus}
          level={level + 1}
        />
      )}
    </>
  );
}

/** Right-click menu for the selection or the empty canvas. */
export function ContextMenu({ editor, actions }: { editor: Editor; actions: ContextActions }) {
  const [req, setReq] = useState<ContextMenuRequest | null>(null);
  const [, setTick] = useState(0);
  const ui = useUi(editor);
  useKeymapVersion(); // labels follow custom shortcuts
  const wrap = useRef<HTMLDivElement>(null);
  const opener = useRef<"mouse" | "keyboard">("mouse");
  const openedAt = useRef(0);

  useEffect(() => editor.subscribeContextMenu((r) => {
    opener.current = "mouse";
    openedAt.current = performance.now();
    setReq(r);
  }), [editor]);

  const close = useCallback(() => {
    setReq(null);
    editor.overlayCanvas.focus({ preventScroll: true });
  }, [editor]);

  useEffect(() => {
    if (!req) return;
    const down = (e: PointerEvent) => {
      // Some Mac browsers fire contextmenu before the Ctrl+click pointerdown: that click opened us.
      if (isMacSecondaryClick(e, isMac()) && performance.now() - openedAt.current < 400) return;
      if (wrap.current && !wrap.current.contains(e.target as Node)) setReq(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    const gone = () => setReq(null);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", esc);
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    const offCam = editor.subscribeCamera(gone);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
      offCam();
    };
  }, [req, close, editor]);

  // Shift+F10 / the context-menu key open the menu from the keyboard.
  useAction(editor, "view.contextMenu", () => {
    const b = editor.selection.size ? editor.contentBounds(editor.selection) : null;
    const r = editor.overlayCanvas.getBoundingClientRect();
    const page = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : editor.screenToPage({ x: r.width / 2, y: r.height / 2 });
    const s = editor.pageToScreen(page);
    opener.current = "keyboard";
    setReq({ client: { x: r.left + s.x, y: r.top + s.y }, page, targetId: [...editor.selection][0] ?? null });
  });

  // Selection cleared elsewhere (e.g. a peer deleted it): close.
  useEffect(() => {
    if (req?.targetId && !ui.selectionCount) setReq(null);
  }, [req, ui.selectionCount]);

  if (!req) return null;
  const entries = editor.selection.size
    ? selectionEntries(editor, actions)
    : canvasEntries(editor, req.page, () => setTick((t) => t + 1), actions);
  const onRun = (fn: () => void) => {
    // Close first so focus is back on the board (copy/paste read it).
    close();
    fn();
  };
  return (
    <div ref={wrap} className="ob-cm-wrap">
      <MenuList
        key={`${req.client.x},${req.client.y}`}
        entries={entries}
        x={req.client.x}
        y={req.client.y}
        onRun={onRun}
        onClose={close}
        autoFocus={opener.current === "keyboard"}
        level={0}
      />
    </div>
  );
}

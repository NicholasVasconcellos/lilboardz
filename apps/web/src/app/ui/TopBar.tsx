import { ThemePicker } from "./ThemePicker";
import { keepCanvasFocus } from "./canvasFocus";
import { isDefault, setToolbarEditing, toolbarLayout, useToolbarLayout } from "../prefs/toolbarLayout";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BOARD_ICONS, type BoardIcon } from "@open-board/schema";
import { APP_NAME, LICENSE, REPO_URL } from "../../config";
import type { Editor } from "../engine/editor";
import { Icon } from "./icons";
import { BoardIconGlyph, boardIconLabel } from "./boardIcons";
import { useUi, useKeymapVersion } from "./useEditor";
import { kbd, withKey } from "../engine/keymap";
import { keyOverridesStore } from "../prefs/keyOverrides";
import type { LiveSync } from "../../sync/live";
import type { BoardSession } from "../../sync/session";
import type { ScreenRecorder } from "./collab/recorder";
import { CollabBar } from "./collab/CollabBar";
import type { EngageCtx } from "./engage/useEngage";
import { MenuList, useDismiss, type MenuItem } from "./MenuList";
import { prefs, type InputMode, type Prefs } from "../prefs/prefs";
import { emitTourSignal } from "../tutorial/signals";

export interface MenuActions {
  newBoard(): void;
  duplicateBoard(): void;
  openFile(): void;
  saveFile(): void;
  exportPng(): void;
  exportSvg(): void;
  /** Opens the shortcuts panel, optionally at one group (used by the tutorial). */
  showShortcuts(opts?: { group?: import("@open-board/schema/keymap").KeyGroup; customize?: boolean }): void;
  /** Opens the text command bar ("/"). */
  showCommandBar(): void;
  /** Opens the guided tutorial's lesson list. */
  startTutorial(): void;
  showDefaultStyles(): void;
  showHistory(): void;
  nameVersion(): void;
}

const LEGAL = (path: string) => `${REPO_URL}/blob/main/${path}`;
/** Placeholder until a real abuse inbox exists. */
const REPORT_EMAIL = "report@example.org";
export const BOARD_NAME_INPUT_ID = "ob-board-name";

export function usePrefs(): Prefs {
  return useSyncExternalStore(prefs.subscribe, prefs.get);
}

function useMeta<T>(editor: Editor, read: () => T): T {
  return useSyncExternalStore((l) => editor.store.subscribeMeta(l), read);
}

function BoardName({ editor }: { editor: Editor }) {
  const { store } = editor;
  const name = useMeta(editor, () => store.getName());
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  useEffect(() => {
    document.title = `${name || "Untitled board"} · ${APP_NAME}`;
  }, [name]);
  const commit = () => {
    const v = draft.trim();
    if (v !== name) store.setName(v);
  };
  return (
    <input
      id={BOARD_NAME_INPUT_ID}
      className="ob-name"
      value={draft}
      placeholder="Untitled board"
      aria-label="Board name"
      maxLength={200}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(name);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function ZoomLabel({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const set = () => {
      if (ref.current) ref.current.textContent = `${Math.round(editor.camera.z * 100)}%`;
    };
    set();
    // Written straight to the DOM so zooming never re-renders React.
    return editor.subscribeCamera(set);
  }, [editor]);
  return <span ref={ref} className="ob-zoom-label" />;
}

/** A button that toggles a popover; closes on outside click / Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  return { open, setOpen, ref, close };
}

// ---------------------------------------------------------------------------
// Boards sidebar toggle (hamburger)
// ---------------------------------------------------------------------------
function BoardsButton({ sidebar }: { sidebar: SidebarControl }) {
  return (
    <button className="ob-btn ob-btn-sm" aria-expanded={sidebar.open} aria-label="Boards" title="Boards" onClick={sidebar.toggle}>
      <Icon name="menu" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Board icon picker
// ---------------------------------------------------------------------------
export const OPEN_ICON_PICKER = "ob:open-icon-picker";

function IconPicker({ editor }: { editor: Editor }) {
  const { open, setOpen, ref, close } = usePopover();
  const icon = useMeta(editor, () => editor.store.getIcon());
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_ICON_PICKER, on);
    return () => window.removeEventListener(OPEN_ICON_PICKER, on);
  }, [setOpen]);
  useEffect(() => {
    if (open) gridRef.current?.querySelector<HTMLElement>("[aria-pressed=true], button")?.focus();
  }, [open]);
  const pick = (v: BoardIcon | "") => {
    editor.store.setIcon(v);
    close();
  };
  return (
    <div className="ob-menu-wrap" ref={ref}>
      <button
        className="ob-btn ob-btn-sm ob-icon-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label={icon ? `Board icon: ${boardIconLabel(icon)}. Change icon` : "Add board icon"} title={icon ? "Change icon" : "Add icon"}
        onClick={() => setOpen(!open)}
      >
        {icon ? <BoardIconGlyph id={icon} /> : <Icon name="smile" />}
      </button>
      {open && (
        <div className="ob-island ob-pop ob-icon-pop" role="dialog" aria-label="Board icon">
          <div className="ob-pop-label">Board icon</div>
          <div
            className="ob-icon-grid" ref={gridRef}
            onKeyDown={(e) => {
              const btns = [...(gridRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
              const i = btns.indexOf(document.activeElement as HTMLElement);
              const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }[e.key];
              if (d && i >= 0) {
                e.preventDefault();
                btns[Math.min(btns.length - 1, Math.max(0, i + d))]?.focus();
              }
            }}
          >
            {BOARD_ICONS.map((v) => (
              <button
                key={v} className="ob-icon-cell" aria-pressed={v === icon} aria-label={boardIconLabel(v)} title={boardIconLabel(v)}
                onClick={() => pick(v)}
              >
                <BoardIconGlyph id={v} />
              </button>
            ))}
          </div>
          {icon && (
            <button className="ob-pill" onClick={() => pick("")}>Remove icon</button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Export button
// ---------------------------------------------------------------------------
function ExportButton({ editor, actions }: { editor: Editor; actions: MenuActions }) {
  useKeymapVersion(); // labels follow custom shortcuts
  const { open, setOpen, ref, close } = usePopover();
  const ui = useUi(editor);
  const scope = ui.selectionCount ? " (selection)" : "";
  return (
    <div className="ob-menu-wrap" ref={ref}>
      <button className="ob-btn ob-btn-sm" aria-haspopup="menu" aria-expanded={open} aria-label="Export" title="Export" onClick={() => setOpen(!open)}>
        <Icon name="export" />
      </button>
      {open && (
        <MenuList
          label="Export"
          autoFocus
          className="ob-menu-right"
          onClose={close}
          items={[
            { kind: "action", label: `Image (PNG)${scope}`, icon: "board", onSelect: actions.exportPng },
            { kind: "action", label: `Vector (SVG)${scope}`, icon: "pencil", onSelect: actions.exportSvg },
            { kind: "action", label: "Board file", icon: "file", kbd: kbd("file.save"), onSelect: actions.saveFile },
          ]}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main menu (⋮)
// ---------------------------------------------------------------------------
function useFullscreen(): [boolean, () => void] {
  const [on, setOn] = useState(() => typeof document !== "undefined" && !!document.fullscreenElement);
  useEffect(() => {
    const f = () => setOn(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  return [on, toggle];
}

const DEVICE_LABEL = { mouse: "Mouse", trackpad: "Trackpad" } as const;

export function mainMenuItems(o: {
  editor: Editor;
  actions: MenuActions;
  p: Prefs;
  detected: "mouse" | "trackpad";
  selectionCount: number;
  canUndo: boolean;
  canRedo: boolean;
  fullscreen: boolean;
  toggleFullscreen(): void;
  canFullscreen: boolean;
}): MenuItem[] {
  const { editor, actions, p } = o;
  const set = (patch: Partial<Prefs>) => prefs.set(patch);
  const sel = o.selectionCount > 0;
  const scope = sel ? " (selection)" : "";
  const inputRadio = (mode: InputMode, label: string, icon: string, hint?: string): MenuItem => ({
    kind: "radio", label, icon, hint, checked: p.input === mode, onSelect: () => set({ input: mode }),
  });
  const reportHref = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent("Report board")}&body=${encodeURIComponent(
    `Board link: ${location.href}\n\nWhat's wrong:\n`,
  )}`;
  return [
    {
      kind: "sub", label: "Board", icon: "board", items: [
        { kind: "action", label: "Rename", icon: "pencil", onSelect: () => requestAnimationFrame(() => {
          const el = document.getElementById(BOARD_NAME_INPUT_ID) as HTMLInputElement | null;
          el?.focus();
          el?.select();
        }) },
        { kind: "action", label: "Change icon", icon: "smile", onSelect: () => window.dispatchEvent(new Event(OPEN_ICON_PICKER)) },
        { kind: "sep" },
        { kind: "action", label: "New board", icon: "newboard", onSelect: actions.newBoard },
        { kind: "action", label: "Duplicate board", icon: "duplicate", onSelect: actions.duplicateBoard },
        { kind: "action", label: "Open file…", icon: "file", onSelect: actions.openFile },
        { kind: "action", label: "Save as file", icon: "file", kbd: kbd("file.save"), onSelect: actions.saveFile },
        { kind: "action", label: "Name current version…", icon: "pencil", kbd: kbd("file.nameVersion"), onSelect: actions.nameVersion },
        { kind: "action", label: "Version history", icon: "history", onSelect: actions.showHistory },
        { kind: "sep" },
        { kind: "action", label: `Export PNG${scope}`, icon: "export", onSelect: actions.exportPng },
        { kind: "action", label: `Export SVG${scope}`, icon: "export", onSelect: actions.exportSvg },
      ],
    },
    {
      kind: "sub", label: "Edit", icon: "pencil", items: [
        { kind: "action", label: "Undo", icon: "undo", kbd: kbd("edit.undo"), disabled: !o.canUndo, onSelect: () => editor.undo() },
        { kind: "action", label: "Redo", icon: "redo", kbd: kbd("edit.redo"), disabled: !o.canRedo, onSelect: () => editor.redo() },
        { kind: "sep" },
        { kind: "action", label: "Insert from command…", icon: "plus", kbd: kbd("create.command"), onSelect: actions.showCommandBar },
        { kind: "sep" },
        { kind: "action", label: "Select all", icon: "select", kbd: kbd("edit.selectAll"), onSelect: () => editor.selectAll() },
        { kind: "action", label: "Duplicate", icon: "duplicate", kbd: kbd("edit.duplicate"), disabled: !sel, onSelect: () => editor.duplicate() },
        { kind: "action", label: "Delete", icon: "trash", kbd: kbd("edit.delete"), disabled: !sel, onSelect: () => editor.deleteSelection() },
        { kind: "sep" },
        { kind: "action", label: "Bring to front", icon: "front", kbd: kbd("arrange.front"), disabled: !sel, onSelect: () => editor.bringToFront() },
        { kind: "action", label: "Send to back", icon: "back", kbd: kbd("arrange.back"), disabled: !sel, onSelect: () => editor.sendToBack() },
      ],
    },
    {
      kind: "sub", label: "View", icon: "eye", items: [
        { kind: "toggle", label: "Grid", icon: "grid", checked: p.grid, onChange: (v) => set({ grid: v }) },
        { kind: "toggle", label: "Minimap", icon: "map", checked: p.minimap, onChange: (v) => set({ minimap: v }) },
        ...(o.canFullscreen
          ? [{ kind: "toggle", label: "Full screen", icon: "fullscreen", checked: o.fullscreen, onChange: () => o.toggleFullscreen() } as MenuItem]
          : []),
        { kind: "sep" },
        { kind: "action", label: "Zoom in", icon: "plus", kbd: kbd("view.zoomIn"), onSelect: () => editor.zoomStep(1) },
        { kind: "action", label: "Zoom out", icon: "minus", kbd: kbd("view.zoomOut"), onSelect: () => editor.zoomStep(-1) },
        { kind: "action", label: "Zoom to fit", icon: "fit", kbd: kbd("view.zoomFit"), onSelect: () => editor.zoomToFit() },
        { kind: "action", label: "Zoom to 100%", kbd: kbd("view.zoom100"), onSelect: () => editor.resetZoom() },
      ],
    },
    {
      kind: "sub", label: "Settings", icon: "sliders", items: [
        {
          kind: "sub", label: "Mouse or trackpad", icon: "shuffle", items: [
            inputRadio("auto", "Auto-detect", "shuffle", `Current: ${DEVICE_LABEL[o.detected]}`),
            inputRadio("mouse", "Mouse", "mouse", "Wheel zooms. Shift + wheel pans."),
            inputRadio("trackpad", "Trackpad", "trackpad", "Two fingers pan. Pinch zooms."),
          ],
        },
        { kind: "toggle", label: "Align objects", icon: "align", checked: p.snapping, onChange: (v) => set({ snapping: v }) },
        { kind: "toggle", label: "Join and leave alerts", icon: "bell", checked: p.notifications, onChange: (v) => set({ notifications: v }) },
        { kind: "action", label: "Default styles…", icon: "sliders", onSelect: actions.showDefaultStyles },
        { kind: "sep" },
        { kind: "action", label: "Customize toolbar…", icon: "dots", onSelect: () => setToolbarEditing(true) },
        { kind: "action", label: "Reset toolbar", icon: "undo", disabled: isDefault(toolbarLayout.get()), onSelect: () => toolbarLayout.reset() },
        {
          kind: "sub", label: "Advanced", icon: "sliders", items: [
            { kind: "action", label: "Customize shortcuts…", icon: "keyboard", onSelect: () => actions.showShortcuts({ customize: true }) },
            {
              kind: "action", label: "Reset all shortcuts", icon: "undo", disabled: keyOverridesStore.count() === 0,
              onSelect: () => {
                keyOverridesStore.resetAll();
                editor.toast("Shortcuts reset");
              },
            },
          ],
        },
        { kind: "note", content: "Saved on this device only." },
      ],
    },
    {
      kind: "sub", label: "Accessibility", icon: "access", items: [
        { kind: "toggle", label: "Reduce motion", icon: "motion", checked: p.reducedMotion, onChange: (v) => set({ reducedMotion: v }) },
        { kind: "toggle", label: "High contrast", icon: "contrast", checked: p.highContrast, onChange: (v) => set({ highContrast: v }) },
        { kind: "action", label: "Keyboard shortcuts", icon: "keyboard", kbd: kbd("view.shortcuts"), onSelect: () => actions.showShortcuts() },
      ],
    },
    { kind: "sep" },
    {
      kind: "sub", label: "Help", icon: "info", items: [
        { kind: "action", label: "Tutorial", icon: "info", onSelect: actions.startTutorial },
        { kind: "action", label: "Keyboard shortcuts", icon: "keyboard", kbd: kbd("view.shortcuts"), onSelect: () => actions.showShortcuts() },
      ],
    },
    {
      kind: "sub", label: "About", icon: "info", items: [
        { kind: "link", label: `License (${LICENSE})`, href: LEGAL("LICENSE"), external: true },
        { kind: "link", label: "Privacy", href: LEGAL("docs/legal/PRIVACY.md"), external: true },
        { kind: "link", label: "Terms", href: LEGAL("docs/legal/TERMS.md"), external: true },
        { kind: "link", label: "Content policy", href: LEGAL("docs/legal/CONTENT_POLICY.md"), external: true },
        { kind: "link", label: "Third-party notices", href: `${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.txt`, external: true },
        { kind: "link", label: "Report board", href: reportHref },
        { kind: "sep" },
        { kind: "link", label: "Source on GitHub", href: REPO_URL, external: true },
      ],
    },
  ];
}

export function MainMenu({ editor, actions }: { editor: Editor; actions: MenuActions }) {
  useKeymapVersion(); // labels follow custom shortcuts
  const { open, setOpen, ref, close } = usePopover();
  const ui = useUi(editor);
  const p = usePrefs();
  const detected = useSyncExternalStore(prefs.subscribe, prefs.getDetected);
  const [fullscreen, toggleFullscreen] = useFullscreen();
  const [kbOpen, setKbOpen] = useState(false);
  useToolbarLayout(); // "Reset toolbar" enables and disables while the menu is open
  return (
    <div className="ob-menu-wrap" ref={ref}>
      <button
        className="ob-btn ob-btn-sm" aria-haspopup="menu" aria-expanded={open} aria-label="Main menu" title="Main menu"
        onClick={(e) => {
          // detail 0 = opened from the keyboard: move focus into the menu.
          setKbOpen(e.detail === 0);
          setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setKbOpen(true);
            setOpen(true);
          }
        }}
      >
        <Icon name="more" />
      </button>
      {open && (
        <MenuList
          label="Main menu"
          autoFocus={kbOpen}
          onClose={close}
          items={mainMenuItems({
            editor, actions, p, detected,
            selectionCount: ui.selectionCount, canUndo: ui.canUndo, canRedo: ui.canRedo,
            fullscreen, toggleFullscreen, canFullscreen: typeof document !== "undefined" && !!document.fullscreenEnabled,
          })}
        />
      )}
    </div>
  );
}

/** The boards sidebar the hamburger opens. */
export interface SidebarControl {
  open: boolean;
  toggle(): void;
}

export function TopBar({ editor, actions, live, boardId, sidebar, session, recorder, engage }: {
  editor: Editor; actions: MenuActions; live: LiveSync; boardId: string; sidebar: SidebarControl;
  session: BoardSession; recorder: ScreenRecorder; engage?: EngageCtx | null;
}) {
  useKeymapVersion(); // labels follow custom shortcuts
  return (
    <>
      <div className="ob-island ob-topleft">
        <BoardsButton sidebar={sidebar} />
        <span className="ob-brand" aria-hidden="true">{APP_NAME}</span>
        <IconPicker editor={editor} />
        <BoardName editor={editor} />
        <MainMenu editor={editor} actions={actions} />
        <ExportButton editor={editor} actions={actions} />
        <ThemePicker editor={editor} />
      </div>
      <CollabBar editor={editor} live={live} session={session} recorder={recorder} engage={engage} />
      <ZoomBar editor={editor} />
    </>
  );
}

/** Undo/redo and zoom island (also used by the tutorial's practice board). */
export function ZoomBar({ editor }: { editor: Editor }) {
  useKeymapVersion(); // labels follow custom shortcuts
  const ui = useUi(editor);
  return (
    // Mouse clicks keep focus on the board, so Shift+1 and other board keys still work after a click here.
    <div className="ob-island ob-zoombar" data-tour="zoombar" onMouseDown={keepCanvasFocus}>
      <button className="ob-btn" data-tour="undo" title={withKey("Undo", "edit.undo")} aria-label="Undo" disabled={!ui.canUndo} onClick={() => editor.undo()}>
        <Icon name="undo" />
      </button>
      <button className="ob-btn" title={withKey("Redo", "edit.redo")} aria-label="Redo" disabled={!ui.canRedo} onClick={() => editor.redo()}>
        <Icon name="redo" />
      </button>
      <span className="ob-sep" />
      <button className="ob-btn" title={withKey("Zoom out", "view.zoomOut")} aria-label="Zoom out" onClick={() => editor.zoomStep(-1)}>
        <Icon name="minus" />
      </button>
      <button className="ob-btn ob-zoom" title={withKey("Zoom to 100%", "view.zoom100")} aria-label="Zoom to 100%" onClick={() => editor.resetZoom()}>
        <ZoomLabel editor={editor} />
      </button>
      <button className="ob-btn" title={withKey("Zoom in", "view.zoomIn")} aria-label="Zoom in" onClick={() => editor.zoomStep(1)}>
        <Icon name="plus" />
      </button>
      <button className="ob-btn" data-tour="zoom-fit" title={withKey("Zoom to fit", "view.zoomFit")} aria-label="Zoom to fit" onClick={() => {
        editor.zoomToFit();
        emitTourSignal("zoom-fit");
      }}>
        <Icon name="fit" />
      </button>
    </div>
  );
}

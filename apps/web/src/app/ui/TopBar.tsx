import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BOARD_ICONS, type BoardIcon } from "@open-board/schema";
import { APP_NAME, LICENSE, REPO_URL } from "../../config";
import type { Editor } from "../engine/editor";
import { Icon } from "./icons";
import { useUi } from "./useEditor";
import { isMac } from "../engine/editor";
import type { LiveSync } from "../../sync/live";
import type { BoardSession } from "../../sync/session";
import type { ScreenRecorder } from "./collab/recorder";
import { CollabBar } from "./collab/CollabBar";
import { MenuList, useDismiss, type MenuItem } from "./MenuList";
import { prefs, type InputMode, type Prefs } from "../prefs/prefs";
import { recentBoards } from "../prefs/recent";

export interface MenuActions {
  newBoard(): void;
  duplicateBoard(): void;
  openFile(): void;
  saveFile(): void;
  exportPng(): void;
  exportSvg(): void;
  showShortcuts(): void;
}

const LEGAL = (path: string) => `${REPO_URL}/blob/main/${path}`;
/** Placeholder until a real abuse inbox exists. */
const REPORT_EMAIL = "report@example.org";
export const BOARD_NAME_INPUT_ID = "ob-board-name";

const mod = isMac ? "⌘" : "Ctrl+";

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
// Boards list (hamburger)
// ---------------------------------------------------------------------------
function BoardsButton({ actions, boardId, sidebar }: { actions: MenuActions; boardId: string; sidebar?: SidebarControl }) {
  const { open, setOpen, ref, close } = usePopover();
  const list = useSyncExternalStore(recentBoards.subscribe, recentBoards.get);
  // With a boards sidebar, the hamburger toggles it instead of the popover list.
  if (sidebar) {
    return (
      <button className="ob-btn ob-btn-sm" aria-expanded={sidebar.open} aria-label="Boards" title="Boards" onClick={sidebar.toggle}>
        <Icon name="menu" />
      </button>
    );
  }
  return (
    <div className="ob-menu-wrap" ref={ref}>
      <button className="ob-btn ob-btn-sm" aria-haspopup="dialog" aria-expanded={open} aria-label="Boards" title="Boards" onClick={() => setOpen(!open)}>
        <Icon name="menu" />
      </button>
      {open && (
        <div className="ob-island ob-pop ob-boards" role="dialog" aria-label="Boards">
          <div className="ob-boards-actions">
            <a className="ob-pill" href="/">
              <Icon name="home" size={18} /> Home
            </a>
            <button className="ob-pill ob-pill-primary" onClick={() => { close(); actions.newBoard(); }}>
              <Icon name="plus" size={18} /> New board
            </button>
          </div>
          <div className="ob-pop-label">Recent boards on this device</div>
          {list.length === 0 && <p className="ob-pop-help">Boards you open show up here.</p>}
          <ul className="ob-boards-list">
            {list.map((b) => (
              <li key={b.id} className={b.id === boardId ? "ob-boards-current" : ""}>
                <a href={`#${b.id}`} onClick={close} aria-current={b.id === boardId ? "page" : undefined}>
                  <span className="ob-boards-icon" aria-hidden="true">{b.icon || "▢"}</span>
                  <span className="ob-boards-name">{b.name || "Untitled board"}</span>
                </a>
                {b.id !== boardId && (
                  <button className="ob-btn ob-btn-sm" aria-label={`Remove ${b.name || "Untitled board"} from list`} title="Remove from list" onClick={() => recentBoards.remove(b.id)}>
                    <Icon name="close" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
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
        aria-label={icon ? `Board icon ${icon}. Change icon` : "Add board icon"} title={icon ? "Change icon" : "Add icon"}
        onClick={() => setOpen(!open)}
      >
        {icon ? <span className="ob-board-icon" aria-hidden="true">{icon}</span> : <Icon name="smile" />}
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
              <button key={v} className="ob-icon-cell" aria-pressed={v === icon} aria-label={v} onClick={() => pick(v)}>
                {v}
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
            { kind: "action", label: "Board file", icon: "file", kbd: `${mod}S`, onSelect: actions.saveFile },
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
        { kind: "action", label: "Save as file", icon: "file", kbd: `${mod}S`, onSelect: actions.saveFile },
        { kind: "sep" },
        { kind: "action", label: `Export PNG${scope}`, icon: "export", onSelect: actions.exportPng },
        { kind: "action", label: `Export SVG${scope}`, icon: "export", onSelect: actions.exportSvg },
      ],
    },
    {
      kind: "sub", label: "Edit", icon: "pencil", items: [
        { kind: "action", label: "Undo", icon: "undo", kbd: `${mod}Z`, disabled: !o.canUndo, onSelect: () => editor.undo() },
        { kind: "action", label: "Redo", icon: "redo", kbd: `${mod}Shift+Z`, disabled: !o.canRedo, onSelect: () => editor.redo() },
        { kind: "sep" },
        { kind: "action", label: "Select all", icon: "select", kbd: `${mod}A`, onSelect: () => editor.selectAll() },
        { kind: "action", label: "Duplicate", icon: "duplicate", kbd: `${mod}D`, disabled: !sel, onSelect: () => editor.duplicate() },
        { kind: "action", label: "Delete", icon: "trash", kbd: "Del", disabled: !sel, onSelect: () => editor.deleteSelection() },
        { kind: "sep" },
        { kind: "action", label: "Bring to front", icon: "front", kbd: "]", disabled: !sel, onSelect: () => editor.bringToFront() },
        { kind: "action", label: "Send to back", icon: "back", kbd: "[", disabled: !sel, onSelect: () => editor.sendToBack() },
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
        { kind: "action", label: "Zoom in", icon: "plus", kbd: `${mod}+`, onSelect: () => editor.zoomStep(1) },
        { kind: "action", label: "Zoom out", icon: "minus", kbd: `${mod}-`, onSelect: () => editor.zoomStep(-1) },
        { kind: "action", label: "Zoom to fit", icon: "fit", kbd: "Shift+1", onSelect: () => editor.zoomToFit() },
        { kind: "action", label: "Zoom to 100%", kbd: `${mod}0`, onSelect: () => editor.resetZoom() },
      ],
    },
    {
      kind: "sub", label: "Preferences", icon: "sliders", items: [
        {
          kind: "sub", label: "Mouse or trackpad", icon: "shuffle", items: [
            inputRadio("auto", "Auto-detect", "shuffle", `Current: ${DEVICE_LABEL[o.detected]}`),
            inputRadio("mouse", "Mouse", "mouse", "Wheel zooms. Shift + wheel pans."),
            inputRadio("trackpad", "Trackpad", "trackpad", "Two fingers pan. Pinch zooms."),
          ],
        },
        { kind: "toggle", label: "Align objects", icon: "align", checked: p.snapping, onChange: (v) => set({ snapping: v }) },
        { kind: "toggle", label: "Join and leave alerts", icon: "bell", checked: p.notifications, onChange: (v) => set({ notifications: v }) },
        { kind: "note", content: "Saved on this device only." },
      ],
    },
    {
      kind: "sub", label: "Accessibility", icon: "access", items: [
        { kind: "toggle", label: "Reduce motion", icon: "motion", checked: p.reducedMotion, onChange: (v) => set({ reducedMotion: v }) },
        { kind: "toggle", label: "High contrast", icon: "contrast", checked: p.highContrast, onChange: (v) => set({ highContrast: v }) },
        { kind: "action", label: "Keyboard shortcuts", icon: "keyboard", kbd: "?", onSelect: actions.showShortcuts },
      ],
    },
    { kind: "sep" },
    {
      kind: "sub", label: "About", icon: "info", items: [
        { kind: "link", label: `License (${LICENSE})`, href: LEGAL("LICENSE"), external: true },
        { kind: "link", label: "Privacy", href: LEGAL("docs/legal/PRIVACY.md"), external: true },
        { kind: "link", label: "Terms", href: LEGAL("docs/legal/TERMS.md"), external: true },
        { kind: "link", label: "Content policy", href: LEGAL("docs/legal/CONTENT_POLICY.md"), external: true },
        { kind: "link", label: "Report board", href: reportHref },
        { kind: "sep" },
        { kind: "link", label: "Source on GitHub", href: REPO_URL, external: true },
      ],
    },
  ];
}

function MainMenu({ editor, actions }: { editor: Editor; actions: MenuActions }) {
  const { open, setOpen, ref, close } = usePopover();
  const ui = useUi(editor);
  const p = usePrefs();
  const detected = useSyncExternalStore(prefs.subscribe, prefs.getDetected);
  const [fullscreen, toggleFullscreen] = useFullscreen();
  const [kbOpen, setKbOpen] = useState(false);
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

/** Optional boards sidebar the hamburger opens. */
export interface SidebarControl {
  open: boolean;
  toggle(): void;
}

export function TopBar({ editor, actions, live, boardId, sidebar, session, recorder }: {
  editor: Editor; actions: MenuActions; live: LiveSync; boardId: string; sidebar?: SidebarControl;
  session: BoardSession; recorder: ScreenRecorder;
}) {
  const ui = useUi(editor);
  return (
    <>
      <div className="ob-island ob-topleft">
        <BoardsButton actions={actions} boardId={boardId} sidebar={sidebar} />
        <span className="ob-brand" aria-hidden="true">{APP_NAME}</span>
        <IconPicker editor={editor} />
        <BoardName editor={editor} />
        <MainMenu editor={editor} actions={actions} />
        <ExportButton editor={editor} actions={actions} />
      </div>
      <CollabBar editor={editor} live={live} session={session} recorder={recorder} />
      <div className="ob-island ob-zoombar">
        <button className="ob-btn" title={`Undo · ${mod}Z`} aria-label="Undo" disabled={!ui.canUndo} onClick={() => editor.undo()}>
          <Icon name="undo" />
        </button>
        <button className="ob-btn" title={`Redo · ${mod}Shift+Z`} aria-label="Redo" disabled={!ui.canRedo} onClick={() => editor.redo()}>
          <Icon name="redo" />
        </button>
        <span className="ob-sep" />
        <button className="ob-btn" title="Zoom out" aria-label="Zoom out" onClick={() => editor.zoomStep(-1)}>
          <Icon name="minus" />
        </button>
        <button className="ob-btn ob-zoom" title={`Zoom to 100% · ${mod}0`} aria-label="Zoom to 100%" onClick={() => editor.resetZoom()}>
          <ZoomLabel editor={editor} />
        </button>
        <button className="ob-btn" title="Zoom in" aria-label="Zoom in" onClick={() => editor.zoomStep(1)}>
          <Icon name="plus" />
        </button>
        <button className="ob-btn" title="Zoom to fit · Shift+1" aria-label="Zoom to fit" onClick={() => editor.zoomToFit()}>
          <Icon name="fit" />
        </button>
      </div>
    </>
  );
}

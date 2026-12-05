import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { APP_NAME, LICENSE, REPO_URL } from "../../config";
import type { Editor } from "../engine/editor";
import { Icon } from "./icons";
import { useUi } from "./useEditor";
import { isMac } from "../engine/editor";
import type { LiveSync } from "../../sync/live";
import { Avatars, LivePill, ShareButton } from "./Collab";

export interface MenuActions {
  newBoard(): void;
  openFile(): void;
  saveFile(): void;
  exportPng(): void;
  exportSvg(): void;
}

const LEGAL = (path: string) => `${REPO_URL}/blob/main/${path}`;
/** Placeholder until a real abuse inbox exists. */
const REPORT_EMAIL = "report@example.org";

const mod = isMac ? "⌘" : "Ctrl+";

function BoardName({ editor }: { editor: Editor }) {
  const { store } = editor;
  const name = useSyncExternalStore(
    (l) => store.subscribeMeta(l),
    () => store.getName(),
  );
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

function Menu({ editor, actions }: { editor: Editor; actions: MenuActions }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ui = useUi(editor);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const scope = ui.selectionCount ? " (selection)" : "";
  const reportHref = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent("Report board")}&body=${encodeURIComponent(
    `Board link: ${location.href}\n\nWhat's wrong:\n`,
  )}`;
  return (
    <div className="ob-menu-wrap" ref={ref}>
      <button className="ob-btn" aria-haspopup="menu" aria-expanded={open} aria-label="Menu" title="Menu" onClick={() => setOpen(!open)}>
        <Icon name="menu" />
      </button>
      {open && (
        <div className="ob-island ob-menu" role="menu">
          <button role="menuitem" onClick={run(actions.newBoard)}>New board</button>
          <button role="menuitem" onClick={run(actions.openFile)}>Open file…</button>
          <button role="menuitem" onClick={run(actions.saveFile)}>
            Save as file <kbd>{mod}S</kbd>
          </button>
          <hr />
          <button role="menuitem" onClick={run(actions.exportPng)}>Export PNG{scope}</button>
          <button role="menuitem" onClick={run(actions.exportSvg)}>Export SVG{scope}</button>
          <hr />
          <button role="menuitem" onClick={run(() => editor.zoomToFit())}>
            Zoom to fit <kbd>Shift+1</kbd>
          </button>
          <button role="menuitem" onClick={run(() => editor.resetZoom())}>
            Zoom to 100% <kbd>{mod}0</kbd>
          </button>
          <hr />
          <a role="menuitem" href={LEGAL("LICENSE")} target="_blank" rel="noopener noreferrer">License ({LICENSE})</a>
          <a role="menuitem" href={LEGAL("docs/legal/PRIVACY.md")} target="_blank" rel="noopener noreferrer">Privacy</a>
          <a role="menuitem" href={LEGAL("docs/legal/TERMS.md")} target="_blank" rel="noopener noreferrer">Terms</a>
          <a role="menuitem" href={LEGAL("docs/legal/CONTENT_POLICY.md")} target="_blank" rel="noopener noreferrer">Content policy</a>
          <a role="menuitem" href={reportHref}>Report board</a>
          <div className="ob-menu-foot">
            {APP_NAME} · <a href={REPO_URL} target="_blank" rel="noopener noreferrer">Source on GitHub</a>
          </div>
        </div>
      )}
    </div>
  );
}

export function TopBar({ editor, actions, live, sidebarOpen, onToggleSidebar }: {
  editor: Editor; actions: MenuActions; live: LiveSync; sidebarOpen: boolean; onToggleSidebar: () => void;
}) {
  const ui = useUi(editor);
  return (
    <>
      <div className="ob-island ob-topleft">
        {!sidebarOpen && (
          <button className="ob-btn" aria-label="Open boards sidebar" title="Boards" aria-expanded={false} onClick={onToggleSidebar}>
            <Icon name="sidebar" />
          </button>
        )}
        <Menu editor={editor} actions={actions} />
        <span className="ob-brand" aria-hidden="true">{APP_NAME}</span>
        <BoardName editor={editor} />
      </div>
      <div className="ob-island ob-topright">
        <LivePill live={live} />
        <Avatars live={live} />
        <ShareButton editor={editor} />
        <span className="ob-sep" />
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

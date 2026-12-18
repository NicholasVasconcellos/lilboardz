import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBoardId, type AnyRecord } from "@open-board/schema";
import { BoardStore } from "../store";
import { newBoardId, readBoardIdFromHash } from "../../sync/room";
import { Editor } from "../engine/editor";
import { exportPng, exportSvg } from "../engine/export";
import { focusItem, readItemParam, toCsv } from "../engine/commands";
import { ContextMenu, type ContextActions } from "./ContextMenu";
import { downloadBlob, FILE_EXT, MAX_FILE_BYTES, parseBoardFile, referencedPictures, safeFileName, serializeBoard } from "../engine/file";
import { boardMedia } from "@open-board/schema/engage";
import { StyleBar } from "./StyleBar";
import { ContextBar } from "./contextbar/ContextBar";
import { Toolbar } from "./Toolbar";
import { ShapesPanel } from "./ShapesPanel";
import { TopBar, type MenuActions } from "./TopBar";
import { FollowBanner } from "./Collab";
import { LiveSync } from "../../sync/live";
import { bindPresence } from "../../sync/bind";
import { useUi } from "./useEditor";
import { draggingPackShape, PACK_DRAG_TYPE } from "./PackSections";
import { setShapesPanelOpen, toggleShapesPanel } from "./ShapesPanel";
import { filesFromDrop, isLooseSvgs, packFromPicked, svgShapes } from "../../packs/importer";
import { library as packLibrary } from "../../packs/library";
import { Sidebar } from "./Sidebar";
import { library } from "../store/library";
import { touchBoard } from "@open-board/schema";
import { CommentStore } from "../comments/store";
import { CommentsLayer } from "./Comments";
import { BoardSession } from "../../sync/session";
import { EngageHost } from "../../engage/host";
import { EngageUi, type EngageCtx } from "./engage/useEngage";
import { ScreenRecorder } from "./collab/recorder";
import { SessionOverlays } from "./collab/Overlays";
import { captureFileName } from "./collab/capture";
import { Minimap } from "./Minimap";
import { ShortcutsDialog } from "./Shortcuts";
import { DefaultStylesDialog } from "./DefaultStylesDialog";
import { IntroDialog } from "./IntroDialog";
import { usePrefs } from "./TopBar";
import type { BoardIcon, StyleDefaults } from "@open-board/schema";
import { installChrome } from "./themeChrome";
import { setRankAnimEnabled } from "../../engage/kinds/ranking/rankAnim";
import { VersionHistory } from "../versions/history";
import { HistoryMode, NameVersionDialog, versionErrorText } from "./VersionHistory";
import { getDefaultThemeId, markFreshBoard, takeFreshBoard } from "./themePrefs";

installChrome();

/** Board id from the URL hash; a missing or invalid id gets a new board (replacing the hash). */
export function readBoardId(): string {
  const id = readBoardIdFromHash(location.hash);
  if (id) return id;
  const fresh = newBoardId();
  markFreshBoard(fresh);
  history.replaceState(null, "", `${location.pathname}${location.search}#${fresh}`);
  return fresh;
}

/** Records waiting to be loaded into a freshly created board (Open file). */
let pendingImport: { boardId: string; name: string; icon?: BoardIcon | ""; records: AnyRecord[]; theme?: string; styleDefaults?: StyleDefaults; overLimit: number; media?: Map<string, Uint8Array> } | null = null;

export function App() {
  const [boardId, setBoardId] = useState(readBoardId);
  useEffect(() => {
    const on = () => setBoardId(readBoardId());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  // Lives outside Board so it stays open when switching boards.
  const [sidebar, setSidebar] = useState(false);
  return <Board key={boardId} boardId={boardId} sidebar={sidebar} setSidebar={setSidebar} />;
}

/**
 * Keep this board in the local library. A new board is listed once it has content or a name,
 * so visiting /app/ doesn't leave a trail of empty boards. Name changes keep the list current.
 */
function trackInLibrary(store: BoardStore, boardId: string): () => void {
  const lib = library();
  let offs: Array<() => void> = [];
  /** `touch` marks it opened now; meta changes only refresh name and icon. */
  const sync = (touch: boolean) => {
    const name = store.getName();
    const icon = store.getIcon();
    const known = lib.get().boards.some((b) => b.id === boardId);
    if (!known && store.size === 0 && !name && !icon) return false;
    lib.update((l) => touchBoard(l, boardId, { name, icon, touch: touch || !known }));
    return true;
  };
  void store.whenLoaded.then(() => {
    if (store.doc.isDestroyed) return;
    if (sync(true)) {
      offs.push(store.subscribeMeta(() => sync(false)));
      return;
    }
    const once = () => {
      if (!sync(true)) return;
      offs.forEach((o) => o());
      offs = [store.subscribeMeta(() => sync(false))];
    };
    offs.push(store.subscribe(once), store.subscribeMeta(once));
  });
  return () => offs.forEach((o) => o());
}

function Board({ boardId, sidebar, setSidebar }: { boardId: string; sidebar: boolean; setSidebar: (open: boolean) => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [live, setLive] = useState<LiveSync | null>(null);
  const [comments, setComments] = useState<CommentStore | null>(null);
  const [session, setSession] = useState<{ s: BoardSession; rec: ScreenRecorder; engage: EngageCtx } | null>(null);
  const [versions, setVersions] = useState<VersionHistory | null>(null);
  /** Version history mode: the live board is swapped for a read-only preview. */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [naming, setNaming] = useState(false);

  useEffect(() => {
    let disposed = false;
    const store = new BoardStore(boardId);
    const ed = new Editor(store, stageRef.current!);
    // Peers connect once the local copy has loaded (see LiveSync).
    const sync = new LiveSync(store, boardId, { signalingEnv: import.meta.env.VITE_SIGNALING_URLS });
    const unbind = bindPresence(ed, sync);
    const untrack = trackInLibrary(store, boardId);
    setEditor(ed);
    setLive(sync);
    // New boards start with the user's default theme (never overwrite a shared board's theme).
    if (takeFreshBoard(boardId) && !(pendingImport?.boardId === boardId && pendingImport.theme)) {
      void store.whenLoaded.then(() => {
        if (!disposed && store.getThemeId() === undefined && store.size === 0) store.initThemeId(getDefaultThemeId());
      });
    }
    const cms = new CommentStore(store.doc);
    setComments(cms);
    const bs = new BoardSession(ed, sync);
    const eh = new EngageHost(ed, bs, sync, { signalingEnv: import.meta.env.VITE_SIGNALING_URLS });
    const rec = new ScreenRecorder((blob, ext) => {
      downloadBlob(blob, captureFileName(store.getName(), "recording", new Date(), ext));
      ed.toast("Recording saved to your downloads");
    });
    setSession({ s: bs, rec, engage: { host: eh, ui: new EngageUi() } });
    const vh = new VersionHistory(store, { me: () => bs.me(), privateMode: () => !!bs.getView().privateMode });
    setVersions(vh);
    const pending = pendingImport?.boardId === boardId ? pendingImport : null;
    if (pending) {
      pendingImport = null;
      void store.whenLoaded.then(() => {
        if (disposed) return;
        store.transact(() => {
          store.put(pending.records);
          // Pin pictures live outside the records (plan 11).
          if (pending.media?.size) for (const [id, b] of pending.media) boardMedia(store.doc).set(id, b);
          if (pending.name) store.setName(pending.name);
          if (pending.icon) store.setIcon(pending.icon);
          if (pending.theme) store.setThemeId(pending.theme);
          if (pending.styleDefaults) store.setStyleDefaults(pending.styleDefaults);
        });
        store.undoManager.clear();
        ed.zoomToFit();
        if (pending.overLimit) ed.toast(`This file is too big. ${pending.overLimit} items were left out.`);
      });
    }
    // Item links: /app/?item=<shapeId>#<boardId> selects and shows that item.
    const item = readItemParam(location.search);
    if (item) {
      void store.whenLoaded.then(() => {
        if (disposed) return;
        if (!focusItem(ed, item)) ed.toast("That item isn't on this board anymore.");
        history.replaceState(null, "", `${location.pathname}${location.hash}`);
      });
    }
    if (import.meta.env.DEV) Object.assign(window, { __editor: ed, __live: sync });
    return () => {
      disposed = true;
      untrack();
      unbind();
      rec.destroy();
      eh.destroy();
      vh.destroy();
      bs.destroy();
      cms.destroy();
      sync.destroy();
      ed.destroy();
      store.destroy();
    };
  }, [boardId]);

  const openFile = useCallback(async (file: File) => {
    if (!editor) return;
    if (file.size > MAX_FILE_BYTES) return editor.toast("File is over 50 MB.");
    try {
      const parsed = parseBoardFile(await file.text());
      const id = createBoardId();
      markFreshBoard(id);
      pendingImport = { boardId: id, name: parsed.name, records: parsed.records, overLimit: parsed.overLimit, media: parsed.media };
      location.hash = id;
    } catch (err) {
      editor.toast(err instanceof Error ? err.message : "Can't open this file.");
    }
  }, [editor]);

  const [shortcuts, setShortcuts] = useState(false);

  const [defaultStyles, setDefaultStyles] = useState(false);
  const p = usePrefs();

  const actions = useMemo<MenuActions | null>(() => {
    if (!editor) return null;
    const { store } = editor;
    const baseName = () => safeFileName(store.getName());
    const scope = () => (editor.selection.size ? [...editor.selection] : null);
    // Copies leave out other people's hidden private-mode items.
    const visibleRecords = () => [...store.all()].filter((r) => {
      const sh = store.getShape(r.id);
      return !sh || !editor.isHidden(sh);
    });
    return {
      newBoard: () => {
        const id = createBoardId();
        markFreshBoard(id);
        location.hash = id;
      },
      duplicateBoard: () => {
        const id = createBoardId();
        const records = visibleRecords();
        const media = referencedPictures(records, (m) => boardMedia(store.doc).get(m));
        pendingImport = { boardId: id, name: `${store.getName() || "Untitled board"} (copy)`, icon: store.getIcon(), records, overLimit: 0, theme: store.getThemeId(), styleDefaults: store.getStyleDefaults(), media };
        location.hash = id;
      },
      showShortcuts: () => setShortcuts(true),
      showHistory: () => setHistoryOpen(true),
      nameVersion: () => setNaming(true),
      showDefaultStyles: () => setDefaultStyles(true),
      openFile: () => fileRef.current?.click(),
      saveFile: () => {
        const records = visibleRecords();
        const json = serializeBoard(store.getName(), records, referencedPictures(records, (m) => boardMedia(store.doc).get(m)));
        downloadBlob(new Blob([json], { type: "application/json" }), `${baseName()}${FILE_EXT}`);
      },
      exportPng: async () => {
        const blob = await exportPng(editor, scope());
        if (!blob) return editor.toast("Nothing to export yet.");
        downloadBlob(blob, `${baseName()}.png`);
      },
      exportSvg: () => {
        const svg = exportSvg(editor, scope());
        if (!svg) return editor.toast("Nothing to export yet.");
        downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${baseName()}.svg`);
      },
    };
  }, [editor]);

  // S toggles the shapes panel (when the board has focus).
  useEffect(() => {
    if (!editor || historyOpen) return;
    const on = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (!editor.isCanvasTarget(e.target)) return;
      e.preventDefault();
      toggleShapesPanel();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [editor, historyOpen]);

  /** Drops on the board: a shape from the panel, SVG files (placed), or a pack/folder/zip (imported). */
  const onDragOver = useCallback((e: React.DragEvent) => {
    const types = e.dataTransfer.types;
    if (types.includes(PACK_DRAG_TYPE) || types.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  }, []);
  const onDrop = useCallback(async (e: React.DragEvent) => {
    if (!editor) return;
    const rect = editor.container.getBoundingClientRect();
    const at = editor.screenToPage({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    if (e.dataTransfer.types.includes(PACK_DRAG_TYPE) && draggingPackShape) {
      e.preventDefault();
      editor.insertIcon(draggingPackShape.shape, draggingPackShape.pack, at);
      return;
    }
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    try {
      const files = await filesFromDrop(e.dataTransfer);
      if (files.length === 1 && files[0]!.path.endsWith(FILE_EXT)) return void openFile(files[0]!.file);
      if (isLooseSvgs(files)) {
        const shapes = await svgShapes(files);
        if (!shapes.length) return editor.toast("Those SVG files couldn't be read.");
        shapes.forEach((s, i) => editor.insertIcon(s, undefined, { x: at.x + i * 24, y: at.y + i * 24 }));
        return;
      }
      const r = await packFromPicked(files);
      await packLibrary.addUserPack(r.pack);
      setShapesPanelOpen(true);
      editor.toast(`Added "${r.pack.name}" with ${r.pack.shapes.length} shapes${r.skipped.length ? ` (${r.skipped.length} skipped)` : ""}.`);
    } catch (err) {
      editor.toast(err instanceof Error ? err.message : "Couldn't import that.");
    }
  }, [editor, openFile]);

  const contextActions = useMemo<ContextActions | null>(() => {
    if (!editor) return null;
    return {
      exportCsv: () => {
        const ids = editor.selection.size ? [...editor.selection] : null;
        const csv = toCsv(editor, ids);
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${safeFileName(editor.store.getName())}.csv`);
      },
    };
  }, [editor]);

  // Card animations (ranking reorder) follow the Reduce motion pref and the OS setting.
  useEffect(() => {
    const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    const apply = () => setRankAnimEnabled(!p.reducedMotion && !mq?.matches);
    apply();
    mq?.addEventListener?.("change", apply);
    return () => mq?.removeEventListener?.("change", apply);
  }, [p.reducedMotion]);

  // Ctrl/Cmd+S saves the native file; Ctrl/Cmd+Alt+S names the current version; "?" lists shortcuts.
  useEffect(() => {
    if (!actions || !editor || historyOpen) return;
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === "KeyS") {
        e.preventDefault();
        if (!e.repeat) actions.nameVersion();
        return;
      }
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && editor.isCanvasTarget(e.target)) {
        e.preventDefault();
        setShortcuts(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        actions.saveFile();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [actions, editor, historyOpen]);

  const exitHistory = useCallback(() => setHistoryOpen(false), []);
  const rootClass = ["ob-root", sidebar && "ob-has-sidebar", p.reducedMotion && "ob-reduce-motion", p.highContrast && "ob-high-contrast"].filter(Boolean).join(" ");

  return (
    <div className={rootClass}>
      <div
        className={historyOpen ? "ob-stage ob-stage-hidden" : "ob-stage"} ref={stageRef} aria-hidden={historyOpen || undefined}
        onDragOver={onDragOver} onDrop={(e) => void onDrop(e)}
      />
      {editor && versions && historyOpen && (
        <>
          <HistoryMode editor={editor} history={versions} onExit={exitHistory} />
          <Toast editor={editor} />
        </>
      )}
      {editor && actions && live && comments && session && !historyOpen && (
        <>
          <TopBar editor={editor} actions={actions} live={live} boardId={boardId} sidebar={{ open: sidebar, toggle: () => setSidebar(!sidebar) }} session={session.s} recorder={session.rec} engage={session.engage} />
          <SessionOverlays editor={editor} session={session.s} recorder={session.rec} engage={session.engage} />
          {sidebar && (
            <Sidebar editor={editor} live={live} boardId={boardId} onClose={() => setSidebar(false)} onNewBoard={actions.newBoard} />
          )}
          <FollowBanner live={live} />
          <StyleBar editor={editor} />
          <ContextBar editor={editor} />
          <Toolbar editor={editor} recorder={session.rec} />
          <ShapesPanel editor={editor} />
          <CommentsLayer editor={editor} live={live} comments={comments} />
          <EmptyState editor={editor} onOpen={actions.openFile} />
          {contextActions && <ContextMenu editor={editor} actions={contextActions} />}
          <Toast editor={editor} />
          {p.minimap && <Minimap editor={editor} />}
          {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
          {defaultStyles && <DefaultStylesDialog editor={editor} onClose={() => setDefaultStyles(false)} />}
          <IntroDialog />
        </>
      )}
      {editor && versions && naming && !historyOpen && (
        <NameVersionDialog
          title="Name current version"
          onClose={() => setNaming(false)}
          onSave={(name) => {
            const r = versions.save(name);
            if (!r.ok) return versionErrorText(r.reason);
            editor.toast(`Saved version “${r.header.name ?? name}”`);
            return null;
          }}
        />
      )}
      <input
        ref={fileRef}
        type="file"
        accept={`${FILE_EXT},application/json,.json`}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void openFile(f);
        }}
      />
    </div>
  );
}

function EmptyState({ editor, onOpen }: { editor: Editor; onOpen: () => void }) {
  const ui = useUi(editor);
  const [dismissed, setDismissed] = useState(false);
  // Picking a tool means the user knows what to do; get out of the way.
  useEffect(() => {
    if (ui.tool !== "select") setDismissed(true);
  }, [ui.tool]);
  if (!ui.loaded || !ui.isEmpty || dismissed) return null;
  return (
    <div className="ob-island ob-welcome" role="dialog" aria-labelledby="ob-welcome-title">
      <h2 id="ob-welcome-title">Start your board</h2>
      <p>Press N for a sticky note, or double-click anywhere to add one.</p>
      <div className="ob-welcome-actions">
        <button className="ob-pill" onClick={onOpen}>Open file</button>
        <button className="ob-pill ob-pill-primary" onClick={() => setDismissed(true)}>Start blank</button>
      </div>
    </div>
  );
}

function Toast({ editor }: { editor: Editor }) {
  const ui = useUi(editor);
  return (
    <div className="ob-toast-region" role="status" aria-live="polite">
      {ui.toast && <div className="ob-toast">{ui.toast}</div>}
    </div>
  );
}

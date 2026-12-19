import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBoardId, getLessonText, LESSONS, TUTORIAL_MENU, type AnyRecord } from "@open-board/schema";
import { BoardStore } from "../store";
import { newBoardId, readBoardIdFromHash } from "../../sync/room";
import { Editor } from "../engine/editor";
import { exportPng, exportSvg } from "../engine/export";
import { embedRefFromText } from "../engine/clipboard";
import { focusItem, readItemParam, toCsv } from "../engine/commands";
import { ContextMenu, type ContextActions } from "./ContextMenu";
import { downloadBlob, FILE_EXT, MAX_FILE_BYTES, parseBoardFile, referencedPictures, safeFileName, serializeBoard } from "../engine/file";
import { boardMedia } from "@open-board/schema/engage";
import { StyleBar } from "./StyleBar";
import { ContextBar } from "./contextbar/ContextBar";
import { Toolbar } from "./Toolbar";
import { FlowPlayerBar } from "./FlowPlayerBar";
import { ShapesPanel } from "./ShapesPanel";
import { TopBar, type MenuActions } from "./TopBar";
import { FollowBanner } from "./Collab";
import { LiveSync } from "../../sync/live";
import { bindPresence } from "../../sync/bind";
import { useAction, useUi } from "./useEditor";
import { Toast } from "./Toast";
import { openTour, useTour } from "../tutorial/route";
import { tutorialProgress } from "../tutorial/progress";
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
import { ShortcutsPanel, useShortcutsPanel } from "./Shortcuts";
import type { ActionId, KeyGroup } from "@open-board/schema/keymap";
import { isRebound, keyOverrideConflicts } from "../engine/keymap";
// Loads this device's custom keys before the first key press.
import "../prefs/keyOverrides";
import { CommandBarHost, OPEN_COMMAND_BAR } from "./commandbar/CommandBarHost";
import { IntroDialog } from "./IntroDialog";
import { DefaultStylesDialog } from "./DefaultStylesDialog";
import { usePrefs } from "./TopBar";
import type { BoardIcon, StyleDefaults } from "@open-board/schema";
import { installChrome } from "./themeChrome";
import { setRankAnimEnabled } from "../../engage/kinds/ranking/rankAnim";
import { VersionHistory } from "../versions/history";
import { HistoryMode, NameVersionDialog, versionErrorText } from "./VersionHistory";
import { getDefaultThemeId, markFreshBoard, takeFreshBoard } from "./themePrefs";

installChrome();

let clashWarned = false;
/** Once per session: custom keys that clash with other keys (plan 01b §3.5). */
function warnKeyClashes(ed: Editor) {
  if (clashWarned) return;
  const ids = new Set(keyOverrideConflicts().flatMap(([a, b]) => [a, b]).filter((id) => isRebound(id as ActionId)));
  if (!ids.size) return;
  clashWarned = true;
  const n = ids.size;
  ed.toast(`${n} custom shortcut${n === 1 ? "" : "s"} clash with other keys. Open Settings > Advanced.`);
}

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

/** The practice board loads on demand: the board route never pulls in the tutorial code. */
const TutorialBoard = lazy(() => import("../tutorial/TutorialBoard"));
const isLessonId = (id: string) => !!getLessonText(id);

export function App() {
  const tour = useTour(isLessonId);
  if (tour) {
    return (
      <Suspense fallback={null}>
        <TutorialBoard tour={tour} />
      </Suspense>
    );
  }
  return <BoardRoute />;
}

/** First core lesson not done yet, or the lesson list. */
function firstLesson(): string {
  const done = tutorialProgress.get().done;
  return LESSONS.find((l) => l.group === "basics" && !done.includes(l.id))?.id ?? TUTORIAL_MENU;
}

/** Opens the tutorial; a new tab while presenting or recording, so this board stays mounted. */
function startTutorial(id: string, session: { s: BoardSession; rec: ScreenRecorder } | null) {
  const busy = !!session && (session.s.getView().presenting || session.rec.getState().status !== "idle");
  openTour(id, { newTab: busy });
}

function BoardRoute() {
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
    warnKeyClashes(ed);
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

  const [shortcuts, setShortcuts] = useShortcutsPanel(editor);

  const [defaultStyles, setDefaultStyles] = useState(false);
  const p = usePrefs();
  const sessionRef = useRef(session);
  sessionRef.current = session;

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
      showShortcuts: (opts?: { group?: KeyGroup; customize?: boolean }) => setShortcuts(opts ?? {}),
      showCommandBar: () => window.dispatchEvent(new Event(OPEN_COMMAND_BAR)),
      startTutorial: () => startTutorial(TUTORIAL_MENU, sessionRef.current),
      showDefaultStyles: () => setDefaultStyles(true),
      showHistory: () => setHistoryOpen(true),
      nameVersion: () => setNaming(true),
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
      exportSvg: async () => {
        const svg = await exportSvg(editor, scope());
        if (!svg) return editor.toast("Nothing to export yet.");
        downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${baseName()}.svg`);
      },
    };
  }, [editor]);

  // S toggles the shapes panel (when the board has focus).
  useAction(editor, "view.shapesPanel", () => toggleShapesPanel());

  /**
   * Drops on the board: a shape from the panel, SVG files (placed), a pack/folder/zip (imported),
   * or a link (from the address bar or a page), which becomes an embed card at the drop point.
   */
  const onDragOver = useCallback((e: React.DragEvent) => {
    const types = e.dataTransfer.types;
    if (types.includes(PACK_DRAG_TYPE) || types.includes("Files") || types.includes("text/uri-list")) {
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
    if (!e.dataTransfer.types.includes("Files")) {
      if (e.defaultPrevented) return; // handled by the editor (shape panel drag)
      const list = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
      const first = list.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
      const ref = first ? embedRefFromText(first) : null;
      // dragover accepted the link, so always claim the drop: otherwise Firefox navigates the tab to it.
      if (ref || e.dataTransfer.types.includes("text/uri-list")) e.preventDefault();
      if (ref) editor.insertEmbed(ref, at);
      return;
    }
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

  // Ctrl/Cmd+S saves the native file; "?" (F1, Ctrl/Cmd+/) toggles the shortcuts list.
  useAction(editor, "view.shortcuts", () => setShortcuts(shortcuts ? false : {}));
  useAction(editor, "file.save", () => {
    if (!actions || historyOpen) return false;
    actions.saveFile();
  });
  useAction(editor, "file.nameVersion", () => {
    if (!actions || historyOpen) return false;
    actions.nameVersion();
  });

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
          <FlowPlayerBar editor={editor} />
          <ShapesPanel editor={editor} />
          <CommentsLayer editor={editor} live={live} comments={comments} />
          <EmptyState editor={editor} onOpen={actions.openFile} onLearn={() => startTutorial(firstLesson(), session)} />
          {contextActions && <ContextMenu editor={editor} actions={contextActions} />}
          <Toast editor={editor} />
          {p.minimap && <Minimap editor={editor} />}
          {shortcuts && <ShortcutsPanel editor={editor} focusGroup={shortcuts.group} focusSeq={shortcuts.seq} customize={shortcuts.customize} onClose={() => setShortcuts(false)} />}
          <CommandBarHost editor={editor} />
          <IntroDialog onTour={() => startTutorial(firstLesson(), session)} />
          {defaultStyles && <DefaultStylesDialog editor={editor} onClose={() => setDefaultStyles(false)} />}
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

export function EmptyState({ editor, onOpen, onLearn }: { editor: Editor; onOpen: () => void; onLearn: () => void }) {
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
        <button className="ob-pill" onClick={onLearn}>Learn the basics</button>
        <button className="ob-pill" onClick={onOpen}>Open file</button>
        <button className="ob-pill ob-pill-primary" onClick={() => setDismissed(true)}>Start blank</button>
      </div>
    </div>
  );
}

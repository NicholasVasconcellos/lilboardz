import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBoardId, type AnyRecord } from "@open-board/schema";
import { BoardStore } from "../store";
import { Editor } from "../engine/editor";
import { exportPng, exportSvg } from "../engine/export";
import { downloadBlob, FILE_EXT, MAX_FILE_BYTES, parseBoardFile, safeFileName, serializeBoard } from "../engine/file";
import { StyleBar } from "./StyleBar";
import { Toolbar } from "./Toolbar";
import { TopBar, type MenuActions } from "./TopBar";
import { useUi } from "./useEditor";

const BOARD_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** Board id from the URL hash; creates one (replacing the hash) when missing. */
export function readBoardId(): string {
  const h = decodeURIComponent(location.hash.slice(1));
  if (BOARD_ID.test(h)) return h;
  const id = createBoardId();
  history.replaceState(null, "", `${location.pathname}${location.search}#${id}`);
  return id;
}

/** Records waiting to be loaded into a freshly created board (Open file). */
let pendingImport: { boardId: string; name: string; records: AnyRecord[] } | null = null;

export function App() {
  const [boardId, setBoardId] = useState(readBoardId);
  useEffect(() => {
    const on = () => setBoardId(readBoardId());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return <Board key={boardId} boardId={boardId} />;
}

function Board({ boardId }: { boardId: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);

  useEffect(() => {
    const store = new BoardStore(boardId);
    const ed = new Editor(store, stageRef.current!);
    setEditor(ed);
    const pending = pendingImport?.boardId === boardId ? pendingImport : null;
    if (pending) {
      pendingImport = null;
      void store.whenLoaded.then(() => {
        store.transact(() => {
          store.put(pending.records);
          if (pending.name) store.setName(pending.name);
        });
        store.undoManager.clear();
        ed.zoomToFit();
      });
    }
    if (import.meta.env.DEV) (window as unknown as { __editor: Editor }).__editor = ed;
    return () => {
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
      pendingImport = { boardId: id, name: parsed.name, records: parsed.records };
      location.hash = id;
    } catch (err) {
      editor.toast(err instanceof Error ? err.message : "Can't open this file.");
    }
  }, [editor]);

  const actions = useMemo<MenuActions | null>(() => {
    if (!editor) return null;
    const { store } = editor;
    const baseName = () => safeFileName(store.getName());
    const scope = () => (editor.selection.size ? [...editor.selection] : null);
    return {
      newBoard: () => {
        location.hash = createBoardId();
      },
      openFile: () => fileRef.current?.click(),
      saveFile: () => {
        const json = serializeBoard(store.getName(), store.all());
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

  // Ctrl/Cmd+S saves the native file.
  useEffect(() => {
    if (!actions) return;
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        actions.saveFile();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [actions]);

  return (
    <div className="ob-root">
      <div className="ob-stage" ref={stageRef} />
      {editor && actions && (
        <>
          <TopBar editor={editor} actions={actions} />
          <StyleBar editor={editor} />
          <Toolbar editor={editor} />
          <EmptyState editor={editor} onOpen={actions.openFile} />
          <Toast editor={editor} />
        </>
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

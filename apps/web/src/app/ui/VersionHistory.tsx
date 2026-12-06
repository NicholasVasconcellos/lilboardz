/**
 * Version history mode: a read-only preview of a past version over the whole screen,
 * the version list on the right and a banner to restore. The live editor is suspended
 * meanwhile; the preview runs its own read-only Editor over a throwaway store.
 * Names and authors come from the shared doc: rendered only as React text.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { MAX_NAMED_VERSIONS, MAX_UNNAMED_VERSIONS, MAX_VERSION_NAME, restorePlan, type VersionContent, type VersionHeader } from "@open-board/schema/versions";
import type { Author } from "@open-board/schema/collab";
import { BoardStore } from "../store/store";
import { Editor } from "../engine/editor";
import { partialPlan, type VersionHistory } from "../versions/history";
import { dayLabel, formatDateTime, formatTime, groupVersions, versionLabel, type VersionRow } from "../versions/group";
import { Icon } from "./icons";

type SaveFailure = "empty" | "duplicate" | "too_big" | "too_many_named" | "full" | "not_found";

/** What to tell the user when saving or naming a version fails. */
export function versionErrorText(reason: SaveFailure): string {
  switch (reason) {
    case "too_big":
      return "This board is too big to keep a shared version";
    case "too_many_named":
      return `${MAX_NAMED_VERSIONS} named versions is the limit. Remove a name from an old one`;
    case "full":
      return "Version history is full";
    case "not_found":
      return "This version isn't in the history anymore";
    default:
      return "Couldn't save this version";
  }
}

function useVersions(history: VersionHistory): VersionHeader[] {
  return useSyncExternalStore(history.subscribe, history.getList);
}

// ===================================================================
// Name dialog
// ===================================================================
export function NameVersionDialog({
  title, initial = "", onSave, onClose,
}: {
  title: string;
  initial?: string;
  /** Returns an error message, or null when saved. */
  onSave(name: string): string | null;
  onClose(): void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    inputRef.current?.select();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("keydown", esc, true);
      prev?.focus?.();
    };
  }, [onClose]);
  const clean = name.trim();
  return (
    <div className="ob-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="ob-island ob-dialog ob-ver-dialog" role="dialog" aria-modal="true" aria-labelledby="ob-ver-name-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (!clean && !initial) return;
          const err = onSave(clean);
          if (err) setError(err);
          else onClose();
        }}
      >
        <div className="ob-dialog-head">
          <h2 id="ob-ver-name-title">{title}</h2>
          <button type="button" className="ob-btn ob-btn-sm" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <input
          ref={inputRef} className="ob-input" value={name} maxLength={MAX_VERSION_NAME} placeholder="Version name"
          aria-label="Version name" aria-invalid={!!error} aria-describedby={error ? "ob-ver-name-error" : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        {error && <p id="ob-ver-name-error" className="ob-ver-error" role="alert">{error}</p>}
        <p className="ob-pop-help">Named versions are kept until the name is removed. Everyone with the link can see them.</p>
        <div className="ob-ver-actions">
          <button type="button" className="ob-pill" onClick={onClose}>Cancel</button>
          <button type="submit" className="ob-pill ob-pill-primary" disabled={!clean && !initial}>Save</button>
        </div>
      </form>
    </div>
  );
}

// ===================================================================
// Confirm dialog
// ===================================================================
function ConfirmRestore({ onRestore, onClose }: { onRestore(): void; onClose(): void }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    btnRef.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onClose]);
  return (
    <div className="ob-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ob-island ob-dialog ob-ver-dialog" role="alertdialog" aria-modal="true" aria-labelledby="ob-ver-confirm">
        <h2 id="ob-ver-confirm">Restore the board to this version?</h2>
        <p className="ob-pop-help">Everyone will see the change. The board as it is now is saved in the history first, and you can undo.</p>
        <div className="ob-ver-actions">
          <button className="ob-pill" onClick={onClose}>Cancel</button>
          <button ref={btnRef} className="ob-pill ob-pill-primary" onClick={onRestore}>Restore</button>
        </div>
      </div>
    </div>
  );
}

// ===================================================================
// Rows
// ===================================================================
function Editors({ people }: { people: readonly Author[] }) {
  if (!people.length) return null;
  const shown = people.slice(0, 3);
  return (
    <span className="ob-ver-editors">
      {shown.map((p) => (
        <span key={p.key} className="ob-ver-person">
          <span className="ob-ver-dot" style={{ background: p.color }} aria-hidden="true" />
          {p.name}
          {p.isAgent && <span className="ob-ver-ai" title="AI assistant">AI</span>}
        </span>
      ))}
      {people.length > shown.length && <span className="ob-ver-person">+{people.length - shown.length}</span>}
    </span>
  );
}

const editorsOf = (h: VersionHeader): Author[] => (h.editors?.length ? h.editors : [h.by]);

function VersionItem({
  h, selected, menuOpen, onSelect, onMenu, onRename, onRemoveName, onRestore, nested,
}: {
  h: VersionHeader;
  selected: boolean;
  menuOpen: boolean;
  nested?: boolean;
  onSelect(): void;
  onMenu(open: boolean): void;
  onRename(): void;
  onRemoveName(): void;
  onRestore(): void;
}) {
  const close = () => onMenu(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // The list scrolls: bring a menu opened near the bottom into view.
  useEffect(() => {
    if (menuOpen) menuRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [menuOpen]);
  return (
    <div className={`ob-ver-row${nested ? " is-nested" : ""}`}>
      <button className="ob-ver-main" aria-current={selected ? "true" : undefined} onClick={onSelect}>
        <span className="ob-ver-time">{formatTime(h.at)}</span>
        <span className={h.name ? "ob-ver-title is-named" : "ob-ver-title"}>{versionLabel(h)}</span>
        <Editors people={editorsOf(h)} />
      </button>
      <div className="ob-cmt-menu-wrap">
        <button
          className="ob-cmt-icon ob-ver-more" aria-label={`Actions for ${versionLabel(h)}`} title="More" aria-haspopup="menu" aria-expanded={menuOpen}
          onClick={() => onMenu(!menuOpen)}
        >
          <Icon name="more" size={18} />
        </button>
        {menuOpen && (
          <div
            ref={menuRef} className="ob-cmt-menu" role="menu" aria-label="Version actions"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                close();
              }
            }}
          >
            <button role="menuitem" autoFocus onClick={() => { close(); onRename(); }}>{h.name ? "Rename" : "Name this version"}</button>
            {h.name && <button role="menuitem" onClick={() => { close(); onRemoveName(); }}>Remove name</button>}
            <button role="menuitem" onClick={() => { close(); onRestore(); }}>Restore this version</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function VersionPanel({
  history, selected, onSelect, onRestore, onRename, onClose, toast,
}: {
  history: VersionHistory;
  /** null = current version. */
  selected: string | null;
  onSelect(id: string | null): void;
  onRestore(id: string): void;
  onRename(h: VersionHeader): void;
  onClose(): void;
  toast(msg: string): void;
}) {
  const list = useVersions(history);
  const [namedOnly, setNamedOnly] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const sections = useMemo(() => groupVersions(list, { namedOnly }), [list, namedOnly]);
  const now = Date.now();

  const item = (h: VersionHeader, nested = false) => (
    <VersionItem
      key={h.id} h={h} nested={nested} selected={selected === h.id} menuOpen={menu === h.id}
      onSelect={() => onSelect(h.id)}
      onMenu={(o) => setMenu(o ? h.id : null)}
      onRename={() => onRename(h)}
      onRemoveName={() => {
        const r = history.rename(h.id, "");
        if (!r.ok) toast(versionErrorText(r.reason));
      }}
      onRestore={() => onRestore(h.id)}
    />
  );
  const row = (r: VersionRow) => {
    if (r.type === "version") return item(r.header);
    const key = r.headers[0]!.id;
    const expanded = open.has(key);
    const n = r.headers.length;
    return (
      <div key={`g:${key}`} className="ob-ver-group">
        <button
          className="ob-ver-expand" aria-expanded={expanded}
          onClick={() => setOpen((s) => {
            const next = new Set(s);
            if (expanded) next.delete(key);
            else next.add(key);
            return next;
          })}
        >
          <Icon name={expanded ? "chevron-down" : "chevron"} size={16} />
          {expanded ? "Hide" : `${n} more ${n === 1 ? "autosave" : "autosaves"}`}
        </button>
        {expanded && r.headers.map((h) => item(h, true))}
      </div>
    );
  };

  return (
    <aside className="ob-island ob-ver-panel" aria-label="Version history">
      <div className="ob-cmt-phead">
        <h2 className="ob-cmt-ptitle">Version history</h2>
        <button className="ob-cmt-icon" title="Close · Esc" aria-label="Close version history" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      <button className="ob-ver-toggle" role="switch" aria-checked={namedOnly} onClick={() => setNamedOnly(!namedOnly)}>
        Only named versions
        <span className="ob-switch" aria-hidden="true" />
      </button>
      <div className="ob-ver-list">
        <div className="ob-ver-row">
          <button className="ob-ver-main" aria-current={selected === null ? "true" : undefined} onClick={() => onSelect(null)}>
            <span className="ob-ver-time">Now</span>
            <span className="ob-ver-title is-named">Current version</span>
          </button>
        </div>
        {sections.map((s) => (
          <section key={s.day} className="ob-ver-day">
            <h3>{dayLabel(s.day, now)}</h3>
            {s.rows.map(row)}
          </section>
        ))}
        {!sections.length && (
          <p className="ob-ver-empty">
            {namedOnly ? "No named versions yet." : "No versions yet. The board saves one about every 30 minutes while people edit."}
          </p>
        )}
      </div>
      <p className="ob-ver-foot">
        Keeps the last {MAX_UNNAMED_VERSIONS} autosaves and {MAX_NAMED_VERSIONS} named versions. Saved with the board and shared with everyone who has the link.
      </p>
    </aside>
  );
}

// ===================================================================
// Banner
// ===================================================================
export function PreviewBanner({ header, onBack, onRestore }: { header: VersionHeader | null; onBack(): void; onRestore(): void }) {
  return (
    <div className="ob-island ob-ver-banner" role="region" aria-label="Version preview">
      <button className="ob-pill ob-ver-back" onClick={onBack}>
        <Icon name="left" size={18} />
        Back
      </button>
      <span className="ob-ver-info">
        {header ? (
          <>
            <strong>{versionLabel(header)}</strong>
            <span className="ob-ver-when">{formatDateTime(header.at)}</span>
            <Editors people={editorsOf(header)} />
          </>
        ) : (
          <strong>Current version</strong>
        )}
      </span>
      <button className="ob-pill ob-pill-primary" disabled={!header} onClick={onRestore}>Restore this version</button>
    </div>
  );
}

// ===================================================================
// History mode
// ===================================================================
/** How often "Current version" follows live edits while it's previewed. */
export const LIVE_PREVIEW_MS = 250;

export function HistoryMode({ editor, history, onExit }: { editor: Editor; history: VersionHistory; onExit(): void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Editor | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<VersionHeader | null>(null);
  const list = useVersions(history);
  const toast = useCallback((msg: string) => editor.toast(msg), [editor]);

  // Suspend the live editor and mount a read-only one over a throwaway store.
  useEffect(() => {
    editor.setSuspended(true);
    const store = new BoardStore("version-preview", { persist: false });
    const ed = new Editor(store, stageRef.current!, { readOnly: true });
    // Hide what the live board hides (private mode), following changes while history is open.
    if (editor.hidden) ed.setHidden(editor.hidden);
    const offHidden = editor.subscribeHidden(() => ed.setHidden(editor.hidden));
    const camera = { ...editor.camera };
    void store.whenLoaded.then(() => {
      if (!store.doc.isDestroyed) ed.setCamera(camera);
    });
    setPreview(ed);
    return () => {
      offHidden();
      setPreview(null);
      ed.destroy();
      store.destroy();
      editor.setSuspended(false);
    };
  }, [editor]);

  /** Put `content` in the preview, changing only what differs (the camera stays put). */
  const show = useCallback((id: string | null): boolean => {
    if (!preview) return false;
    let content: VersionContent;
    if (id === null) content = history.current();
    else {
      try {
        content = history.read(id);
      } catch {
        toast("This version can't be opened");
        return false;
      }
    }
    const s = preview.store;
    s.restore(restorePlan(s.all(), s.metaSnapshot(), content));
    s.undoManager.clear();
    return true;
  }, [preview, history, toast]);

  const select = useCallback((id: string | null) => {
    if (show(id)) setSelected(id);
  }, [show]);

  // First show, and keep "Current version" live while it's selected. Live edits refresh it
  // at most every LIVE_PREVIEW_MS, diffing only the records they touched.
  useEffect(() => {
    if (!preview) return;
    if (selected !== null) return;
    show(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let changed = new Set<string>();
    const off = editor.store.subscribe((c) => {
      for (const set of [c.added, c.updated, c.removed]) for (const id of set) changed.add(id);
      timer ??= setTimeout(() => {
        timer = undefined;
        const ids = changed;
        changed = new Set();
        const s = preview.store;
        s.restore(partialPlan(editor.store, s, ids));
        s.undoManager.clear();
      }, LIVE_PREVIEW_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [preview, selected, editor, show]);

  // The selected version was pruned (or removed by a peer): back to the current version.
  useEffect(() => {
    if (selected !== null && !list.some((h) => h.id === selected)) select(null);
  }, [list, selected, select]);

  // Esc leaves (dialogs and menus catch it first).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onExit();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onExit]);

  const restore = (id: string) => {
    const at = list.find((h) => h.id === id)?.at;
    const r = history.restore(id);
    setConfirm(null);
    if (!r.ok) {
      toast(r.reason === "same" ? "The board already matches this version" : "This version can't be opened");
      return;
    }
    let msg = at === undefined ? "Restored the version" : `Restored the version from ${formatDateTime(at)}`;
    if (!r.savedBefore) msg += ". Version history had no room for a copy of how it was";
    if (r.left) msg += `. ${r.left === 1 ? "One item was" : `${r.left} items were`} left out`;
    editor.setSelection([]);
    onExit();
    toast(msg);
  };

  const header = selected === null ? null : list.find((h) => h.id === selected) ?? null;

  return (
    <>
      <div className="ob-stage ob-ver-stage" ref={stageRef} />
      <PreviewBanner header={header} onBack={onExit} onRestore={() => header && setConfirm(header.id)} />
      <VersionPanel
        history={history} selected={selected} onSelect={select} onRestore={(id) => setConfirm(id)}
        onRename={(h) => setRenaming(h)} onClose={onExit} toast={toast}
      />
      {confirm && <ConfirmRestore onRestore={() => restore(confirm)} onClose={() => setConfirm(null)} />}
      {renaming && (
        <NameVersionDialog
          title={renaming.name ? "Rename version" : "Name this version"}
          initial={renaming.name ?? ""}
          onClose={() => setRenaming(null)}
          onSave={(name) => {
            const r = history.rename(renaming.id, name);
            return r.ok ? null : versionErrorText(r.reason);
          }}
        />
      )}
    </>
  );
}

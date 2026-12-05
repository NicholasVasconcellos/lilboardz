/**
 * Collapsible left sidebar: this browser's boards (recent, starred, all, search) and spaces.
 * Boards live only on this device (IndexedDB) plus peers; the list is the local library.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createBoardId, createSpace, deleteSpace, displayName, moveBoard, parseBoardIcon, queryBoards, removeBoard,
  renameBoard, renameSpace, starBoard, type LibraryBoard, type Space,
} from "@open-board/schema";
import { APP_NAME } from "../../config";
import type { Editor } from "../engine/editor";
import { deleteLocalBoard, library, renameClosedBoard } from "../store/library";
import type { LiveSync } from "../../sync/live";
import { cleanName, MAX_USER_NAME } from "../../sync/presence";
import { Avatar, useLive } from "./Collab";
import { Icon } from "./icons";
import { BoardIconGlyph } from "./boardIcons";
import { markFreshBoard } from "./themePrefs";

/**
 * Boards deleted while open. Until the open board is torn down, its library tracking
 * (App's trackInLibrary) can still see a meta change and list it again; keep such
 * entries out. Cleared once the board is left (or deliberately reopened).
 */
const leaving = new Set<string>();
let leavingGuard: (() => void) | null = null;
const LEAVE_GRACE_MS = 2000;

export function forgetOpenBoard(id: string) {
  const lib = library();
  leaving.add(id);
  leavingGuard ??= lib.subscribe(() => {
    const back = [...leaving].filter((r) => lib.get().boards.some((b) => b.id === r));
    if (back.length) lib.update((l) => back.reduce((acc, r) => removeBoard(acc, r), l));
  });
  const onHash = () => {
    window.removeEventListener("hashchange", onHash);
    // Reopened on purpose: track it normally. Otherwise stop once the old board has unmounted.
    if (location.hash.slice(1) === id) done();
    else setTimeout(done, LEAVE_GRACE_MS);
  };
  const done = () => {
    leaving.delete(id);
    if (!leaving.size && leavingGuard) {
      leavingGuard();
      leavingGuard = null;
    }
  };
  window.addEventListener("hashchange", onHash);
}

type View = { kind: "home" | "starred" | "browse" | "search" } | { kind: "space"; id: string };

export function useLibrary() {
  const lib = library();
  return useSyncExternalStore(lib.subscribe, lib.get);
}

/** Inline text field that commits on Enter/blur and cancels on Escape. */
function InlineEdit({ value, label, onDone }: { value: string; label: string; onDone: (v: string | null) => void }) {
  const [draft, setDraft] = useState(value);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="ob-input ob-side-edit"
      aria-label={label}
      value={draft}
      maxLength={200}
      autoFocus
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(draft);
        if (e.key === "Escape") finish(null);
        e.stopPropagation();
      }}
    />
  );
}

function BoardRow({ board, current, spaces, editor }: { board: LibraryBoard; current: boolean; spaces: Space[]; editor: Editor }) {
  const [menu, setMenu] = useState<null | "menu" | "confirm">(null);
  const [renaming, setRenaming] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const name = displayName(board);
  const icon = parseBoardIcon(board.icon);
  const rename = (v: string | null) => {
    setRenaming(false);
    if (v === null || v.trim() === board.name) return;
    library().update((l) => renameBoard(l, board.id, v));
    if (current) editor.store.setName(v.trim());
    else void renameClosedBoard(board.id, v.trim());
  };
  const remove = () => {
    setMenu(null);
    if (current) forgetOpenBoard(board.id);
    library().update((l) => removeBoard(l, board.id));
    // Leave the board first so its database closes, then delete this browser's copy.
    if (current) {
      const id = createBoardId();
      markFreshBoard(id); // new boards start with the user's default theme
      location.hash = id;
    }
    void deleteLocalBoard(board.id);
  };

  return (
    <li ref={ref} className="ob-side-board" aria-current={current ? "page" : undefined}>
      {renaming ? (
        <InlineEdit value={board.name} label="Board name" onDone={rename} />
      ) : (
        <a className="ob-side-link" href={`#${board.id}`} title={name}>
          <span className="ob-side-board-icon" aria-hidden="true">
            {icon ? <BoardIconGlyph id={icon} size={18} /> : <Icon name="board" size={18} />}
          </span>
          <span className="ob-side-board-name">{name}</span>
        </a>
      )}
      <button
        className="ob-side-icon"
        aria-label={board.starred ? `Unstar ${name}` : `Star ${name}`}
        aria-pressed={board.starred}
        title={board.starred ? "Unstar" : "Star"}
        onClick={() => library().update((l) => starBoard(l, board.id, !board.starred))}
      >
        <Icon name="star" size={16} filled={board.starred} />
      </button>
      <button
        className="ob-side-icon"
        aria-label={`More for ${name}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={() => setMenu(menu ? null : "menu")}
      >
        <Icon name="dots" size={18} />
      </button>
      {menu === "menu" && (
        <div className="ob-island ob-menu ob-side-menu" role="menu">
          <button role="menuitem" onClick={() => { setMenu(null); setRenaming(true); }}>Rename</button>
          <label className="ob-side-move">
            <span>Space</span>
            <select
              className="ob-input"
              value={board.spaceId ?? ""}
              onChange={(e) => {
                const v = e.target.value || null;
                library().update((l) => moveBoard(l, board.id, v));
                setMenu(null);
              }}
            >
              <option value="">No space</option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <hr />
          <button role="menuitem" className="ob-danger" onClick={() => setMenu("confirm")}>Delete…</button>
        </div>
      )}
      {menu === "confirm" && (
        <div className="ob-island ob-menu ob-side-menu" role="alertdialog" aria-label="Delete board">
          <p className="ob-pop-help">Delete “{name}” from this browser? People you shared it with keep their copy.</p>
          <div className="ob-welcome-actions">
            <button className="ob-pill" onClick={() => setMenu(null)}>Cancel</button>
            <button className="ob-pill ob-pill-danger" autoFocus onClick={remove}>Delete</button>
          </div>
        </div>
      )}
    </li>
  );
}

function SpaceRow({ space, active, onOpen }: { space: Space; active: boolean; onOpen: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (renaming) {
    return (
      <li className="ob-side-board">
        <InlineEdit
          value={space.name}
          label="Space name"
          onDone={(v) => {
            setRenaming(false);
            if (v !== null) library().update((l) => renameSpace(l, space.id, v));
          }}
        />
      </li>
    );
  }
  return (
    <li className="ob-side-board" aria-current={active ? "true" : undefined}>
      <button className="ob-side-link" onClick={onOpen} onDoubleClick={() => setRenaming(true)} title="Double-click to rename">
        <Icon name="folder" size={18} />
        <span className="ob-side-board-name">{space.name}</span>
      </button>
      {confirm ? (
        <>
          <button className="ob-side-icon ob-danger" onClick={() => library().update((l) => deleteSpace(l, space.id))}>Delete</button>
          <button className="ob-side-icon" aria-label="Keep space" onClick={() => setConfirm(false)}>
            <Icon name="close" size={16} />
          </button>
        </>
      ) : (
        <button className="ob-side-icon" aria-label={`Delete space ${space.name}`} title="Delete space (boards are kept)" onClick={() => setConfirm(true)}>
          <Icon name="trash" size={16} />
        </button>
      )}
    </li>
  );
}

function Profile({ live }: { live: LiveSync }) {
  const { me } = useLive(live);
  const [editing, setEditing] = useState(false);
  return (
    <div className="ob-side-profile">
      <Avatar user={me} size={34} />
      {editing ? (
        <input
          className="ob-input"
          aria-label="Your name"
          defaultValue={me.name}
          maxLength={MAX_USER_NAME}
          autoFocus
          onBlur={(e) => {
            const n = cleanName(e.target.value);
            if (n && n !== me.name) live.setUser({ ...me, name: n });
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(false);
            e.stopPropagation();
          }}
        />
      ) : (
        <button className="ob-side-link ob-side-me" onClick={() => setEditing(true)} title="Change your name">
          <span className="ob-side-board-name">{me.name}</span>
          <span className="ob-side-sub">Saved on this device</span>
        </button>
      )}
    </div>
  );
}

const TITLES = { home: "Recent", starred: "Starred", browse: "All boards", search: "Search" } as const;

export function Sidebar({ editor, live, boardId, onClose, onNewBoard }: {
  editor: Editor; live: LiveSync; boardId: string; onClose: () => void; onNewBoard: () => void;
}) {
  const lib = useLibrary();
  const [view, setView] = useState<View>({ kind: "home" });
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !(e.target instanceof HTMLInputElement) && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  // A deleted space can't stay selected.
  const space = view.kind === "space" ? lib.spaces.find((s) => s.id === view.id) : undefined;
  useEffect(() => {
    if (view.kind === "space" && !space) setView({ kind: "home" });
  }, [view, space]);

  const boards =
    view.kind === "space"
      ? queryBoards(lib, { spaceId: view.id, view: "all" })
      : view.kind === "search"
        ? query.trim() ? queryBoards(lib, { text: query, view: "all" }) : []
        : queryBoards(lib, { view: view.kind === "starred" ? "starred" : view.kind === "browse" ? "all" : "recent", limit: view.kind === "home" ? 30 : undefined });

  const nav = (kind: "home" | "starred" | "browse" | "search", icon: string, label: string) => (
    <button className="ob-side-nav" aria-current={view.kind === kind ? "true" : undefined} onClick={() => setView({ kind })}>
      <Icon name={icon} size={20} />
      {label}
    </button>
  );

  const title = view.kind === "space" ? (space?.name ?? "") : TITLES[view.kind];
  const empty =
    view.kind === "search"
      ? query.trim() ? "No boards match." : "Type to search your boards."
      : view.kind === "starred"
        ? "Star a board to pin it here."
        : view.kind === "space"
          ? "No boards here yet. Use ⋯ on a board to move it in."
          : "Boards you open on this device show up here.";

  return (
    <aside className="ob-island ob-sidebar" aria-label="Boards">
      <div className="ob-side-head">
        <button className="ob-btn ob-btn-sm" aria-label="Close sidebar" title="Close sidebar" onClick={onClose}>
          <Icon name="sidebar" />
        </button>
        <span className="ob-brand">{APP_NAME}</span>
        <button className="ob-btn ob-btn-sm ob-side-new" aria-label="New board" title="New board" onClick={onNewBoard}>
          <Icon name="plus" />
        </button>
      </div>

      <nav className="ob-side-navs">
        {nav("home", "home", "Home")}
        {nav("starred", "star", "Starred")}
        {nav("browse", "browse", "Browse")}
        {nav("search", "search", "Search")}
      </nav>

      <section className="ob-side-list" aria-label={title}>
        <h3 className="ob-side-h">{title}</h3>
        {view.kind === "search" && (
          <input
            className="ob-input"
            type="search"
            placeholder="Search boards"
            aria-label="Search boards"
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
        )}
        {boards.length ? (
          <ul className="ob-side-ul">
            {boards.map((b) => (
              <BoardRow key={b.id} board={b} current={b.id === boardId} spaces={lib.spaces} editor={editor} />
            ))}
          </ul>
        ) : (
          <p className="ob-pop-help ob-side-empty">{empty}</p>
        )}
      </section>

      <section className="ob-side-spaces" aria-label="Spaces">
        <div className="ob-side-h-row">
          <h3 className="ob-side-h">Spaces</h3>
          <button className="ob-side-icon" aria-label="Create space" title="Create space" onClick={() => setCreating(true)}>
            <Icon name="plus" size={18} />
          </button>
        </div>
        <ul className="ob-side-ul">
          {lib.spaces.map((s) => (
            <SpaceRow key={s.id} space={s} active={view.kind === "space" && view.id === s.id} onOpen={() => setView({ kind: "space", id: s.id })} />
          ))}
          {creating && (
            <li className="ob-side-board">
              <InlineEdit
                value=""
                label="New space name"
                onDone={(v) => {
                  setCreating(false);
                  if (!v?.trim()) return;
                  let made: Space | null = null;
                  library().update((l) => {
                    const r = createSpace(l, v);
                    made = r.space;
                    return r.library;
                  });
                  if (made) setView({ kind: "space", id: (made as Space).id });
                }}
              />
            </li>
          )}
        </ul>
        {!lib.spaces.length && !creating && (
          <p className="ob-pop-help">
            <button className="ob-link-btn" onClick={() => setCreating(true)}>Create a space</button> to group boards together.
          </p>
        )}
      </section>

      <Profile live={live} />
    </aside>
  );
}

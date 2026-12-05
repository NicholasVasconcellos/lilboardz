/**
 * Keyboard shortcuts side panel. Non-modal: the board stays usable while it is open.
 * Rows come from the keymap registry (packages/schema/src/keymap.ts), so the list
 * can't drift from what the keys do.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  KEY_GROUPS,
  chordParts,
  eventChord,
  formatChord,
  getBinding,
  searchKeymap,
  type ActionId,
  type KeyGroup,
  type KeyPlatform,
  type ShortcutRow,
} from "@open-board/schema/keymap";
import type { Editor } from "../engine/editor";
import { effectiveBinding, onKeyOverridesChange } from "../engine/keymap";
import { platform } from "../engine/platform";
import { shortcutSections } from "./shortcutSections";

export type ShortcutsPanelState = false | { group?: KeyGroup; seq?: number };

/**
 * Open state of the shortcuts panel. One right panel at a time: opening it closes
 * the Updates panel, and opening Updates closes it. Closing returns focus to the board.
 */
export function useShortcutsPanel(editor: Editor | null): [ShortcutsPanelState, (next: ShortcutsPanelState) => void] {
  const [state, setState] = useState<ShortcutsPanelState>(false);
  const seqRef = useRef(0);
  const set = useCallback((next: ShortcutsPanelState) => {
    if (next) editor?.setUpdatesOpen(false);
    else editor?.focus();
    // seq changes on every open request, so asking for the same group again re-focuses it.
    setState(next ? { ...next, seq: (seqRef.current += 1) } : false);
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    return editor.subscribeUi(() => {
      if (editor.getUi().updatesOpen) setState(false);
    });
  }, [editor]);
  return [state, set];
}

export interface ShortcutsPanelProps {
  editor: Editor;
  onClose(): void;
  /** Scroll this group into view and focus its heading (tutorial). */
  focusGroup?: KeyGroup;
  /** Changes on every open request, so the same group can be focused again. */
  focusSeq?: number;
}

/** A row's keys as <kbd> pieces, each chord its own group. */
function keyPieces(row: ShortcutRow, p: KeyPlatform): string[][] {
  const b = effectiveBinding(row.id as ActionId);
  const chords = (p === "mac" && b.mac) || b.keys || [];
  return chords.map((c) => chordParts(c, p));
}

function rowsFor(query: string, p: KeyPlatform, filter: ActionId[] | null): ShortcutRow[] {
  const rows = searchKeymap(filter ? "" : query, p);
  return filter ? rows.filter((r) => filter.includes(r.id as ActionId)) : rows;
}

export function ShortcutsPanel({ editor, onClose, focusGroup, focusSeq }: ShortcutsPanelProps) {
  const [query, setQuery] = useState("");
  const [p, setP] = useState<KeyPlatform>(platform);
  const [listening, setListening] = useState(false);
  const [pressed, setPressed] = useState<{ chord: string; ids: ActionId[] } | null>(null);
  const [, setTick] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  useEffect(() => onKeyOverridesChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    if (!focusGroup) searchRef.current?.focus({ preventScroll: true });
  }, [focusGroup]);
  useEffect(() => {
    if (!focusGroup) return;
    const h = bodyRef.current?.querySelector<HTMLElement>(`[data-group="${focusGroup}"] h3`);
    h?.scrollIntoView?.({ block: "start" });
    h?.focus({ preventScroll: true });
  }, [focusGroup, focusSeq]);

  // Press-a-key: the next key combo anywhere is captured, never run.
  useEffect(() => {
    if (!listening) return;
    return editor.keymap.intercept((e) => {
      if (e.key === "Escape") {
        setListening(false);
        return;
      }
      const chord = eventChord(e, platform());
      if (!chord) return; // lone modifier
      setPressed({ chord, ids: editor.keymap.resolve(e) });
    });
  }, [listening, editor]);

  const close = () => {
    onClose();
    editor.focus();
  };

  const filter = listening && pressed ? pressed.ids : null;
  const rows = useMemo(() => rowsFor(query, p, filter), [query, p, filter]);
  const extra = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shortcutSections()
      .map((s) => ({ s, rows: s.rows().filter((r) => !q || `${r.label} ${r.keys} ${r.when ?? ""}`.toLowerCase().includes(q)) }))
      .filter((x) => !filter && x.rows.length);
  }, [query, filter]);
  const count = rows.length + extra.reduce((n, x) => n + x.rows.length, 0);

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (query) setQuery("");
    else close();
  };

  return (
    <aside
      className="ob-island ob-kb-panel"
      aria-label="Keyboard shortcuts"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className="ob-kb-head">
        <h2>Keyboard shortcuts</h2>
        <div className="ob-kb-seg" role="group" aria-label="Show keys for">
          <button className="ob-btn ob-btn-sm" aria-pressed={p === "mac"} onClick={() => setP("mac")}>Mac</button>
          <button className="ob-btn ob-btn-sm" aria-pressed={p === "other"} onClick={() => setP("other")}>Windows & Linux</button>
        </div>
        <button className="ob-btn ob-btn-sm" aria-label="Close" title="Close" onClick={close}>✕</button>
      </div>
      <div className="ob-kb-search">
        <input
          ref={searchRef}
          type="search"
          aria-label="Search shortcuts"
          placeholder="Search shortcuts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
        />
        {!coarse && (
          <button
            className="ob-btn ob-btn-sm"
            aria-pressed={listening}
            onClick={() => {
              setPressed(null);
              setListening((v) => !v);
            }}
          >
            Press a key
          </button>
        )}
        <button
          className="ob-btn ob-btn-sm"
          onClick={() => {
            // Print the full list, not the current search.
            flushSync(() => {
              setQuery("");
              setListening(false);
              setPressed(null);
            });
            window.print();
          }}
        >
          Print
        </button>
      </div>
      {listening && (
        <p className="ob-kb-hint" aria-live="polite">
          {pressed
            ? pressed.ids.length
              ? `${formatChord(pressed.chord, p)}: ${pressed.ids.map((id) => getBinding(id).label).join(", ")}`
              : `${formatChord(pressed.chord, p)} isn't used.`
            : "Press any key combo. Esc to stop."}
        </p>
      )}
      <p className="ob-sr-only" aria-live="polite">{`${count} shortcut${count === 1 ? "" : "s"}`}</p>
      <div className="ob-kb-list" ref={bodyRef}>
        {count === 0 && !filter && <p className="ob-kb-empty">No shortcut matches. Try the action name, like "align".</p>}
        {KEY_GROUPS.map((g) => {
          const inGroup = rows.filter((r) => r.group === g);
          if (!inGroup.length) return null;
          return (
            <section key={g} data-group={g}>
              <h3 tabIndex={-1}>{g}</h3>
              <dl>
                {inGroup.map((r) => (
                  <div className="ob-kb-row" key={r.id}>
                    <dt>
                      {r.label}
                      {r.when && <span className="ob-kb-when"> {r.when}</span>}
                    </dt>
                    <dd>
                      {r.gesture ? (
                        <kbd>{r.gesture}</kbd>
                      ) : (
                        keyPieces(r, p).map((parts, i) => (
                          <span key={i}>
                            {i > 0 && <span className="ob-kb-or"> or </span>}
                            {parts.map((k, j) => <kbd key={j}>{k}</kbd>)}
                          </span>
                        ))
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
        {extra.map(({ s, rows: xs }) => (
          <section key={s.id} data-group={s.id}>
            <h3 tabIndex={-1}>{s.title}</h3>
            <dl>
              {xs.map((r) => (
                <div className="ob-kb-row" key={`${r.label}|${r.keys}`}>
                  <dt>
                    {r.label}
                    {r.when && <span className="ob-kb-when"> {r.when}</span>}
                  </dt>
                  <dd><kbd>{r.keys}</kbd></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </aside>
  );
}

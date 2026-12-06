/**
 * Keyboard shortcuts side panel. Non-modal: the board stays usable while it is open.
 * Rows come from the keymap registry (packages/schema/src/keymap.ts), so the list
 * can't drift from what the keys do.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import {
  KEY_GROUPS,
  chordParts,
  canRebind,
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
import { effectiveBinding, effectiveKeymap, keyOverrideConflicts, onKeyOverridesChange } from "../engine/keymap";
import { platform } from "../engine/platform";
import { keyOverridesStore } from "../prefs/keyOverrides";
import { RebindCell } from "./ShortcutRebind";
import { shortcutSections, shortcutSectionsVersion, subscribeShortcutSections } from "./shortcutSections";
import { emitTourSignal } from "../tutorial/signals";

export type ShortcutsPanelState = false | { group?: KeyGroup; seq?: number; customize?: boolean };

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
  /** Open in Customize mode (Settings > Advanced). */
  customize?: boolean;
}

/** A row's keys as <kbd> pieces, each chord its own group. */
function keyPieces(row: ShortcutRow, p: KeyPlatform): string[][] {
  const b = effectiveBinding(row.id as ActionId);
  const chords = (p === "mac" && b.mac) || b.keys || [];
  return chords.map((c) => chordParts(c, p));
}

function rowsFor(query: string, p: KeyPlatform, filter: ActionId[] | null): ShortcutRow[] {
  // Merged map, so search also finds custom keys.
  const rows = searchKeymap(filter ? "" : query, p, {}, effectiveKeymap());
  return filter ? rows.filter((r) => filter.includes(r.id as ActionId)) : rows;
}

/** id -> labels of the actions it clashes with (stale custom keys). */
function clashMap(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (a: string, b: string) => {
    const l = getBinding(b as ActionId).label;
    const xs = out.get(a) ?? [];
    if (!xs.includes(l)) out.set(a, [...xs, l]);
  };
  for (const [a, b] of keyOverrideConflicts()) {
    add(a, b);
    add(b, a);
  }
  return out;
}

export function ShortcutsPanel({ editor, onClose, focusGroup, focusSeq, customize: startCustomize }: ShortcutsPanelProps) {
  const [query, setQuery] = useState("");
  const [customize, setCustomize] = useState(!!startCustomize);
  const [confirmReset, setConfirmReset] = useState(false);
  const [tick, setTick] = useState(0);
  const [pChoice, setP] = useState<KeyPlatform>(platform);
  // Custom keys are recorded on this keyboard, so Customize shows this device's keys.
  const p = customize ? platform() : pChoice;
  const [listening, setListening] = useState(false);
  const [pressed, setPressed] = useState<{ chord: string; ids: ActionId[] } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  useEffect(() => onKeyOverridesChange(() => setTick((t) => t + 1)), []);
  useEffect(() => emitTourSignal("shortcuts-open"), []);
  useEffect(() => {
    if (startCustomize) setCustomize(true);
  }, [startCustomize, focusSeq]);
  useEffect(() => {
    if (customize) setListening(false);
    setConfirmReset(false);
  }, [customize]);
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
      // Hidden per-direction entries (Nudge left, Fast build right...) show as their combined row.
      const ids = editor.keymap.resolve(e).map((id) => (getBinding(id).shownAs ?? id) as ActionId);
      setPressed({ chord, ids: [...new Set(ids)] });
    });
  }, [listening, editor]);

  const close = () => {
    onClose();
    editor.focus();
  };

  const filter = listening && pressed ? pressed.ids : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => rowsFor(query, p, filter), [query, p, filter, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const clashes = useMemo(clashMap, [tick]);
  const changed = keyOverridesStore.count();
  const sectionsVer = useSyncExternalStore(subscribeShortcutSections, shortcutSectionsVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const extra = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shortcutSections()
      .map((s) => ({ s, rows: s.rows().filter((r) => !q || `${r.label} ${r.keys} ${r.when ?? ""}`.toLowerCase().includes(q)) }))
      .filter((x) => !filter && x.rows.length);
  }, [query, filter, sectionsVer]);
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
          <button className="ob-btn ob-btn-sm" aria-pressed={p === "mac"} disabled={customize} onClick={() => setP("mac")}>Mac</button>
          <button className="ob-btn ob-btn-sm" aria-pressed={p === "other"} disabled={customize} onClick={() => setP("other")}>Windows & Linux</button>
        </div>
        <button className="ob-btn ob-btn-sm" aria-pressed={customize} onClick={() => setCustomize((v) => !v)}>Customize</button>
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
        {!coarse && !customize && (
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
        {!customize && <button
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
        </button>}
      </div>
      {customize && (
        <div className="ob-kb-custom">
          {confirmReset ? (
            <p className="ob-kb-msg" role="group" aria-label="Reset all shortcuts">
              {`Reset ${changed} shortcut${changed === 1 ? "" : "s"} to the defaults?`}{" "}
              <button
                className="ob-btn ob-btn-sm"
                autoFocus
                onClick={() => {
                  keyOverridesStore.resetAll();
                  setConfirmReset(false);
                }}
              >
                Reset
              </button>
              <button className="ob-btn ob-btn-sm" onClick={() => setConfirmReset(false)}>Cancel</button>
            </p>
          ) : (
            <p className="ob-kb-hint">
              {changed ? `${changed} changed` : "Click a shortcut to change it. Saved on this device only."}{" "}
              <button className="ob-btn ob-btn-sm" disabled={!changed} onClick={() => setConfirmReset(true)}>Reset all</button>
            </p>
          )}
        </div>
      )}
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
                      {customize && !r.gesture && canRebind(getBinding(r.id as ActionId)) ? (
                        <RebindCell editor={editor} id={r.id as ActionId} label={r.label} clash={clashes.get(r.id)} />
                      ) : r.gesture ? (
                        <kbd>{r.gesture}</kbd>
                      ) : (
                        keyPieces(r, p).map((parts, i) => (
                          <span key={i}>
                            {i > 0 && <span className="ob-kb-or"> or </span>}
                            {parts.map((k, j) => <kbd key={j}>{k}</kbd>)}
                          </span>
                        ))
                      )}
                      {customize && !r.gesture && !canRebind(getBinding(r.id as ActionId)) && <span className="ob-kb-when"> Fixed</span>}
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

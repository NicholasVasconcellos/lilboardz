/**
 * Text command bar (`/` or `#` on the board): APG combobox with list autocomplete.
 * All text renders as React text nodes; command text reaches the board only through
 * the store's validation (textCommands.ts).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Vec } from "../../engine/camera";
import type { Editor } from "../../engine/editor";
import { planBox, runCommandLine } from "../../engine/textCommands";
import { initBar, reduceBar, type BarEvent, type BarKey, type BarState } from "./state";
import { loadRecent, pushRecent } from "./recent";

const KEYS = new Set<string>(["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"]);
let seq = 0;

export interface CommandBarProps {
  editor: Editor;
  /** Page point the result is centred on. */
  anchor: Vec;
  onClose(): void;
  /** Save run commands to this browser's recents. Default true; false on the tutorial practice board. */
  persistRecent?: boolean;
}

export function CommandBar({ editor, anchor, onClose, persistRecent = true }: CommandBarProps) {
  const [uid] = useState(() => `ob-cmd-${++seq}`);
  const recent = useRef(loadRecent());
  const [state, setState] = useState<BarState>(() => initBar(recent.current));
  const [runError, setRunError] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLSpanElement>(null);
  const errRef = useRef<HTMLSpanElement>(null);
  const [underline, setUnderline] = useState<{ left: number; width: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const dispatch = useCallback((e: BarEvent) => {
    const { state: next, effect } = reduceBar(stateRef.current, e, recent.current);
    stateRef.current = next;
    setState(next);
    if (e.type === "input") setRunError(null);
    if (!effect) return;
    if (effect.type === "close") closeRef.current();
    else if (effect.type === "run") {
      const r = runCommandLine(editor, effect.line, anchor);
      if (!r.ok) setRunError(r.message);
      else {
        if (persistRecent) pushRecent(r.command);
        closeRef.current();
      }
    }
  }, [editor, anchor, persistRecent]);

  // Focus the input on open; give focus back to the board on close.
  useEffect(() => {
    const el = inputRef.current;
    el?.focus();
    el?.setSelectionRange(1, 1);
    return () => {
      editor.setCommandGhost(null);
      editor.focus();
    };
  }, [editor]);

  // Clicking outside closes the bar.
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) closeRef.current();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []);

  // Ghost outline where the result will land.
  const bounds = state.completion.bounds;
  useEffect(() => {
    editor.setCommandGhost(bounds ? planBox(bounds, anchor) : null);
  }, [editor, anchor, bounds?.w, bounds?.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the DOM caret where the state put it (after accepting a completion).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el && document.activeElement === el && el.selectionStart !== state.caret) el.setSelectionRange(state.caret, state.caret);
  }, [state.line, state.caret]);

  const c = state.completion;
  const errors = runError ? [{ message: runError, start: 0, end: 0 }] : c.errors;
  const firstErr = c.errors[0];
  // Underline the first error's text: measure the text before it in a hidden mirror span.
  useLayoutEffect(() => {
    const el = inputRef.current, m = mirrorRef.current, er = errRef.current;
    if (!firstErr || !el || !m || !er || firstErr.end <= firstErr.start) {
      setUnderline(null);
      return;
    }
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    setUnderline({ left: pad + m.offsetWidth - el.scrollLeft, width: Math.max(4, er.offsetWidth) });
  }, [firstErr?.start, firstErr?.end, state.line]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!KEYS.has(e.key) || e.nativeEvent.isComposing) return;
    // Tab with nothing to accept still stays in the bar.
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    dispatch({ type: "key", key: e.key as BarKey });
  };
  const syncCaret = () => {
    const el = inputRef.current;
    if (el && el.selectionStart !== null) dispatch({ type: "caret", caret: el.selectionStart });
  };

  const listId = `${uid}-list`, liveId = `${uid}-live`;
  const sig = c.signature;
  const showList = state.listOpen && c.items.length > 0;
  const firstWarn = c.warnings[0];
  return (
    <div className="ob-island ob-cmd" ref={rootRef} onKeyDown={(e) => e.stopPropagation()}>
      <label htmlFor={`${uid}-input`} className="ob-sr-only">Board command</label>
      {sig && (
        <div className="ob-cmd-sig" aria-hidden="true">
          {sig.parts.map((p, i) => (
            <span key={i} className={i === sig.active ? "is-active" : undefined} aria-current={i === sig.active ? "true" : undefined}>{i > 1 ? ", " : i === 1 ? " " : ""}{p}</span>
          ))}
        </div>
      )}
      <div className="ob-cmd-field">
        <input
          id={`${uid}-input`}
          ref={inputRef}
          className="ob-cmd-input"
          role="combobox"
          aria-label="Board command"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && state.active >= 0 ? `${uid}-opt-${state.active}` : undefined}
          aria-describedby={liveId}
          aria-invalid={errors.length ? true : undefined}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={2000}
          value={state.line}
          onChange={(e) => dispatch({ type: "input", line: e.target.value, caret: e.target.selectionStart ?? e.target.value.length })}
          onKeyDown={onKeyDown}
          onKeyUp={syncCaret}
          onClick={syncCaret}
          onSelect={syncCaret}
        />
        {/* Hidden mirror for measuring the error underline position (text nodes only). */}
        <span className="ob-cmd-mirror" aria-hidden="true">
          <span ref={mirrorRef}>{firstErr ? state.line.slice(0, firstErr.start) : ""}</span>
          <span ref={errRef}>{firstErr ? state.line.slice(firstErr.start, firstErr.end) : ""}</span>
        </span>
        {underline && <span className="ob-cmd-underline" aria-hidden="true" style={{ left: underline.left, width: underline.width }} />}
      </div>
      <ul id={listId} role="listbox" aria-label="Commands" className="ob-cmd-list" hidden={!showList}>
        {showList && c.items.map((it, i) => (
          <li
            key={`${it.label}-${i}`}
            id={`${uid}-opt-${i}`}
            role="option"
            aria-selected={i === state.active}
            aria-disabled={it.disabled || undefined}
            className="ob-cmd-opt"
            onPointerDown={(e) => {
              e.preventDefault(); // keep focus in the input
              dispatch({ type: "pick", index: i });
            }}
          >
            <span className="ob-cmd-opt-label">{it.label}</span>
            {it.detail && <span className="ob-cmd-opt-detail">{it.detail}</span>}
            {it.hint && <span className="ob-cmd-opt-hint">{it.hint}</span>}
          </li>
        ))}
      </ul>
      <div id={liveId} className="ob-cmd-help" aria-live="polite">
        {sig && sig.active >= 0 && <span className="ob-sr-only">{`Argument: ${sig.parts[sig.active]}. `}</span>}
        {c.param && (
          <div className="ob-cmd-doc">
            <b>{c.param.name}</b>: {c.param.doc}{c.param.defaultDoc ? `. ${c.param.defaultDoc}` : ""}
          </div>
        )}
        {errors.length > 0 && (
          <div className="ob-cmd-err" key={`e${state.nudge}`}>
            <span aria-hidden="true">✕ </span><span className="ob-sr-only">Error: </span>{errors[0]!.message}
          </div>
        )}
        {!errors.length && firstWarn && (
          <div className="ob-cmd-warn">
            <span aria-hidden="true">⚠ </span><span className="ob-sr-only">Warning: </span>{firstWarn.message}
          </div>
        )}
        {!c.param && !errors.length && !firstWarn && c.phase === "name" && (
          <div className="ob-cmd-tip">Pick a command. Commas separate arguments; quote text to keep commas or words like "vertical".</div>
        )}
      </div>
    </div>
  );
}

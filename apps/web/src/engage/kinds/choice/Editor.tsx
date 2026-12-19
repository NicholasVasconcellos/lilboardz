/**
 * Editor fields for multiple choice (plan 02, 3.2). Option rows are edited locally so empty
 * rows can exist; the def is written once at least 2 options are filled.
 * While answers exist (`locked`), only option text and display fields change: answers store
 * option positions, so adding, removing, reordering or changing the limit needs Stop + Reset.
 */
import { useEffect, useId, useRef, useState } from "react";
import { cleanText } from "@open-board/schema/collab";
import {
  MAX_CHOICE_OPTIONS,
  MAX_CHOICE_OPTION_TEXT,
  MAX_CHOICE_VOTES,
  MIN_CHOICE_OPTIONS,
  type ChoiceDef,
} from "@open-board/schema/engage";
import type { KindEditorUI, KindEditorProps } from "../types";

const clean = (s: string) => cleanText(s, MAX_CHOICE_OPTION_TEXT);
const sameText = (rows: string[], def: ChoiceDef) => {
  const filled = rows.map(clean).filter(Boolean);
  return filled.length === def.options.length && filled.every((t, i) => t === def.options[i]!.text);
};

export function choiceDuplicate(rows: string[]): boolean {
  const seen = new Set<string>();
  for (const r of rows) {
    const t = clean(r).toLocaleLowerCase();
    if (!t) continue;
    if (seen.has(t)) return true;
    seen.add(t);
  }
  return false;
}

export const CHOICE_EDITOR_COPY = {
  tooFew: "Not saved: add at least 2 options. The card keeps its last saved options until then.",
  lockedCount: (n: number) => `Not saved: this activity has answers, so it needs all ${n} options filled.`,
} as const;

export function ChoiceEditor({ def: raw, onChange, locked = false }: KindEditorProps<ChoiceDef>) {
  // Stored defs may predate a default; fill them so every control has a value.
  const def: ChoiceDef = { ...raw, maxVotes: raw.maxVotes ?? 1, showAs: raw.showAs ?? "count", chart: raw.chart ?? "bars", options: raw.options ?? [] };
  const [rows, setRows] = useState<string[]>(() => def.options.map((o) => o.text));
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const uid = useId();

  // Follow outside changes (undo, another editor, MCP) unless they match what is typed here.
  useEffect(() => {
    setRows((r) => (sameText(r, def) ? r : def.options.map((o) => o.text)));
  }, [raw]);
  useEffect(() => {
    if (focusRow !== null) {
      inputs.current[focusRow]?.focus();
      setFocusRow(null);
    }
  }, [focusRow]);

  const filled = rows.map(clean).filter(Boolean);
  // Rows that can't be written (too few options, or a changed count while locked): say so plainly.
  const notSaved =
    filled.length < MIN_CHOICE_OPTIONS
      ? CHOICE_EDITOR_COPY.tooFew
      : locked && !sameText(rows, def)
        ? CHOICE_EDITOR_COPY.lockedCount(def.options.length)
        : null;
  const notSavedId = `${uid}-unsaved`;
  const limit = Math.max(1, Math.min(def.maxVotes, def.options.length));
  const multi = def.maxVotes > 1;

  /** Commit rows to the def when valid (and, when locked, when the option count is unchanged). */
  const commit = (next: string[], extra: Partial<ChoiceDef> = {}) => {
    setRows(next);
    const opts = next.map(clean).filter(Boolean).slice(0, MAX_CHOICE_OPTIONS);
    if (opts.length < MIN_CHOICE_OPTIONS) return;
    if (locked && opts.length !== def.options.length) return;
    const mv = extra.maxVotes ?? def.maxVotes;
    const d: ChoiceDef = { ...def, ...extra, options: opts.map((text) => ({ text })), maxVotes: mv > 1 ? Math.min(mv, opts.length) : 1 };
    if (JSON.stringify(d) !== JSON.stringify(def)) onChange(d);
  };
  const setRow = (i: number, v: string) => commit(rows.map((r, j) => (j === i ? v : r)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    commit(next);
    setFocusRow(j);
  };
  const add = () => {
    if (rows.length >= MAX_CHOICE_OPTIONS) return;
    commit([...rows, ""]);
    setFocusRow(rows.length);
  };
  const remove = (i: number) => commit(rows.filter((_, j) => j !== i));
  const set = (patch: Partial<ChoiceDef>) => {
    const d = { ...def, ...patch };
    if (d.maxVotes > 1 && d.chart === "donut") d.chart = "bars";
    onChange(d);
  };

  return (
    <>
      <span className="ob-pop-label" id={`${uid}-opts`}>Options</span>
      <ol className="ob-poll-edit ob-choice-edit" aria-labelledby={`${uid}-opts`}>
        {rows.map((r, i) => (
          <li key={i} className="ob-row">
            <input
              ref={(el) => {
                inputs.current[i] = el;
              }}
              className="ob-input ob-input-sm"
              aria-label={`Option ${i + 1}`}
              maxLength={MAX_CHOICE_OPTION_TEXT * 2}
              placeholder={`Option ${i + 1}`}
              value={r}
              aria-invalid={notSaved && !clean(r) ? true : undefined}
              aria-describedby={notSaved ? notSavedId : undefined}
              onChange={(e) => setRow(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && i === rows.length - 1 && !locked) {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <button type="button" className="ob-btn ob-btn-sm" aria-label={`Move option ${i + 1} up`} disabled={locked || i === 0} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button type="button" className="ob-btn ob-btn-sm" aria-label={`Move option ${i + 1} down`} disabled={locked || i === rows.length - 1} onClick={() => move(i, 1)}>
              ↓
            </button>
            {rows.length > MIN_CHOICE_OPTIONS && (
              <button type="button" className="ob-btn ob-btn-sm" aria-label={`Remove option ${i + 1}`} disabled={locked} onClick={() => remove(i)}>
                ×
              </button>
            )}
          </li>
        ))}
      </ol>
      {rows.length < MAX_CHOICE_OPTIONS && (
        <button type="button" className="ob-pill ob-pill-sm" disabled={locked} onClick={add}>
          + Add option
        </button>
      )}
      {notSaved && (
        <p id={notSavedId} className="ob-engage-error" role="alert">
          {notSaved}
        </p>
      )}
      {choiceDuplicate(rows) && <p className="ob-pop-help" role="note">Two options are the same.</p>}
      {locked && (
        <p className="ob-pop-help" role="note">
          This activity has answers. You can fix option text now. To add, remove or reorder options or change answers per person, stop and reset it first.
        </p>
      )}
      <label className="ob-check">
        <input type="checkbox" checked={multi} disabled={locked} onChange={(e) => set({ maxVotes: e.target.checked ? Math.min(2, def.options.length) : 1 })} /> Allow several answers
      </label>
      {multi && (
        <label className="ob-check">
          Answers per person
          <input
            type="number"
            className="ob-input ob-input-sm ob-choice-max"
            min={2}
            max={Math.min(MAX_CHOICE_VOTES, def.options.length)}
            value={limit}
            disabled={locked}
            onChange={(e) => {
              if (e.target.value.trim() === "") return; // mid-edit: keep the stored limit
              const v = Math.round(Number(e.target.value));
              if (Number.isFinite(v) && v >= 1) set({ maxVotes: Math.max(2, Math.min(MAX_CHOICE_VOTES, def.options.length, v)) });
            }}
          />
        </label>
      )}
      <span className="ob-pop-label" id={`${uid}-show`}>Show results as</span>
      <div className="ob-row" role="group" aria-labelledby={`${uid}-show`}>
        {(["count", "percent"] as const).map((v) => (
          <button key={v} type="button" className="ob-pill ob-pill-sm" aria-pressed={def.showAs === v} onClick={() => set({ showAs: v })}>
            {v === "count" ? "Counts" : "Percent"}
          </button>
        ))}
      </div>
      <span className="ob-pop-label" id={`${uid}-chart`}>Chart</span>
      <div className="ob-row" role="group" aria-labelledby={`${uid}-chart`}>
        {(["bars", "donut"] as const).map((v) => (
          <button
            key={v}
            type="button"
            className="ob-pill ob-pill-sm"
            aria-pressed={def.chart === v && (v === "bars" || !multi)}
            disabled={v === "donut" && multi}
            onClick={() => set({ chart: v })}
          >
            {v === "bars" ? "Bars" : "Donut"}
          </button>
        ))}
      </div>
      {multi && <p className="ob-pop-help">Donut needs one answer per person.</p>}
      <p className="ob-pop-help">Anyone with the link can answer, and could answer more than once.</p>
    </>
  );
}

export const choiceEditor: KindEditorUI<ChoiceDef> = {
  kind: "choice",
  icon: (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="6" cy="7" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="6" cy="17" r="2.2" fill="currentColor" />
      <path d="M11 7h9M11 17h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  description: "People pick one or more options; live bars.",
  Editor: ChoiceEditor,
};

/**
 * Editor fields for `quiz` and `leaderboard` (plan 08, 3.1 and 3.2). Answer rows are edited
 * locally so empty rows can exist; the def keeps them (quizReady names what is missing and
 * Start stays disabled). With answers (`locked`) the answers and correct marks are read-only.
 */
import { useEffect, useId, useState } from "react";
import { cleanText } from "@open-board/schema/collab";
import {
  DEFAULT_QUIZ_SECONDS, MAX_CHOICE_OPTION_TEXT, MAX_QUIZ_OPTIONS, MAX_QUIZ_SECONDS, MIN_QUIZ_OPTIONS, MIN_QUIZ_SECONDS,
  quizLetter, quizReady, type LeaderboardDef, type QuizDef,
} from "@open-board/schema/engage";
import type { KindEditorProps, KindEditorUI } from "../types";
import "./quiz.css";

const clean = (s: string) => cleanText(s, MAX_CHOICE_OPTION_TEXT);

/** Clamp a typed time limit to 5..120 whole seconds. */
export const clampSeconds = (v: number) => Math.max(MIN_QUIZ_SECONDS, Math.min(MAX_QUIZ_SECONDS, Math.round(v)));

export function QuizEditor({ def: raw, onChange, locked = false }: KindEditorProps<QuizDef>) {
  const def: QuizDef = {
    ...raw,
    options: raw.options ?? [],
    correct: raw.correct ?? [],
    timeLimitSec: raw.timeLimitSec === undefined ? DEFAULT_QUIZ_SECONDS : raw.timeLimitSec,
    speedBonus: raw.speedBonus ?? true,
    reveal: raw.reveal ?? "manual",
  };
  const [rows, setRows] = useState<string[]>(() => def.options.map((o) => o.text));
  /** Correct marks for `rows`; kept here so they survive while a row is empty and `def` is not updated. */
  const [marks, setMarks] = useState<number[]>(def.correct);
  const [secs, setSecs] = useState(String(def.timeLimitSec ?? DEFAULT_QUIZ_SECONDS));
  const uid = useId();

  useEffect(() => {
    setRows((r) => (r.map(clean).join("\u0000") === def.options.map((o) => o.text).join("\u0000") ? r : def.options.map((o) => o.text)));
    setMarks(def.correct);
    if (def.timeLimitSec !== null) setSecs(String(def.timeLimitSec));
  }, [raw]);

  /** Every row is kept (empty ones too, as ""), so positions and correct marks stay aligned. */
  const commit = (next: string[], correct = marks) => {
    setRows(next);
    setMarks(correct);
    if (locked) return;
    const options = next.slice(0, MAX_QUIZ_OPTIONS).map((t) => ({ text: clean(t) }));
    // QuizDef needs 2+ non-empty option texts; while a row is empty the stored def keeps the old text.
    if (options.some((o) => !o.text) || options.length < MIN_QUIZ_OPTIONS) return;
    const c = correct.filter((i) => i < options.length);
    onChange({ ...def, options, correct: c });
  };
  const toggleCorrect = (i: number) => {
    if (locked) return;
    commit(rows, marks.includes(i) ? marks.filter((x) => x !== i) : [...marks, i].sort((a, b) => a - b));
  };
  const remove = (i: number) => {
    const next = rows.filter((_, j) => j !== i);
    const c = marks.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x));
    commit(next, c);
  };
  const set = (patch: Partial<QuizDef>) => onChange({ ...def, ...patch });
  const why = quizReady({ ...def, options: rows.map((t) => ({ text: clean(t) })), correct: marks });
  const timed = def.timeLimitSec !== null;

  return (
    <>
      <span className="ob-pop-label" id={`${uid}-a`}>Answers</span>
      <ol className="ob-poll-edit ob-quiz-edit" aria-labelledby={`${uid}-a`}>
        {rows.map((r, i) => (
          <li key={i} className="ob-row">
            <span className="ob-quiz-letter" aria-hidden="true">{quizLetter(i)}</span>
            <input
              className="ob-input ob-input-sm"
              aria-label={`Answer ${quizLetter(i)}`}
              maxLength={MAX_CHOICE_OPTION_TEXT * 2}
              placeholder={`Answer ${i + 1}`}
              value={r}
              readOnly={locked}
              onChange={(e) => commit(rows.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <label className="ob-check ob-quiz-correct">
              <input type="checkbox" checked={marks.includes(i)} disabled={locked} onChange={() => toggleCorrect(i)} /> Correct
            </label>
            {rows.length > MIN_QUIZ_OPTIONS && (
              <button type="button" className="ob-btn ob-btn-sm" aria-label={`Remove answer ${quizLetter(i)}`} disabled={locked} onClick={() => remove(i)}>
                ×
              </button>
            )}
          </li>
        ))}
      </ol>
      {rows.length < MAX_QUIZ_OPTIONS && (
        <button type="button" className="ob-pill ob-pill-sm" disabled={locked} onClick={() => setRows([...rows, ""])}>
          + Add answer
        </button>
      )}
      {why && why !== "Add a question" && (
        <p className="ob-engage-error" role="alert">{why}</p>
      )}
      {locked && <p className="ob-pop-help" role="note">Reset the quiz to change answers.</p>}
      <label className="ob-check">
        <input type="checkbox" checked={timed} disabled={locked} onChange={(e) => set({ timeLimitSec: e.target.checked ? clampSeconds(Number(secs) || DEFAULT_QUIZ_SECONDS) : null })} /> Time limit
      </label>
      {timed && (
        <label className="ob-check">
          Seconds
          <input
            type="number"
            className="ob-input ob-input-sm ob-quiz-secs"
            min={MIN_QUIZ_SECONDS}
            max={MAX_QUIZ_SECONDS}
            value={secs}
            disabled={locked}
            onChange={(e) => {
              setSecs(e.target.value);
              const v = Number(e.target.value);
              if (e.target.value.trim() !== "" && Number.isFinite(v)) set({ timeLimitSec: clampSeconds(v) });
            }}
            onBlur={() => setSecs(String(def.timeLimitSec ?? DEFAULT_QUIZ_SECONDS))}
          />
        </label>
      )}
      <label className="ob-check">
        <input type="checkbox" checked={timed && def.speedBonus} disabled={locked || !timed} onChange={(e) => set({ speedBonus: e.target.checked })} /> Speed bonus (faster correct answers score more)
      </label>
      <span className="ob-pop-label" id={`${uid}-r`}>Reveal answer</span>
      <div className="ob-row" role="radiogroup" aria-labelledby={`${uid}-r`}>
        {(["manual", "auto"] as const).map((v) => (
          <label key={v} className="ob-check">
            <input type="radio" name={`${uid}-reveal`} checked={def.reveal === v} disabled={locked} onChange={() => set({ reveal: v })} />{" "}
            {v === "manual" ? "When I press Reveal" : "Automatically when answers lock"}
          </label>
        ))}
      </div>
      <p className="ob-pop-help">Players need a nickname. Quiz answers are never anonymous.</p>
      <p className="ob-pop-help">Anyone with the board link can open this panel. Share only the join link with players.</p>
      <p className="ob-pop-help">Scores are for fun. A player with developer tools can cheat.</p>
    </>
  );
}

export const quizEditor: KindEditorUI<QuizDef> = {
  kind: "quiz",
  icon: (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  description: "Timed question with a right answer; points for speed.",
  Editor: QuizEditor,
  hideCommon: ["anonymous", "presenterCanAnswer"],
};

export function LeaderboardEditor(_: KindEditorProps<LeaderboardDef>) {
  return <p className="ob-pop-help">Sums the points of every revealed quiz in this session and shows the top 10.</p>;
}

export const leaderboardEditor: KindEditorUI<LeaderboardDef> = {
  kind: "leaderboard",
  icon: (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M4 20V13h4v7M10 20V8h4v12M16 20v-5h4v5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  ),
  description: "Top 10 players across this session's quizzes.",
  Editor: LeaderboardEditor,
  hideCommon: ["anonymous", "presenterCanAnswer", "hideResults"],
  titleLabel: "Title",
};

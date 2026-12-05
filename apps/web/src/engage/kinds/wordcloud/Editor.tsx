/**
 * Word cloud editor fields (plan 04, 3.1): words per person, words shown, hidden and merged
 * word lists, and the Words list (counted words with Hide and Merge). Hide and merge edit the
 * def on the board (undoable); the bridge republishes it while the activity is open.
 */
import { useState } from "react";
import {
  MAX_WORDS_PER_PERSON, MAX_WORDS_SHOWN, MIN_WORDS_SHOWN, WordCloudDef, WordCloudLimitError, WordCloudResults,
  hideWord, mergeWords, unhideWord, unmergeWord,
} from "@open-board/schema/engage";
import type { KindEditorUI } from "../types";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function Stepper(props: { id: string; label: string; value: number; min: number; max: number; step: number; onChange(v: number): void }) {
  const { id, label, value, min, max, step, onChange } = props;
  return (
    <div className="ob-wc-stepper">
      <label className="ob-pop-label" htmlFor={id}>{label}</label>
      <div className="ob-row">
        <button type="button" className="ob-pill" aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - step, min, max))}>−</button>
        <input
          id={id}
          className="ob-input ob-input-sm ob-wc-num"
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(clamp(Math.round(v), min, max));
          }}
        />
        <button type="button" className="ob-pill" aria-label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + step, min, max))}>+</button>
      </div>
    </div>
  );
}

export function WordCloudEditor({ def: raw, onChange, results }: { def: WordCloudDef; onChange(def: WordCloudDef): void; results?: unknown }) {
  // The stored def comes from the shared doc (peers, scripts): parse it, filling defaults.
  const checked = WordCloudDef.safeParse(raw);
  return checked.success
    ? <WordCloudFields def={checked.data} onChange={onChange} results={results} />
    : <p className="ob-pop-help">This word cloud's settings can't be edited here.</p>;
}

function WordCloudFields({ def, onChange, results }: { def: WordCloudDef; onChange(def: WordCloudDef): void; results?: unknown }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const parsed = WordCloudResults.safeParse(results);
  const words = parsed.success ? parsed.data.words : [];
  const textOf = (key: string) => words.find((w) => w.key === key)?.text ?? key;

  const apply = (next: () => WordCloudDef, msg: string) => {
    try {
      onChange(next());
      setError("");
      setSaid(msg);
    } catch (e) {
      setError(e instanceof WordCloudLimitError ? e.message : "That change could not be saved.");
    }
  };
  const tickedInList = ticked.filter((k) => words.some((w) => w.key === k));
  const merge = () => {
    // Into the ticked word with the highest count (ties: first in the list).
    const into = words.find((w) => tickedInList.includes(w.key))!;
    const from = tickedInList.filter((k) => k !== into.key);
    apply(() => mergeWords(def, from, into.key), `Merged ${tickedInList.length} words into ${into.text}`);
    setTicked([]);
  };

  return (
    <div className="ob-col ob-wc-editor">
      <Stepper id="ob-wc-per" label="Words per person" value={def.maxPerPerson} min={1} max={MAX_WORDS_PER_PERSON} step={1} onChange={(v) => onChange({ ...def, maxPerPerson: v })} />
      <Stepper id="ob-wc-shown" label="Words shown" value={def.maxWords} min={MIN_WORDS_SHOWN} max={MAX_WORDS_SHOWN} step={10} onChange={(v) => onChange({ ...def, maxWords: v })} />

      {words.length > 0 && (
        <section className="ob-col ob-wc-words" aria-label="Words">
          <h3 className="ob-pop-label">Words</h3>
          <table className="ob-wc-table">
            <thead>
              <tr>
                <th scope="col"><span className="ob-engage-sr">Select</span></th>
                <th scope="col">Word</th>
                <th scope="col">People</th>
                <th scope="col"><span className="ob-engage-sr">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {words.map((w) => (
                <tr key={w.key}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${w.text}`}
                      checked={ticked.includes(w.key)}
                      onChange={(e) => setTicked((t) => (e.target.checked ? [...t, w.key] : t.filter((k) => k !== w.key)))}
                    />
                  </td>
                  <td className="ob-wc-word">{w.text}</td>
                  <td className="ob-wc-count">{w.count}</td>
                  <td>
                    <button type="button" className="ob-pill ob-pill-sm" aria-label={`Hide ${w.text}`} onClick={() => apply(() => hideWord(def, w.key), `Hidden: ${w.text}`)}>
                      Hide
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {tickedInList.length >= 2 && (
            <button type="button" className="ob-pill" onClick={merge}>Merge {tickedInList.length} words</button>
          )}
          <p className="ob-pop-help">Hidden words stay hidden if they are sent again.</p>
        </section>
      )}

      {def.hidden.length > 0 && (
        <section className="ob-col" aria-label="Hidden words">
          <h3 className="ob-pop-label">Hidden words</h3>
          <ul className="ob-wc-chips">
            {def.hidden.map((k, i) => (
              <li key={`${i}|${k}`} className="ob-wc-chip">
                <span>{k}</span>
                <button type="button" className="ob-wc-chip-x" aria-label={`Show ${k} again`} onClick={() => apply(() => unhideWord(def, k), `Shown again: ${k}`)}>×</button>
              </li>
            ))}
          </ul>
          <button type="button" className="ob-pill ob-pill-sm" onClick={() => apply(() => ({ ...def, hidden: [] }), "All hidden words shown again")}>Clear hidden</button>
        </section>
      )}

      {def.merges.length > 0 && (
        <section className="ob-col" aria-label="Merged words">
          <h3 className="ob-pop-label">Merged words</h3>
          <ul className="ob-wc-merges">
            {def.merges.map((m, i) => (
              <li key={`${i}|${m.from}`} className="ob-row">
                <span className="ob-wc-merge">{m.from} → {textOf(m.into)}</span>
                <button type="button" className="ob-pill ob-pill-sm" aria-label={`Undo merge of ${m.from}`} onClick={() => apply(() => unmergeWord(def, m.from), `Unmerged: ${m.from}`)}>Undo</button>
              </li>
            ))}
          </ul>
          <button type="button" className="ob-pill ob-pill-sm" onClick={() => apply(() => ({ ...def, merges: [] }), "All merges undone")}>Clear merges</button>
        </section>
      )}

      {error && <p className="ob-engage-error" role="alert">{error}</p>}
      <p className="ob-engage-sr" role="status" aria-live="polite">{said}</p>
    </div>
  );
}

export const wordcloudEditor: KindEditorUI<WordCloudDef> = {
  kind: "wordcloud",
  icon: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M3 9h6M11 9h6M5 13h4M11 13h3M7 5h6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  ),
  description: "People send a few words; common words grow.",
  Editor: WordCloudEditor,
};

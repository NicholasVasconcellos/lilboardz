/**
 * Word cloud on the join page (plan 04, 3.3): type a word, add it (Enter or Add), see your
 * words as chips, remove one, then Send. Results: the cloud as SVG text plus an ordered list.
 * No app imports (join bundle). Everything is rendered as React text nodes.
 */
import { useId, useMemo, useRef, useState } from "react";
// Leaf modules: the theme library (index) would add every theme to the join page.
import { classic } from "@open-board/schema/themes/classic";
import { dark } from "@open-board/schema/themes/dark";
import { CLOUD_COLORS, MAX_WORD_CHARS, normalizeWord, splitEntries, type WordCloudDef, type WordCloudResponse, type WordCloudResults } from "@open-board/schema/engage/wordcloud";
import { CLOUD_PAD, layoutCloud } from "@open-board/schema/engage/wordcloudLayout";
import type { KindJoinUI, ParticipantProps } from "../types";

export const WC_COPY = {
  empty: "Type a word first.",
  tooLong: `Keep it under ${MAX_WORD_CHARS} characters.`,
  cut: `Long words were cut to ${MAX_WORD_CHARS} characters.`,
  dup: "You already sent that.",
  add: "Add",
  yours: "Your words",
} as const;

export const helperLine = (n: number) => (n === 1 ? "One word" : `Up to ${n} words`);
const restLeftOut = (n: number) => (n === 1 ? "Only 1 more fits, so the rest were left out." : `Only ${n} more fit, so the rest were left out.`);
const left = (n: number) => (n === 0 ? "No words left." : n === 1 ? "1 left." : `${n} left.`);

export function WordCloudParticipant({ def, value, onChange, disabled }: ParticipantProps<WordCloudDef, WordCloudResponse>) {
  const words = value?.words ?? [];
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const max = def.maxPerPerson;
  const full = words.length >= max;

  const set = (next: string[]) => onChange(next.length ? { words: next } : null);
  const add = () => {
    const raw = text;
    if ([...raw.trim()].length > MAX_WORD_CHARS && !/[,;\n]/.test(raw)) return setError(WC_COPY.tooLong);
    const entries = splitEntries(raw);
    const keys = new Set(words.map((w) => normalizeWord(w)?.key));
    const next = [...words];
    let dup = false;
    let over = 0;
    let cut = false;
    for (const e of entries) {
      if ([...e].length > MAX_WORD_CHARS) cut = true;
      const n = normalizeWord(e);
      if (!n) continue;
      if (keys.has(n.key)) {
        dup = true;
        continue;
      }
      if (next.length >= max) {
        over++;
        continue;
      }
      keys.add(n.key);
      next.push(n.text);
    }
    const added = next.slice(words.length);
    if (!added.length) {
      setError(dup ? WC_COPY.dup : over ? restLeftOut(max - words.length) : WC_COPY.empty);
      return;
    }
    set(next);
    setText("");
    setError(over ? restLeftOut(max - words.length) : dup ? WC_COPY.dup : cut ? WC_COPY.cut : "");
    setSaid(`Added: ${added.join(", ")}. ${left(max - next.length)}`);
    input.current?.focus();
  };
  const remove = (w: string) => {
    set(words.filter((x) => x !== w));
    setSaid(`Removed: ${w}.`);
  };

  return (
    <div className="ob-wc-join">
      <p className="ob-join-line">{helperLine(max)}</p>
      {!full ? (
        <form
          className="ob-wc-form"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <div className="ob-wc-field">
            <input
              ref={input}
              id={id}
              className="ob-wc-input"
              type="text"
              aria-label={def.title}
              aria-describedby={`${id}-count`}
              maxLength={MAX_WORD_CHARS * 4}
              autoCapitalize="off"
              autoComplete="off"
              enterKeyHint="done"
              disabled={disabled}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (error) setError("");
              }}
            />
            <span id={`${id}-count`} className="ob-wc-counter" aria-live="off">
              {Math.min([...text].length, 999)}/{MAX_WORD_CHARS}
            </span>
          </div>
          <button type="submit" className="ob-join-btn" disabled={disabled}>{WC_COPY.add}</button>
        </form>
      ) : (
        <p className="ob-join-line">{max === 1 ? "That's your word." : `That's all ${max}.`}</p>
      )}
      {error && <p className="ob-join-error" role="alert">{error}</p>}
      {words.length > 0 && (
        <section aria-label={WC_COPY.yours}>
          <h2 className="ob-wc-h">{WC_COPY.yours}</h2>
          <ul className="ob-wc-chips">
            {words.map((w, i) => (
              <li key={`${i}|${w}`} className="ob-wc-chip">
                <span>{w}</span>
                <button type="button" className="ob-wc-chip-x" aria-label={`Remove ${w}`} disabled={disabled} onClick={() => remove(w)}>×</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="ob-wc-sr" role="status" aria-live="polite">{said}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

function joinColors(): string[] {
  const darkMode = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  const pal = (darkMode ? dark : classic).palette;
  return CLOUD_COLORS.map((c) => pal[c].solid);
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Real glyph width at `px` (bold, page font), or 0 when it can't be measured. */
function measure(text: string, px: number, family: string): number {
  if (measureCtx === undefined) {
    try {
      measureCtx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) return 0;
  measureCtx.font = `700 ${px}px ${family}`;
  return measureCtx.measureText(text).width || 0;
}

export function WordCloudResultsView({ def, results }: { def: WordCloudDef; results: WordCloudResults }) {
  const [list, setList] = useState(false);
  const layout = useMemo(() => layoutCloud(results.words, 1, 1, def.maxWords), [results, def.maxWords]);
  const colors = useMemo(joinColors, []);
  const family = useMemo(() => (typeof getComputedStyle === "function" && typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily || "sans-serif" : "sans-serif"), []);
  const shown = results.words.slice(0, def.maxWords);
  const label = `Word cloud, ${layout.items.length} ${layout.items.length === 1 ? "word" : "words"}`;
  if (!shown.length) return <p className="ob-join-line">No words yet.</p>;
  return (
    <div className="ob-wc-results">
      {!list && (
        <svg className="ob-wc-cloud" viewBox={`0 0 ${layout.vw} ${layout.vh}`} role="img" aria-label={label}>
          {layout.items.map((it) => {
            const inner = it.w - 2 * CLOUD_PAD;
            const real = measure(it.text, it.font, family);
            return (
              <text
                key={it.key}
                x={it.x + it.w / 2}
                y={it.y + it.h / 2}
                fontSize={it.font}
                fontWeight={700}
                fill={colors[it.color]}
                textAnchor="middle"
                dominantBaseline="central"
                direction="ltr"
                {...(real > inner ? { textLength: inner, lengthAdjust: "spacingAndGlyphs" } : {})}
              >
                {it.text}
              </text>
            );
          })}
        </svg>
      )}
      <ol className={list ? "ob-join-results ob-wc-list" : "ob-wc-sr"} aria-label="Words">
        {shown.map((w) => (
          <li key={w.key}>
            <span>{w.text}</span> <span className="ob-join-count">({w.count})</span>
          </li>
        ))}
      </ol>
      <button type="button" className="ob-join-link" aria-pressed={list} onClick={() => setList((v) => !v)}>
        {list ? "Show cloud" : "List"}
      </button>
    </div>
  );
}

export const wordcloudJoin: KindJoinUI<WordCloudDef, WordCloudResponse, WordCloudResults> = {
  kind: "wordcloud",
  Participant: WordCloudParticipant,
  ParticipantResults: WordCloudResultsView,
};

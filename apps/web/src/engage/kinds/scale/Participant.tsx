/**
 * Scales on a participant's device (plan 05, 3.3): one radio group per statement, tap to rate,
 * skip any, Clear to un-rate. The join shell owns Send, sent, closed and reset screens.
 * Text nodes only; no drag; native radios give arrow-key and screen-reader support.
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  isSingleRating, normalizeScaleResponse, scaleFace, statementResult,
  type ScaleDef, type ScaleResponse, type ScaleResults,
} from "@open-board/schema/engage";
import type { KindJoinUI, ParticipantProps } from "../types";
import "./scale.css";

export const SCALE_COPY = {
  help: "Rate each statement. Skip any that don't apply.",
  helpSingle: "Tap to rate.",
  needOne: "Rate at least one statement to send.",
  clear: "Clear",
  updated: "The host updated this activity.",
  progress: (n: number, of: number) => `${n} of ${of} rated`,
} as const;

/** Accessible name of value v (plan 05, 3.4). */
export function optionName(def: ScaleDef, v: number): string {
  const of = def.steps;
  if (def.style === "stars") return `${v} ${v === 1 ? "star" : "stars"} of ${of}`;
  if (def.style === "faces") {
    const f = scaleFace(of, v);
    return f ? `${f.name}, ${v} of ${of}` : `${v} of ${of}`;
  }
  const end = v === 1 ? def.minLabel : v === of ? def.maxLabel : "";
  return end ? `${v} of ${of}, ${end}` : `${v} of ${of}`;
}

function Glyph({ def, v, chosen }: { def: ScaleDef; v: number; chosen: number | undefined }) {
  if (def.style === "faces") return <span aria-hidden="true">{scaleFace(def.steps, v)?.emoji ?? String(v)}</span>;
  if (def.style === "stars") return <span aria-hidden="true">{chosen !== undefined && v <= chosen ? "★" : "☆"}</span>;
  return <span aria-hidden="true">{v}</span>;
}

export function ScaleParticipant({ def, value, onChange, disabled }: ParticipantProps<ScaleDef, ScaleResponse>) {
  const base = useId();
  const single = isSingleRating(def);
  const ratings = value?.ratings ?? {};
  const rated = def.statements.filter((s) => Object.hasOwn(ratings, s.id)).length;
  const [notice, setNotice] = useState(false);
  const firstRadio = useRef<HTMLInputElement>(null);

  // Def republished while filling: keep ratings that still fit; say so when one was dropped.
  useEffect(() => {
    if (!value) return;
    const next = normalizeScaleResponse(def, value);
    const before = Object.keys(value.ratings).length;
    const after = next ? Object.keys(next.ratings).length : 0;
    if (after !== before) {
      setNotice(true);
      onChange(next);
    }
  }, [def, value, onChange]);

  const set = (id: string, v: number | null) => {
    const next: Record<string, number> = {};
    for (const s of def.statements) {
      const cur = s.id === id ? v : ratings[s.id];
      if (cur !== null && cur !== undefined) next[s.id] = cur;
    }
    onChange(Object.keys(next).length ? { ratings: next } : null);
  };

  const wrap = def.steps > 6;
  return (
    <div className="ob-scale">
      <p className="ob-join-line">{single ? SCALE_COPY.helpSingle : SCALE_COPY.help}</p>
      {notice && <p className="ob-join-line ob-join-warn" role="status">{SCALE_COPY.updated}</p>}
      {def.statements.map((s, i) => {
        const chosen = Object.hasOwn(ratings, s.id) ? ratings[s.id] : undefined;
        const name = `${base}-${s.id}`;
        return (
          <fieldset key={s.id} className="ob-scale-group" disabled={disabled}>
            <legend className={single ? "ob-scale-legend ob-sr-only" : "ob-scale-legend"}>{single ? def.title : s.text}</legend>
            <div className={wrap ? "ob-scale-row ob-scale-wrap" : "ob-scale-row"} style={{ ["--ob-scale-cols" as string]: Math.ceil(def.steps / 2) }}>
              {Array.from({ length: def.steps }, (_, j) => j + 1).map((v) => (
                <label key={v} className={`ob-scale-opt ob-scale-${def.style}`}>
                  <input
                    ref={i === 0 && v === 1 ? firstRadio : undefined}
                    type="radio"
                    name={name}
                    value={v}
                    checked={chosen === v}
                    aria-label={optionName(def, v)}
                    onChange={() => set(s.id, v)}
                  />
                  <span className="ob-scale-face">
                    <Glyph def={def} v={v} chosen={chosen} />
                  </span>
                </label>
              ))}
            </div>
            {(def.minLabel || def.maxLabel) && (
              <div className="ob-scale-ends" aria-hidden="true">
                <span>{def.minLabel}</span>
                <span>{def.maxLabel}</span>
              </div>
            )}
            {chosen !== undefined && (
              <button type="button" className="ob-join-link ob-scale-clear" onClick={() => set(s.id, null)}>
                {SCALE_COPY.clear}
                <span className="ob-sr-only"> {single ? def.title : s.text}</span>
              </button>
            )}
          </fieldset>
        );
      })}
      {!single && (
        <p className="ob-join-line" aria-live="polite">
          {SCALE_COPY.progress(rated, def.statements.length)}
        </p>
      )}
      {rated === 0 && <p className="ob-join-line ob-scale-hint">{SCALE_COPY.needOne}</p>}
    </div>
  );
}

export function ScaleParticipantResults({ def, results }: { def: ScaleDef; results: ScaleResults }) {
  const single = isSingleRating(def);
  return (
    <ul className="ob-scale-results" aria-label="Results">
      {def.statements.map((s) => {
        const r = statementResult(results, s.id);
        const counts = Array.from({ length: def.steps }, (_, j) => r?.counts[j] ?? 0);
        const max = Math.max(1, ...counts);
        const n = r?.n ?? 0;
        return (
          <li key={s.id}>
            <span className="ob-scale-result-title">{single ? def.title : s.text}</span>
            <span className="ob-scale-bars" aria-hidden="true">
              {counts.map((c, j) => (
                <span key={j} className="ob-scale-bar" style={{ height: `${c ? Math.max(8, (100 * c) / max) : 0}%` }} />
              ))}
            </span>
            <span className="ob-scale-result-line">
              {n ? `Average ${r!.avg} · ${n} ${n === 1 ? "answer" : "answers"}` : "No answers yet"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export const scaleJoin: KindJoinUI<ScaleDef, ScaleResponse, ScaleResults> = {
  kind: "scale",
  Participant: ScaleParticipant,
  ParticipantResults: ScaleParticipantResults,
};

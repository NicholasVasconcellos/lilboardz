/**
 * Participant UI for the `points` kind (plan 10, 3.3): a budget bar, and per item a "-" button,
 * a range slider and a "+" button. Reports a valid split through `onChange` (null keeps Send
 * disabled). The host (ActivityHost) owns Send, the sent and closed screens.
 * Item text is rendered as React text only.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { COLORS } from "@open-board/schema";
// Leaf modules: the theme library (index) would add every theme to the join page.
import { classic } from "@open-board/schema/themes/classic";
import { dark } from "@open-board/schema/themes/dark";
type ColorName = (typeof COLORS)[number];
import {
  checkPointsResponse,
  formatPoints,
  pointsItemColor,
  PointsResponse as PointsResponseSchema,
  rankPoints,
  type PointsDef,
  type PointsResponse,
  type PointsResults,
} from "@open-board/schema/engage";
import type { KindJoinUI, ParticipantProps } from "../types";
import "./points.css";

type Split = Record<string, number>;

/**
 * Item colour as a CSS custom property. The join page has no canvas theme: classic palette, or
 * the dark theme's when the page is dark (join.css follows prefers-color-scheme), like word cloud.
 */
export const swatch = (c: ColorName) => {
  const darkMode = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  return { "--ob-points-c": (darkMode ? dark : classic).palette[c].solid } as CSSProperties;
};

/** Start from the host's value (Change answer), keeping known items only and refusing an over-budget split. */
function initialSplit(def: PointsDef, value: PointsResponse | null): Split {
  const out: Split = {};
  if (!value) return out;
  let spent = 0;
  for (const it of def.items) {
    const v = value.points[it.id];
    if (typeof v === "number" && Number.isInteger(v) && v > 0) {
      out[it.id] = v;
      spent += v;
    }
  }
  return spent > def.total ? {} : out;
}

const DRAFT_PREFIX = "lb-engage-points:";

/** The unsent split saved for this participant, activity and revision (`seed`), checked against the def. */
function loadDraft(seed: string | undefined, def: PointsDef): Split | null {
  if (!seed) return null;
  try {
    const raw = PointsResponseSchema.safeParse({ points: JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + seed) ?? "null") });
    const split = raw.success ? initialSplit(def, raw.data) : {};
    return Object.keys(split).length ? split : null;
  } catch {
    return null;
  }
}
function saveDraft(seed: string | undefined, s: Split) {
  if (!seed) return;
  try {
    sessionStorage.setItem(DRAFT_PREFIX + seed, JSON.stringify(s));
  } catch {
    /* storage full or blocked */
  }
}

/** "Send anyway?" when points are left and the activity doesn't need them all (ActivityHost asks). */
export function pointsConfirmSend(def: PointsDef, value: PointsResponse): string | null {
  if (def.mustSpendAll) return null;
  const left = def.total - spentOf(value.points);
  return left > 0 ? `${left} ${left === 1 ? "point is" : "points are"} left. Send anyway?` : null;
}

const spentOf = (s: Split) => Object.values(s).reduce((a, b) => a + b, 0);

/** The response for a split, or null when it may not be sent. */
export function splitToResponse(def: PointsDef, s: Split): PointsResponse | null {
  const points: Split = {};
  for (const [k, v] of Object.entries(s)) if (v > 0) points[k] = v;
  return checkPointsResponse(def, { points }).ok ? { points } : null;
}

/** Text under the budget bar explaining why Send is disabled, or what sending now means. */
export function pointsHelp(def: PointsDef, spent: number): string | null {
  const left = def.total - spent;
  if (spent === 0) return "Place at least 1 point.";
  if (left > 0 && def.mustSpendAll) return `Place all ${def.total} points to send (${left} left).`;
  if (left > 0) return `You can send now. ${left} ${left === 1 ? "point stays" : "points stay"} unspent.`;
  return null;
}

/** Debounced copy of a value (screen reader announcements while dragging). */
function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export function PointsParticipant({ def, value, onChange, disabled, seed }: ParticipantProps<PointsDef, PointsResponse>) {
  // Change answer starts from the sent value; a first answer from the saved draft (reported on mount).
  const [draft] = useState(() => (value ? null : loadDraft(seed, def)));
  const [split, setSplit] = useState<Split>(() => draft ?? initialSplit(def, value));
  const spent = spentOf(split);
  const left = def.total - spent;
  const budgetText = left === 0 ? `All ${def.total} points placed` : `${left} ${left === 1 ? "point" : "points"} left`;
  const announced = useDebounced(budgetText, 500);
  const help = pointsHelp(def, spent);
  const first = useRef(true);

  // Def changed under the draft (plan 3.3): drop items that are gone; clear a split now over the total.
  useEffect(() => {
    setSplit((s) => {
      const next = initialSplit(def, { points: s });
      const same = Object.keys(next).length === Object.keys(s).length && Object.entries(next).every(([k, v]) => s[k] === v);
      return same ? s : next;
    });
  }, [def]);

  // Report after each change (not on mount: the host already holds the starting value, unless it came from a draft).
  useEffect(() => {
    saveDraft(seed, split);
    if (first.current) {
      first.current = false;
      if (!draft) return;
    }
    onChange(splitToResponse(def, split));
    // onChange is a new function on every host render; the split is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split, def]);

  const set = (id: string, next: number) => {
    setSplit((s) => {
      const others = spentOf(s) - (s[id] ?? 0);
      const v = Math.max(0, Math.min(Math.round(next), def.total - others));
      if ((s[id] ?? 0) === v) return s;
      const out = { ...s };
      if (v > 0) out[id] = v;
      else delete out[id];
      return out;
    });
  };

  return (
    <div className="ob-points">
      <div className="ob-points-budget">
        <div className="ob-points-budget-text" aria-hidden="true">{budgetText}</div>
        <div className="ob-points-track" aria-hidden="true">
          <div className="ob-points-fill" style={{ width: `${(spent / def.total) * 100}%` }} />
        </div>
        <span className="ob-points-sr" role="status" aria-live="polite">{announced}</span>
      </div>
      <ul className="ob-points-items">
        {def.items.map((it, i) => {
          const v = split[it.id] ?? 0;
          return (
            <li key={it.id} className="ob-points-item">
              <div className="ob-points-item-head">
                <span className="ob-points-dot" style={swatch(pointsItemColor(def, i))} aria-hidden="true" />
                <span className="ob-points-item-text">{it.text}</span>
                <span className="ob-points-item-value" aria-hidden="true">{v}</span>
              </div>
              <div className="ob-points-controls">
                <button
                  type="button"
                  className="ob-points-step"
                  aria-label={`Remove ${Math.min(def.step, v) || def.step} points from ${it.text}`}
                  disabled={disabled || v === 0}
                  onClick={() => set(it.id, v - Math.min(def.step, v))}
                >
                  −
                </button>
                <input
                  type="range"
                  className="ob-points-range"
                  min={0}
                  max={def.total}
                  step={def.step}
                  value={v}
                  disabled={disabled}
                  aria-label={it.text}
                  aria-valuetext={`${v} of ${def.total} points`}
                  onChange={(e) => set(it.id, Number(e.target.value))}
                  onKeyDown={(e) => {
                    // End jumps to what is left, not to the total.
                    if (e.key === "End") {
                      e.preventDefault();
                      set(it.id, v + left);
                    }
                  }}
                />
                <button
                  type="button"
                  className="ob-points-step"
                  aria-label={`Add ${Math.min(def.step, left) || def.step} points to ${it.text}`}
                  disabled={disabled || left === 0}
                  onClick={() => set(it.id, v + Math.min(def.step, left))}
                >
                  +
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {spent > 0 && !disabled && (
        <button type="button" className="ob-join-link" onClick={() => setSplit({})}>
          Clear all
        </button>
      )}
      {help && (
        <p className="ob-join-line ob-points-help" aria-live="polite">
          {help}
        </p>
      )}
    </div>
  );
}

export function PointsParticipantResults({ def, results, mine }: { def: PointsDef; results: PointsResults; mine?: unknown }) {
  const ranked = useMemo(() => rankPoints(def, results), [def, results]);
  // This participant's own points per item ("You: 30"), from their latest sent answer.
  const own = PointsResponseSchema.safeParse(mine);
  const max = Math.max(0, ...ranked.map((r) => r.sum));
  return (
    <div className="ob-points-results">
      <p className="ob-join-line">
        {results.respondents} {results.respondents === 1 ? "response" : "responses"}
      </p>
      <ol className="ob-points-ranking" aria-label="Results">
        {ranked.map((r) => (
          <li key={r.id} aria-label={`${r.rank}. ${r.text}, ${formatPoints(r.avg)} points on average${own.success ? `, you gave ${own.data.points[r.id] ?? 0}` : ""}`}>
            <div className="ob-points-item-head">
              <span className="ob-points-item-text">{r.text}</span>
              <span className="ob-join-count">{formatPoints(r.avg)}</span>
            </div>
            {own.success && <div className="ob-points-you">You: {own.data.points[r.id] ?? 0}</div>}
            <div className="ob-points-track" aria-hidden="true">
              <div className="ob-points-fill" style={{ ...swatch(r.color), width: `${max > 0 ? (r.sum / max) * 100 : 0}%` }} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export const pointsJoin: KindJoinUI<PointsDef, PointsResponse, PointsResults> = {
  kind: "points",
  Participant: PointsParticipant,
  ParticipantResults: PointsParticipantResults,
  confirmSend: pointsConfirmSend,
};

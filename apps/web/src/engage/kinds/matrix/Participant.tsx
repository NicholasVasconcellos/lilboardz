/**
 * 2x2 matrix on a phone (plan 07, 3.3): one item per step (drag the dot, tap the grid, or
 * use two sliders), then a review list. The host shell owns Send / Sent / Change answer.
 * DOM and SVG built with React only; every string is a text node.
 * Must not import app or engine code (join chunk rule).
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { MATRIX_ITEM_ID, MATRIX_MID, MatrixResponse as MatrixResponseSchema, matrixRows, type MatrixDef, type MatrixItem, type MatrixResponse, type MatrixResults } from "@open-board/schema/engage/matrix";
import type { KindJoinUI, ParticipantProps, ParticipantSentProps } from "../types";
import { clampValue, itemColor, readableOn } from "./plot";
import "./matrix.css";

export const MX = {
  progress: (i: number, n: number) => `Item ${i} of ${n}`,
  hint: "Drag the dot, tap the grid, or use the sliders.",
  middle: "Keep in the middle",
  back: "Back",
  skip: "Skip",
  next: "Next",
  review: "Review",
  mustPlace: "Place this item to continue.",
  check: "Check your answers",
  skipped: "Skipped",
  edit: (t: string) => `Edit ${t}`,
  nothing: "Place at least one item.",
  left: (n: number) => (n === 1 ? "1 item left to place." : `${n} items left to place.`),
  noAnswers: "No answers yet",
  answers: (n: number) => (n === 1 ? "1 answer" : `${n} answers`),
  you: "You",
  newItems: (n: number) => (n === 1 ? "1 new item to place" : `${n} new items to place`),
  placeIt: (n: number) => (n === 1 ? "Place it" : "Place them"),
} as const;

type Places = Map<string, [number, number]>;

export { itemColor };

function placesFrom(def: MatrixDef, v: MatrixResponse | null): Places {
  const ids = new Set(def.items.map((i) => i.id));
  const m: Places = new Map();
  for (const [id, x, y] of v?.places ?? []) if (ids.has(id) && !m.has(id)) m.set(id, [x, y]);
  return m;
}

/** The response for the current places (item order), or null when it can't be sent yet. */
export function responseOf(def: MatrixDef, places: Places): MatrixResponse | null {
  const list = def.items.filter((i) => places.has(i.id)).map((i) => [i.id, ...places.get(i.id)!] as [string, number, number]);
  if (list.length === 0) return null;
  if (def.requireAll && list.length < def.items.length) return null;
  return { places: list };
}

/**
 * Draft per participant, activity and revision (the shell's seed), in localStorage:
 * `{ places, seen }`; `seen` = item ids this person was shown (items the host adds later are new).
 */
export const DRAFT_PREFIX = "lb-engage-mx:";
const MAX_SEEN = 50;

interface Draft {
  places: Places;
  seen?: string[] | null;
}

export function loadDraft(seed: string | undefined, def: MatrixDef): Draft | null {
  if (!seed) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_PREFIX + seed) ?? "null") as { places?: unknown; seen?: unknown } | null;
    if (!raw || typeof raw !== "object") return null;
    const places = Array.isArray(raw.places) && raw.places.length ? MatrixResponseSchema.safeParse({ places: raw.places }) : null;
    if (places && !places.success) return null;
    const seen = Array.isArray(raw.seen) && raw.seen.length <= MAX_SEEN && raw.seen.every((x) => typeof x === "string" && MATRIX_ITEM_ID.test(x)) ? (raw.seen as string[]) : null;
    return { places: placesFrom(def, places?.data ?? null), seen };
  } catch {
    return null;
  }
}

export function saveDraft(seed: string | undefined, d: Draft): void {
  if (!seed) return;
  try {
    // Drafts of older revisions of this activity (host reset) go.
    const base = DRAFT_PREFIX + seed.slice(0, seed.lastIndexOf("|") + 1);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k !== DRAFT_PREFIX + seed && k.startsWith(base)) localStorage.removeItem(k);
    }
    if (d.places.size === 0) localStorage.removeItem(DRAFT_PREFIX + seed);
    else localStorage.setItem(DRAFT_PREFIX + seed, JSON.stringify({ places: [...d.places].map(([id, [x, y]]) => [id, x, y]), seen: (d.seen ?? []).slice(-MAX_SEEN) }));
  } catch {
    /* storage full or blocked */
  }
}

const pct = (v: number) => `${v}%`;

/** The square grid: interactive (one dot) or read-only (numbered dots). Hidden from screen readers. */
export function MiniGrid({
  def, dots, onPlace, disabled,
}: {
  def: MatrixDef;
  dots: Array<{ item: MatrixItem; index: number; x: number; y: number; hollow?: boolean; small?: boolean; ring?: boolean }>;
  onPlace?(x: number, y: number): void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const place = (e: ReactPointerEvent) => {
    const el = ref.current;
    if (!el || !onPlace || disabled) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    onPlace(clampValue(((e.clientX - r.left) / r.width) * 100), clampValue((1 - (e.clientY - r.top) / r.height) * 100));
  };
  return (
    <div className="ob-mx-wrap">
      <div className="ob-mx-yname">{def.y.name}</div>
      <div className="ob-mx-gridcol">
        <div className="ob-mx-end ob-mx-yhigh">{def.y.high}</div>
        <div
          ref={ref}
          className={"ob-mx-grid" + (onPlace ? " ob-mx-live" : "")}
          aria-hidden="true"
          data-testid="matrix-grid"
          onPointerDown={(e) => {
            if (!onPlace || disabled) return;
            drag.current = true;
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {
              /* jsdom / synthetic events */
            }
            place(e);
          }}
          onPointerMove={(e) => {
            if (drag.current) place(e);
          }}
          onPointerUp={() => (drag.current = false)}
          onPointerCancel={() => (drag.current = false)}
        >
          <span className="ob-mx-q ob-mx-tl">{def.quadrants.tl}</span>
          <span className="ob-mx-q ob-mx-tr">{def.quadrants.tr}</span>
          <span className="ob-mx-q ob-mx-bl">{def.quadrants.bl}</span>
          <span className="ob-mx-q ob-mx-br">{def.quadrants.br}</span>
          {dots.map((d) => {
            const bg = itemColor(d.item.color);
            const empty = d.hollow || d.ring;
            return (
              <span
                key={(d.ring ? "you:" : "") + d.item.id}
                className={"ob-mx-dot" + (d.hollow ? " ob-mx-hollow" : "") + (d.small ? " ob-mx-small" : "") + (d.ring ? " ob-mx-ring" : "")}
                style={{ left: pct(d.x), top: pct(100 - d.y), background: empty ? "transparent" : bg, color: readableOn(bg), borderColor: bg }}
              >
                {empty ? "" : d.index + 1}
              </span>
            );
          })}
        </div>
        <div className="ob-mx-end ob-mx-ylow">{def.y.low}</div>
        <div className="ob-mx-xends">
          <span>{def.x.low}</span>
          <span>{def.x.high}</span>
        </div>
        <div className="ob-mx-xname">{def.x.name}</div>
      </div>
    </div>
  );
}

function Slider({ axis, item, value, onChange, disabled }: { axis: MatrixDef["x"]; item: MatrixItem; value: number; onChange(v: number): void; disabled: boolean }) {
  return (
    <label className="ob-mx-slider">
      <span className="ob-mx-slabel">{axis.name}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        disabled={disabled}
        aria-label={`${axis.name} for ${item.text}`}
        aria-valuetext={`${value} of 100, between ${axis.low || "low"} and ${axis.high || "high"}`}
        onChange={(e) => onChange(clampValue(Number(e.target.value)))}
      />
      <span className="ob-mx-sends" aria-hidden="true">
        <span>{axis.low}</span>
        <span>{axis.high}</span>
      </span>
    </label>
  );
}

/** Items the host added after this person was shown the list, not placed yet (in item order). */
function newItems(def: MatrixDef, seen: ReadonlySet<string>, ...placed: ReadonlyArray<ReadonlyMap<string, unknown>>): MatrixItem[] {
  return def.items.filter((i) => !seen.has(i.id) && !placed.some((p) => p.has(i.id)));
}

/** Seeds whose next answer form opens at the first new item ("Place it" on the sent screen). */
const placeNew = new Set<string>();

export function MatrixParticipant({ def, value, onChange, disabled, seed }: ParticipantProps<MatrixDef, MatrixResponse>) {
  const [draft] = useState(() => loadDraft(seed, def));
  const [places, setPlaces] = useState<Places>(() => (value ? placesFrom(def, value) : draft?.places ?? new Map()));
  // Items this person was shown; ones the host adds later get the "new items" banner.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(draft?.seen ?? def.items.map((i) => i.id)));
  // From the sent screen's "Place it": open at the first new item (and move focus to it).
  // Read in the initializer (pure: StrictMode may run it twice), consumed in an effect.
  const [fromBanner] = useState(() => !!seed && placeNew.has(seed));
  useEffect(() => {
    if (seed) placeNew.delete(seed);
  }, [seed]);
  // Coming back to change a sent answer (or to a saved draft) starts at the review.
  const [step, setStep] = useState(() => {
    if (fromBanner && places.size > 0) {
      const nx = newItems(def, seen, places)[0];
      if (nx) return def.items.indexOf(nx);
    }
    return places.size ? def.items.length : 0;
  });
  // After a jump to a new item ("Place it"), Next and Skip go back to the review.
  const [jump, setJump] = useState(fromBanner);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(!fromBanner);
  const items = def.items;
  const n = items.length;
  const at = Math.min(step, n);
  const fresh = places.size > 0 ? newItems(def, seen, places) : [];

  // Items removed by the host: drop their places; the step stays in range.
  const ids = items.map((i) => i.id).join(",");
  useEffect(() => {
    setPlaces((p) => {
      const keep = new Set(items.map((i) => i.id));
      const next: Places = new Map([...p].filter(([id]) => keep.has(id)));
      return next.size === p.size ? p : next;
    });
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onChange(responseOf(def, places));
  }, [places, def]); // eslint-disable-line react-hooks/exhaustive-deps

  // The item on screen counts as seen.
  const shownId = at < n ? items[at]!.id : null;
  useEffect(() => {
    if (shownId) setSeen((s) => (s.has(shownId) ? s : new Set(s).add(shownId)));
  }, [shownId]);

  useEffect(() => saveDraft(seed, { places, seen: [...seen] }), [places, seen, seed]);

  const banner =
    fresh.length > 0 ? (
      <div className="ob-mx-banner" role="status">
        <span>{MX.newItems(fresh.length)}</span>
        <button type="button" className="ob-join-btn" disabled={disabled} onClick={() => {
          setJump(true);
          setStep(items.indexOf(fresh[0]!));
        }}>
          {MX.placeIt(fresh.length)}
        </button>
      </div>
    ) : null;

  // Screen readers announce the new item: focus its heading on every step (not on mount).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [at]);

  const set = (id: string, x: number, y: number) => setPlaces((p) => new Map(p).set(id, [x, y]));

  if (at >= n) {
    const missing = items.filter((i) => !places.has(i.id)).length;
    const placed = items.map((item, index) => ({ item, index, p: places.get(item.id) })).filter((r) => r.p);
    const label = placed.map(({ item, index, p }) => `${index + 1}, ${item.text}: ${def.x.name} ${p![0]}, ${def.y.name} ${p![1]}`).join(". ");
    return (
      <div className="ob-mx">
        {banner}
        <h2 ref={heading} tabIndex={-1} className="ob-mx-h2">{MX.check}</h2>
        <div role="img" aria-label={label || MX.nothing}>
          <MiniGrid def={def} dots={placed.map(({ item, index, p }) => ({ item, index, x: p![0], y: p![1] }))} />
        </div>
        <ul className="ob-mx-review">
          {items.map((item, i) => {
            const p = places.get(item.id);
            return (
              <li key={item.id}>
                <button type="button" className="ob-join-option ob-mx-row" disabled={disabled} aria-label={MX.edit(item.text)} onClick={() => setStep(i)}>
                  <span className="ob-mx-num" style={{ background: itemColor(item.color), color: readableOn(itemColor(item.color)) }} aria-hidden="true">{i + 1}</span>
                  <span className="ob-mx-rowtext">{item.text}</span>
                  <span className="ob-mx-rowval">{p ? `${def.x.name} ${p[0]} · ${def.y.name} ${p[1]}` : MX.skipped}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {places.size === 0 ? (
          <p className="ob-join-line">{MX.nothing}</p>
        ) : def.requireAll && missing > 0 ? (
          <p className="ob-join-line">{MX.left(missing)}</p>
        ) : null}
      </div>
    );
  }

  const item = items[at]!;
  const p = places.get(item.id);
  const [vx, vy] = p ?? [MATRIX_MID, MATRIX_MID];
  const last = at === n - 1;
  const forward = () => {
    setStep(jump ? n : at + 1);
    setJump(false);
  };
  return (
    <div className="ob-mx">
      {banner}
      <p className="ob-mx-progress">{MX.progress(at + 1, n)}</p>
      <div className="ob-mx-bar" role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={at + 1} aria-label={MX.progress(at + 1, n)}>
        <span style={{ width: pct(((at + 1) / n) * 100) }} />
      </div>
      <h2 ref={heading} tabIndex={-1} className="ob-mx-h2">
        <span className="ob-mx-num" style={{ background: itemColor(item.color), color: readableOn(itemColor(item.color)) }} aria-hidden="true">{at + 1}</span>{" "}
        {item.text}
      </h2>
      <MiniGrid def={def} disabled={disabled} dots={[{ item, index: at, x: vx, y: vy, hollow: !p }]} onPlace={(x, y) => set(item.id, x, y)} />
      {!p && <p className="ob-mx-hint">{MX.hint}</p>}
      <Slider axis={def.x} item={item} value={vx} disabled={disabled} onChange={(v) => set(item.id, v, p ? vy : MATRIX_MID)} />
      <Slider axis={def.y} item={item} value={vy} disabled={disabled} onChange={(v) => set(item.id, p ? vx : MATRIX_MID, v)} />
      {!p && (
        <button type="button" className="ob-join-link" disabled={disabled} onClick={() => set(item.id, MATRIX_MID, MATRIX_MID)}>
          {MX.middle}
        </button>
      )}
      {def.requireAll && !p && <p className="ob-join-line">{MX.mustPlace}</p>}
      <div className="ob-mx-nav">
        {at > 0 && (
          <button type="button" className="ob-join-btn" onClick={() => {
            setJump(false);
            setStep(at - 1);
          }}>
            {MX.back}
          </button>
        )}
        {!def.requireAll && !p && (
          <button type="button" className="ob-join-btn" onClick={forward}>
            {MX.skip}
          </button>
        )}
        <button type="button" className="ob-join-btn" disabled={!p} onClick={forward}>
          {last || jump ? MX.review : MX.next}
        </button>
      </div>
    </div>
  );
}

/**
 * Sent screen (J6) notice: "2 new items to place" with "Place it", when the host added items
 * after this person answered. "Place it" opens the answer form at the first new item.
 */
export function MatrixSentNotice({ def, mine, state, canChange, seed, onChange }: ParticipantSentProps<MatrixDef>) {
  // Back on the sent screen: a "Place it" that never reached the form (activity closed) is void.
  useEffect(() => {
    if (seed) placeNew.delete(seed);
  }, [seed]);
  if (state !== "open" || !canChange || !onChange || !seed) return null;
  const draft = loadDraft(seed, def);
  // No record of what this person saw (storage blocked, old draft): no banner rather than a wrong one.
  if (!draft?.seen) return null;
  const parsed = MatrixResponseSchema.safeParse(mine);
  const sent = parsed.success ? placesFrom(def, parsed.data) : new Map<string, [number, number]>();
  if (sent.size === 0) return null;
  const fresh = newItems(def, new Set(draft.seen), sent, draft.places);
  if (fresh.length === 0) return null;
  return (
    <div className="ob-mx-banner" role="status">
      <span>{MX.newItems(fresh.length)}</span>
      <button
        type="button"
        className="ob-join-btn"
        onClick={() => {
          placeNew.add(seed);
          onChange();
        }}
      >
        {MX.placeIt(fresh.length)}
      </button>
    </div>
  );
}

/** Group averages on the phone (no individual dots of other people); `mine`: own placements as "You" rings. */
export function MatrixParticipantResults({ def, results, mine }: { def: MatrixDef; results: MatrixResults; mine?: unknown }) {
  const rows = matrixRows(def, results);
  if (results.respondents === 0) return <p className="ob-join-line">{MX.noAnswers}</p>;
  const placed = rows.filter((r) => r.r);
  const parsed = MatrixResponseSchema.safeParse(mine);
  const you = parsed.success ? placesFrom(def, parsed.data) : new Map<string, [number, number]>();
  const rings = rows.filter(({ item }) => you.has(item.id)).map(({ item, index }) => ({ item, index, x: you.get(item.id)![0], y: you.get(item.id)![1], ring: true }));
  return (
    <div className="ob-mx" aria-label="Results">
      <MiniGrid def={def} dots={[...rings, ...placed.map(({ item, index, r }) => ({ item, index, x: r!.x!, y: r!.y! }))]} />
      <ul className="ob-join-results ob-mx-legend">
        {rows.map(({ item, index, r }) => (
          <li key={item.id}>
            <span>
              <span className="ob-mx-num" style={{ background: itemColor(item.color), color: readableOn(itemColor(item.color)) }} aria-hidden="true">{index + 1}</span>{" "}
              {item.text}
            </span>
            <span className="ob-join-count">
              {r ? `${def.x.name} ${r.x} · ${def.y.name} ${r.y} · ${MX.answers(r.n)}` : MX.noAnswers}
              {you.has(item.id) && (
                <span className="ob-mx-you">{`${MX.you}: ${def.x.name} ${you.get(item.id)![0]} · ${def.y.name} ${you.get(item.id)![1]}`}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <table className="ob-mx-sr">
        <caption>Average positions, 0 to 100</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">{def.x.name}</th>
            <th scope="col">{def.y.name}</th>
            <th scope="col">Answers</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, r }) => (
            <tr key={item.id}>
              <th scope="row">{item.text}</th>
              <td>{r ? r.x : ""}</td>
              <td>{r ? r.y : ""}</td>
              <td>{r ? r.n : 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const matrixJoin: KindJoinUI<MatrixDef, MatrixResponse, MatrixResults> = {
  kind: "matrix",
  Participant: MatrixParticipant,
  ParticipantResults: MatrixParticipantResults,
  SentNotice: MatrixSentNotice,
};

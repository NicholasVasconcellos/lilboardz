/**
 * Editor fields for the `points` kind (plan 10, 3.1): items (text, colour, order), total,
 * step, "Must use all points". While answers exist (`locked`), only item text, colour and
 * order can change: ids stay stable, so answers still match.
 */
import { useId, useMemo, useState } from "react";
import { cleanText } from "@open-board/schema/collab";
import { COLORS } from "@open-board/schema";
type ColorName = (typeof COLORS)[number];
import {
  clampStep,
  MAX_POINTS_ITEM_TEXT,
  MAX_POINTS_ITEMS,
  MAX_POINTS_TOTAL,
  MIN_POINTS_ITEMS,
  MIN_POINTS_TOTAL,
  newPointsItemId,
  POINTS_STEPS,
  PointsDef,
  pointsItemColor,
  type PointsItem,
} from "@open-board/schema/engage";
import type { KindEditorUI } from "../types";

export const POINTS_EDITOR_COPY = {
  locked: "Reset responses to change items or points.",
  tooFew: `Add at least ${MIN_POINTS_ITEMS} items.`,
  tooMany: `Up to ${MAX_POINTS_ITEMS} items.`,
  dup: "Give each item a different name.",
  empty: "Name every item.",
  total: `Total must be between ${MIN_POINTS_TOTAL} and ${MAX_POINTS_TOTAL}.`,
} as const;

interface Row {
  id: string;
  text: string;
  color?: ColorName;
}

/** Problems with a set of rows, or null. Empty rows count as missing names. */
export function itemsError(rows: Row[]): string | null {
  const texts = rows.map((r) => cleanText(r.text, MAX_POINTS_ITEM_TEXT));
  if (rows.length < MIN_POINTS_ITEMS) return POINTS_EDITOR_COPY.tooFew;
  if (rows.length > MAX_POINTS_ITEMS) return POINTS_EDITOR_COPY.tooMany;
  if (texts.some((t) => !t)) return POINTS_EDITOR_COPY.empty;
  if (new Set(texts.map((t) => t.toLowerCase())).size !== texts.length) return POINTS_EDITOR_COPY.dup;
  return null;
}

/**
 * Local rows (with an unsaved error) rebased onto a def that changed under them (a remote edit):
 * fields the user changed keep the local value, the rest follow the new def; items removed on
 * either side drop out, remote additions appear, rows added locally stay at the end.
 */
export function rebaseRows(base: readonly Row[], rows: readonly Row[], next: readonly Row[]): Row[] {
  const baseById = new Map(base.map((r) => [r.id, r]));
  const localById = new Map(rows.map((r) => [r.id, r]));
  const nextIds = new Set(next.map((r) => r.id));
  const out: Row[] = [];
  for (const n of next) {
    const local = localById.get(n.id);
    const was = baseById.get(n.id);
    if (!local) {
      if (!was) out.push(n);
      continue;
    }
    const text = was && local.text === was.text ? n.text : local.text;
    const color = was && local.color === was.color ? n.color : local.color;
    out.push(color ? { id: n.id, text, color } : { id: n.id, text });
  }
  for (const r of rows) if (!baseById.has(r.id) && !nextIds.has(r.id)) out.push(r);
  return out;
}

const totalOk = (v: number) => Number.isInteger(v) && v >= MIN_POINTS_TOTAL && v <= MAX_POINTS_TOTAL;

type EditorProps = { def: PointsDef; onChange(def: PointsDef): void; locked?: boolean };

/** The stored def comes straight from the board record: parse it (defaults filled) before editing. */
export function PointsEditor({ def: raw, ...rest }: EditorProps) {
  const parsed = useMemo(() => PointsDef.safeParse(raw), [raw]);
  if (!parsed.success) return <p className="ob-pop-help">This activity's items can't be edited here.</p>;
  return <PointsFields def={parsed.data} {...rest} />;
}

function PointsFields({ def, onChange, locked = false }: EditorProps) {
  // Local rows keep what the user is typing (an empty or duplicate name is not saved until fixed),
  // with the def items they started from, so a remote edit meanwhile is merged in, not lost.
  const [local, setLocal] = useState<{ base: readonly Row[]; rows: Row[] } | null>(null);
  const [totalDraft, setTotalDraft] = useState<string | null>(null);
  const ids = useId();
  const itemsErrId = `${ids}-items-err`;
  const totalErrId = `${ids}-total-err`;
  const rows = local && (local.base === def.items ? local.rows : rebaseRows(local.base, local.rows, def.items));
  const setRows = (next: Row[] | null) => setLocal(next && { base: def.items, rows: next });
  const shown: Row[] = rows ?? def.items;
  const err = itemsError(shown);
  const names = shown.map((r) => cleanText(r.text, MAX_POINTS_ITEM_TEXT).toLowerCase());
  /** The row's own name is missing or repeated. */
  const rowBad = (i: number) => !names[i] || names.indexOf(names[i]!) !== names.lastIndexOf(names[i]!);
  const totalNum = Number(totalDraft ?? def.total);
  const totalErr = totalOk(totalNum) ? null : POINTS_EDITOR_COPY.total;

  const commitRows = (next: Row[]) => {
    setRows(next);
    if (itemsError(next)) return;
    const items: PointsItem[] = next.map((r) => {
      const text = cleanText(r.text, MAX_POINTS_ITEM_TEXT);
      return r.color ? { id: r.id, text, color: r.color } : { id: r.id, text };
    });
    const d = PointsDef.safeParse({ ...def, items });
    if (d.success) {
      onChange(d.data);
      setRows(null);
    }
  };
  const update = (i: number, patch: Partial<Row>) => commitRows(shown.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= shown.length) return;
    const next = [...shown];
    [next[i], next[j]] = [next[j]!, next[i]!];
    // Keep each item's colour when it moves (default colours go by position).
    commitRows(next.map((r) => ({ ...r, color: r.color ?? pointsItemColor({ items: shown }, shown.indexOf(r)) })));
  };

  return (
    <div className="ob-col ob-points-editor">
      <span className="ob-pop-label" id="ob-points-items-label">Items</span>
      <ul className="ob-points-edit-list" aria-labelledby="ob-points-items-label">
        {shown.map((r, i) => (
          <li key={r.id} className="ob-points-edit-row">
            <select
              className="ob-input ob-points-edit-color"
              aria-label={`Colour of item ${i + 1}`}
              value={pointsItemColor({ items: shown }, i)}
              onChange={(e) => update(i, { color: e.target.value as ColorName })}
            >
              {COLORS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              className="ob-input ob-points-edit-text"
              aria-label={`Item ${i + 1}`}
              maxLength={MAX_POINTS_ITEM_TEXT}
              value={r.text}
              aria-invalid={err ? rowBad(i) : undefined}
              aria-describedby={err ? itemsErrId : undefined}
              onChange={(e) => update(i, { text: e.target.value })}
            />
            <button type="button" className="ob-pill" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="ob-pill" aria-label={`Move item ${i + 1} down`} disabled={i === shown.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button
              type="button"
              className="ob-pill"
              aria-label={`Remove item ${i + 1}`}
              disabled={locked || shown.length <= MIN_POINTS_ITEMS}
              onClick={() => commitRows(shown.filter((_, k) => k !== i))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="ob-pill"
        disabled={locked || shown.length >= MAX_POINTS_ITEMS}
        onClick={() => {
          const used = new Set(shown.map((r) => cleanText(r.text, MAX_POINTS_ITEM_TEXT).toLowerCase()));
          let k = shown.length + 1;
          while (used.has(`option ${k}`)) k++;
          commitRows([...shown, { id: newPointsItemId(), text: `Option ${k}` }]);
        }}
      >
        Add item
      </button>
      {err && <p id={itemsErrId} className="ob-engage-error" role="alert">{err}</p>}

      <label className="ob-pop-label" htmlFor="ob-points-total">Total points</label>
      <input
        id="ob-points-total"
        className="ob-input"
        type="number"
        min={MIN_POINTS_TOTAL}
        max={MAX_POINTS_TOTAL}
        step={1}
        disabled={locked}
        value={totalDraft ?? String(def.total)}
        aria-invalid={!!totalErr}
        aria-describedby={totalErr ? totalErrId : undefined}
        onChange={(e) => {
          setTotalDraft(e.target.value);
          const v = Number(e.target.value);
          if (!totalOk(v)) return;
          onChange({ ...def, total: v, step: clampStep(def.step, v) });
        }}
        onBlur={() => {
          if (!totalErr) setTotalDraft(null);
        }}
      />
      {totalErr && <p id={totalErrId} className="ob-engage-error" role="alert">{totalErr}</p>}

      <label className="ob-pop-label" htmlFor="ob-points-step">Step</label>
      <select
        id="ob-points-step"
        className="ob-input"
        disabled={locked}
        value={def.step}
        onChange={(e) => onChange({ ...def, step: clampStep(Number(e.target.value), def.total) })}
      >
        {POINTS_STEPS.filter((s) => s <= def.total).map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>

      <label className="ob-check">
        <input type="checkbox" disabled={locked} checked={def.mustSpendAll} onChange={(e) => onChange({ ...def, mustSpendAll: e.target.checked })} /> Must use all points
      </label>
      {locked && <p className="ob-pop-help" role="note">{POINTS_EDITOR_COPY.locked}</p>}
    </div>
  );
}

export const pointsEditor: KindEditorUI<PointsDef> = {
  kind: "points",
  icon: <span aria-hidden="true">100</span>,
  description: "People split a budget of points over items. Shows the average per item.",
  Editor: PointsEditor,
};

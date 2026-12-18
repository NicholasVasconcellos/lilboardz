/**
 * Ranking definition fields (plan 06, 3.1): items (2 to 10, unique, 80 chars) with add,
 * remove and up/down, plus the partial and shuffle toggles. Item ids never change on rename
 * or reorder. Only valid defs are written; invalid rows show an inline error and block Start.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { cleanText } from "@open-board/schema/collab";
import { MAX_RANK_ITEM_TEXT, MAX_RANK_ITEMS, MIN_RANK_ITEMS, newRankItem, type RankingDef, type RankItem } from "@open-board/schema/engage";
import type { KindEditorCtx, KindEditorUI } from "../types";
import "./ranking.css";

export const RANK_EDITOR_COPY = {
  items: "Items",
  item: (i: number) => `Item ${i}`,
  add: "Add item",
  max: `${MAX_RANK_ITEMS} items max`,
  pasteCut: `Only ${MAX_RANK_ITEMS} items fit`,
  empty: "Type an item",
  dup: "Already in the list",
  notReady: "Fix the items",
  partial: "Allow partial ranking",
  partialHelp: "Off: people rank every item.",
  shuffle: "Shuffle items for each person",
} as const;

/** Error per row id: empty text or a case-insensitive duplicate of an earlier row. */
export function itemErrors(rows: readonly RankItem[]): Map<string, string> {
  const out = new Map<string, string>();
  const seen = new Set<string>();
  for (const r of rows) {
    const t = cleanText(r.text, MAX_RANK_ITEM_TEXT);
    if (!t) out.set(r.id, RANK_EDITOR_COPY.empty);
    else if (seen.has(t.toLowerCase())) out.set(r.id, RANK_EDITOR_COPY.dup);
    else seen.add(t.toLowerCase());
  }
  return out;
}

function freshItem(rows: readonly RankItem[], text = ""): RankItem {
  let it = newRankItem(text);
  while (rows.some((r) => r.id === it.id)) it = newRankItem(text);
  return it;
}

export function RankingEditor({ def, onChange, ctx }: { def: RankingDef; onChange(def: RankingDef): void; ctx?: KindEditorCtx }) {
  const [rows, setRows] = useState<RankItem[]>(def.items);
  const [note, setNote] = useState<string | null>(null);
  const emitted = useRef(JSON.stringify(def.items));
  const focusId = useRef<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const uid = useId();

  // Another tab, MCP or undo changed the items: show them.
  useEffect(() => {
    const j = JSON.stringify(def.items);
    if (j !== emitted.current) {
      emitted.current = j;
      setRows(def.items);
    }
  }, [def.items]);

  useLayoutEffect(() => {
    const id = focusId.current;
    if (!id) return;
    focusId.current = null;
    listRef.current?.querySelector<HTMLInputElement>(`[data-item="${id}"]`)?.focus();
  });

  const errors = itemErrors(rows);
  // Invalid rows aren't saved: keep Start disabled until they're fixed (or the editor closes).
  const blocked = errors.size > 0 || rows.length < MIN_RANK_ITEMS || rows.length > MAX_RANK_ITEMS;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  useEffect(() => {
    ctxRef.current?.setNotReady?.(blocked ? RANK_EDITOR_COPY.notReady : null);
  }, [blocked]);
  useEffect(() => () => ctxRef.current?.setNotReady?.(null), []);

  const commit = (next: RankItem[]) => {
    setRows(next);
    if (itemErrors(next).size > 0 || next.length < MIN_RANK_ITEMS || next.length > MAX_RANK_ITEMS) return;
    const items = next.map((r) => ({ id: r.id, text: cleanText(r.text, MAX_RANK_ITEM_TEXT) }));
    const j = JSON.stringify(items);
    if (j === emitted.current) return;
    emitted.current = j;
    onChange({ ...def, items });
  };

  const addAfter = (i: number, text = "") => {
    if (rows.length >= MAX_RANK_ITEMS) return;
    const it = freshItem(rows, text);
    focusId.current = it.id;
    commit([...rows.slice(0, i + 1), it, ...rows.slice(i + 1)]);
  };
  const removeAt = (i: number, focusPrev = false) => {
    if (rows.length <= MIN_RANK_ITEMS) return;
    const prev = rows[i - 1] ?? rows[i + 1];
    if (focusPrev && prev) focusId.current = prev.id;
    commit(rows.filter((_, j) => j !== i));
  };
  const moveRow = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    commit(next);
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addAfter(i);
    } else if (e.key === "Backspace" && e.currentTarget.value === "" && rows.length > MIN_RANK_ITEMS) {
      e.preventDefault();
      removeAt(i, true);
    }
  };
  const onPaste = (i: number, e: ClipboardEvent<HTMLInputElement>) => {
    const raw = e.clipboardData.getData("text");
    if (!/[\r\n]/.test(raw)) return;
    e.preventDefault();
    const lines = raw.split(/\r?\n/).map((l) => cleanText(l, MAX_RANK_ITEM_TEXT)).filter(Boolean);
    if (!lines.length) return;
    const cur = rows[i]!;
    const keepCur = cleanText(cur.text, MAX_RANK_ITEM_TEXT) !== "";
    const first = keepCur ? [] : [{ ...cur, text: lines[0]! }];
    const rest = keepCur ? lines : lines.slice(1);
    const room = MAX_RANK_ITEMS - rows.length;
    const extra: RankItem[] = [];
    for (const t of rest.slice(0, Math.max(0, room))) extra.push(freshItem([...rows, ...extra], t));
    setNote(rest.length > room ? RANK_EDITOR_COPY.pasteCut : null);
    const next = [...rows.slice(0, i), ...(keepCur ? [cur] : first), ...extra, ...rows.slice(i + 1)];
    focusId.current = (extra[extra.length - 1] ?? next[i])!.id;
    commit(next);
  };

  const full = rows.length >= MAX_RANK_ITEMS;
  return (
    <div className="ob-col ob-rank-editor">
      <span className="ob-pop-label" id={`${uid}-items`}>{RANK_EDITOR_COPY.items}</span>
      <ol className="ob-rank-edit-list" ref={listRef} aria-labelledby={`${uid}-items`}>
        {rows.map((r, i) => {
          const err = errors.get(r.id);
          const errId = `${uid}-err-${r.id}`;
          return (
            <li key={r.id} className="ob-rank-edit-row">
              <div className="ob-rank-edit-line">
                <input
                  className="ob-input"
                  data-item={r.id}
                  aria-label={RANK_EDITOR_COPY.item(i + 1)}
                  maxLength={MAX_RANK_ITEM_TEXT}
                  value={r.text}
                  aria-invalid={!!err}
                  aria-describedby={err ? errId : undefined}
                  onChange={(e) => commit(rows.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)))}
                  onKeyDown={(e) => onKey(i, e)}
                  onPaste={(e) => onPaste(i, e)}
                  onBlur={(e) => {
                    if (!cleanText(e.target.value, MAX_RANK_ITEM_TEXT) && rows.length > MIN_RANK_ITEMS && rows.some((x) => x.id === r.id)) {
                      removeAt(rows.findIndex((x) => x.id === r.id));
                    }
                  }}
                />
                <button type="button" className="ob-rank-edit-btn" aria-label={`Move ${RANK_EDITOR_COPY.item(i + 1)} up`} disabled={i === 0} onClick={() => moveRow(i, -1)}>
                  ↑
                </button>
                <button type="button" className="ob-rank-edit-btn" aria-label={`Move ${RANK_EDITOR_COPY.item(i + 1)} down`} disabled={i === rows.length - 1} onClick={() => moveRow(i, 1)}>
                  ↓
                </button>
                <button type="button" className="ob-rank-edit-btn" aria-label={`Remove ${RANK_EDITOR_COPY.item(i + 1)}`} disabled={rows.length <= MIN_RANK_ITEMS} onClick={() => removeAt(i)}>
                  ×
                </button>
              </div>
              {err && (
                <p id={errId} className="ob-engage-error" role="alert">
                  {err}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" className="ob-pill" disabled={full} onClick={() => addAfter(rows.length - 1)}>
        + {RANK_EDITOR_COPY.add}
      </button>
      {full && <p className="ob-pop-help">{RANK_EDITOR_COPY.max}</p>}
      {note && <p className="ob-pop-help" role="status">{note}</p>}
      <label className="ob-check">
        <input type="checkbox" checked={def.allowPartial} onChange={(e) => onChange({ ...def, allowPartial: e.target.checked })} /> {RANK_EDITOR_COPY.partial}
      </label>
      <p className="ob-pop-help">{RANK_EDITOR_COPY.partialHelp}</p>
      <label className="ob-check">
        <input type="checkbox" checked={def.shuffle} onChange={(e) => onChange({ ...def, shuffle: e.target.checked })} /> {RANK_EDITOR_COPY.shuffle}
      </label>
    </div>
  );
}

export const RankingIcon = () => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 5h8M3 10h8M3 15h8" />
    <path d="M15.5 4v12M13 6.5l2.5-2.5 2.5 2.5M13 13.5l2.5 2.5 2.5-2.5" />
  </svg>
);

/** Card height for `n` items (plan 06, 3.1 sizing rule: 96 + 44 per item). */
export const rankingCardHeight = (n: number) => 96 + 44 * n;

export const rankingEditor: KindEditorUI<RankingDef> = {
  kind: "ranking",
  icon: <RankingIcon />,
  description: "People put items in order; the board shows the group ranking.",
  Editor: RankingEditor,
  minHeight: (def) => rankingCardHeight(Array.isArray(def.items) ? def.items.length : 0),
};

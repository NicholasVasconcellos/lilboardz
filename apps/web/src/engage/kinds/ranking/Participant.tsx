/**
 * Ranking answer form (plan 06, 3.2 to 3.5): tap items in order, then fix the order by
 * dragging (handle or long-press), with the up/down buttons or with the keyboard.
 * Never writes to the doc: reports `{ order }` (or null while incomplete) through onChange.
 * Join bundle: no imports from src/app or the canvas drawer.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { reconcileOrder, shuffledItems, MAX_RANK_ITEMS, RANK_ITEM_ID, RankingResponse, type RankingDef, type RankingResults } from "@open-board/schema/engage/ranking";
import type { KindJoinUI, ParticipantProps, ParticipantSentProps } from "../types";
import { RankingResultsList } from "./Results";
import { addToOrder, move, removeFromOrder } from "./reorder";
import { useReorder } from "./useReorder";
import "./ranking.css";

export const RANK_COPY = {
  helper: "Tap the items in your order, best first.",
  yours: "Your ranking",
  pool: "Not ranked yet",
  placeholder: "Tap an item below to put it first",
  rankAll: (n: number) => `Rank all ${n} items to send`,
  rankOne: "Rank at least one item",
  changed: "The host changed the items. Check your ranking.",
  newItem: "A new item was added. Change your answer to rank it.",
  moveUp: (t: string) => `Move ${t} up`,
  moveDown: (t: string) => `Move ${t} down`,
  remove: (t: string) => `Remove ${t} from your ranking`,
  reorder: (t: string) => `Reorder ${t}`,
  added: (t: string, p: number, n: number) => `${t} added at position ${p} of ${n}`,
  moved: (t: string, p: number, n: number) => `${t} moved to position ${p} of ${n}`,
  removed: (t: string) => `${t} removed`,
  picked: (t: string) => `${t} picked up. Use arrow keys to move.`,
  dropped: (p: number) => `Dropped at position ${p}`,
  cancelled: "Move cancelled",
} as const;

const DRAFT_PREFIX = "lb-engage-rank:";

function loadDraft(seed: string | undefined, def: RankingDef): string[] | null {
  if (!seed) return null;
  try {
    const raw = JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + seed) ?? "null");
    if (!Array.isArray(raw) || raw.length > MAX_RANK_ITEMS || !raw.every((x) => typeof x === "string" && RANK_ITEM_ID.test(x))) return null;
    const order = reconcileOrder(raw, def);
    return order.length === raw.length ? order : null;
  } catch {
    return null;
  }
}
function saveDraft(seed: string | undefined, order: string[]) {
  if (!seed) return;
  try {
    sessionStorage.setItem(DRAFT_PREFIX + seed, JSON.stringify(order));
  } catch {
    /* storage full or blocked */
  }
}

type Focus = { id: string; part: "handle" | "up" | "down" | "pool" } | null;

export function RankingParticipant({ def, value, onChange, disabled, seed }: ParticipantProps<RankingDef, RankingResponse>) {
  const n = def.items.length;
  const text = useMemo(() => new Map(def.items.map((i) => [i.id, i.text])), [def.items]);
  const [order, setOrder] = useState<string[]>(() => (value ? reconcileOrder(value.order, def) : loadDraft(seed, def) ?? []));
  const [say, setSay] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ id: string; before: string[] } | null>(null);
  const focus = useRef<Focus>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const poolRef = useRef<HTMLUListElement>(null);
  const report = useRef(onChange);
  report.current = onChange;

  const idsKey = def.items.map((i) => i.id).join(",");
  const lastIds = useRef(idsKey);

  const complete = order.length > 0 && (def.allowPartial || order.length === n);
  useEffect(() => {
    report.current(complete ? { order } : null);
    saveDraft(seed, order);
  }, [order, complete, seed]);

  const { preview, dragging, handleProps, cancel } = useReorder({
    order,
    enabled: !disabled,
    listRef,
    commit: (next, id, to) => {
      setOrder(next);
      setSay(RANK_COPY.moved(text.get(id) ?? "", to + 1, n));
    },
  });

  // Republished def: keep the order by id; removed items drop out, new ones go to the pool.
  // A drag in progress is cancelled so its stale order is never committed.
  const cancelDrag = useRef(cancel);
  cancelDrag.current = cancel;
  useEffect(() => {
    if (lastIds.current === idsKey) return;
    lastIds.current = idsKey;
    cancelDrag.current();
    setPicked(null);
    setOrder((o) => reconcileOrder(o, def));
    setNotice(RANK_COPY.changed);
  }, [idsKey, def]);

  useLayoutEffect(() => {
    const f = focus.current;
    if (!f) return;
    focus.current = null;
    const root = f.part === "pool" ? poolRef.current : listRef.current;
    root?.querySelector<HTMLElement>(`[data-focus="${f.part}:${f.id}"]`)?.focus();
  });

  const pool = useMemo(() => {
    const base = def.shuffle && seed ? shuffledItems(def, seed) : def.items;
    return base.filter((i) => !order.includes(i.id));
  }, [def, seed, order]);

  const shown = preview ?? order;
  const label = (id: string) => text.get(id) ?? "";

  const add = (id: string) => {
    if (disabled) return;
    const next = addToOrder(order, id);
    const rest = pool.filter((i) => i.id !== id);
    const idx = pool.findIndex((i) => i.id === id);
    const nextPool = rest[Math.min(idx, rest.length - 1)];
    focus.current = nextPool ? { id: nextPool.id, part: "pool" } : { id, part: "handle" };
    setOrder(next);
    setSay(RANK_COPY.added(label(id), next.length, n));
  };
  const remove = (id: string) => {
    if (disabled) return;
    focus.current = { id, part: "pool" };
    setPicked(null);
    setOrder(removeFromOrder(order, id));
    setSay(RANK_COPY.removed(label(id)));
  };
  const step = (id: string, d: -1 | 1, part: "up" | "down") => {
    const i = order.indexOf(id);
    if (disabled || i < 0 || i + d < 0 || i + d >= order.length) return;
    focus.current = { id, part };
    setOrder(move(order, i, i + d));
    setSay(RANK_COPY.moved(label(id), i + d + 1, n));
  };

  const onHandleKey = (id: string, e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const i = order.indexOf(id);
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (picked?.id === id) {
        setPicked(null);
        setSay(RANK_COPY.dropped(i + 1));
      } else {
        setPicked({ id, before: order });
        setSay(RANK_COPY.picked(label(id)));
      }
      return;
    }
    if (picked?.id !== id) return;
    let to: number | null = null;
    if (e.key === "ArrowUp") to = i - 1;
    else if (e.key === "ArrowDown") to = i + 1;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = order.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      focus.current = { id, part: "handle" };
      setOrder(picked.before);
      setPicked(null);
      setSay(RANK_COPY.cancelled);
      return;
    }
    if (to === null) return;
    e.preventDefault();
    to = Math.max(0, Math.min(order.length - 1, to));
    if (to === i) return;
    focus.current = { id, part: "handle" };
    setOrder(move(order, i, to));
    setSay(RANK_COPY.moved(label(id), to + 1, n));
  };

  const hint = complete ? null : order.length === 0 && def.allowPartial ? RANK_COPY.rankOne : !def.allowPartial ? RANK_COPY.rankAll(n) : null;

  return (
    <div className="ob-rank">
      <p className="ob-join-line ob-rank-help">{RANK_COPY.helper}</p>
      {notice && (
        <p className="ob-join-line ob-join-warn" role="status">
          {notice}
        </p>
      )}
      <h3 className="ob-rank-head">{RANK_COPY.yours}</h3>
      <ol className="ob-rank-list" ref={listRef} aria-label={RANK_COPY.yours}>
        {shown.length === 0 && <li className="ob-rank-empty">{RANK_COPY.placeholder}</li>}
        {shown.map((id, i) => {
          const t = label(id);
          const isPicked = picked?.id === id;
          return (
            <li
              key={id}
              data-rank-id={id}
              className={`ob-rank-row${dragging === id || isPicked ? " ob-rank-lifted" : ""}`}
            >
              <span className="ob-rank-num" aria-hidden="true">{i + 1}</span>
              <button
                type="button"
                className="ob-rank-btn ob-rank-handle"
                aria-label={RANK_COPY.reorder(t)}
                aria-pressed={isPicked}
                aria-disabled={disabled || undefined}
                data-focus={`handle:${id}`}
                onKeyDown={(e) => onHandleKey(id, e)}
                onBlur={() => {
                  if (picked?.id === id) {
                    setPicked(null);
                    setSay(RANK_COPY.dropped(order.indexOf(id) + 1));
                  }
                }}
                {...handleProps(id)}
              >
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                  <path d="M3 5h10M3 8h10M3 11h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
              <span className="ob-rank-text">{t}</span>
              <span className="ob-rank-tools">
                <button
                  type="button"
                  className="ob-rank-btn"
                  aria-label={RANK_COPY.moveUp(t)}
                  aria-disabled={disabled || i === 0 || undefined}
                  data-focus={`up:${id}`}
                  onClick={() => step(id, -1, "up")}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="ob-rank-btn"
                  aria-label={RANK_COPY.moveDown(t)}
                  aria-disabled={disabled || i === shown.length - 1 || undefined}
                  data-focus={`down:${id}`}
                  onClick={() => step(id, 1, "down")}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="ob-rank-btn"
                  aria-label={RANK_COPY.remove(t)}
                  aria-disabled={disabled || undefined}
                  onClick={() => remove(id)}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {pool.length > 0 && (
        <>
          <h3 className="ob-rank-head">{RANK_COPY.pool}</h3>
          <ul className="ob-rank-pool" ref={poolRef} aria-label={RANK_COPY.pool}>
            {pool.map((it) => (
              <li key={it.id}>
                <button type="button" className="ob-join-option ob-rank-chip" disabled={disabled} data-focus={`pool:${it.id}`} onClick={() => add(it.id)}>
                  {it.text}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {hint && <p className="ob-join-line ob-rank-hint">{hint}</p>}
      <p className="ob-rank-sr" aria-live="polite">
        {say}
      </p>
    </div>
  );
}

/** Sent / closed screens (plan 3.2 steps 5 and 6): the participant's own order, read-only. */
export function RankingSent({ def, mine, state, canChange }: ParticipantSentProps<RankingDef>) {
  const parsed = RankingResponse.safeParse(mine);
  if (!parsed.success) return null;
  const order = reconcileOrder(parsed.data.order, def);
  const text = new Map(def.items.map((i) => [i.id, i.text]));
  // A republished def added an item this full ranking doesn't hold yet.
  const missing = !def.allowPartial && def.items.some((i) => !order.includes(i.id));
  return (
    <div className="ob-rank ob-rank-sent">
      {state === "open" && canChange && missing && (
        <p className="ob-join-line ob-join-warn" role="status">
          {RANK_COPY.newItem}
        </p>
      )}
      <h3 className="ob-rank-head">{RANK_COPY.yours}</h3>
      <ol className="ob-rank-list" aria-label={RANK_COPY.yours}>
        {order.map((id, i) => (
          <li key={id} className="ob-rank-row" data-sent-id={id}>
            <span className="ob-rank-num" aria-hidden="true">{i + 1}</span>
            <span className="ob-rank-text">{text.get(id) ?? ""}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export const rankingJoin: KindJoinUI<RankingDef, RankingResponse, RankingResults> = {
  kind: "ranking",
  Participant: RankingParticipant,
  ParticipantResults: RankingResultsList,
  ParticipantSent: RankingSent,
};

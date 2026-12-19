/**
 * Group ranking on the join page (plan 06, 3.4): consensus list, rows glide to their new
 * place (FLIP, 300 ms) unless the user prefers reduced motion. Text nodes only.
 */
import { useLayoutEffect, useRef } from "react";
import { formatAvg, rankingView, rankLabel, type RankingDef, type RankingResults } from "@open-board/schema/engage/ranking";
import "./ranking.css";

export const answeredText = (n: number) => `${n} answered`;

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function RankingResultsList({ def, results }: { def: RankingDef; results: RankingResults }) {
  const view = rankingView(def, results);
  const listRef = useRef<HTMLOListElement>(null);
  const tops = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const next = new Map<string, number>();
    const motion = !reduced();
    for (const el of list.querySelectorAll<HTMLElement>("[data-rank-id]")) {
      const id = el.dataset.rankId!;
      const top = el.getBoundingClientRect().top;
      next.set(id, top);
      const old = tops.current.get(id);
      if (!motion || old === undefined || old === top) continue;
      el.style.transition = "none";
      el.style.transform = `translateY(${old - top}px)`;
      void el.offsetHeight; // apply the start position before transitioning back
      el.style.transition = "transform 300ms ease-out";
      el.style.transform = "";
    }
    tops.current = next;
  });

  return (
    <div className="ob-rank-results">
      <ol className="ob-rank-res" ref={listRef} aria-label="Group ranking">
        {view.rows.map((r) => {
          const avg = r.avg === null ? null : formatAvg(r.avg);
          const a11y = r.rank === null ? r.text : `${r.rank}. ${r.text}, average position ${avg}${r.tied ? ", tied" : ""}`;
          return (
            <li key={r.id} data-rank-id={r.id} className="ob-rank-res-row">
              <span className="ob-rank-sr">{a11y}</span>
              <span className="ob-rank-badge" aria-hidden="true">{view.ranked ? rankLabel(r) || "·" : "·"}</span>
              <span className="ob-rank-res-main" aria-hidden="true">
                <span className="ob-rank-text">{r.text}</span>
                {view.ranked && (
                  <span className="ob-rank-bar">
                    <span className="ob-rank-fill" style={{ width: `${Math.round(r.share * 100)}%` }} />
                  </span>
                )}
              </span>
              {avg !== null && <span className="ob-rank-avg" aria-hidden="true">avg {avg}</span>}
            </li>
          );
        })}
      </ol>
      <p className="ob-join-line ob-rank-count" aria-live="polite">
        {answeredText(view.voters)}
      </p>
    </div>
  );
}

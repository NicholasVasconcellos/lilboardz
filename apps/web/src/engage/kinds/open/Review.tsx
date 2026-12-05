/**
 * Facilitator review of an open-ended activity (plan 03, 3.5): every answer from the live
 * session (hidden ones too), Hide / Show per answer and "Add as sticky". DOM text only.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MAX_RECORDS, type ShapeOf } from "@open-board/schema";
import { OpenDef, OpenResults, answerStickyText, type OpenAnswer } from "@open-board/schema/engage";
import type { Editor } from "../../../app/engine/editor";
import { trapTab, useFocusReturn } from "../../../app/ui/engage/Confirm";
import type { EngageHostApi } from "../../hostTypes";
import type { ReviewProps } from "../types";

export const REVIEW_PAGE = 50;
export const STICKY_SIZE = 200;
const STICKY_GAP = 16;
const STICKY_OFFSET = 40;

/** Live results, re-read on every engage doc change. */
function useLiveResults(host: EngageHostApi, shapeId: string): OpenResults | null {
  const cache = useRef<{ raw: unknown; parsed: OpenResults | null }>({ raw: undefined, parsed: null });
  const read = () => {
    const raw = host.liveResults(shapeId);
    const key = JSON.stringify(raw);
    if (key !== cache.current.raw) {
      const r = OpenResults.safeParse(raw);
      cache.current = { raw: key, parsed: r.success ? r.data : null };
    }
    return cache.current.parsed;
  };
  return useSyncExternalStore((l) => {
    const a = host.subscribeLive(l);
    const b = host.subscribe(l);
    return () => (a(), b());
  }, read);
}

/** One sticky right of the card, stacked down by `slot`; one undo step. */
export function addAnswerSticky(editor: Editor, shapeId: string, a: Pick<OpenAnswer, "text" | "name">, slot: number): string | null {
  const card = editor.store.getShape(shapeId);
  if (card?.type !== "activity") return null;
  if (editor.store.size >= MAX_RECORDS) {
    editor.toast("This board is full.");
    return null;
  }
  const d = OpenDef.safeParse(card.props.def);
  const sticky: ShapeOf<"sticky"> = {
    ...editor.baseShape(card.x + card.props.w + STICKY_OFFSET, card.y + slot * (STICKY_SIZE + STICKY_GAP)),
    type: "sticky",
    props: { w: STICKY_SIZE, h: STICKY_SIZE, text: answerStickyText(a), color: d.success ? d.data.color : "yellow", size: "m", align: "middle" },
  } as ShapeOf<"sticky">;
  editor.store.put([sticky]);
  return editor.store.has(sticky.id) ? sticky.id : null;
}

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function OpenReview({ editor, host, shapeId, onClose }: ReviewProps) {
  const r = useLiveResults(host as EngageHostApi, shapeId);
  const [shown, setShown] = useState(REVIEW_PAGE);
  const slot = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn();
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  const card = (editor as Editor).store.getShape(shapeId);
  const title = card?.type === "activity" ? String((card.props.def as { title?: unknown }).title ?? "") : "";
  const answers = r?.answers ?? [];

  return (
    <div className="ob-engage-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="ob-island ob-engage-confirm ob-open-review"
        role="dialog"
        aria-modal="true"
        aria-label={`Answers: ${title}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
          trapTab(e, ref.current);
        }}
      >
        <div className="ob-row ob-open-review-head">
          <strong className="ob-open-review-title">{title}</strong>
          <button className="ob-pill ob-pill-sm" data-autofocus onClick={onClose}>Close</button>
        </div>
        {!r ? (
          <p className="ob-pop-help">Answers show here while the session is live in this tab.</p>
        ) : (
          <>
            <p className="ob-pop-help">{`${r.total} shown, ${r.hidden} hidden`}</p>
            <p className="ob-pop-help">Only you see this list. It is visible if you share your screen.</p>
            {answers.length === 0 ? (
              <p>No answers yet.</p>
            ) : (
              <ul className="ob-open-review-list">
                {answers.slice(0, shown).map((a) => (
                  <li key={a.id} className={a.hidden ? "ob-open-review-item ob-open-review-hidden" : "ob-open-review-item"}>
                    <span className="ob-open-review-text">{a.text}</span>
                    <span className="ob-open-review-meta">
                      {[a.name, timeOf(a.at), `${a.likes} like${a.likes === 1 ? "" : "s"}`, a.hidden ? "Hidden" : null].filter(Boolean).join(" · ")}
                    </span>
                    <span className="ob-row">
                      <button
                        className="ob-pill ob-pill-sm"
                        aria-label={`${a.hidden ? "Show" : "Hide"} answer: ${[...a.text].slice(0, 40).join("")}`}
                        onClick={() => {
                          try {
                            (host as EngageHostApi).kindOp(shapeId, { op: a.hidden ? "show_answer" : "hide_answer", answerId: a.id });
                          } catch {
                            (editor as Editor).toast("That answer was removed.");
                          }
                        }}
                      >
                        {a.hidden ? "Show" : "Hide"}
                      </button>
                      <button
                        className="ob-pill ob-pill-sm"
                        aria-label={`Add as sticky: ${[...a.text].slice(0, 40).join("")}`}
                        onClick={() => {
                          if (addAnswerSticky(editor as Editor, shapeId, a, slot.current)) slot.current++;
                        }}
                      >
                        Add as sticky
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {answers.length > shown && (
              <button className="ob-pill" onClick={() => setShown((n) => n + REVIEW_PAGE)}>Show more</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

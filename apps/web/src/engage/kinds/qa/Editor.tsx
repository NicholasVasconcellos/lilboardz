/**
 * Q&A editor fields (plan 09, 3.1), below the common ones (question, anonymous, hide
 * results, host can answer). Turning review on while the Q&A is live stamps the questions
 * already visible, so they stay visible.
 */
import { QA_MAX_PER_PERSON, QA_MAX_TEXT, QA_MIN_LENGTH, type QaDef } from "@open-board/schema/engage";
import type { EngageHostApi } from "../../hostTypes";
import type { KindEditorUI } from "../types";
import { QaManage } from "./Panel";

export const QA_EDITOR_COPY = {
  review: "Review questions first",
  reviewHelp: "Questions stay hidden until a host approves them. Hidden questions are not shown, but they are not deleted.",
  upvotes: "Upvotes",
  sort: "Order on the card",
  perPerson: "Questions per person",
  maxLength: "Max question length",
  anonymousHelp: "Anonymous means no name is saved. A random device id is still stored with each question.",
} as const;

const PER = Array.from({ length: QA_MAX_PER_PERSON }, (_, i) => i + 1);
const LENGTHS = Array.from({ length: (QA_MAX_TEXT - QA_MIN_LENGTH) / 50 + 1 }, (_, i) => QA_MIN_LENGTH + i * 50);

/** Turn review on: keep currently live questions live first (no-op without a live session). */
export function setModeration(def: QaDef, on: boolean, onChange: (d: QaDef) => void, host?: EngageHostApi, id?: string) {
  if (on && !def.moderation && host && id && host.liveDoc()?.activity(id)) {
    try {
      host.kindOp(id, { op: "stamp_live" });
    } catch {
      /* nothing published yet */
    }
  }
  onChange({ ...def, moderation: on });
}

export function QaEditor({ def, onChange, activityId, host }: { def: QaDef; onChange(d: QaDef): void; activityId?: string; host?: EngageHostApi }) {
  return (
    <>
      <label className="ob-check">
        <input type="checkbox" checked={def.moderation} onChange={(e) => setModeration(def, e.target.checked, onChange, host, activityId)} /> {QA_EDITOR_COPY.review}
      </label>
      <p className="ob-pop-help">{QA_EDITOR_COPY.reviewHelp}</p>
      <label className="ob-check">
        <input type="checkbox" checked={def.upvotes} onChange={(e) => onChange({ ...def, upvotes: e.target.checked })} /> {QA_EDITOR_COPY.upvotes}
      </label>
      <label className="ob-pop-label" htmlFor="ob-qa-sort">{QA_EDITOR_COPY.sort}</label>
      <select id="ob-qa-sort" className="ob-input" value={def.sort} onChange={(e) => onChange({ ...def, sort: e.target.value === "recent" ? "recent" : "top" })}>
        <option value="top">Top (most votes first)</option>
        <option value="recent">Recent (newest first)</option>
      </select>
      <label className="ob-pop-label" htmlFor="ob-qa-per">{QA_EDITOR_COPY.perPerson}</label>
      <select id="ob-qa-per" className="ob-input" value={def.maxPerPerson} onChange={(e) => onChange({ ...def, maxPerPerson: Number(e.target.value) })}>
        {PER.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <label className="ob-pop-label" htmlFor="ob-qa-len">{QA_EDITOR_COPY.maxLength}</label>
      <select id="ob-qa-len" className="ob-input" value={def.maxLength} onChange={(e) => onChange({ ...def, maxLength: Number(e.target.value) })}>
        {LENGTHS.map((n) => <option key={n} value={n}>{n} characters</option>)}
      </select>
      <p className="ob-pop-help">{QA_EDITOR_COPY.anonymousHelp}</p>
    </>
  );
}

export const qaEditor: KindEditorUI<QaDef> = {
  kind: "qa",
  icon: <span aria-hidden="true">?</span>,
  description: "Collect questions and let people upvote",
  Editor: QaEditor,
  Manage: QaManage,
  manageLabel: "Questions",
  manageBadge: (r) => {
    const p = (r as { counts?: { pending?: unknown } } | null)?.counts?.pending;
    return typeof p === "number" ? p : 0;
  },
};

/**
 * Q&A editor fields (plan 09, 3.1), below the common ones (question, anonymous, hide
 * results, host can answer). Turning review on while the Q&A is live stamps the questions
 * already visible, so they stay visible.
 */
import { useState } from "react";
import { QA_MAX_PER_PERSON, QA_MAX_TEXT, QA_MIN_LENGTH, qaLive, type QaDef } from "@open-board/schema/engage";
import type { EngageHostApi } from "../../hostTypes";
import type { KindEditorProps, KindEditorUI } from "../types";
import { PANEL_COPY, QaManage } from "./Panel";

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

/** Questions waiting for review in the live session (0 without one). */
export function pendingCount(def: QaDef, host?: EngageHostApi, id?: string): number {
  const doc = host && id ? host.liveDoc() : null;
  const s = doc && id ? qaLive(doc, id, def, host?.liveAuth?.()) : null;
  return s ? s.questions.filter((q) => q.status === "pending").length : 0;
}

export function QaEditor({ def, onChange, activityId, host, locked }: KindEditorProps<QaDef>) {
  const [confirmOff, setConfirmOff] = useState(0);
  const onReview = (on: boolean) => {
    const k = on ? 0 : pendingCount(def, host, activityId);
    if (!on && k > 0) return setConfirmOff(k);
    setModeration(def, on, onChange, host, activityId);
  };
  return (
    <>
      <label className="ob-check">
        <input type="checkbox" checked={def.moderation} onChange={(e) => onReview(e.target.checked)} /> {QA_EDITOR_COPY.review}
      </label>
      {confirmOff > 0 && (
        <div className="ob-qa-confirm" role="alertdialog" aria-label={PANEL_COPY.turnOff}>
          <p>{PANEL_COPY.turnOffReview(confirmOff)}</p>
          <div className="ob-row ob-qa-actions">
            <button type="button" className="ob-pill ob-pill-sm" onClick={() => setConfirmOff(0)}>{PANEL_COPY.cancel}</button>
            <button
              type="button"
              className="ob-pill ob-pill-sm ob-pill-primary"
              onClick={() => {
                setConfirmOff(0);
                setModeration(def, false, onChange, host, activityId);
              }}
            >
              {PANEL_COPY.turnOff}
            </button>
          </div>
        </div>
      )}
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
      <select id="ob-qa-len" className="ob-input" disabled={locked} title={locked ? "Locked while the Q&A has questions. Stop and reset to change it." : undefined} value={def.maxLength} onChange={(e) => onChange({ ...def, maxLength: Number(e.target.value) })}>
        {LENGTHS.map((n) => <option key={n} value={n}>{n} characters</option>)}
      </select>
      <p className="ob-pop-help">{QA_EDITOR_COPY.anonymousHelp}</p>
    </>
  );
}

/** A live question other than the shown one, in the card's snapshot ("Next question" has a target). */
export function qaHasNext(results: unknown): boolean {
  const r = results as { live?: unknown; current?: { id?: unknown } | null } | null;
  if (!r || !Array.isArray(r.live)) return false;
  const cur = r.current?.id;
  return r.live.some((row: { id?: unknown } | null) => !!row && typeof row.id === "string" && row.id !== cur);
}

export const qaEditor: KindEditorUI<QaDef> = {
  kind: "qa",
  icon: <span aria-hidden="true">?</span>,
  description: "Collect questions and let people upvote",
  Editor: QaEditor,
  Manage: QaManage,
  manageLabel: "Questions",
  barAction: { label: "Next question", payload: { op: "next" }, enabled: qaHasNext },
  manageBadge: (r) => {
    const p = (r as { counts?: { pending?: unknown } } | null)?.counts?.pending;
    return typeof p === "number" ? p : 0;
  },
};

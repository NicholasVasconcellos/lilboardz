/**
 * Questions panel (plan 09, 3.3): the facilitator's view of a live Q&A. Reads the live engage
 * doc in this tab (`host.liveDoc()`), writes through the kind's ops (`host.kindOp`).
 * Question text is user content: rendered as React text only.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  QA_ASK_COPY, canAsk, cleanQuestion, qaAsk, qaList, qaLive, qaNextId, qaItemCount,
  type EngageDoc, type QaDef, type QaLive, type QaQuestion, type QaStatus, type StampAuth,
} from "@open-board/schema/engage";
import type { KindManageProps } from "../types";
import { setModeration } from "./Editor";

export const PANEL_REFRESH_MS = 1000;

export const PANEL_COPY = {
  noSession: "Start the Q&A in this tab to see and manage questions.",
  notStarted: "Start the Q&A to collect questions.",
  next: "Next question",
  answered: "Answered",
  answeredNext: "Answered, show next",
  stopShowing: "Stop showing",
  showNow: "Show now",
  approve: "Approve",
  hide: "Hide",
  restore: "Restore",
  nowAnswering: "Now answering",
  anonymous: "Anonymous",
  askLabel: "Ask a question",
  ask: "Ask",
  review: "Review questions first",
  turnOffReview: (k: number) => `${k} waiting ${k === 1 ? "question" : "questions"} will become visible. Turn off review?`,
  turnOff: "Turn off review",
  cancel: "Cancel",
  empty: { pending: "Nothing waiting for review.", live: "No questions yet.", answered: "Nothing answered yet.", hidden: "No hidden questions." },
} as const;

type Tab = Exclude<QaStatus, never>;
const TAB_LABEL: Record<Tab, string> = { pending: "Review", live: "Live", answered: "Answered", hidden: "Hidden" };

/** "now", "2 min", "1 h". */
export function age(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
}

/** Re-read the live state on doc changes, at most once per PANEL_REFRESH_MS. */
function useQaLive(doc: EngageDoc | null, id: string, def: QaDef, auth?: StampAuth): QaLive | null {
  const read = () => (doc ? qaLive(doc, id, def, auth) : null);
  const [state, setState] = useState(read);
  const defKey = JSON.stringify(def);
  useEffect(() => {
    setState(read());
    if (!doc) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const off = doc.subscribe(() => {
      if (timer) return;
      const wait = Math.max(0, last + PANEL_REFRESH_MS - Date.now());
      timer = setTimeout(() => {
        timer = undefined;
        last = Date.now();
        setState(read());
      }, wait);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, id, defKey, auth]);
  return state;
}

export function QaManage({ host, id, def, setDef, meKey, me, toast }: KindManageProps) {
  const doc = host.liveDoc();
  const s = useQaLive(doc, id, def as QaDef, host.liveAuth?.());
  const [tab, setTab] = useState<Tab>("live");
  const [confirmOff, setConfirmOff] = useState(false);
  const d = def as QaDef;

  const op = (payload: Record<string, unknown>) => {
    try {
      host.kindOp(id, payload);
    } catch (e) {
      toast(e instanceof Error && e.message ? capitalize(e.message) : "That didn't work.");
    }
  };

  if (!doc) return <p className="ob-pop-help">{PANEL_COPY.noSession}</p>;
  if (!s) return <p className="ob-pop-help">{PANEL_COPY.notStarted}</p>;

  const lists: Record<Tab, QaQuestion[]> = {
    pending: qaList(s, "pending", d.sort),
    live: qaList(s, "live", d.sort),
    answered: qaList(s, "answered", d.sort),
    hidden: qaList(s, "hidden", d.sort),
  };
  const tabs: Tab[] = d.moderation || lists.pending.length > 0 ? ["pending", "live", "answered", "hidden"] : ["live", "answered", "hidden"];
  const active = tabs.includes(tab) ? tab : "live";
  const current = s.current ? s.questions.find((q) => q.id === s.current) ?? null : null;
  const nextId = qaNextId(s, d.sort);

  const onModeration = (on: boolean) => {
    if (!on && lists.pending.length > 0) return setConfirmOff(true);
    setModeration(d, on, setDef, host, id);
  };

  return (
    <div className="ob-col ob-qa-panel">
      {current && (
        <section className="ob-qa-now" aria-label={PANEL_COPY.nowAnswering}>
          <p className="ob-qa-now-label">{PANEL_COPY.nowAnswering}</p>
          <p className="ob-qa-now-text">{current.text}</p>
          <p className="ob-qa-meta">{current.name ?? PANEL_COPY.anonymous}{d.upvotes ? ` · ▲ ${current.votes}` : ""}</p>
          <div className="ob-row ob-qa-actions">
            <button className="ob-pill ob-pill-sm" onClick={() => op({ op: "answer", questionId: current.id })}>{PANEL_COPY.answered}</button>
            <button className="ob-pill ob-pill-sm ob-pill-primary" onClick={() => op({ op: "answer_next", questionId: current.id })}>{PANEL_COPY.answeredNext}</button>
            <button className="ob-pill ob-pill-sm" onClick={() => op({ op: "clear_highlight" })}>{PANEL_COPY.stopShowing}</button>
          </div>
        </section>
      )}
      <div className="ob-row ob-qa-actions">
        <button className="ob-pill ob-pill-sm" disabled={!nextId} onClick={() => op({ op: "next" })}>{PANEL_COPY.next}</button>
      </div>
      <label className="ob-check">
        <input type="checkbox" checked={d.moderation} onChange={(e) => onModeration(e.target.checked)} /> {PANEL_COPY.review}
      </label>
      {confirmOff && (
        <div className="ob-qa-confirm" role="alertdialog" aria-label={PANEL_COPY.turnOff}>
          <p>{PANEL_COPY.turnOffReview(lists.pending.length)}</p>
          <div className="ob-row ob-qa-actions">
            <button className="ob-pill ob-pill-sm" onClick={() => setConfirmOff(false)}>{PANEL_COPY.cancel}</button>
            <button
              className="ob-pill ob-pill-sm ob-pill-primary"
              onClick={() => {
                setConfirmOff(false);
                setModeration(d, false, setDef, host, id);
              }}
            >
              {PANEL_COPY.turnOff}
            </button>
          </div>
        </div>
      )}
      <Tabs tabs={tabs} active={active} counts={lists} onSelect={setTab} />
      <div role="tabpanel" id={`ob-qa-tab-${active}`} aria-labelledby={`ob-qa-tabbtn-${active}`} className="ob-col">
        {active === "live" && d.upvotes && (
          <div className="ob-row ob-qa-sort" role="group" aria-label="Order">
            {(["top", "recent"] as const).map((m) => (
              <button key={m} className="ob-pill ob-pill-sm" aria-pressed={d.sort === m} onClick={() => setDef({ ...d, sort: m })}>
                {m === "top" ? "Top" : "Recent"}
              </button>
            ))}
          </div>
        )}
        {lists[active].length === 0 ? (
          <p className="ob-pop-help">{PANEL_COPY.empty[active]}</p>
        ) : (
          <ol className="ob-qa-list">
            {lists[active].map((q) => (
              <Row key={q.id} q={q} tab={active} current={q.id === s.current} upvotes={d.upvotes} op={op} />
            ))}
          </ol>
        )}
      </div>
      {d.presenterCanAnswer && <HostAsk doc={doc} id={id} s={s} meKey={meKey} me={me} toast={toast} />}
    </div>
  );
}

function Tabs({ tabs, active, counts, onSelect }: { tabs: Tab[]; active: Tab; counts: Record<Tab, QaQuestion[]>; onSelect(t: Tab): void }) {
  const refs = useRef(new Map<Tab, HTMLButtonElement>());
  const onKey = (e: KeyboardEvent) => {
    const i = tabs.indexOf(active);
    const j = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : -1;
    if (j < 0) return;
    e.preventDefault();
    onSelect(tabs[j]!);
    refs.current.get(tabs[j]!)?.focus();
  };
  return (
    <div className="ob-qa-tabs" role="tablist" aria-label="Questions" onKeyDown={onKey}>
      {tabs.map((t) => (
        <button
          key={t}
          id={`ob-qa-tabbtn-${t}`}
          ref={(el) => {
            if (el) refs.current.set(t, el);
            else refs.current.delete(t);
          }}
          role="tab"
          aria-selected={t === active}
          aria-controls={`ob-qa-tab-${t}`}
          tabIndex={t === active ? 0 : -1}
          className="ob-qa-tab"
          onClick={() => onSelect(t)}
        >
          {TAB_LABEL[t]} ({counts[t].length})
        </button>
      ))}
    </div>
  );
}

function Row({ q, tab, current, upvotes, op }: { q: QaQuestion; tab: Tab; current: boolean; upvotes: boolean; op(p: Record<string, unknown>): void }) {
  const b = (label: string, payload: Record<string, unknown>, primary = false) => (
    <button className={`ob-pill ob-pill-sm${primary ? " ob-pill-primary" : ""}`} aria-label={`${label}: ${q.text}`} onClick={() => op(payload)}>
      {label}
    </button>
  );
  const qid = q.id;
  return (
    <li className={`ob-qa-row${current ? " ob-qa-row-current" : ""}`}>
      <p className="ob-qa-text">{q.text}</p>
      <p className="ob-qa-meta">
        {q.name ?? PANEL_COPY.anonymous}
        {upvotes && tab !== "pending" ? ` · ▲ ${q.votes}` : ""} · {age(q.at)}
      </p>
      <div className="ob-row ob-qa-actions">
        {tab === "pending" && (
          <>
            {b(PANEL_COPY.approve, { op: "approve", questionId: qid }, true)}
            {b(PANEL_COPY.hide, { op: "hide", questionId: qid })}
          </>
        )}
        {tab === "live" && (
          <>
            {current ? b(PANEL_COPY.stopShowing, { op: "clear_highlight" }) : b(PANEL_COPY.showNow, { op: "highlight", questionId: qid }, true)}
            {b(PANEL_COPY.answered, { op: "answer", questionId: qid })}
            {b(PANEL_COPY.hide, { op: "hide", questionId: qid })}
          </>
        )}
        {(tab === "answered" || tab === "hidden") && b(PANEL_COPY.restore, { op: "restore", questionId: qid })}
      </div>
    </li>
  );
}

function HostAsk({ doc, id, s, meKey, me, toast }: { doc: EngageDoc; id: string; s: QaLive; meKey: string; me: { name: string; color: string }; toast(m: string): void }) {
  const [text, setText] = useState("");
  const clean = cleanQuestion(text, s.def.maxLength);
  const check = canAsk(s.def, s, { open: s.open, participantKey: meKey, text, allItems: qaItemCount(doc, id, meKey) });
  const blocked = check !== "ok" && check !== "empty" && check !== "wait" ? QA_ASK_COPY[check](s.def) : null;
  const send = () => {
    try {
      qaAsk(doc, id, meKey, text, me);
      setText("");
    } catch (e) {
      toast(e instanceof Error ? capitalize(e.message) : "Couldn't ask.");
    }
  };
  return (
    <div className="ob-col ob-qa-ask">
      <label className="ob-pop-label" htmlFor="ob-qa-host-ask">{PANEL_COPY.askLabel}</label>
      <textarea
        id="ob-qa-host-ask"
        className="ob-input"
        rows={2}
        value={text}
        maxLength={s.def.maxLength * 2}
        onChange={(e) => setText([...e.target.value.replace(/\s+/g, " ")].slice(0, s.def.maxLength).join(""))}
      />
      {blocked && <p className="ob-pop-help" role="status">{blocked}</p>}
      <button className="ob-pill ob-pill-sm ob-pill-primary" disabled={!clean || check !== "ok"} onClick={send}>{PANEL_COPY.ask}</button>
    </div>
  );
}

const capitalize = (m: string) => m.charAt(0).toUpperCase() + m.slice(1);

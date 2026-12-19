/**
 * Q&A on the participant's phone (plan 09, 3.4). Loaded on demand (see ./Join.tsx): ask, upvote, see what is being answered,
 * follow one's own questions. Writes go straight into the local engage doc (offline queue).
 * Must not import anything under src/app/. Question text is React text only (never linked).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { QA_ASK_COPY, canAsk, cleanQuestion, qaList, type QaDef, type QaQuestion } from "@open-board/schema/engage/qa";
import { qaAsk, qaItemCount, qaLive, qaVote, qaVoted, qaWithdraw, type QaLive } from "@open-board/schema/engage/qaDoc";
import { type EngageDoc } from "@open-board/schema/engage/doc";
import type { JoinScreenProps } from "../types";
import { readThrottle } from "../../throttle";
import "./join.css";

export const QA_JOIN_COPY = {
  ask: "Ask a question",
  placeholder: "Type your question",
  send: "Send",
  cancel: "Cancel",
  sent: "Question sent",
  sentReview: "Sent. The host will review it.",
  anonymousOn: "Your question is anonymous",
  askAnon: "Ask anonymously",
  askingAs: "Asking as",
  addName: "Add your name",
  nowAnswering: "Now answering",
  anonymous: "Anonymous",
  you: "You",
  closed: "The Q&A is closed.",
  hidden: "The host is collecting questions. You'll see your own under Mine.",
  restarted: "The Q&A was restarted. Ask again if you still want to.",
  offline: "Will send when you're back online",
  sendFailed: "Couldn't send your question. Try again.",
  withdraw: "Withdraw",
  withdrawConfirm: "Withdraw this question?",
  showMore: "Show 50 more",
  top: "Top",
  recent: "Recent",
  empty: { questions: "No questions yet. Be the first to ask.", answered: "Nothing answered yet.", mine: "You haven't asked anything yet." },
  status: { pending: "Waiting for review", live: "Live", answered: "Answered", hidden: "Not published" },
  answeredLive: "Your question was answered",
} as const;

/** Re-sort the visible list at most this often. */
export const RESORT_MS = 2000;
/** Keep the order still this long after the user's own vote tap. */
export const VOTE_HOLD_MS = 1000;
/** A second tap on the same vote inside this window is coalesced. */
export const VOTE_COALESCE_MS = 300;
export const PAGE = 50;
/** Re-read the list: at once, then after a quiet 250 ms, at least once a second while changes keep coming. */
const READ_WAIT_MS = 250;
const READ_MAX_WAIT_MS = 1000;

type Tab = "questions" | "answered" | "mine";

/** Live state of the activity, re-read on doc changes (throttled). */
function useQa(engage: EngageDoc, id: string): QaLive | null {
  const [s, setS] = useState(() => qaLive(engage, id));
  useEffect(() => {
    setS(qaLive(engage, id));
    const t = readThrottle(() => setS(qaLive(engage, id)), READ_WAIT_MS, READ_MAX_WAIT_MS);
    const off = engage.subscribe(t);
    return () => {
      off();
      t.cancel();
    };
  }, [engage, id]);
  return s;
}

function ageText(at: number, now: number): string {
  const s = Math.round((now - at) / 1000);
  if (s < 60) return "now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
}

/**
 * Keeps the row order still: a new order is taken at most every RESORT_MS, never while a
 * finger is on the list or within VOTE_HOLD_MS of the user's vote. New rows go at the end.
 */
export function useStableOrder(ids: string[], holdUntil: number, touching: boolean): string[] {
  const [order, setOrder] = useState(ids);
  const last = useRef(0);
  const key = ids.join("|");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const now = Date.now();
    const wait = Math.max(last.current + RESORT_MS - now, holdUntil - now, 0);
    if (wait === 0 && !touching) {
      last.current = now;
      setOrder((o) => (o.join("|") === key ? o : ids));
      return;
    }
    // Keep known rows where they are; new ones at the end; gone ones out.
    setOrder((o) => {
      const set = new Set(ids);
      const kept = o.filter((x) => set.has(x));
      const known = new Set(kept);
      const next = [...kept, ...ids.filter((x) => !known.has(x))];
      return next.join("|") === o.join("|") ? o : next;
    });
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(wait, 200));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, holdUntil, touching, tick]);
  return order;
}

export function QaJoinScreen({ engage, activityId: id, def: boardDef, participantKey: pk, name, color, online, heading, onChangeName }: JoinScreenProps<QaDef>) {
  const s = useQa(engage, id);
  const def = s?.def ?? boardDef;
  const pub = s?.pub ?? engage.activity(id);
  const open = s?.open ?? false;
  const hidden = pub?.hideResults ?? false;
  const [tab, setTab] = useState<Tab>("questions");
  const [sortLocal, setSortLocal] = useState<"top" | "recent" | null>(null);
  const sort = def.upvotes ? sortLocal ?? def.sort : "recent";
  const [composer, setComposer] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [lastAskAt, setLastAskAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [pages, setPages] = useState(1);
  const [holdUntil, setHoldUntil] = useState(0);
  const [touching, setTouching] = useState(false);
  const [pendingVotes, setPendingVotes] = useState<Map<string, boolean>>(new Map());
  const voteTimers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; want: boolean }>());
  const offlineIds = useRef(new Set<string>());
  const askBtn = useRef<HTMLButtonElement>(null);

  // Clock for ages and the courtesy wait.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (online) offlineIds.current.clear();
  }, [online]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Reset: lists empty; tell the user when they had questions.
  const rev = pub?.revision ?? 0;
  const prevRev = useRef(rev);
  const hadMine = useRef(false);
  useEffect(() => {
    if (rev !== prevRev.current) {
      if (hadMine.current) setToast(QA_JOIN_COPY.restarted);
      hadMine.current = false;
      prevRev.current = rev;
      setPendingVotes(new Map());
    }
  }, [rev]);

  // Announcements: now answering, own question answered.
  const current = s?.current ? s.questions.find((q) => q.id === s.current) ?? null : null;
  const curId = current?.id ?? null;
  useEffect(() => {
    if (current) setAnnounce(`${QA_JOIN_COPY.nowAnswering}: ${current.text}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curId]);
  const mineAll = useMemo(() => (s ? s.questions.filter((q) => q.author === pk).sort((a, b) => b.at - a.at) : []), [s, pk]);
  hadMine.current = mineAll.length > 0 || hadMine.current;
  const answeredMine = mineAll.filter((q) => q.status === "answered").map((q) => q.id).join("|");
  const prevAnswered = useRef(answeredMine);
  // Results hidden: own status is a result too (no announcement, no status chips). Tracking goes
  // on, so showing results again doesn't announce answers that happened meanwhile.
  useEffect(() => {
    const grew = answeredMine.split("|").filter(Boolean).length > prevAnswered.current.split("|").filter(Boolean).length;
    if (grew && !hidden) setAnnounce(QA_JOIN_COPY.answeredLive);
    prevAnswered.current = answeredMine;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answeredMine]);
  // Leaving the screen inside the coalescing window still sends the vote.
  const commitVote = useCallback(
    (qid: string, want: boolean) => {
      try {
        if (qaVoted(engage, id, qid, pk) !== want) qaVote(engage, id, pk, qid, want);
      } catch {
        /* closed or gone meanwhile: the doc decides */
      }
    },
    [engage, id, pk],
  );
  useEffect(
    () => () => {
      voteTimers.current.forEach((v, qid) => {
        clearTimeout(v.timer);
        commitVote(qid, v.want);
      });
      voteTimers.current.clear();
    },
    [commitVote],
  );

  const liveSorted = useMemo(() => (s ? qaList(s, "live", sort) : []), [s, sort]);
  const order = useStableOrder(liveSorted.map((q) => q.id), holdUntil, touching);
  const byId = useMemo(() => new Map((s?.questions ?? []).map((q) => [q.id, q])), [s]);
  const liveRows = order.map((qid) => byId.get(qid)).filter((q): q is QaQuestion => !!q && q.status === "live");
  const answered = s ? qaList(s, "answered", sort) : [];

  const voted = (qid: string) => pendingVotes.get(qid) ?? qaVoted(engage, id, qid, pk);
  // The pressed state reads the doc at once; `s` is re-read with a debounce. Adjust the count
  // so it never lags the button.
  const votesOf = (q: QaQuestion) => {
    const want = voted(q.id);
    const had = s?.votersOf.get(q.id)?.has(pk) ?? false;
    return Math.max(0, q.votes + (want === had ? 0 : want ? 1 : -1));
  };
  const toggleVote = (q: QaQuestion) => {
    const want = !voted(q.id);
    setHoldUntil(Date.now() + VOTE_HOLD_MS);
    setPendingVotes((m) => new Map(m).set(q.id, want));
    clearTimeout(voteTimers.current.get(q.id)?.timer);
    const timer = setTimeout(() => {
      voteTimers.current.delete(q.id);
      commitVote(q.id, want);
      setPendingVotes((m) => {
        const n = new Map(m);
        n.delete(q.id);
        return n;
      });
    }, VOTE_COALESCE_MS);
    voteTimers.current.set(q.id, { timer, want });
  };

  // Results hidden: own "answered" must not show through the ask limit or the duplicate check
  // (qaOpenOf skips answered), so asking treats own answered questions as still open.
  const sAsk = useMemo(
    () => (s && hidden ? { ...s, questions: s.questions.map((q) => (q.status === "answered" ? { ...q, status: "live" as const } : q)) } : s),
    [s, hidden],
  );
  const askCheck = sAsk
    ? canAsk(def, sAsk, { open, participantKey: pk, text: "x", now, lastAskAt, allItems: qaItemCount(engage, id, pk) })
    : "closed";
  const barNote = !open ? QA_JOIN_COPY.closed : askCheck === "limit" || askCheck === "full" ? QA_ASK_COPY[askCheck](def) : null;

  // Hidden lists show no count either (an Answered count would tell who got answered).
  const counts = { questions: hidden ? null : liveRows.length, answered: hidden ? null : answered.length, mine: mineAll.length };
  const showVotes = def.upvotes && !hidden;

  const list = (rows: QaQuestion[], kind: Tab): ReactNode => {
    if (kind === "questions" && hidden) return <p className="ob-join-line">{QA_JOIN_COPY.hidden}</p>;
    if (rows.length === 0) return <p className="ob-join-line">{QA_JOIN_COPY.empty[kind]}</p>;
    const visible = rows.slice(0, pages * PAGE);
    return (
      <>
        <ol
          className="ob-qa-jlist"
          onPointerDown={() => setTouching(true)}
          onPointerUp={() => setTouching(false)}
          onPointerCancel={() => setTouching(false)}
          onPointerLeave={() => setTouching(false)}
        >
          {visible.map((q) => (
            <QRow
              key={q.id}
              q={q}
              mine={q.author === pk}
              votes={votesOf(q)}
              pressed={voted(q.id)}
              canVote={showVotes && open && kind === "questions"}
              showVotes={showVotes}
              now={now}
              status={kind === "mine" && !hidden ? q.status : null}
              offline={offlineIds.current.has(q.id)}
              onVote={() => toggleVote(q)}
              onWithdraw={
                kind === "mine" && (hidden || q.status === "pending" || q.status === "live")
                  ? () => {
                      try {
                        qaWithdraw(engage, id, pk, q.id);
                      } catch {
                        /* already gone */
                      }
                    }
                  : undefined
              }
            />
          ))}
        </ol>
        {rows.length > visible.length && (
          <button type="button" className="ob-join-btn" onClick={() => setPages((p) => p + 1)}>
            {QA_JOIN_COPY.showMore}
          </button>
        )}
      </>
    );
  };

  return (
    <div className="ob-qa-join">
      {heading(def.title)}
      {current && (
        <section className="ob-qa-now" aria-label={QA_JOIN_COPY.nowAnswering}>
          <p className="ob-qa-now-label">{QA_JOIN_COPY.nowAnswering}</p>
          <p className="ob-qa-now-text">{current.text}</p>
          <p className="ob-qa-meta">{current.name ?? QA_JOIN_COPY.anonymous}</p>
        </section>
      )}
      <QaTabs tab={tab} counts={counts} onSelect={setTab} />
      <div role="tabpanel" id={`ob-qa-jpanel-${tab}`} aria-labelledby={`ob-qa-jtab-${tab}`}>
        {tab !== "mine" && def.upvotes && !hidden && (
          <div className="ob-qa-sortrow">
            <button
              type="button"
              className="ob-join-link"
              aria-label={`Order: ${sort === "top" ? QA_JOIN_COPY.top : QA_JOIN_COPY.recent}. Change`}
              onClick={() => setSortLocal(sort === "top" ? "recent" : "top")}
            >
              {sort === "top" ? QA_JOIN_COPY.top : QA_JOIN_COPY.recent}
            </button>
          </div>
        )}
        {tab === "questions" && list(liveRows, "questions")}
        {tab === "answered" && list(hidden ? [] : answered, "answered")}
        {tab === "mine" && list(mineAll, "mine")}
      </div>
      <div className="ob-qa-bar">
        {barNote ? (
          <p className="ob-join-line" role="status">{barNote}</p>
        ) : (
          <button ref={askBtn} type="button" className="ob-join-btn ob-join-primary" onClick={() => setComposer(true)}>
            {QA_JOIN_COPY.ask}
          </button>
        )}
      </div>
      {composer && sAsk && (
        <Composer
          def={def}
          name={name}
          onChangeName={onChangeName}
          check={(text, anon) => {
            void anon;
            return canAsk(def, sAsk, { open, participantKey: pk, text, now: Date.now(), lastAskAt, allItems: qaItemCount(engage, id, pk) });
          }}
          onSend={(text, anon) => {
            const r = qaAsk(engage, id, pk, text, { name: name ?? undefined, color }, { anonymous: anon || def.anonymous, lastAskAt });
            if (!online) offlineIds.current.add(r.questionId);
            setLastAskAt(Date.now());
            setToast(r.status === "pending" ? QA_JOIN_COPY.sentReview : QA_JOIN_COPY.sent);
            setAnnounce(r.status === "pending" ? QA_JOIN_COPY.sentReview : QA_JOIN_COPY.sent);
          }}
          onClose={() => {
            setComposer(false);
            askBtn.current?.focus();
          }}
        />
      )}
      {toast && <div className="ob-join-toast" role="status">{toast}</div>}
      <div className="ob-join-sr" aria-live="polite">{announce}</div>
    </div>
  );
}

function QaTabs({ tab, counts, onSelect }: { tab: Tab; counts: Record<Tab, number | null>; onSelect(t: Tab): void }) {
  const tabs: Tab[] = ["questions", "answered", "mine"];
  const label: Record<Tab, string> = { questions: "Questions", answered: "Answered", mine: "Mine" };
  const refs = useRef(new Map<Tab, HTMLButtonElement>());
  const onKey = (e: KeyboardEvent) => {
    const i = tabs.indexOf(tab);
    const j = e.key === "ArrowRight" ? (i + 1) % 3 : e.key === "ArrowLeft" ? (i + 2) % 3 : -1;
    if (j < 0) return;
    e.preventDefault();
    onSelect(tabs[j]!);
    refs.current.get(tabs[j]!)?.focus();
  };
  return (
    <div className="ob-qa-jtabs" role="tablist" aria-label="Questions" onKeyDown={onKey}>
      {tabs.map((t) => (
        <button
          key={t}
          id={`ob-qa-jtab-${t}`}
          ref={(el) => {
            if (el) refs.current.set(t, el);
            else refs.current.delete(t);
          }}
          type="button"
          role="tab"
          aria-selected={t === tab}
          aria-controls={`ob-qa-jpanel-${t}`}
          tabIndex={t === tab ? 0 : -1}
          className="ob-qa-jtab"
          onClick={() => onSelect(t)}
        >
          {label[t]}
          {counts[t] !== null && ` (${counts[t]})`}
        </button>
      ))}
    </div>
  );
}

interface QRowProps {
  q: QaQuestion;
  mine: boolean;
  votes: number;
  pressed: boolean;
  canVote: boolean;
  showVotes: boolean;
  now: number;
  status: QaQuestion["status"] | null;
  offline: boolean;
  onVote(): void;
  onWithdraw?(): void;
}

function QRow({ q, mine, votes, pressed, canVote, showVotes, now, status, offline, onVote, onWithdraw }: QRowProps) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="ob-qa-jrow">
      {showVotes && (
        <button
          type="button"
          className="ob-qa-vote"
          aria-pressed={pressed}
          aria-label={`Upvote, ${votes} ${votes === 1 ? "vote" : "votes"}: ${q.text}`}
          disabled={!canVote || mine}
          onClick={onVote}
        >
          <span aria-hidden="true">▲</span>
          <span>{votes}</span>
        </button>
      )}
      <div className="ob-qa-jbody">
        <p className="ob-qa-jtext">{q.text}</p>
        <p className="ob-qa-meta">
          {mine && <span className="ob-qa-chip">{QA_JOIN_COPY.you}</span>}
          {status && <span className="ob-qa-chip">{QA_JOIN_COPY.status[status]}</span>}
          {q.name ?? QA_JOIN_COPY.anonymous} · {q.at > now ? "now" : ageText(q.at, now)}
        </p>
        {offline && <p className="ob-qa-meta">{QA_JOIN_COPY.offline}</p>}
        {onWithdraw &&
          (confirm ? (
            <div className="ob-qa-confirm" role="group" aria-label={QA_JOIN_COPY.withdrawConfirm}>
              <span>{QA_JOIN_COPY.withdrawConfirm}</span>
              <button type="button" className="ob-join-link" onClick={() => setConfirm(false)}>{QA_JOIN_COPY.cancel}</button>
              <button type="button" className="ob-join-link" onClick={onWithdraw}>{QA_JOIN_COPY.withdraw}</button>
            </div>
          ) : (
            <button type="button" className="ob-join-link" aria-label={`${QA_JOIN_COPY.withdraw}: ${q.text}`} onClick={() => setConfirm(true)}>
              {QA_JOIN_COPY.withdraw}
            </button>
          ))}
      </div>
    </li>
  );
}

interface ComposerProps {
  def: QaDef;
  name: string | null;
  onChangeName?(): void;
  check(text: string, anon: boolean): ReturnType<typeof canAsk>;
  onSend(text: string, anon: boolean): void;
  onClose(): void;
}

/** Bottom sheet: textarea, counter, anonymous switch, Send / Cancel. Traps focus; Escape closes. */
function Composer({ def, name, onChangeName, check, onSend, onClose }: ComposerProps) {
  const [text, setText] = useState("");
  const [anon, setAnon] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, force] = useState(0);
  const sheet = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    area.current?.focus();
  }, []);
  const len = [...text].length;
  const c = check(text, anon);
  // The courtesy wait ends on its own: re-check once it is over.
  useEffect(() => {
    if (c !== "wait") return;
    const t = setTimeout(() => force((n) => n + 1), 500);
    return () => clearTimeout(t);
  });
  const msg = c === "ok" || c === "empty" ? null : QA_ASK_COPY[c](def);
  const send = () => {
    if (c !== "ok") return;
    try {
      onSend(cleanQuestion(text, def.maxLength), anon);
      onClose();
    } catch {
      setFailed(true);
    }
  };
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !sheet.current) return;
      const f = [...sheet.current.querySelectorAll<HTMLElement>("button:not([disabled]), textarea, input")];
      if (!f.length) return;
      const first = f[0]!;
      const last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );
  return (
    <div className="ob-qa-sheet-wrap">
      <div ref={sheet} className="ob-qa-sheet" role="dialog" aria-modal="true" aria-label={QA_JOIN_COPY.ask} onKeyDown={onKey}>
        <textarea
          ref={area}
          className="ob-join-input ob-qa-area"
          rows={4}
          placeholder={QA_JOIN_COPY.placeholder}
          aria-label={QA_JOIN_COPY.placeholder}
          value={text}
          onChange={(e) => {
            setFailed(false);
            setText([...e.target.value.replace(/[\r\n]+/g, " ")].slice(0, def.maxLength).join(""));
          }}
        />
        <p className="ob-qa-meta" aria-live="off">{len} / {def.maxLength}</p>
        {def.anonymous ? (
          <p className="ob-join-line">{QA_JOIN_COPY.anonymousOn}</p>
        ) : (
          <>
            <label className="ob-qa-switch">
              <input type="checkbox" role="switch" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> {QA_JOIN_COPY.askAnon}
            </label>
            {!anon && (
              <p className="ob-join-line">
                {name ? `${QA_JOIN_COPY.askingAs} ${name}` : QA_JOIN_COPY.anonymousOn}
                {!name && onChangeName && (
                  <>
                    {" "}
                    <button type="button" className="ob-join-link" onClick={onChangeName}>{QA_JOIN_COPY.addName}</button>
                  </>
                )}
              </p>
            )}
          </>
        )}
        {msg ? <p className="ob-join-line" role="status">{msg}</p> : failed && <p className="ob-join-line" role="alert">{QA_JOIN_COPY.sendFailed}</p>}
        <div className="ob-qa-sheet-actions">
          <button type="button" className="ob-join-btn" onClick={onClose}>{QA_JOIN_COPY.cancel}</button>
          <button type="button" className="ob-join-btn ob-join-primary" disabled={c !== "ok"} onClick={send}>{QA_JOIN_COPY.send}</button>
        </div>
      </div>
    </div>
  );
}

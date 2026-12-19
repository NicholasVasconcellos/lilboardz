/**
 * Join-page screens for `quiz` and `leaderboard` (plan 08, 3.3). One tap is the final answer
 * (no Send). Everything is rendered as React text nodes.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { LEADERBOARD_TOP, MAX_QUIZ_NAME, QuizAnswer, formatScore, quizFeedback, quizLetter, readStampValue, standingOf, standings, type LeaderboardDef, type LeaderboardResults, type LeaderboardRow, type QuizDef, type QuizResults } from "@open-board/schema/engage/quiz";
import { engagePeers, type EngageDoc } from "@open-board/schema/engage/doc";
import { cleanText } from "@open-board/schema/text";
import type { KindJoinUI, KindScreenProps } from "../types";
import { ChoiceBars } from "../choice/ChoiceBars";
import { elapsedMs, remainingMs, startQuizClock, type QuizClock } from "./quizClock";
import "./quiz.css";

export const QUIZ_COPY = {
  locked: "Answer locked.",
  sending: "Sending...",
  waitingOthers: "Waiting for the others.",
  offline: "No connection. Your answer will send when you're back online.",
  hostAway: "Waiting for the host's device...",
  timeUp: "Time's up. No answer this round.",
  lockedWait: "Answers are locked. Waiting for the host to reveal.",
  noScores: "No scores yet.",
  notOnBoard: "Answer a quiz question to get on the leaderboard.",
  sendFailed: "Your answer could not be sent. Try again.",
} as const;
/** No stamp this long after sending: the host's device may be away. */
export const HOST_WAIT_MS = 5000;

/**
 * Standings of this session from the engage doc alone (all revealed quizzes).
 * Unverified: phones can't check stamp signatures (the HMAC key is board-only), and any peer can
 * rewrite stamps, defs and `revealed`, so this and `quizFeedback` below can be wrong on any phone.
 * The board snapshot is authoritative. Why not host-signed results: docs/plans/engagement/quiz-results-trust.md.
 */
export function sessionStandings(engage: EngageDoc): LeaderboardResults {
  const sid = engage.session()?.id ?? null;
  return standings(sid, engagePeers(engage, "").filter((p) => p.def.kind === "quiz").map((p) => p.results));
}

function useTick(on: boolean, ms = 250) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [on, ms]);
}

/** Announce only 10 s, 5 s and time's up. */
function announceFor(left: number | null): string {
  if (left === null) return "";
  const s = Math.ceil(left / 1000);
  if (s <= 0) return "Time's up";
  if (s <= 5) return "5 seconds left";
  if (s <= 10) return "10 seconds left";
  return "";
}

export function QuizScreen(p: KindScreenProps<QuizDef, QuizResults>) {
  const { def, activityId, state, revision, openedAt, late, mine, engage, participantKey } = p;
  const limitMs = def.timeLimitSec === null ? null : def.timeLimitSec * 1000;
  const clock = useRef<QuizClock | null>(null);
  if (!clock.current) clock.current = startQuizClock({ activityId, revision, openedAt, limitMs, late });
  const sentAt = useRef<number | null>(null);
  const [error, setError] = useState(false);

  const answer = mine.length ? QuizAnswer.safeParse(mine[mine.length - 1]!.env.data) : null;
  const picked = answer?.success ? answer.data.option : null;
  const stamp = readStampValue(engage.responses.get(`${activityId}|stamp|${participantKey}`), revision);
  const left = remainingMs(clock.current);
  const timeUp = left !== null && left <= 0;
  const answering = state === "open" && picked === null && !timeUp;
  useTick(state === "open" && (left !== null || (picked !== null && !stamp)));

  const screen: "J5" | "J6" | "J7" = state === "closed" ? "J7" : picked === null ? "J5" : "J6";
  useEffect(() => p.onScreen?.(screen), [screen]);

  const tap = (option: number) => {
    if (!answering) return;
    try {
      p.send({ option, elapsedMs: elapsedMs(clock.current!) });
      sentAt.current = Date.now();
      setError(false);
    } catch {
      setError(true);
    }
  };

  const total = useMemo(
    () => (p.revealed ? standingOf(sessionStandings(engage), participantKey) : null),
    [p.revealed, p.results, engage, participantKey],
  );
  const totals = useMemo(() => (p.revealed ? sessionStandings(engage) : null), [p.revealed, p.results, engage]);

  const say = announceFor(left);
  let status: string | null = null;
  if (state === "open") {
    if (picked !== null) {
      if (stamp) status = QUIZ_COPY.waitingOthers;
      else if (!p.online) status = QUIZ_COPY.offline;
      else if (sentAt.current !== null && Date.now() - sentAt.current > HOST_WAIT_MS) status = QUIZ_COPY.hostAway;
      else status = QUIZ_COPY.sending;
    } else if (timeUp) status = QUIZ_COPY.timeUp;
  } else if (!p.revealed) status = QUIZ_COPY.lockedWait;

  const mineScore = p.results?.scores.find((s) => s.key === participantKey) ?? null;
  const fb = p.revealed && state === "closed"
    ? quizFeedback(def, { answered: picked !== null, stamped: stamp ? stamp.data : null, points: mineScore?.points ?? 0 })
    : null;
  const secs = left === null ? null : Math.ceil(left / 1000);

  return (
    <div className="ob-quiz">
      {p.heading(def.title)}
      {state === "open" && limitMs !== null && picked === null && (
        <div className="ob-quiz-timer">
          <div className="ob-quiz-track" aria-hidden="true">
            <div className="ob-quiz-fill" style={{ width: `${(100 * (left ?? 0)) / limitMs}%` }} />
          </div>
          <span role="timer" className="ob-quiz-secs-left">{`${secs} s`}</span>
          <span className="ob-quiz-sr" aria-live="polite">{say}</span>
        </div>
      )}
      <div className="ob-join-options ob-quiz-options">
        {def.options.map((o, i) => {
          const correct = p.revealed && def.correct.includes(i);
          return (
            <button
              key={i}
              type="button"
              className="ob-join-option ob-quiz-option"
              aria-pressed={picked === i}
              disabled={!answering}
              onClick={() => tap(i)}
            >
              <span className="ob-quiz-chip" aria-hidden="true">{correct ? "✓" : quizLetter(i)}</span>
              <span className="ob-quiz-sr">{`${quizLetter(i)}: `}</span>
              {o.text}
              {correct && <span className="ob-quiz-sr"> (correct)</span>}
            </button>
          );
        })}
      </div>
      {error && <p className="ob-join-error" role="alert">{QUIZ_COPY.sendFailed}</p>}
      {picked !== null && state === "open" && <p className="ob-join-line">{QUIZ_COPY.locked}</p>}
      {status && <p className="ob-join-line" role="status">{status}</p>}
      {fb && (
        <p className={`ob-join-line ob-quiz-fb ob-quiz-${fb.tone}`} role="status">
          <span aria-hidden="true">{fb.tone === "right" ? "✓ " : fb.tone === "wrong" ? "✗ " : ""}</span>
          {fb.text}
        </p>
      )}
      {fb && total && totals && (
        <p className="ob-join-line">{`Total: ${formatScore(total.points)} points, rank ${total.rank} of ${totals.players}`}</p>
      )}
      {state === "closed" && !p.hidden && p.results && p.results.counts.length > 0 && (
        <div className="ob-join-results-box">
          <ChoiceBars
            options={def.options.map((o) => o.text)}
            counts={p.results.counts}
            respondents={p.results.answered}
            showAs="count"
            mine={picked === null ? [] : [picked]}
          />
        </div>
      )}
    </div>
  );
}

function Row({ r, me }: { r: LeaderboardRow; me: boolean }) {
  return (
    <li className="ob-lb-row" aria-current={me ? "true" : undefined}>
      <span className="ob-lb-rank">{`${r.rank}.`}</span>
      <span className="ob-lb-name">
        {cleanText(r.name, MAX_QUIZ_NAME) || "Player"}
        {me && <strong>{" (You)"}</strong>}
      </span>
      <span className="ob-lb-points">{formatScore(r.points)}</span>
    </li>
  );
}

export function LeaderboardScreen(p: KindScreenProps<LeaderboardDef, LeaderboardResults>) {
  useEffect(() => p.onScreen?.(p.state === "closed" ? "J7" : "J6"), [p.state]);
  const res = p.results;
  const rows = res?.rows ?? [];
  const top = rows.slice(0, LEADERBOARD_TOP);
  const own = res ? standingOf(res, p.participantKey) : null;
  return (
    <div className="ob-lb">
      {p.heading(p.def.title)}
      {rows.length === 0 ? (
        <p className="ob-join-line">{QUIZ_COPY.noScores}</p>
      ) : (
        <ol className="ob-lb-list" aria-label="Top players">
          {top.map((r) => (
            <Row key={r.key} r={r} me={r.key === p.participantKey} />
          ))}
          {own && !top.some((r) => r.key === own.key) && <Row r={own} me />}
        </ol>
      )}
      {rows.length > 0 && !own && <p className="ob-join-line">{QUIZ_COPY.notOnBoard}</p>}
    </div>
  );
}

/** No generic answer form: the LiveScreen handles everything. */
function NoParticipant() {
  return null;
}

export const quizJoin: KindJoinUI<QuizDef, unknown, QuizResults> = { kind: "quiz", Participant: NoParticipant, LiveScreen: QuizScreen };
export const leaderboardJoin: KindJoinUI<LeaderboardDef, unknown, LeaderboardResults> = { kind: "leaderboard", Participant: NoParticipant, LiveScreen: LeaderboardScreen };

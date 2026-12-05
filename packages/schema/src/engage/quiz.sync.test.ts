/** Two-doc sync for quiz + leaderboard: board doc, two host engage docs, 3 participant docs (no network). */
import { describe, expect, it } from "vitest";
import { createRig } from "./testing";
import { boardViewOf, closeActivity, closeOverdue, mustResetFirst, publishedFor, stampActivity } from "./bridge";
import { RESPONSES_MAP } from "./constants";
import { engagePeers } from "./doc";
import { LeaderboardResults, QuizResults, quizKind, standings } from "./quiz";
import "./kinds";

const quiz = { ...quizKind.examples.def, correct: [1], timeLimitSec: 20 };

function live(def: Record<string, unknown> = quiz) {
  const rig = createRig({ participants: 3, def });
  rig.startSession();
  rig.hostA.open(rig.cardId, publishedFor(rig.def() as never, false), 0);
  return rig;
}
const data = (rig: ReturnType<typeof createRig>, id = rig.cardId) => (rig.record(id)!.results as { data: unknown }).data as any;
const answer = (rig: ReturnType<typeof createRig>, i: number, option: number, elapsedMs: number, id = rig.cardId) =>
  rig.parts[i]!.respond(id, rig.keys[i]!, { option, elapsedMs }, { name: `P${i}`, color: "#112233" });

describe("quiz: two-doc sync", () => {
  it("publishes a redacted def; the board keeps the answer", () => {
    const rig = live();
    for (const p of rig.parts) expect((p.activity(rig.cardId)!.def as { correct: number[] }).correct).toEqual([]);
    expect(rig.def().correct).toEqual([1]);
    // An edit of the board def while open is republished redacted too.
    rig.setDef(rig.cardId, { ...rig.def(), title: "Biggest planet?" });
    rig.bridge();
    expect(rig.parts[0]!.activity(rig.cardId)!.def).toMatchObject({ title: "Biggest planet?", correct: [] });
  });
  it("stamps, answered count while open, counts at close, scores at reveal", () => {
    const rig = live();
    answer(rig, 0, 1, 2000);
    answer(rig, 1, 0, 3000);
    answer(rig, 2, 1, 10_000);
    expect(stampActivity(rig.hostA, rig.cardId, rig.def(), { now: 5 })).toBe(3);
    expect(stampActivity(rig.hostA, rig.cardId, rig.def(), { now: 6 })).toBe(0); // first stamp is final
    rig.bridge();
    expect(data(rig)).toMatchObject({ answered: 3, counts: [0, 0, 0], scores: [], endsAt: 20_000 });
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 21_000 });
    expect(() => answer(rig, 0, 0, 1)).toThrow(/not open/); // late
    rig.bridge();
    expect(data(rig)).toMatchObject({ counts: [1, 2, 0], revealed: false, scores: [] });
    rig.hostA.setRevealed(rig.cardId, true, rig.def() as never);
    rig.bridge();
    expect(rig.parts[0]!.activity(rig.cardId)!.def).toMatchObject({ correct: [1] });
    const d = data(rig);
    expect(QuizResults.safeParse(d).success).toBe(true);
    expect(d.scores.map((s: any) => [s.name, s.points])).toEqual([["P0", 950], ["P2", 750], ["P1", 0]]);
  });
  it("answers cannot be changed", () => {
    const rig = live();
    answer(rig, 0, 1, 2000);
    expect(() => answer(rig, 0, 0, 2500)).toThrow(/cannot be changed/);
  });
  it("auto reveal at close; overdue close by the wall clock", () => {
    const rig = live({ ...quiz, reveal: "auto" });
    answer(rig, 0, 1, 1000);
    expect(closeOverdue(rig.hostA, boardViewOf(rig.board), 21_000)).toEqual([]);
    expect(closeOverdue(rig.hostA, boardViewOf(rig.board), 21_500)).toEqual([rig.cardId]);
    rig.bridge();
    expect(data(rig)).toMatchObject({ revealed: true, correctCount: 1 });
    expect(rig.parts[1]!.activity(rig.cardId)!.revealed).toBe(true);
  });
  it("reset: revision bumps, def redacted again, old stamps ignored", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 1 });
    rig.hostA.setRevealed(rig.cardId, true, rig.def() as never);
    rig.hostA.reset(rig.cardId);
    expect(rig.parts[0]!.activity(rig.cardId)).toMatchObject({ revision: 1, revealed: false, def: { correct: [] } });
    expect([...rig.parts[0]!.doc.getMap(RESPONSES_MAP).keys()]).toEqual([]);
    rig.hostA.open(rig.cardId, publishedFor(rig.def() as never, false), 100_000);
    expect(rig.hostA.activity(rig.cardId)!.openedAt).toBe(100_000);
    answer(rig, 0, 0, 1000);
    expect(stampActivity(rig.hostA, rig.cardId, rig.def())).toBe(1);
  });
  it("two bridges stamp once and agree", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    answer(rig, 1, 1, 1500);
    stampActivity(rig.hostA, rig.cardId, rig.def(), { now: 1 });
    stampActivity(rig.hostB, rig.cardId, rig.def(), { now: 2 });
    const stamps = [...rig.hostA.doc.getMap(RESPONSES_MAP).keys()].filter((k) => k.includes("|stamp|"));
    expect(stamps).toHaveLength(2);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 5 });
    rig.hostA.setRevealed(rig.cardId, true, rig.def() as never);
    const a = rig.hostA.snapshot(rig.cardId, { def: rig.def() });
    const b = rig.hostB.snapshot(rig.cardId, { def: rig.def() });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    rig.bridge("A");
    expect(rig.bridge("B")).toEqual([]);
  });
  it("leaderboard sums revealed quizzes of the session on the board and on phones", () => {
    const rig = live();
    const q2 = rig.addCard(quiz);
    const lb = rig.addCard({ kind: "leaderboard", title: "Top" });
    const foreign = rig.addCard(quiz);
    rig.board.transact(() => {
      const m = rig.board.getMap<any>("records").get(foreign);
      m.set("results", {
        session: "old", rev: 0, state: "closed", hidden: false, respondents: 1,
        data: { sessionId: "old", rev: 0, answered: 1, counts: [0, 1, 0], revealed: true, correctCount: 1, endsAt: null, closedAt: 1, scores: [{ key: "participant0", name: "X", option: 1, correct: true, ms: 1, points: 1000 }] },
      });
    });
    answer(rig, 0, 1, 1000);
    answer(rig, 1, 0, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10 });
    rig.hostA.setRevealed(rig.cardId, true, rig.def() as never);
    rig.bridge();
    rig.hostA.open(q2, publishedFor(rig.def(q2) as never, false), 20);
    answer(rig, 0, 1, 2000, q2);
    answer(rig, 1, 1, 1000, q2);
    stampActivity(rig.hostA, q2, rig.def(q2));
    closeActivity(rig.hostA, q2, rig.def(q2), { now: 30 });
    rig.hostA.setRevealed(q2, true, rig.def(q2) as never);
    rig.bridge();
    rig.hostA.open(lb, rig.def(lb) as never, 40);
    rig.bridge();
    const res = LeaderboardResults.parse(data(rig, lb));
    expect(res).toMatchObject({ quizzes: 2, players: 2 });
    expect(res.rows.map((r) => [r.name, r.points])).toEqual([["P0", 975 + 950], ["P1", 975]]);
    // A phone computes the same standings from the engage doc alone.
    const phone = rig.parts[2]!;
    const peers = engagePeers(phone, lb);
    expect(standings("sess1", peers.map((p) => p.results)).rows).toEqual(res.rows);
    // Resetting one quiz updates the open leaderboard.
    rig.hostA.reset(q2);
    rig.board.transact(() => rig.board.getMap<any>("records").get(q2).set("results", null));
    rig.bridge();
    expect(LeaderboardResults.parse(data(rig, lb)).rows.map((r) => r.points)).toEqual([975, 0]);
  });
  it("a tampered stamp after the reveal does not change the board snapshot", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10 });
    rig.hostA.setRevealed(rig.cardId, true, rig.def() as never);
    rig.bridge();
    const before = JSON.stringify(data(rig));
    rig.parts[1]!.doc.getMap(RESPONSES_MAP).set(`${rig.cardId}|stamp|${rig.keys[1]}`, { rev: 0, at: 1, name: "Cheat", data: { option: 1, ms: 0 } });
    rig.bridge();
    expect(JSON.stringify(data(rig))).toBe(before);
  });
});

describe("quiz: defensive publishing", () => {
  it("a def this client can't parse never publishes `correct` before the reveal", () => {
    const raw = { kind: "futurequiz", title: "Q", correct: [1], options: [] } as never;
    expect(publishedFor(raw, false)).not.toHaveProperty("correct");
    expect(publishedFor(raw, true)).toHaveProperty("correct");
  });
  it("a stopped quiz with answers must be reset before it runs again", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10 });
    expect(mustResetFirst(rig.hostA, rig.cardId, false)).toBe(true);
    rig.hostA.reset(rig.cardId);
    expect(mustResetFirst(rig.hostA, rig.cardId, false)).toBe(false);
  });
});

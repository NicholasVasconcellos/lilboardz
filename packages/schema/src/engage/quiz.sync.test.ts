/** Two-doc sync for quiz + leaderboard: board doc, two host engage docs, 3 participant docs (no network). */
import { describe, expect, it } from "vitest";
import { createRig } from "./testing";
import {
  OpenTimes, bridgeOnce, boardViewOf, closeActivity, closeAll, closeOverdue, enforceOneOpen, mustResetFirst, openActivity, publishedFor, recordReveal,
  revealActivity, stampActivity,
} from "./bridge";
import { ACTIVITIES_MAP, MAX_RESPONDENTS } from "./constants";
import { stampAuth } from "./stampAuth";
import { RESPONSES_MAP } from "./constants";
import { engagePeers } from "./doc";
import { LeaderboardResults, QUIZ_CLOSE_SKEW_MS, QuizResults, quizKind, standings } from "./quiz";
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
    revealActivity(rig.board, rig.hostA, rig.cardId);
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
    const onReveal = (id: string) => recordReveal(rig.board, rig.hostA, id);
    expect(closeOverdue(rig.hostA, boardViewOf(rig.board), 21_500, { onReveal })).toEqual([rig.cardId]);
    rig.bridge();
    expect(data(rig)).toMatchObject({ revealed: true, correctCount: 1 });
    expect(rig.parts[1]!.activity(rig.cardId)!.revealed).toBe(true);
  });
  it("reset: revision bumps, def redacted again, old stamps ignored", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 1 });
    revealActivity(rig.board, rig.hostA, rig.cardId);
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
    revealActivity(rig.board, rig.hostA, rig.cardId);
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
    revealActivity(rig.board, rig.hostA, rig.cardId);
    rig.bridge();
    rig.hostA.open(q2, publishedFor(rig.def(q2) as never, false), 20);
    answer(rig, 0, 1, 2000, q2);
    answer(rig, 1, 1, 1000, q2);
    stampActivity(rig.hostA, q2, rig.def(q2), { now: 25 });
    closeActivity(rig.hostA, q2, rig.def(q2), { now: 30 });
    revealActivity(rig.board, rig.hostA, q2);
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
    revealActivity(rig.board, rig.hostA, rig.cardId);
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

describe("quiz: integrity against participants (review fixes)", () => {
  const forgePub = (rig: ReturnType<typeof createRig>, patch: Record<string, unknown>, i = 0, id = rig.cardId) => {
    const m = rig.parts[i]!.doc.getMap<any>(ACTIVITIES_MAP);
    m.set(id, { ...m.get(id), ...patch });
  };
  const correctOf = (rig: ReturnType<typeof createRig>, i = 0) => (rig.parts[i]!.activity(rig.cardId)!.def as { correct: number[] }).correct;

  it("a participant's revealed:true never makes the bridge publish the answers", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    rig.bridge();
    forgePub(rig, { revealed: true }); // while open
    rig.bridge();
    expect(correctOf(rig)).toEqual([]);
    expect(rig.hostA.activity(rig.cardId)!.revealed).toBe(false);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10 });
    rig.bridge();
    forgePub(rig, { revealed: true }); // stopped, not revealed by the host
    rig.bridge();
    expect(correctOf(rig)).toEqual([]);
    expect(data(rig)).toMatchObject({ revealed: false, scores: [] });
    expect((rig.record()!.results as { revealed?: boolean }).revealed).toBe(false);
  });

  it("the host's reveal lives on the board; a participant can't take it back", () => {
    const rig = live();
    answer(rig, 0, 1, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10 });
    rig.bridge();
    expect(revealActivity(rig.board, rig.hostA, rig.cardId)).toBe(true);
    expect((rig.record()!.results as { revealed?: boolean }).revealed).toBe(true);
    forgePub(rig, { revealed: false, def: publishedFor(rig.def() as never, false) });
    rig.bridge();
    expect(correctOf(rig)).toEqual([1]);
    expect(data(rig)).toMatchObject({ revealed: true, correctCount: 1 });
    // Reopened by a participant: the answers are redacted again while it is open.
    forgePub(rig, { state: "open" });
    rig.bridge();
    expect(correctOf(rig)).toEqual([]);
  });

  it("reveal refuses an open quiz", () => {
    const rig = live();
    expect(revealActivity(rig.board, rig.hostA, rig.cardId)).toBe(false);
    expect(correctOf(rig)).toEqual([]);
  });

  it("signed stamps: forged, junk and pre-written stamps neither count nor block", () => {
    const rig = live();
    const auth = stampAuth("board-1");
    const responses = rig.parts[0]!.doc.getMap<any>(RESPONSES_MAP);
    // 200 junk stamps for keys that never answer: they must not take the room.
    for (let i = 0; i < MAX_RESPONDENTS; i++) {
      responses.set(`${rig.cardId}|stamp|fake${String(i).padStart(3, "0")}`, { rev: 0, at: 1, name: "F", data: { option: 1, ms: 0 } });
    }
    // A player pre-writes their own stamp with 0 ms, and junk under another player's key.
    responses.set(`${rig.cardId}|stamp|${rig.keys[0]}`, { rev: 0, at: 1, name: "P0", data: { option: 1, ms: 0 } });
    responses.set(`${rig.cardId}|stamp|${rig.keys[1]}`, "junk");
    answer(rig, 0, 1, 4000);
    answer(rig, 1, 1, 6000);
    expect(stampActivity(rig.hostA, rig.cardId, rig.def(), { now: 5, auth })).toBe(2);
    const stamp = (k: string) => rig.hostA.responses.get(`${rig.cardId}|stamp|${k}`) as { data: { ms: number; sig?: string } };
    expect(stamp(rig.keys[0]!).data).toMatchObject({ ms: 4000, sig: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(stamp(rig.keys[1]!).data.ms).toBe(6000);
    // Valid stamps are final.
    expect(stampActivity(rig.hostA, rig.cardId, rig.def(), { now: 6, auth })).toBe(0);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10, auth });
    // A participant copies a signed stamp to another key and tampers with one: neither counts.
    responses.set(`${rig.cardId}|stamp|${rig.keys[2]}`, { ...stamp(rig.keys[0]!), name: "P2" });
    responses.set(`${rig.cardId}|stamp|${rig.keys[1]}`, { ...stamp(rig.keys[1]!), data: { ...stamp(rig.keys[1]!).data, ms: 0 } });
    revealActivity(rig.board, rig.hostA, rig.cardId, { auth });
    bridgeOnce(rig.board, rig.hostA, { auth });
    const d = data(rig);
    expect(d.answered).toBe(1);
    expect(d.scores.map((s: any) => [s.key, s.ms])).toEqual([[rig.keys[0], 4000]]);
    // A bridge with another board's key accepts none of them.
    expect(rig.hostA.snapshot(rig.cardId, { def: rig.def(), auth: stampAuth("board-2"), revealed: true })!.respondents).toBeGreaterThan(0);
    expect((rig.hostA.snapshot(rig.cardId, { def: rig.def(), auth: stampAuth("board-2"), revealed: true })!.data as any).answered).toBe(0);
  });

  it("stamps written after the close don't count", () => {
    const rig = live();
    const auth = stampAuth("board-1");
    answer(rig, 0, 1, 1000);
    closeActivity(rig.hostA, rig.cardId, rig.def(), { now: 10, auth });
    // A lagging bridge that hadn't seen the close stamps a late answer with a later clock.
    const seal = auth.seal("sess1", rig.cardId);
    // Past the co-host clock skew allowance.
    const at = 10 + QUIZ_CLOSE_SKEW_MS + 1;
    const late = { rev: 0, at, name: "P1", data: { option: 1, ms: 500 } as { option: number; ms: number; sig?: string } };
    late.data.sig = seal.sign([0, rig.keys[1]!, at, 1, 500, "P1", ""]);
    rig.hostB.responses.set(`${rig.cardId}|stamp|${rig.keys[1]}`, late);
    revealActivity(rig.board, rig.hostA, rig.cardId, { auth });
    expect(data(rig)).toMatchObject({ answered: 1, correctCount: 1 });
    expect(data(rig).scores.map((x: any) => x.key)).toEqual([rig.keys[0]]);
    // The same stamp in time would count (the signature itself is valid)...
    rig.hostB.responses.set(`${rig.cardId}|stamp|${rig.keys[1]}`, { ...late, at: 9, data: { ...late.data, sig: seal.sign([0, rig.keys[1]!, 9, 1, 500, "P1", ""]) } });
    expect((rig.hostA.snapshot(rig.cardId, { def: rig.def(), auth, revealed: true })!.data as any).answered).toBe(2);
    // ...and so does one from a co-host whose clock runs a few seconds ahead (#174).
    const skewed = 10 + QUIZ_CLOSE_SKEW_MS;
    rig.hostB.responses.set(`${rig.cardId}|stamp|${rig.keys[1]}`, { ...late, at: skewed, data: { ...late.data, sig: seal.sign([0, rig.keys[1]!, skewed, 1, 500, "P1", ""]) } });
    expect((rig.hostA.snapshot(rig.cardId, { def: rig.def(), auth, revealed: true })!.data as any).answered).toBe(2);
  });

  it("a rewritten openedAt does not move the close time a bridge remembers", () => {
    const rig = live();
    const times = new OpenTimes();
    const openedAt = (id: string, pub: { state: "open" | "closed"; revision: number; openedAt: number }) => times.of(id, pub);
    const view = boardViewOf(rig.board);
    expect(closeOverdue(rig.hostA, view, 1000, { openedAt })).toEqual([]); // remembers openedAt 0
    forgePub(rig, { openedAt: -1_000_000 }); // would be long overdue
    expect(closeOverdue(rig.hostA, view, 2000, { openedAt })).toEqual([]);
    forgePub(rig, { openedAt: 1_000_000 }); // would never end
    expect(closeOverdue(rig.hostA, view, 21_500, { openedAt })).toEqual([rig.cardId]);
  });

  it("starting another activity, one-open repair and ending the session sweep stamps and auto reveal", () => {
    const rig = live({ ...quiz, reveal: "auto" });
    const view = boardViewOf(rig.board);
    const onReveal = (id: string) => recordReveal(rig.board, rig.hostA, id);
    rig.parts[0]!.responses.set(`${rig.cardId}|${rig.keys[0]}`, { rev: 0, at: 1, name: "P0", data: { option: 1, elapsedMs: 100 } });
    const q2 = rig.addCard({ ...quiz, reveal: "auto" });
    openActivity(rig.hostA, view, q2, publishedFor(rig.def(q2) as never, false), { now: 50, onReveal });
    expect(rig.hostA.activity(rig.cardId)).toMatchObject({ state: "closed", revealed: true });
    expect(rig.hostA.responses.has(`${rig.cardId}|stamp|${rig.keys[0]}`)).toBe(true);
    rig.bridge();
    expect(data(rig)).toMatchObject({ revealed: true, correctCount: 1 });

    // Two open quizzes (a co-host race): the one not kept stops via closeActivity.
    const q3 = rig.addCard({ ...quiz, reveal: "auto" });
    rig.hostB.doc.getMap<any>(ACTIVITIES_MAP).set(q3, { ...rig.hostA.activity(q2)!, def: publishedFor(rig.def(q3) as never, false), openedAt: 40 });
    enforceOneOpen(rig.hostA, view, { onReveal });
    expect(rig.hostA.activity(q3)).toMatchObject({ state: "closed", revealed: true });
    expect(rig.hostA.activity(q2)!.state).toBe("open");

    closeAll(rig.hostA, view, { onReveal });
    rig.hostA.endSession();
    expect(rig.hostA.activity(q2)).toMatchObject({ state: "closed", revealed: true });
    rig.bridge();
    expect((rig.record(q2)!.results as { revealed?: boolean }).revealed).toBe(true);
    expect(correctOf(rig)).toEqual([1]);
  });
});

import { describe, expect, it } from "vitest";
import { kindContract } from "./testing";
import type { AggregateCtx, ExtraEntry, ResponseEntry } from "./registry";
import {
  LeaderboardDef, LeaderboardResponse, LeaderboardResults, MAX_QUIZ_ELAPSED_MS, QUIZ_CLOSE_SKEW_MS, QuizAnswer, QuizDef, QuizResults, QuizStamp,
  aggregateQuiz, cleanQuizDef, leaderboardKind, quizCsvRows, quizFromInput, quizKind, quizPoints, quizReady, redactQuiz,
  readStamps, stampQuiz, standings, type QuizDef as QuizDefT,
} from "./quiz";
import { stampAuth } from "./stampAuth";
import { MAX_RESPONDENTS } from "./constants";
import "./kinds";

kindContract(quizKind);
kindContract(leaderboardKind);

const def = (over: Partial<QuizDefT> = {}): QuizDefT =>
  QuizDef.parse({ kind: "quiz", title: "Largest planet?", options: [{ text: "Mars" }, { text: "Jupiter" }, { text: "Venus" }], correct: [1], timeLimitSec: 30, ...over });
const ctx = (over: Partial<AggregateCtx> = {}): AggregateCtx => ({
  revision: 0, state: "closed", closedAt: 50_000, revealed: true, sessionId: "s1", extra: [], openedAt: 0, ...over,
});
const answer = (key: string, option: number, elapsedMs: number, name: string | undefined = key): ResponseEntry => ({
  key, env: { rev: 0, at: 1, ...(name ? { name } : {}), data: { option, elapsedMs } },
});
const stamp = (pk: string, option: number, ms: number, rev = 0): ExtraEntry => ({
  key: `stamp|${pk}`, value: { rev, at: 1, name: pk, data: { option, ms } },
});
const open = { state: "open" as const, revision: 0 };

describe("quiz schemas", () => {
  it("accepts defaults, rejects bad defs", () => {
    expect(QuizDef.safeParse(quizKind.defaults()).success).toBe(true);
    const base = quizKind.examples.def;
    const opts7 = Array.from({ length: 7 }, (_, i) => ({ text: `o${i}` }));
    for (const bad of [
      { options: opts7 }, { timeLimitSec: 4 }, { timeLimitSec: 121 }, { timeLimitSec: 10.5 }, { anonymous: true },
      { reveal: "later" }, { correct: [5] }, { correct: [1, 1] },
    ]) expect(QuizDef.safeParse({ ...base, ...bad }).success).toBe(false);
    expect(QuizDef.safeParse({ ...base, timeLimitSec: null }).success).toBe(true);
    expect(QuizDef.safeParse({ ...base, correct: [] }).success).toBe(true); // published copy
  });
  it("option text with control characters is rejected", () => {
    expect(QuizDef.safeParse({ ...quizKind.examples.def, options: [{ text: "a\u0000" }, { text: "b" }] }).success).toBe(false);
    expect(cleanQuizDef({ title: " Q‮ ", options: ["a\u0007", "b"] })).toMatchObject({ title: "Q", options: [{ text: "a" }, { text: "b" }] });
  });
  it("answers and stamps reject bad times and options", () => {
    for (const bad of [{ option: 0, elapsedMs: -1 }, { option: 0, elapsedMs: 1.5 }, { option: 0, elapsedMs: MAX_QUIZ_ELAPSED_MS + 1 }, { option: 6, elapsedMs: 1 }, { option: "a", elapsedMs: 1 }]) {
      expect(QuizAnswer.safeParse(bad).success).toBe(false);
    }
    expect(QuizStamp.safeParse({ option: 0, ms: -5 }).success).toBe(false);
  });
  it("leaderboard schemas", () => {
    expect(LeaderboardDef.safeParse(leaderboardKind.defaults()).success).toBe(true);
    expect(LeaderboardResponse.safeParse({}).success).toBe(false);
    expect(LeaderboardResults.safeParse(standings("s1", [])).success).toBe(true);
  });
});

describe("quizReady", () => {
  it("names the first problem", () => {
    const d = { title: "Q", options: [{ text: "a" }, { text: "b" }], correct: [0] };
    expect(quizReady(d)).toBeNull();
    expect(quizReady({ ...d, title: " " })).toBe("Add a question");
    expect(quizReady({ ...d, options: [{ text: "a" }] })).toBe("Add at least 2 answers");
    expect(quizReady({ ...d, options: [{ text: "a" }, { text: "" }] })).toBe("Fill in every answer");
    expect(quizReady({ ...d, correct: [] })).toBe("Mark a correct answer");
    expect(quizReady({ ...d, correct: [3] })).toBe("Mark a correct answer");
    expect(quizReady({ ...d, correct: [0, 1] })).toBe("Not every answer can be correct");
  });
});

describe("quizPoints", () => {
  const d = def();
  it("follows the formula", () => {
    expect(quizPoints(d, 2000)).toBe(967);
    expect(quizPoints(d, 0)).toBe(1000);
    expect(quizPoints(d, 499)).toBe(1000);
    expect(quizPoints(d, 500)).toBe(992);
    expect(quizPoints(d, 30_000)).toBe(500);
    expect(quizPoints(d, 90_000)).toBe(500);
    expect(quizPoints(def({ timeLimitSec: null }), 20_000)).toBe(1000);
    expect(quizPoints(def({ speedBonus: false }), 20_000)).toBe(1000);
  });
});

describe("redactQuiz", () => {
  it("empties correct only", () => {
    const d = def();
    expect(redactQuiz(d)).toEqual({ ...d, correct: [] });
    expect(quizKind.toPublic!(d)).toEqual({ ...d, correct: [] });
  });
});

describe("stampQuiz", () => {
  const d = def();
  const none = () => null;
  it("stamps a valid answer with the claimed time when the bridge is cold", () => {
    const w = stampQuiz(d, open, { responses: [answer("ana", 1, 2000)], extra: [] }, none, 99);
    expect(w).toEqual([{ key: "stamp|ana", value: { rev: 0, at: 99, name: "ana", data: { option: 1, ms: 2000 } } }]);
  });
  it("skips existing stamps, unknown options, empty names, closed state", () => {
    const rs = [answer("ana", 1, 2000), answer("bo", 5, 1000), answer("cy", 0, 1000, "")];
    expect(stampQuiz(d, open, { responses: rs, extra: [stamp("ana", 0, 10)] }, none, 1)).toEqual([]);
    expect(stampQuiz(d, { state: "closed", revision: 0 }, { responses: [answer("x", 1, 1)], extra: [] }, none, 1)).toEqual([]);
    expect(stampQuiz(d, { state: "closed", revision: 0 }, { responses: [answer("x", 1, 1)], extra: [] }, none, 1, true)).toHaveLength(1);
  });
  it("pulls a forged time up to the host measurement minus the allowance", () => {
    const ms = (claimed: number, seen: number | null) =>
      stampQuiz(d, open, { responses: [answer("a", 1, claimed)], extra: [] }, () => seen, 1)[0]?.value.data.ms;
    expect(ms(0, 20_000)).toBe(18_000);
    expect(ms(5000, 5800)).toBe(5000);
    expect(ms(1000, 31_400)).toBe(29_400); // within grace: host time minus allowance
    expect(ms(1000, 33_000 - 1600)).toBe(29_400);
    expect(ms(31_000, null)).toBe(30_000); // claimed within grace: clamped to the limit
    expect(ms(1000, 31_600)).toBeUndefined(); // past limit + grace
    expect(ms(31_600, null)).toBeUndefined();
  });
  it("no-limit quiz clamps to MAX_QUIZ_ELAPSED_MS", () => {
    const w = stampQuiz(def({ timeLimitSec: null }), open, { responses: [answer("a", 1, 10)], extra: [] }, () => MAX_QUIZ_ELAPSED_MS + 5000, 1);
    expect(w[0]!.value.data.ms).toBe(MAX_QUIZ_ELAPSED_MS);
  });
  it("stops at MAX_RESPONDENTS stamps", () => {
    const extra = Array.from({ length: MAX_RESPONDENTS - 1 }, (_, i) => stamp(`p${String(i).padStart(3, "0")}`, 0, 10));
    const w = stampQuiz(d, open, { responses: [answer("zz1", 1, 1), answer("zz2", 1, 1)], extra }, none, 1);
    expect(w.map((x) => x.key)).toEqual(["stamp|zz1"]);
  });
});

describe("stampQuiz: invalid stamps (review fixes)", () => {
  const d = def();
  const none = () => null;
  const seal = stampAuth("board").seal("s1", "shape:q");
  it("junk, stale and (with a seal) unsigned stamps are replaced, not final", () => {
    const extra: ExtraEntry[] = [
      { key: "stamp|ana", value: "junk" },
      stamp("bo", 1, 0, 3),
      stamp("cy", 1, 0),
    ];
    const rs = [answer("ana", 1, 2000), answer("bo", 0, 3000), answer("cy", 1, 4000)];
    const w = stampQuiz(d, open, { responses: rs, extra }, none, 9, false, seal);
    expect(w.map((x) => [x.key, x.replace ?? false, x.value.data.ms])).toEqual([
      ["stamp|ana", true, 2000], ["stamp|bo", true, 3000], ["stamp|cy", true, 4000],
    ]);
    // Without a seal (no key) an unsigned well-formed stamp is still final.
    expect(stampQuiz(d, open, { responses: rs, extra }, none, 9).map((x) => x.key)).toEqual(["stamp|ana", "stamp|bo"]);
  });
  it("fake stamps don't use up the room", () => {
    const extra = Array.from({ length: MAX_RESPONDENTS }, (_, i) => stamp(`f${String(i).padStart(3, "0")}`, 0, 10));
    const w = stampQuiz(d, open, { responses: [answer("real", 1, 1)], extra }, none, 1, false, seal);
    expect(w.map((x) => x.key)).toEqual(["stamp|real"]);
  });
  it("signed stamps verify; tampering, other keys and late stamps fail", () => {
    const [w] = stampQuiz(d, open, { responses: [answer("ana", 1, 2000)], extra: [] }, none, 9, false, seal);
    const ok: ExtraEntry = { key: w!.key, value: w!.value };
    expect(readStamps(d, [ok], 0, { seal })).toHaveLength(1);
    expect(readStamps(d, [ok], 0, { seal, closedAt: 9 })).toHaveLength(1);
    // A co-host's clock may run ahead of the closing host's: a little after the close still counts.
    expect(readStamps(d, [ok], 0, { seal, closedAt: 8 })).toHaveLength(1);
    expect(readStamps(d, [ok], 0, { seal, closedAt: 9 - QUIZ_CLOSE_SKEW_MS })).toHaveLength(1);
    expect(readStamps(d, [ok], 0, { seal, closedAt: 8 - QUIZ_CLOSE_SKEW_MS })).toHaveLength(0);
    expect(readStamps(d, [{ ...ok, key: "stamp|bo" }], 0, { seal })).toHaveLength(0);
    expect(readStamps(d, [{ ...ok, value: { ...w!.value, data: { ...w!.value.data, ms: 0 } } }], 0, { seal })).toHaveLength(0);
    expect(readStamps(d, [{ ...ok, value: { ...w!.value, name: "Other" } }], 0, { seal })).toHaveLength(0);
    expect(readStamps(d, [ok], 0, { seal: stampAuth("board").seal("s2", "shape:q") })).toHaveLength(0);
    expect(readStamps(d, [ok], 0, { seal: stampAuth("board2").seal("s1", "shape:q") })).toHaveLength(0);
    // Phones (no key) read it for display.
    expect(readStamps(d, [ok], 0)).toHaveLength(1);
    expect(aggregateQuiz(d, [], ctx({ extra: [ok], seal })).correctCount).toBe(1);
    expect(aggregateQuiz(d, [], ctx({ extra: [stamp("x", 1, 0)], seal })).answered).toBe(0);
  });
});

describe("aggregateQuiz", () => {
  const d = def();
  const extra = [stamp("ana", 1, 2000), stamp("bo", 0, 1000), stamp("cy", 1, 9000)];
  it("open: answered only", () => {
    const r = aggregateQuiz(d, [], ctx({ state: "open", revealed: false, closedAt: null, extra }));
    expect(r).toMatchObject({ answered: 3, counts: [0, 0, 0], scores: [], revealed: false, endsAt: 30_000 });
    expect(QuizResults.safeParse(r).success).toBe(true);
  });
  it("closed: counts, no scores", () => {
    const r = aggregateQuiz(d, [], ctx({ revealed: false, extra }));
    expect(r).toMatchObject({ counts: [1, 2, 0], scores: [], correctCount: 0, revealed: false });
  });
  it("revealed: sorted scores", () => {
    const r = aggregateQuiz(d, [], ctx({ extra }));
    expect(r.correctCount).toBe(2);
    expect(r.scores.map((s) => [s.key, s.points])).toEqual([["ana", 967], ["cy", 850], ["bo", 0]]);
  });
  it("answers without stamps and changed answers do not count", () => {
    const r = aggregateQuiz(d, [answer("dee", 1, 1), answer("ana", 0, 1)], ctx({ extra }));
    expect(r.answered).toBe(3);
    expect(r.scores.find((s) => s.key === "ana")!.correct).toBe(true);
  });
  it("skips malformed, stale, removed-option and bad-key stamps", () => {
    const bad: ExtraEntry[] = [
      { key: "stamp|x1", value: { rev: 0, at: 1, name: "x", data: { option: 1 } } },
      stamp("x2", 1, 10, 3),
      stamp("x3", 4, 10),
      { key: "stamp|a|b", value: stamp("a", 1, 1).value },
      { key: "stamp|nn", value: { rev: 0, at: 1, data: { option: 1, ms: 1 } } },
    ];
    expect(aggregateQuiz(d, [], ctx({ extra: bad })).answered).toBe(0);
  });
  it("keeps the first 200 stamps by key", () => {
    const many = Array.from({ length: 205 }, (_, i) => stamp(`p${String(i).padStart(3, "0")}`, 1, 10));
    const r = aggregateQuiz(d, [], ctx({ extra: many.reverse() }));
    expect(r.answered).toBe(200);
    expect(r.scores.some((s) => s.key === "p204")).toBe(false);
  });
  it("several correct options and a redacted def", () => {
    expect(aggregateQuiz(def({ correct: [0, 1] }), [], ctx({ extra })).correctCount).toBe(3);
    expect(aggregateQuiz(redactQuiz(d), [], ctx({ extra })).scores).toEqual([]);
  });
});

describe("standings", () => {
  const q = (over: Partial<ReturnType<typeof aggregateQuiz>>, scores: Array<[string, number, boolean, number]>, closedAt = 1) => ({
    sessionId: "s1", rev: 0, answered: scores.length, counts: [0, 0], revealed: true, correctCount: 0, endsAt: null, closedAt,
    scores: scores.map(([key, points, correct, ms]) => ({ key, name: `${key}@${closedAt}`, option: 0, correct, ms, points })),
    ...over,
  });
  it("sums revealed quizzes of the session, latest name wins", () => {
    const s = standings("s1", [
      q({}, [["ana", 900, true, 2000], ["bo", 800, true, 1000]], 2),
      q({}, [["ana", 0, false, 5000], ["bo", 950, true, 500]], 1),
      q({ revealed: false }, [["ana", 1000, true, 1]]),
      q({ sessionId: "other" }, [["ana", 1000, true, 1]]),
    ]);
    expect(s.quizzes).toBe(2);
    expect(s.rows.map((r) => [r.rank, r.key, r.points, r.correct, r.name])).toEqual([
      [1, "bo", 1750, 2, "bo@2"],
      [2, "ana", 900, 1, "ana@2"],
    ]);
  });
  it("exact ties share a rank, the next rank skips", () => {
    const s = standings("s1", [q({}, [["a", 500, true, 10], ["b", 500, true, 10], ["c", 400, true, 10]])]);
    expect(s.rows.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
  it("tie-break order: points, correct, ms, key", () => {
    const s = standings("s1", [q({}, [["b", 500, true, 20], ["a", 500, true, 20], ["c", 500, true, 10]])]);
    expect(s.rows.map((r) => r.key)).toEqual(["c", "a", "b"]);
  });
  it("empty and no session", () => {
    expect(standings("s1", []).rows).toEqual([]);
    expect(standings(null, [q({}, [["a", 1, true, 1]])]).rows).toEqual([]);
  });
});

describe("MCP input and export", () => {
  it("quizFromInput validates", () => {
    const d = quizFromInput({ kind: "quiz", title: "Q", options: ["a", "b", "c"], correct: [2] });
    expect(d).toMatchObject({ correct: [2], timeLimitSec: 30, speedBonus: true, reveal: "manual", anonymous: false });
    expect(() => quizFromInput({ kind: "quiz", title: "Q", options: ["a", "b"], correct: [0, 1] })).toThrow(/Not every/);
    expect(() => quizFromInput({ kind: "quiz", title: "Q", options: ["a", "b"], correct: [3] })).toThrow(/positions/);
  });
  it("fillResponse adds the elapsed time from openedAt", () => {
    expect(quizKind.fillResponse!(def(), { option: 1 }, { openedAt: 1000, now: 3500 })).toEqual({ option: 1, elapsedMs: 2500 });
    expect(quizKind.fillResponse!(def(), { option: 1 }, { openedAt: 0, now: 99_000 })).toEqual({ option: 1, elapsedMs: 99_000 });
  });
  it("csv has one row per player after the reveal", () => {
    const r = aggregateQuiz(def(), [], ctx({ extra: [stamp("ana", 1, 2100)] }));
    expect(quizCsvRows(def(), r)).toEqual([["name", "answer", "correct", "seconds", "points"], ["ana", "B: Jupiter", "yes", "2.1", "965"]]);
  });
});

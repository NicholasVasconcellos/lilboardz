import { describe, expect, it } from "vitest";
import { createShapeId, DEFAULT_PAGE_ID, parseRecord } from "../index";
import { countPicks, sharePercent } from "../tally";
import {
  ChoiceDef,
  ChoiceResponse,
  ChoiceResults,
  checkChoice,
  choiceKind,
  choiceLimit,
  choiceReady,
  cleanChoiceDef,
  readChoicePicks,
  type ChoiceDef as Def,
} from "./choice";
import { MAX_RESPONDENTS } from "./constants";
import type { AggregateCtx, ResponseEntry } from "./registry";
import { getKind } from "./registry";
import { kindContract } from "./testing";
import "./kinds";

const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `Option ${i + 1}` }));
const def = (over: Partial<Def> = {}): Def => ChoiceDef.parse({ kind: "choice", title: "Lunch?", options: opts(3), ...over });
const ctx = (over: Partial<AggregateCtx> = {}): AggregateCtx => ({
  revision: 0, state: "open", closedAt: null, revealed: false, sessionId: "s", extra: [], ...over,
});
const e = (key: string, data: unknown, over: Partial<ResponseEntry["env"]> = {}): ResponseEntry<any> => ({
  key, env: { rev: 0, at: 1000, data, ...over },
});
const agg = (d: Def, es: ResponseEntry<any>[], c?: Partial<AggregateCtx>) => choiceKind.aggregate(d, es, ctx(c));

kindContract(choiceKind);

describe("choice def", () => {
  it("is registered in production kinds", () => {
    expect(getKind("choice")).toBe(choiceKind);
  });
  it("accepts defaults and 12 options; rejects 1 and 13", () => {
    expect(ChoiceDef.safeParse(choiceKind.defaults()).success).toBe(true);
    expect(ChoiceDef.safeParse({ ...def(), options: opts(12) }).success).toBe(true);
    expect(ChoiceDef.safeParse({ ...def(), options: opts(13) }).success).toBe(false);
    expect(ChoiceDef.safeParse({ ...def(), options: opts(1) }).success).toBe(false);
  });
  it("rejects bad option text", () => {
    const bad = (text: string) => ChoiceDef.safeParse({ ...def(), options: [{ text }, { text: "ok" }] }).success;
    expect(bad("x".repeat(81))).toBe(false);
    expect(bad("x".repeat(80))).toBe(true);
    expect(bad("a\u0007b")).toBe(false);
    expect(bad("a‮b")).toBe(false);
    expect(bad(" padded ")).toBe(false);
    expect(bad("")).toBe(false);
  });
  it("rejects bad maxVotes, showAs, chart", () => {
    for (const maxVotes of [0, 21, 1.5]) expect(ChoiceDef.safeParse({ ...def(), maxVotes }).success).toBe(false);
    expect(ChoiceDef.safeParse({ ...def(), showAs: "pie" }).success).toBe(false);
    expect(ChoiceDef.safeParse({ ...def(), chart: "pie" }).success).toBe(false);
  });
  it("fills defaults", () => {
    expect(def()).toMatchObject({ maxVotes: 1, showAs: "count", chart: "bars", anonymous: true, hideResults: false, presenterCanAnswer: false });
  });
});

describe("cleanChoiceDef / choiceReady / choiceLimit", () => {
  it("cleans, drops empties, cuts to 12, clamps maxVotes, donut to bars", () => {
    const raw = cleanChoiceDef({
      kind: "choice", title: "  Q\u0000 ", options: ["  a ", "", { text: "b‮" }, ...Array.from({ length: 15 }, (_, i) => `o${i}`)],
      maxVotes: 99, chart: "donut",
    });
    expect(raw.title).toBe("Q");
    expect((raw.options as Array<{ text: string }>).slice(0, 2)).toEqual([{ text: "a" }, { text: "b" }]);
    expect((raw.options as unknown[]).length).toBe(12);
    expect(raw.maxVotes).toBe(20);
    expect(raw.chart).toBe("bars");
    expect(ChoiceDef.safeParse(raw).success).toBe(true);
    expect(cleanChoiceDef({ maxVotes: -3 }).maxVotes).toBe(1);
    expect(cleanChoiceDef({ maxVotes: 1, chart: "donut" }).chart).toBe("donut");
  });
  it("ready reasons", () => {
    expect(choiceReady({ title: "", options: ["a", "b"] })).toBe("Add a question");
    expect(choiceReady({ title: "Q", options: ["a", " "] })).toBe("Add at least 2 options");
    expect(choiceReady({ title: "Q", options: [{ text: "a" }, "b"] })).toBeNull();
  });
  it("limit is min(maxVotes, options)", () => {
    expect(choiceLimit(def({ maxVotes: 5 }))).toBe(3);
    expect(choiceLimit(def({ maxVotes: 2 }))).toBe(2);
  });
});

describe("choice response", () => {
  it("accepts and rejects", () => {
    const ok = (v: unknown) => ChoiceResponse.safeParse(v).success;
    expect(ok({ picks: [0] })).toBe(true);
    expect(ok({ picks: Array.from({ length: 20 }, (_, i) => i % 12) })).toBe(true);
    expect(ok({ picks: [] })).toBe(false);
    expect(ok({ picks: Array.from({ length: 21 }, () => 0) })).toBe(false);
    for (const p of [-1, 12, 1.5, "0"]) expect(ok({ picks: [p] })).toBe(false);
    expect(ok({})).toBe(false);
  });
  it("check: range, repeats, limit", () => {
    expect(checkChoice(def(), { picks: [2] })).toBe(true);
    expect(checkChoice(def(), { picks: [3] })).toBe("option must be 0 to 2");
    expect(checkChoice(def({ maxVotes: 3 }), { picks: [1, 1] })).toBe("each option can be picked once");
    expect(checkChoice(def(), { picks: [0, 1] })).toBe("only 1 pick per person");
    expect(checkChoice(def({ maxVotes: 2 }), { picks: [0, 1, 2] })).toBe("only 2 picks per person");
  });
  it("readChoicePicks is lenient", () => {
    expect(readChoicePicks(def({ maxVotes: 3 }), { picks: [5, 1, 1, 0] })).toEqual([1, 0]);
    expect(readChoicePicks(def(), { picks: [2, 0] })).toEqual([2]);
    expect(readChoicePicks(def(), "junk")).toEqual([]);
  });
});

describe("choice aggregate", () => {
  it("empty", () => {
    expect(agg(def(), [])).toEqual({ respondents: 0, votes: 0, counts: [0, 0, 0], percents: [0, 0, 0] });
  });
  it("single choice, three people", () => {
    const r = agg(def(), [e("a", { picks: [0] }), e("b", { picks: [2] }), e("c", { picks: [0] })]);
    expect(r).toEqual({ respondents: 3, votes: 3, counts: [2, 0, 1], percents: [67, 0, 33] });
  });
  it("several picks: percents can pass 100 in total", () => {
    const r = agg(def({ maxVotes: 3 }), [e("a", { picks: [0, 1] }), e("b", { picks: [0, 2] })]);
    expect(r.percents).toEqual([100, 50, 50]);
    expect(r.votes).toBe(4);
  });
  it("stale and future rev ignored", () => {
    const r = agg(def(), [e("a", { picks: [0] }, { rev: 1 }), e("b", { picks: [1] }, { rev: 3 })], { revision: 1 });
    expect(r.counts).toEqual([1, 0, 0]);
  });
  it("answer times are not trusted: a fast participant clock does not drop an answer at Stop", () => {
    const closedAt = 10_000;
    const r = agg(def(), [e("a", { picks: [0] }, { at: closedAt + 1000 }), e("b", { picks: [1] }, { at: closedAt + 6 * 60_000 })], {
      state: "closed", closedAt,
    });
    expect(r.counts).toEqual([1, 1, 0]);
  });
  it("malformed data ignored; same key twice, later wins", () => {
    const r = agg(def(), [e("a", { picks: [0] }), e("x", "junk"), e("y", { picks: [1.5] }), e("a", { picks: [1] })]);
    expect(r).toMatchObject({ respondents: 1, counts: [0, 1, 0] });
  });
  it("option removed from the def: picks dropped; all dropped is no respondent", () => {
    const r = agg(def({ options: opts(2) }), [e("a", { picks: [2] }), e("b", { picks: [1] })]);
    expect(r).toMatchObject({ respondents: 1, counts: [0, 1] });
  });
  it("respondent cap and order independence", () => {
    const many = Array.from({ length: MAX_RESPONDENTS + 1 }, (_, i) => e(`k${String(i).padStart(4, "0")}`, { picks: [i % 3] }));
    const r = agg(def(), many);
    expect(r.respondents).toBe(MAX_RESPONDENTS);
    expect(agg(def(), [...many].reverse())).toEqual(r);
    expect(ChoiceResults.parse(r)).toEqual(r);
  });
  it("names do not change the result", () => {
    const a = agg(def(), [e("a", { picks: [1] })]);
    const b = agg(def({ anonymous: false }), [e("a", { picks: [1] }, { name: "Ann" })]);
    expect(b).toEqual(a);
  });
});

describe("helpers and export", () => {
  it("countPicks and percent", () => {
    expect(countPicks([[0, 2], [2], [9, -1]], 3)).toEqual([1, 0, 2]);
    expect(sharePercent(1, 0)).toBe(0);
    expect(sharePercent(1, 3)).toBe(33);
    expect(sharePercent(2, 3)).toBe(67);
  });
  it("exportRows text and a def longer than counts", () => {
    const d = def({ options: [{ text: "Pizza" }, { text: "Salad" }, { text: "Tacos" }] });
    const rows = choiceKind.exportRows(d, { respondents: 3, votes: 3, counts: [2, 1], percents: [67, 33] });
    expect(rows.map((r) => r.text)).toEqual(["Pizza · 2 (67%)", "Salad · 1 (33%)", "Tacos · 0 (0%)"]);
    expect(choiceKind.csvRows!(d, { respondents: 3, votes: 3, counts: [2, 1, 0], percents: [67, 33, 0] })[0]).toEqual(["option", "count", "percent"]);
  });
  it("fromInput takes plain strings and refuses too few", () => {
    expect(choiceKind.fromInput!({ kind: "choice", title: "Q", options: ["a", { text: "b" }] }).options).toEqual([{ text: "a" }, { text: "b" }]);
    expect(() => choiceKind.fromInput!({ kind: "choice", title: "Q", options: ["a", "  "] })).toThrow(/at least 2/);
  });
});

describe("parseRecord with a choice card", () => {
  const rec = (d: unknown) => ({
    id: createShapeId(), typeName: "shape", type: "activity", parentId: DEFAULT_PAGE_ID, index: "a1", x: 0, y: 0, rotation: 0,
    opacity: 1, isLocked: false, meta: {}, props: { w: 480, h: 360, def: d },
  });
  it("valid def round-trips; bad def is rejected", () => {
    const ok = parseRecord(rec(def()));
    expect(ok).not.toBeNull();
    expect((ok as { props: { def: unknown } }).props.def).toEqual(def());
    expect(parseRecord(rec({ ...def(), options: opts(13) }))).toBeNull();
  });
});

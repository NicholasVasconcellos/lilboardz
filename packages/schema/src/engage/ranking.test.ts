import { describe, expect, it } from "vitest";
import { MAX_RESPONDENTS, RESPONSES_MAP } from "./constants";
import type { ResponseEntry } from "./registry";
import { getKind } from "./registry";
import {
  aggregateRanking, avgPosition, bordaPoints, checkRankingAnswer, formatAvg, RANK_ITEM_ID, rankingCsvRows, rankingDefFromInput,
  rankingExportRows, RankingDef, RankingInput, rankingKind, RankingResponse, RankingResults, rankingView, reconcileOrder, shuffledItems,
  type RankingResults as Results,
} from "./ranking";
import { createRig, kindContract, recordIsValid } from "./testing";
import "./kinds";

const items = (...ids: string[]) => ids.map((id) => ({ id, text: `Item ${id}` }));
const mkDef = (ids: string[] = ["A", "B", "C"], over: Partial<RankingDef> = {}): RankingDef =>
  RankingDef.parse({ kind: "ranking", title: "Rank", items: items(...ids), allowPartial: false, shuffle: true, ...over });
const ballots = (orders: unknown[], over: Partial<{ name: string; color: string }> = {}): ResponseEntry<unknown>[] =>
  orders.map((o, i) => ({ key: `k${String(i).padStart(4, "0")}`, env: { rev: 0, at: i, ...over, data: o instanceof Array ? { order: o } : o } }));
const byId = (r: Results) => Object.fromEntries(r.rows.map((x) => [x.id, x]));

kindContract(rankingKind);

describe("ranking schemas", () => {
  it("def: item count, text, ids, flags, kind", () => {
    expect(RankingDef.safeParse(mkDef(["A", "B"])).success).toBe(true);
    expect(RankingDef.safeParse(mkDef("0123456789".split(""))).success).toBe(true);
    const base = mkDef();
    const bad = (over: Record<string, unknown>) => RankingDef.safeParse({ ...base, ...over }).success;
    expect(bad({ items: items("A") })).toBe(false);
    expect(bad({ items: items(..."0123456789A".split("")) })).toBe(false);
    expect(bad({ items: [{ id: "A", text: "" }, { id: "B", text: "b" }] })).toBe(false);
    expect(bad({ items: [{ id: "A", text: "x".repeat(81) }, { id: "B", text: "b" }] })).toBe(false);
    expect(bad({ items: items("A", "A") })).toBe(false);
    for (const id of ["a|b", "", "x".repeat(17)]) expect(bad({ items: [{ id, text: "a" }, { id: "B", text: "b" }] })).toBe(false);
    expect(bad({ allowPartial: undefined })).toBe(false);
    expect(bad({ shuffle: undefined })).toBe(false);
    expect(bad({ kind: "choice" })).toBe(false);
  });
  it("response: 1 to 10 unique ids", () => {
    const ok = (order: unknown) => RankingResponse.safeParse({ order }).success;
    expect(ok(["A"])).toBe(true);
    expect(ok("0123456789".split(""))).toBe(true);
    expect(ok([])).toBe(false);
    expect(ok("0123456789A".split(""))).toBe(false);
    expect(ok(["A", "A"])).toBe(false);
    expect(ok([1])).toBe(false);
    expect(ok(["a|b"])).toBe(false);
  });
  it("results: accepts aggregate output, rejects bad numbers", () => {
    const res = aggregateRanking(mkDef(), ballots([["A", "B", "C"]]));
    expect(RankingResults.safeParse(res).success).toBe(true);
    const row = res.rows[0]!;
    const bad = (r: object) => RankingResults.safeParse({ ...res, rows: [{ ...row, ...r }] }).success;
    expect(bad({ sum2: -1 })).toBe(false);
    expect(bad({ sum2: 1.5 })).toBe(false);
    expect(bad({ rank: 0 })).toBe(false);
    expect(bad({ rank: 11 })).toBe(false);
    expect(bad({ dist: new Array(11).fill(0) })).toBe(false);
    expect(RankingResults.safeParse({ ...res, rows: new Array(11).fill(row) }).success).toBe(false);
  });
});

describe("rankingDefFromInput", () => {
  const input = (over: Partial<RankingInput> = {}) => ({ kind: "ranking" as const, title: " Q ", items: ["a", "b"], ...over });
  it("cleans, drops empty items, assigns ids, fills defaults", () => {
    const d = rankingDefFromInput(input({ items: ["\u0000Search ", "", "  ", "Dark‮ theme"] }));
    expect(d.title).toBe("Q");
    expect(d.items.map((i) => i.text)).toEqual(["Search", "Dark theme"]);
    for (const it of d.items) expect(it.id).toMatch(RANK_ITEM_ID);
    expect(new Set(d.items.map((i) => i.id)).size).toBe(2);
    expect(d).toMatchObject({ allowPartial: false, shuffle: true, anonymous: true, hideResults: false, presenterCanAnswer: false });
  });
  it("rejects fewer than 2 items and case-insensitive duplicates", () => {
    expect(() => rankingDefFromInput(input({ items: ["a", " "] }))).toThrow(/at least 2/);
    expect(() => rankingDefFromInput(input({ items: ["Search", " search"] }))).toThrow(/duplicate/);
    expect(RankingInput.safeParse(input({ items: ["x", "X"] })).success).toBe(false);
    expect(RankingInput.safeParse(input({ items: ["\u0001", "b"] })).success).toBe(false);
  });
  it("keeps given ids, generates the rest, refuses duplicate ids", () => {
    const d = rankingDefFromInput(input({ items: [{ id: "keep01", text: "a" }, "b", { text: "c" }] }));
    expect(d.items[0]).toEqual({ id: "keep01", text: "a" });
    expect(new Set(d.items.map((i) => i.id)).size).toBe(3);
    expect(RankingInput.safeParse(input({ items: [{ id: "x1", text: "a" }, { id: "x1", text: "b" }] })).success).toBe(false);
  });
});

describe("aggregateRanking", () => {
  it("worked example: B 1.3, A 1.8, C 2.8", () => {
    const def = mkDef();
    const res = aggregateRanking(def, ballots([["A", "B", "C"], ["B", "A", "C"], ["B"]]));
    expect(res.voters).toBe(3);
    const r = byId(res);
    expect([r.A!.sum2, r.B!.sum2, r.C!.sum2]).toEqual([11, 8, 17]);
    expect(res.rows.map((x) => [x.id, x.rank])).toEqual([["B", 1], ["A", 2], ["C", 3]]);
    expect(formatAvg(avgPosition(r.B!, 3)!)).toBe("1.3");
    expect(formatAvg(avgPosition(r.A!, 3)!)).toBe("1.8");
    expect(formatAvg(avgPosition(r.C!, 3)!)).toBe("2.8");
    expect([bordaPoints(r.B!, 3, 3), bordaPoints(r.A!, 3, 3), bordaPoints(r.C!, 3, 3)]).toEqual([8, 6.5, 3.5]);
    expect(r.B!.dist).toEqual([2, 1, 0]);
    expect(r.A!.ranked).toBe(2);
    expect(RankingResults.safeParse(res).success).toBe(true);
  });
  it("complete ballots give the Borda order; every ballot adds N(N+1)", () => {
    const def = mkDef(["A", "B", "C", "D"]);
    const os = [["A", "B", "C", "D"], ["B", "A", "D", "C"], ["C", "A", "B", "D"], ["A", "C"]];
    const res = aggregateRanking(def, ballots(os));
    expect(res.rows.reduce((s, r) => s + r.sum2, 0)).toBe(os.length * 4 * 5);
    const borda = new Map<string, number>();
    for (const o of os.slice(0, 3)) o.forEach((id, p) => borda.set(id, (borda.get(id) ?? 0) + 4 - p));
    const full = aggregateRanking(def, ballots(os.slice(0, 3)));
    const expected = [...borda.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    expect(full.rows.map((r) => r.id)).toEqual(expected);
  });
  it("zero responses: definition order, rank 1, no voters", () => {
    const res = aggregateRanking(mkDef(), []);
    expect(res).toEqual({ kind: "ranking", voters: 0, rows: ["A", "B", "C"].map((id) => ({ id, sum2: 0, ranked: 0, dist: [0, 0, 0], rank: 1 })) });
  });
  it("malformed data and duplicate keys are ignored", () => {
    const def = mkDef();
    const bad = [null, "x", { order: [] }, { order: "0123456789A".split("") }, { order: ["A", "A"] }, { order: ["a|b"] }];
    expect(aggregateRanking(def, ballots(bad)).voters).toBe(0);
    const dup = [...ballots([["A", "B", "C"]]), ...ballots([["C", "B", "A"]])];
    const res = aggregateRanking(def, dup);
    expect(res.voters).toBe(1);
    expect(res.rows[0]!.id).toBe("A");
  });
  it("unknown ids are skipped and ranks closed; only unknown ids: not a voter", () => {
    const def = mkDef();
    const res = aggregateRanking(def, ballots([["X", "C", "Y", "A"], ["X"]]));
    expect(res.voters).toBe(1);
    const r = byId(res);
    expect(r.C!.dist[0]).toBe(1);
    expect(r.A!.dist[1]).toBe(1);
    expect(r.B!.sum2).toBe(6); // shared position 3
  });
  it("item added after responses takes the shared position; partial with allowPartial off still counts", () => {
    const res = aggregateRanking(mkDef(["A", "B", "C", "D"]), ballots([["A", "B", "C"]]));
    expect(byId(res).D!.sum2).toBe(8);
    expect(aggregateRanking(mkDef(), ballots([["B"]])).voters).toBe(1);
  });
  it("exact tie shares rank, ordered by first places then definition order (1, 2, 2, 4)", () => {
    // 1, 2, 2, 4: B and C tie on sum2 with equal first places: definition order.
    const five = mkDef(["E", "A", "B", "C", "D"]);
    const res = aggregateRanking(five, ballots([["E", "C", "B", "A", "D"], ["E", "C", "B", "D", "A"], ["E", "A", "B", "D", "C"]]));
    expect(res.rows.map((r) => [r.id, r.rank])).toEqual([["E", 1], ["B", 2], ["C", 2], ["A", 4], ["D", 5]]);
    // C and B tie; C has more first places so it is listed first.
    const fp = aggregateRanking(mkDef(["A", "B", "C", "D"]), ballots([["C", "B", "A", "D"], ["C", "B", "D", "A"], ["A", "B", "D", "C"]]));
    expect(fp.rows.map((r) => [r.id, r.rank])).toEqual([["C", 1], ["B", 1], ["A", 3], ["D", 4]]);
    const tie = aggregateRanking(mkDef(["A", "B"]), ballots([["A", "B"], ["B", "A"]]));
    expect(tie.rows.map((r) => [r.id, r.rank])).toEqual([["A", 1], ["B", 1]]);
  });
  it("respondent cap: 201 responses count 200", () => {
    const res = aggregateRanking(mkDef(), ballots(new Array(MAX_RESPONDENTS + 1).fill(["A", "B", "C"])));
    expect(res.voters).toBe(MAX_RESPONDENTS);
    expect(RankingResults.safeParse(res).success).toBe(true);
  });
  it("independent of input order; names and colors don't matter", () => {
    const def = mkDef();
    const es = ballots([["A", "B", "C"], ["C", "A"], ["B", "C", "A"], ["B"]]);
    const a = JSON.stringify(aggregateRanking(def, es));
    expect(JSON.stringify(aggregateRanking(def, [...es].reverse()))).toBe(a);
    const named = ballots([["A", "B", "C"], ["C", "A"], ["B", "C", "A"], ["B"]], { name: "Ann", color: "#123456" });
    expect(JSON.stringify(aggregateRanking(def, named))).toBe(a);
  });
});

describe("display helpers", () => {
  const def = mkDef();
  const res = aggregateRanking(def, ballots([["A", "B", "C"], ["B", "A", "C"], ["B"]]));
  it("rankingView: null, no voters, removed item, new item", () => {
    expect(rankingView(def, null)).toMatchObject({ ranked: false, rows: [{ id: "A", rank: null }, { id: "B" }, { id: "C" }] });
    expect(rankingView(def, { bad: 1 }).ranked).toBe(false);
    expect(rankingView(def, aggregateRanking(def, [])).ranked).toBe(false);
    const edited = mkDef(["B", "C", "D"]);
    const v = rankingView(edited, res);
    expect(v.rows.map((r) => [r.id, r.rank])).toEqual([["B", 1], ["C", 3], ["D", null]]);
    expect(v.rows[0]!.share).toBeCloseTo((3 - 8 / 6) / 2);
  });
  it("exportRows: numbering, ties, plain when no voters, removed/new items", () => {
    expect(rankingExportRows(def, res).map((r) => r.text)).toEqual(["1. Item B (avg 1.3)", "2. Item A (avg 1.8)", "3. Item C (avg 2.8)"]);
    expect(rankingExportRows(def, res)[0]!.value).toBeUndefined();
    const tie = mkDef(["A", "B", "C"]);
    const t = aggregateRanking(tie, ballots([["A", "B", "C"], ["A", "C", "B"]]));
    expect(rankingExportRows(tie, t).map((r) => r.text)).toEqual(["1. Item A (avg 1.0)", "2=. Item B (avg 2.5)", "2=. Item C (avg 2.5)"]);
    expect(rankingExportRows(def, aggregateRanking(def, [])).map((r) => r.text)).toEqual(["Item A", "Item B", "Item C"]);
    expect(rankingExportRows(mkDef(["B", "D"]), res).map((r) => r.text)).toEqual(["1. Item B (avg 1.3)", "Item D"]);
  });
  it("csvRows: header and points", () => {
    const rows = rankingCsvRows(def, res);
    expect(rows[0]).toEqual(["rank", "item", "average position", "points", "ranked by", "first place"]);
    expect(rows[1]).toEqual(["1", "Item B", "1.3", "8", "3", "2"]);
  });
  it("reconcileOrder drops unknown and repeated ids", () => {
    expect(reconcileOrder(["C", "X", "A", "C"], def)).toEqual(["C", "A"]);
  });
  it("shuffledItems: deterministic permutation, differs by seed", () => {
    const ten = mkDef("0123456789".split(""));
    const a = shuffledItems(ten, "seed-1").map((i) => i.id);
    expect(shuffledItems(ten, "seed-1").map((i) => i.id)).toEqual(a);
    expect([...a].sort()).toEqual("0123456789".split(""));
    const others = ["seed-2", "seed-3", "seed-4"].map((s) => shuffledItems(ten, s).map((i) => i.id).join(""));
    expect(others.some((o) => o !== a.join(""))).toBe(true);
  });
  it("checkRankingAnswer: unknown ids and incomplete orders (partial off)", () => {
    expect(checkRankingAnswer(def, { order: ["A", "B", "C"] })).toBe(true);
    expect(checkRankingAnswer(def, { order: ["A", "Z"] })).toMatch(/unknown item id Z.*valid ids: A \(Item A\)/);
    expect(checkRankingAnswer(def, { order: ["A"] })).toMatch(/rank all 3/);
    expect(checkRankingAnswer({ ...def, allowPartial: true }, { order: ["A"] })).toBe(true);
  });
  it("is registered in production kinds", () => {
    expect(getKind("ranking")).toBe(rankingKind);
  });
});

describe("ranking two-doc sync", () => {
  const def = { ...mkDef(), title: "Rank them" };
  const live = () => {
    const rig = createRig({ participants: 3, def });
    rig.startSession();
    rig.open();
    return rig;
  };
  const data = (rig: ReturnType<typeof createRig>) => (rig.record()!.results as { data: Results; respondents: number } | null);

  it("publish keeps ids; three answers give the aggregate; resend replaces", () => {
    const rig = live();
    expect((rig.parts[0]!.activity(rig.cardId)!.def as RankingDef).items.map((i) => i.id)).toEqual(["A", "B", "C"]);
    const os = [["A", "B", "C"], ["B", "A", "C"], ["B", "C", "A"]];
    rig.parts.forEach((p, i) => p.respond(rig.cardId, rig.keys[i]!, { order: os[i] }));
    rig.bridge();
    const want = aggregateRanking(mkDef(), os.map((o, i) => ({ key: rig.keys[i]!, env: { rev: 0, at: 0, data: { order: o } } })));
    expect(data(rig)!.data).toEqual(want);
    expect(recordIsValid(rig.record())).toBe(true);
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { order: ["C", "B", "A"] });
    rig.bridge();
    expect(data(rig)!.respondents).toBe(3);
    expect(byId(data(rig)!.data).C!.dist[0]).toBe(1);
  });
  it("respond refuses unknown ids and incomplete orders", () => {
    const rig = live();
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { order: ["A", "Z", "B"] })).toThrow(/unknown item/);
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { order: ["A"] })).toThrow(/rank all/);
  });
  it("republish with a removed item: earlier ballots count without it; a new item takes the shared place", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { order: ["A", "B", "C"] });
    rig.setDef(rig.cardId, { ...def, items: items("B", "C", "D") });
    rig.bridge();
    const res = data(rig)!.data;
    expect(res.voters).toBe(1);
    expect(byId(res).B!.dist[0]).toBe(1);
    expect(byId(res).D!.sum2).toBe(6);
  });
  it("hide keeps the snapshot updating; reset drops old answers", () => {
    const rig = live();
    rig.hostA.setHidden(rig.cardId, true);
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { order: ["A", "B", "C"] });
    rig.bridge();
    expect(rig.record()!.results).toMatchObject({ hidden: true, respondents: 1 });
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    rig.parts[1]!.doc.getMap(RESPONSES_MAP).set(`${rig.cardId}|late`, { rev: 0, at: 1, data: { order: ["C", "B", "A"] } });
    rig.open();
    rig.parts[2]!.respond(rig.cardId, rig.keys[2]!, { order: ["B", "A", "C"] });
    rig.bridge();
    expect(data(rig)).toMatchObject({ respondents: 1, data: { voters: 1 } });
  });
  it("two bridges write the same snapshot", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { order: ["C", "A", "B"] });
    rig.bridge("A");
    const a = JSON.stringify(rig.record()!.results);
    expect(rig.bridge("B")).toEqual([]);
    expect(JSON.stringify(rig.record()!.results)).toBe(a);
  });
});

import { describe, expect, it } from "vitest";
import { MAX_RESPONDENTS } from "./constants";
import {
  QA_MAX_ITEMS_PER_PERSON,
  QA_MAX_QUESTIONS,
  QaDef,
  QaResponse,
  QaResults,
  canAsk,
  cleanQuestion,
  qaCollect,
  qaCsvRows,
  qaExportRows,
  qaKind,
  qaResults,
  qaSort,
  type QaQuestion,
} from "./qa";
import type { AggregateCtx, ExtraEntry, ResponseEntry } from "./registry";
import { kindContract } from "./testing";

kindContract(qaKind);

const def = (over: Partial<QaDef> = {}): QaDef => ({ ...qaKind.defaults(), ...over });
const q = (pk: string, id: string, text: string, at = 1000, extra: { name?: string; color?: string; rev?: number } = {}): ResponseEntry => ({
  key: `${pk}|${id}`,
  env: { rev: extra.rev ?? 0, at, data: { t: "q", text }, ...(extra.name ? { name: extra.name } : {}), ...(extra.color ? { color: extra.color } : {}) },
});
const up = (id: string, voter: string, at = 2000, rev = 0): ExtraEntry => ({ key: `up|${id}|${voter}`, value: { rev, at, data: { t: "up" } } });
const mod = (id: string, status: "live" | "answered" | "hidden", at = 3000, rev = 0): ExtraEntry => ({
  key: `mod|q|${id}`,
  value: { rev, at, data: { t: "mod", status } },
});
const hl = (id: string | null, rev = 0): ExtraEntry => ({ key: "mod|hl|current", value: { rev, at: 4000, data: { t: "hl", id } } });
const ctx = (extra: ExtraEntry[] = [], over: Partial<AggregateCtx> = {}): AggregateCtx => ({
  revision: 0, state: "open", closedAt: null, revealed: false, sessionId: "s", extra, ...over,
});
const agg = (d: QaDef, rs: ResponseEntry[], extra: ExtraEntry[] = [], over: Partial<AggregateCtx> = {}) =>
  qaKind.aggregate(d, rs as ResponseEntry<never>[], ctx(extra, over));
const collect = (d: QaDef, rs: ResponseEntry[], extra: ExtraEntry[] = []) => qaCollect(d, rs, extra, { revision: 0 });

describe("QaDef", () => {
  it("accepts defaults and applies field defaults", () => {
    expect(QaDef.safeParse(qaKind.defaults()).success).toBe(true);
    expect(QaDef.parse({ kind: "qa", title: "Q" })).toMatchObject({
      anonymous: true, moderation: false, upvotes: true, sort: "top", maxPerPerson: 5, maxLength: 200, presenterCanAnswer: false,
    });
  });
  it.each([
    { title: "" },
    { title: "x".repeat(121) },
    { maxPerPerson: 0 },
    { maxPerPerson: 11 },
    { maxLength: 49 },
    { maxLength: 301 },
    { sort: "best" },
    { kind: "poll" },
  ])("rejects %o", (bad) => {
    expect(QaDef.safeParse({ ...qaKind.defaults(), ...bad }).success).toBe(false);
  });
});

describe("QaResponse", () => {
  it("accepts the four variants", () => {
    for (const v of [{ t: "q", text: "hi" }, { t: "up" }, { t: "mod", status: "hidden" }, { t: "hl", id: "abc" }, { t: "hl", id: null }]) {
      expect(QaResponse.safeParse(v).success).toBe(true);
    }
  });
  it.each([{ t: "q", text: "" }, { t: "q", text: "x".repeat(301) }, { t: "mod", status: "pending" }, { t: "hl", id: "bad id" }, { t: "x" }])(
    "rejects %o",
    (bad) => expect(QaResponse.safeParse(bad).success).toBe(false),
  );
});

describe("emoji text (code points, not UTF-16 units)", () => {
  it("accepts 300 emoji in a question and in the snapshot, rejects 301", () => {
    const e300 = "😀".repeat(300);
    expect(QaResponse.safeParse({ t: "q", text: e300 }).success).toBe(true);
    expect(QaResponse.safeParse({ t: "q", text: e300 + "😀" }).success).toBe(false);
    const r = agg(def({ maxLength: 300 }), [q("a", "q1", e300)]);
    expect(r.live[0]?.text).toBe(e300);
    expect(QaResults.safeParse(r).success).toBe(true);
  });
});

describe("QaResults", () => {
  it("accepts an aggregate and rejects over-cap lists and long text", () => {
    const r = agg(def(), [q("a", "q1", "Hi")]);
    expect(QaResults.safeParse(r).success).toBe(true);
    const row = { id: "x", text: "t", votes: 0, at: 1 };
    expect(QaResults.safeParse({ ...r, live: Array.from({ length: 31 }, (_, i) => ({ ...row, id: `x${i}` })) }).success).toBe(false);
    expect(QaResults.safeParse({ ...r, answered: Array.from({ length: 21 }, (_, i) => ({ ...row, id: `x${i}` })) }).success).toBe(false);
    expect(QaResults.safeParse({ ...r, live: [{ ...row, text: "x".repeat(301) }] }).success).toBe(false);
  });
});

describe("cleanQuestion", () => {
  it("collapses whitespace, strips control and bidi chars, cuts by code point", () => {
    expect(cleanQuestion("a\nb\t\tc", 100)).toBe("a b c");
    expect(cleanQuestion("a\u0000b‮c", 100)).toBe("abc");
    expect(cleanQuestion("😀😀😀", 2)).toBe("😀😀");
    expect(cleanQuestion(42, 10)).toBe("");
  });
});

describe("qaSort", () => {
  const mk = (id: string, votes: number, at: number) => ({ id, votes, at }) as QaQuestion;
  it("top: votes, then older first, then id; recent: newest first, then id", () => {
    const xs = [mk("b", 1, 10), mk("a", 1, 10), mk("c", 3, 50), mk("d", 1, 5)];
    expect([...xs].sort((x, y) => qaSort(x, y, "top")).map((x) => x.id)).toEqual(["c", "d", "a", "b"]);
    expect([...xs].sort((x, y) => qaSort(x, y, "recent")).map((x) => x.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("qaCollect / aggregate", () => {
  it("empty input", () => {
    expect(agg(def(), [])).toEqual({
      counts: { total: 0, pending: 0, live: 0, answered: 0, hidden: 0, people: 0, votes: 0 },
      current: null, live: [], answered: [],
    });
  });

  it("moderation off: live; on: pending with no text in the result", () => {
    expect(agg(def(), [q("a", "q1", "Hi")]).live).toHaveLength(1);
    const r = agg(def({ moderation: true }), [q("a", "q1", "Secret pending")]);
    expect(r.counts).toMatchObject({ pending: 1, live: 0, total: 1 });
    expect(JSON.stringify(r)).not.toContain("Secret");
  });

  it("mod entries move questions; deleting returns to default; answered row has answeredAt", () => {
    const rs = [q("a", "q1", "One"), q("b", "q2", "Two"), q("c", "q3", "Three")];
    const r = agg(def(), rs, [mod("q1", "answered", 5000), mod("q2", "hidden")]);
    expect(r.counts).toMatchObject({ live: 1, answered: 1, hidden: 1 });
    expect(r.answered[0]).toMatchObject({ id: "q1", answeredAt: 5000 });
    expect(JSON.stringify(r)).not.toContain("Two");
    expect(agg(def(), rs).counts.live).toBe(3);
  });

  it("upvotes: once per voter, no self votes, pending/hidden/unknown ignored, count after approve", () => {
    const d = def({ moderation: true });
    const rs = [q("a", "q1", "One"), q("b", "q2", "Two")];
    const votes = [up("q1", "v1"), up("q1", "v1"), up("q1", "a"), up("q2", "v1"), up("zz", "v1")];
    expect(agg(d, rs, votes).counts.votes).toBe(0);
    const approved = agg(d, rs, [mod("q1", "live"), mod("q2", "hidden"), ...votes]);
    expect(approved.live[0]).toMatchObject({ id: "q1", votes: 1 });
    expect(approved.counts.votes).toBe(1);
    expect(agg(def({ upvotes: false }), rs, votes).counts.votes).toBe(0);
  });

  it("votes on answered questions still count", () => {
    const r = agg(def(), [q("a", "q1", "One")], [up("q1", "v1"), mod("q1", "answered")]);
    expect(r.answered[0]!.votes).toBe(1);
    expect(r.counts.votes).toBe(1);
  });

  it("order independent (50 voters, two insertion orders)", () => {
    const rs = [q("a", "q1", "One", 1), q("b", "q2", "Two", 2)];
    const votes = Array.from({ length: 50 }, (_, i) => up(i % 3 ? "q1" : "q2", `v${i}`));
    const a = agg(def(), rs, [...votes].sort((x, y) => (x.key < y.key ? -1 : 1)));
    const b = agg(def(), [...rs].reverse(), [...votes].reverse());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("duplicate question id from two authors: the smallest key wins in both orders", () => {
    const x = [q("b", "same", "From b"), q("a", "same", "From a")];
    expect(agg(def(), x).live.map((r) => r.text)).toEqual(["From a"]);
    expect(agg(def(), [...x].reverse()).live.map((r) => r.text)).toEqual(["From a"]);
  });

  it("bad key shapes and wrong t are ignored", () => {
    const rs: ResponseEntry[] = [q("a", "q1", "Ok"), { key: "a|b|c", env: { rev: 0, at: 1, data: { t: "q", text: "x" } } }, { key: "a|q2", env: { rev: 0, at: 1, data: { t: "up" } } }];
    const extra: ExtraEntry[] = [
      { key: "up|q1", value: { rev: 0, at: 1, data: { t: "up" } } },
      { key: "mod|x|q1", value: { rev: 0, at: 1, data: { t: "mod", status: "hidden" } } },
      { key: "mod|q|q1", value: { rev: 0, at: 1, data: { t: "up" } } },
      { key: "up|q1|v", value: { rev: 0, at: 1, data: { t: "mod", status: "hidden" } } },
      { key: "up|q1|w", value: "junk" },
    ];
    const r = agg(def(), rs, extra);
    expect(r.counts).toMatchObject({ total: 1, live: 1, votes: 0 });
  });

  it("per-person cap: 6th open dropped; answered frees a slot; item cap", () => {
    const rs = Array.from({ length: 6 }, (_, i) => q("a", `q${i}`, `Question ${i}`, 1000 + i));
    expect(agg(def(), rs).counts.live).toBe(5);
    const r = agg(def(), rs, [mod("q0", "answered")]);
    expect(r.counts).toMatchObject({ live: 5, answered: 1 });
    const many = Array.from({ length: 30 }, (_, i) => q("a", `m${String(i).padStart(2, "0")}`, `M ${i}`, 1000 + i));
    const answeredAll = many.map((e) => mod(e.key.split("|")[1]!, "answered"));
    expect(agg(def(), many, answeredAll).counts.answered).toBe(QA_MAX_ITEMS_PER_PERSON);
  });

  it("hidden questions do not free a slot", () => {
    const rs = Array.from({ length: 6 }, (_, i) => q("a", `q${i}`, `Question ${i}`, 1000 + i));
    expect(agg(def(), rs, [mod("q0", "hidden")]).counts).toMatchObject({ live: 4, hidden: 1, total: 5 });
  });

  it("total cap: question 301 dropped", () => {
    const rs = Array.from({ length: QA_MAX_QUESTIONS + 1 }, (_, i) => q(`p${i}`, `q${i}`, `Q ${i}`, 1000 + i));
    expect(agg(def(), rs).counts.total).toBe(QA_MAX_QUESTIONS);
  });

  it("voter cap: voters past MAX_RESPONDENTS add nothing", () => {
    const votes = Array.from({ length: MAX_RESPONDENTS + 5 }, (_, i) => up("q1", `v${String(i).padStart(4, "0")}`));
    expect(agg(def(), [q("a", "q1", "One")], votes).live[0]!.votes).toBe(MAX_RESPONDENTS);
  });

  it("text over maxLength is cut; control-only text dropped", () => {
    const r = agg(def({ maxLength: 50 }), [q("a", "q1", "x".repeat(120)), q("b", "q2", "\u0000‮")]);
    expect(r.live).toHaveLength(1);
    expect(r.live[0]!.text).toHaveLength(50);
  });

  it("names: anonymous drops them; named keeps a cleaned name; missing name gives no field", () => {
    const rs = [q("a", "q1", "One", 1, { name: "Ann\u0000", color: "#112233" }), q("b", "q2", "Two", 2)];
    expect(agg(def(), rs).live.every((r) => !("name" in r))).toBe(true);
    const named = agg(def({ anonymous: false }), rs);
    expect(named.live.find((r) => r.id === "q1")!.name).toBe("Ann");
    expect("name" in named.live.find((r) => r.id === "q2")!).toBe(false);
  });

  it("highlight: live becomes current; hidden, answered, pending or missing gives null", () => {
    const rs = [q("a", "q1", "One"), q("b", "q2", "Two")];
    expect(agg(def(), rs, [hl("q1")]).current).toMatchObject({ id: "q1", text: "One" });
    expect(agg(def(), rs, [mod("q1", "hidden"), hl("q1")]).current).toBeNull();
    expect(agg(def(), rs, [mod("q1", "answered"), hl("q1")]).current).toBeNull();
    expect(agg(def({ moderation: true }), rs, [hl("q1")]).current).toBeNull();
    expect(agg(def(), rs, [hl("nope")]).current).toBeNull();
    expect(agg(def(), rs, [hl(null)]).current).toBeNull();
  });

  it("snapshot caps: 40 live -> 30 rows in sort order; 25 answered -> 20 newest first", () => {
    const rs = Array.from({ length: 65 }, (_, i) => q(`p${i}`, `q${String(i).padStart(2, "0")}`, `Q ${i}`, 1000 + i));
    const answered = rs.slice(40).map((e, i) => mod(e.key.split("|")[1]!, "answered", 5000 + i));
    const votes = [up("q39", "zz1"), up("q39", "zz2")];
    const r = agg(def(), rs, [...answered, ...votes]);
    expect(r.counts.live).toBe(40);
    expect(r.live).toHaveLength(30);
    expect(r.live[0]!.id).toBe("q39");
    expect(r.live[1]!.id).toBe("q00");
    expect(r.answered).toHaveLength(20);
    expect(r.answered[0]!.answeredAt).toBe(5024);
  });

  it("stale revisions are ignored (questions, votes, mod entries)", () => {
    const r = agg(def(), [q("a", "q1", "One"), q("b", "q2", "Old", 1, { rev: 1 })], [up("q1", "v", 1, 1), mod("q1", "hidden", 1, 1)]);
    expect(r.counts).toMatchObject({ total: 1, live: 1, votes: 0 });
  });

  it("after close, late questions and votes are ignored; mod entries still apply", () => {
    const rs = [q("a", "q1", "One", 1000), q("b", "q2", "Late", 100_000)];
    const r = agg(def(), rs, [up("q1", "early", 1500), up("q1", "late", 100_000), mod("q1", "answered", 200_000)], { state: "closed", closedAt: 2000 });
    expect(r.counts).toMatchObject({ total: 1, answered: 1, votes: 1 });
  });

  it("rows carry no author key or color", () => {
    const r = agg(def({ anonymous: false }), [q("secretkey", "q1", "One", 1, { name: "Ann", color: "#112233" })], [hl("q1")]);
    const json = JSON.stringify(r);
    expect(json).not.toContain("secretkey");
    expect(json).not.toContain("#112233");
  });

  it("performance: 300 questions and 10,000 upvotes under 100 ms", () => {
    const rs = Array.from({ length: 300 }, (_, i) => q(`p${i}`, `q${i}`, `Question number ${i}`, 1000 + i));
    const votes = Array.from({ length: 10_000 }, (_, i) => up(`q${i % 300}`, `v${i % 200}`));
    // One warm-up call, then the best of 3: a single cold call on a shared CI runner
    // measured 101.8 ms once (JIT + noise). Still catches a quadratic blowup (seconds).
    agg(def(), rs, votes);
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      agg(def(), rs, votes);
      best = Math.min(best, performance.now() - t);
    }
    expect(best).toBeLessThan(100);
  });
});

describe("export", () => {
  it("current, live, answered; vote suffix only with votes and upvotes on; colors; no names", () => {
    const rs = [q("a", "q1", "Now", 1, { name: "Ann" }), q("b", "q2", "Live", 2), q("c", "q3", "Done", 3)];
    const d = def({ anonymous: false });
    const r = agg(d, rs, [hl("q1"), up("q1", "v"), mod("q3", "answered")]);
    expect(qaExportRows(d, r)).toEqual([
      { text: "Now (▲ 1)", color: "orange" },
      { text: "Live", color: "yellow" },
      { text: "Done", color: "light-green" },
    ]);
    expect(qaExportRows(def({ upvotes: false }), r)[0]!.text).toBe("Now");
    const csv = qaCsvRows(d, r);
    expect(csv[0]).toEqual(["status", "votes", "question", "name", "asked_at"]);
    expect(csv[1]).toEqual(["now answering", "1", "Now", "Ann", new Date(1).toISOString()]);
    expect(csv).toHaveLength(4);
  });
});

describe("canAsk", () => {
  const s = (rs: ResponseEntry[], extra: ExtraEntry[] = [], d = def()) => collect(d, rs, extra);
  const base = { open: true, participantKey: "me", text: "New one" };
  it("returns each state", () => {
    expect(canAsk(def(), s([]), base)).toBe("ok");
    expect(canAsk(def(), s([]), { ...base, open: false })).toBe("closed");
    expect(canAsk(def(), s([]), { ...base, text: " \u0000 " })).toBe("empty");
    expect(canAsk(def(), s([q("me", "q1", "new  ONE")]), base)).toBe("duplicate");
    const five = Array.from({ length: 5 }, (_, i) => q("me", `q${i}`, `Q ${i}`, i));
    expect(canAsk(def(), s(five), base)).toBe("limit");
    expect(canAsk(def(), s(five, [mod("q0", "answered")]), base)).toBe("ok");
    expect(canAsk(def(), s([]), { ...base, allItems: QA_MAX_ITEMS_PER_PERSON })).toBe("limit");
    const full = Array.from({ length: QA_MAX_QUESTIONS }, (_, i) => q(`p${i}`, `q${i}`, `Q ${i}`, i));
    expect(canAsk(def(), s(full), base)).toBe("full");
    expect(canAsk(def(), s([]), { ...base, now: 10_000, lastAskAt: 8_000 })).toBe("wait");
    expect(canAsk(def(), s([]), { ...base, now: 10_000, lastAskAt: 4_000 })).toBe("ok");
  });
});

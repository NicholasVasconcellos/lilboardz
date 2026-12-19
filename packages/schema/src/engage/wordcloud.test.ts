import { describe, expect, it } from "vitest";
import { COLORS } from "../colors";
import { kindContract } from "./testing";
import { getKind } from "./registry";
import { stickyText } from "./export";
import "./kinds";
import {
  MAX_HIDDEN_WORDS, MAX_MERGES, WordCloudDef, WordCloudResponse, WordCloudResults, WordCloudLimitError,
  aggregateWords, applyWordCloudOp, checkWords, checkWordsSubmit, hideWord, mergeWords, normalizeWord, splitEntries, unhideWord,
  unmergeWord, wordcloudCsv, wordcloudKind, wordcloudRows, type WordCloudDef as Def,
} from "./wordcloud";

const def = (over: Partial<Def> = {}): Def => ({ ...wordcloudKind.defaults(), ...over });
const env = (words: unknown) => ({ rev: 0, at: 1, data: { words } });
const rs = (...lists: unknown[]) => lists.map((w, i) => ({ key: `p${String(i).padStart(3, "0")}`, env: env(w) }));

kindContract(wordcloudKind);

describe("registered", () => {
  it("is a production kind", () => expect(getKind("wordcloud")).toBe(wordcloudKind));
});

describe("normalizeWord", () => {
  it("trims and collapses spaces", () => expect(normalizeWord("  Team   Work ")).toEqual({ key: "team work", text: "Team Work" }));
  it("NFKC: full-width, ligature, composed accents", () => {
    expect(normalizeWord("ＡＩ")!.key).toBe(normalizeWord("AI")!.key);
    expect(normalizeWord("ﬁt")!.key).toBe("fit");
    expect(normalizeWord("café")!.key).toBe(normalizeWord("cafe\u0301")!.key);
  });
  it("strips control, bidi and invisible characters; keeps ZWJ emoji", () => {
    expect(normalizeWord("a\u0000b\u202ec\u200bd\u00ade\ufeff")!.text).toBe("abcde");
    const family = "👨\u200d👩\u200d👧";
    expect(normalizeWord(family)!.text).toBe(family);
  });
  it("edge punctuation only", () => {
    expect(normalizeWord("Hello!!")!.text).toBe("Hello");
    expect(normalizeWord("«quoted»")!.text).toBe("quoted");
    for (const w of ["c++", "#1", "work-life", "🔥"]) expect(normalizeWord(w)!.text).toBe(w);
    expect(normalizeWord("...")).toBeNull();
  });
  it("cuts at 30 code points, astral counts as one, no trailing space", () => {
    expect([...normalizeWord("🔥".repeat(40))!.text].length).toBe(30);
    expect(normalizeWord("a".repeat(29) + " bcd")!.text).toBe("a".repeat(29));
  });
  it("stacked combining marks reduced to 2 per run", () => {
    expect(normalizeWord("x\u0301\u0302\u0303\u0304")!.text).toBe("x\u0301\u0302");
  });
  it("non-strings, empty, whitespace -> null", () => {
    for (const v of [null, 5, {}, "", "   ", "\u200b"]) expect(normalizeWord(v)).toBeNull();
  });
  it("lowercase is locale independent", () => expect(normalizeWord("I")!.key).toBe("i"));
});

describe("splitEntries", () => {
  it("splits on comma, semicolon, newline", () => expect(splitEntries("fast, fun;free\n ok ")).toEqual(["fast", "fun", "free", "ok"]));
});

describe("schemas", () => {
  it("def: defaults and limits", () => {
    expect(WordCloudDef.safeParse(def()).success).toBe(true);
    expect(WordCloudDef.parse({ kind: "wordcloud", title: "Q" })).toMatchObject({ maxPerPerson: 3, maxWords: 50, hidden: [], merges: [] });
    for (const bad of [{ maxPerPerson: 0 }, { maxPerPerson: 11 }, { maxWords: 9 }, { maxWords: 101 }, { title: "" },
      { hidden: Array.from({ length: 201 }, (_, i) => `w${i}`) },
      { merges: Array.from({ length: 201 }, (_, i) => ({ from: `a${i}`, into: "b" })) }]) {
      expect(WordCloudDef.safeParse(def(bad as Partial<Def>)).success, JSON.stringify(bad).slice(0, 40)).toBe(false);
    }
  });
  it("response: 0 to 10 words, strings up to 60 units", () => {
    expect(WordCloudResponse.safeParse({ words: [] }).success).toBe(true);
    expect(WordCloudResponse.safeParse({ words: Array(10).fill("a") }).success).toBe(true);
    expect(WordCloudResponse.safeParse({ words: Array(11).fill("a") }).success).toBe(false);
    expect(WordCloudResponse.safeParse({ words: [5] }).success).toBe(false);
    expect(WordCloudResponse.safeParse({ words: ["x".repeat(61)] }).success).toBe(false);
  });
  it("results: caps", () => {
    const w = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, text: `k${i}`, count: 1 }));
    expect(WordCloudResults.safeParse({ respondents: 1, total: 1, unique: 1, words: w(100) }).success).toBe(true);
    expect(WordCloudResults.safeParse({ respondents: 1, total: 1, unique: 1, words: w(101) }).success).toBe(false);
    expect(WordCloudResults.safeParse({ respondents: 1, total: 1, unique: 1, words: [{ key: "a", text: "a", count: 0 }] }).success).toBe(false);
    expect(WordCloudResults.safeParse({ respondents: -1, total: 0, unique: 0, words: [] }).success).toBe(false);
  });
});

describe("aggregate", () => {
  it("one person counts once per word (case, spaces, punctuation)", () => {
    const r = aggregateWords(def(), rs(["Team", "team ", "TEAM!"]));
    expect(r.words).toEqual([{ key: "team", text: "Team", count: 1 }]);
    expect(r).toMatchObject({ respondents: 1, total: 1, unique: 1 });
  });
  it("three people with Team / team / TEAM! -> one word count 3, one spelling", () => {
    const r = aggregateWords(def(), rs(["Team"], ["team"], ["TEAM!"]));
    expect(r.words).toHaveLength(1);
    expect(r.words[0]!.count).toBe(3);
    expect(r.words[0]!.text).toBe("TEAM"); // ties -> smallest string
  });
  it("most common spelling wins", () => {
    const r = aggregateWords(def(), rs(["AI"], ["AI"], ["ai"]));
    expect(r.words[0]).toEqual({ key: "ai", text: "AI", count: 3 });
  });
  it("merged duplicates count once per person; merged-in spelling never renames the target", () => {
    const d = def({ merges: [{ from: "team work", into: "teamwork" }] });
    const r = aggregateWords(d, rs(["team work", "teamwork"], ["Team Work"]));
    expect(r.words).toEqual([{ key: "teamwork", text: "teamwork", count: 2 }]);
  });
  it("only merged-in entries: text is the key", () => {
    const r = aggregateWords(def({ merges: [{ from: "a", into: "b" }] }), rs(["A"]));
    expect(r.words).toEqual([{ key: "b", text: "b", count: 1 }]);
  });
  it("maxPerPerson: only the first N valid distinct entries count (also when lowered)", () => {
    const r = aggregateWords(def({ maxPerPerson: 2 }), rs(["a", "...", "a", "b", "c"]));
    expect(r.words.map((w) => w.key).sort()).toEqual(["a", "b"]);
  });
  it("merge chains resolve; cycles stop", () => {
    expect(aggregateWords(def({ merges: [{ from: "a", into: "b" }, { from: "b", into: "c" }] }), rs(["a"])).words[0]!.key).toBe("c");
    const cyc = aggregateWords(def({ merges: [{ from: "a", into: "b" }, { from: "b", into: "a" }] }), rs(["a"], ["b"]));
    expect(cyc.total).toBe(2); // stops after one hop each way, never hangs
  });
  it("hidden words and hidden merge targets are dropped; respondents ignore all-hidden people", () => {
    const r = aggregateWords(def({ hidden: ["bad", "c"], merges: [{ from: "x", into: "c" }] }), rs(["bad"], ["Bad!", "ok"], ["x"]));
    expect(r.words.map((w) => w.key)).toEqual(["ok"]);
    expect(r.respondents).toBe(1);
  });
  it("malformed data is skipped, never thrown", () => {
    const junk = [{ key: "a", env: { rev: 0, at: 1, data: null } }, { key: "b", env: env("str") }, { key: "c", env: env([5, null, "x".repeat(500)]) }, { key: "d", env: undefined as never }];
    const r = aggregateWords(def(), junk);
    expect(r.words).toEqual([{ key: "x".repeat(30), text: "x".repeat(30), count: 1 }]);
  });
  it("sorted count desc then key asc; input order does not matter", () => {
    const input = rs(["b", "a"], ["b"], ["c", "a"], ["d"]);
    const r = aggregateWords(def(), input);
    expect(r.words.map((w) => w.key)).toEqual(["a", "b", "c", "d"]);
    expect(aggregateWords(def(), [...input].reverse())).toEqual(r);
  });
  it("200 x 10 words: 100 shown, totals count everything", () => {
    const many = Array.from({ length: 200 }, (_, i) => Array.from({ length: 10 }, (_, j) => `w${i}-${j}`));
    const r = aggregateWords(def({ maxPerPerson: 10 }), rs(...many));
    expect(r.words).toHaveLength(100);
    expect(r).toMatchObject({ unique: 2000, total: 2000, respondents: 200 });
    expect(WordCloudResults.safeParse(r).success).toBe(true);
  });
});

describe("check", () => {
  it("refuses empty-after-normalization, duplicates, too many", () => {
    expect(checkWords(def(), { words: ["a", "b"] })).toBe(true);
    expect(checkWords(def(), { words: ["!!!"] })).toMatch(/letter/);
    expect(checkWords(def(), { words: ["Team", "team!"] })).toMatch(/twice/);
    // The limit applies to new answers only (an answer from before a lower limit still reads).
    expect(checkWords(def({ maxPerPerson: 1 }), { words: ["a", "b"] })).toBe(true);
    expect(checkWordsSubmit(def({ maxPerPerson: 1 }), { words: ["a", "b"] })).toMatch(/one word/);
    expect(checkWordsSubmit(def({ maxPerPerson: 2 }), { words: ["a", "b"] })).toBe(true);
  });
});

describe("moderation", () => {
  it("hide adds once; unhide removes; never mutates", () => {
    const d = def();
    const h = hideWord(hideWord(d, "x"), "x");
    expect(h.hidden).toEqual(["x"]);
    expect(d.hidden).toEqual([]);
    expect(unhideWord(h, "x").hidden).toEqual([]);
  });
  it("merge re-points earlier merges; merge into self is a no-op; unmerge", () => {
    const d = mergeWords(def(), ["a"], "b");
    const d2 = mergeWords(d, ["b"], "c");
    expect(d2.merges).toEqual([{ from: "a", into: "c" }, { from: "b", into: "c" }]);
    expect(mergeWords(def(), ["a"], "a")).toEqual(def());
    expect(mergeWords(d, ["b"], "a").merges).toEqual([{ from: "b", into: "a" }]);
    expect(unmergeWord(d2, "a").merges).toEqual([{ from: "b", into: "c" }]);
  });
  it("caps throw a typed error", () => {
    const full = def({ hidden: Array.from({ length: MAX_HIDDEN_WORDS }, (_, i) => `h${i}`) });
    expect(() => hideWord(full, "new")).toThrow(WordCloudLimitError);
    const fm = def({ merges: Array.from({ length: MAX_MERGES }, (_, i) => ({ from: `m${i}`, into: "z" })) });
    expect(() => mergeWords(fm, ["q"], "z")).toThrow(WordCloudLimitError);
  });
  it("ops normalize words to keys", () => {
    let d = applyWordCloudOp(def(), { op: "hide", words: ["Bad!"] });
    expect(d.hidden).toEqual(["bad"]);
    d = applyWordCloudOp(d, { op: "merge", from: ["Team Work"], into: "Teamwork" });
    expect(d.merges).toEqual([{ from: "team work", into: "teamwork" }]);
    d = applyWordCloudOp(d, { op: "unmerge", words: ["team work"] });
    d = applyWordCloudOp(d, { op: "unhide", words: ["BAD"] });
    expect(d).toEqual(def());
    expect(() => applyWordCloudOp(def(), { op: "hide", words: ["..."] })).toThrow(/no letters/);
  });
});

describe("exportRows", () => {
  it("text with and without count, capped at maxWords, valid colors", () => {
    const r = aggregateWords(def(), rs(["a", "b"], ["a"]));
    const rows = wordcloudRows(def(), r);
    expect(rows.map(stickyText)).toEqual(["a (2)", "b"]);
    expect(wordcloudCsv(def(), r)).toEqual([["word", "count"], ["a", "2"], ["b", "1"]]);
    for (const x of rows) expect(COLORS).toContain(x.color);
    const many = aggregateWords(def({ maxPerPerson: 10 }), rs(...Array.from({ length: 10 }, (_, i) => Array.from({ length: 10 }, (_, j) => `w${i}${j}`))));
    expect(wordcloudRows(def({ maxWords: 10 }), many)).toHaveLength(10);
  });
});

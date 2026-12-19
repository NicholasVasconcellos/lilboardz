import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseRecord } from "../index";
import { EngageDoc } from "./doc";
import {
  MAX_OPEN_SNAPSHOT_ANSWERS,
  OPEN_CLOSE_SKEW_MS,
  OpenDef,
  OpenResponse,
  OpenResults,
  aggregate,
  answerStickyText,
  cleanAnswer,
  openFull,
  openHiddenSet,
  openKind,
  openMine,
  openMyLikes,
  openRemove,
  openSend,
  openSetHidden,
  openSetLike,
  redact,
  type OpenResponse as R,
} from "./open";
import type { AggregateCtx, ExtraEntry, ResponseEntry } from "./registry";
import { createRig, kindContract, rigAuthor } from "./testing";
import { RESPONSES_MAP } from "./constants";

kindContract(openKind);

const def = (over: Partial<OpenDef> = {}) => OpenDef.parse({ kind: "open", title: "Q", ...over });
const ctx = (over: Partial<AggregateCtx> = {}): AggregateCtx => ({
  revision: 0, state: "open", closedAt: null, revealed: false, sessionId: "s", extra: [], ...over,
});
const ans = (pkey: string, id: string, text: string, at: number, who?: { name?: string; color?: string }): ResponseEntry<R> => ({
  key: `${pkey}|${id}`,
  env: { rev: 0, at, data: { text }, ...who },
});
const like = (pkey: string, ids: string[], rev = 0): ExtraEntry => ({ key: `like|${pkey}`, value: { rev, at: 1, data: { ids } } });
const hide = (id: string): ExtraEntry => ({ key: `mod|hide|${id}`, value: { at: 1 } });

describe("open: schemas", () => {
  it("def defaults and bounds", () => {
    expect(OpenDef.safeParse(openKind.defaults()).success).toBe(true);
    expect(def()).toMatchObject({ maxPerPerson: 3, layout: "grid", sort: "newest", likes: false, color: "yellow", anonymous: true });
    for (const bad of [{ maxPerPerson: 0 }, { maxPerPerson: 11 }, { layout: "wall" }, { color: "teal" }, { title: "" }]) {
      expect(OpenDef.safeParse({ kind: "open", title: "Q", ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("cleanAnswer collapses whitespace, strips control/bidi, cuts at 300 code points", () => {
    expect(cleanAnswer("  a\n\tb  ")).toBe("a b");
    expect(cleanAnswer("a\u0000b‮c")).toBe("abc");
    const emoji = "😀".repeat(301);
    expect([...cleanAnswer(emoji)].length).toBe(300);
    expect(cleanAnswer(42)).toBe("");
  });
  it("response rejects empty, too long, newline, control chars", () => {
    expect(OpenResponse.safeParse({ text: "ok" }).success).toBe(true);
    for (const t of ["", "x".repeat(301), "a\nb", "a\u0007b", " pad"]) expect(OpenResponse.safeParse({ text: t }).success, t).toBe(false);
    expect(OpenResponse.safeParse({ text: "😀".repeat(300) }).success).toBe(true);
  });
});

describe("open: aggregate", () => {
  it("empty", () => {
    expect(aggregate(def(), [], ctx())).toEqual({ total: 0, hidden: 0, respondents: 0, answers: [], more: 0 });
  });
  it("newest first, ties by id", () => {
    const r = aggregate(def(), [ans("a", "i1", "one", 1), ans("b", "i3", "three", 2), ans("c", "i2", "two", 2)], ctx());
    expect(r.answers.map((a) => a.id)).toEqual(["i2", "i3", "i1"]);
  });
  it("per-person limit keeps the earliest; lowering maxPerPerson drops the latest", () => {
    const es = [ans("a", "x1", "1", 30), ans("a", "x2", "2", 10), ans("a", "x3", "3", 20), ans("a", "x4", "4", 40)];
    expect(aggregate(def(), es, ctx()).answers.map((a) => a.text).sort()).toEqual(["1", "2", "3"]);
    expect(aggregate(def({ maxPerPerson: 1 }), es, ctx()).answers.map((a) => a.text)).toEqual(["2"]);
  });
  it("duplicate item id under two participants counts once (first key)", () => {
    const r = aggregate(def(), [ans("b", "same", "B", 1), ans("a", "same", "A", 2)], ctx());
    expect(r.answers).toHaveLength(1);
    expect(r.answers[0]!.text).toBe("A");
  });
  it("hide mark: leaves answers, total drops, hidden rises, respondents unchanged; unknown id no effect", () => {
    const es = [ans("a", "i1", "one", 1), ans("b", "i2", "two", 2)];
    const r = aggregate(def(), es, ctx({ extra: [hide("i1"), hide("nope")] }));
    expect(r).toMatchObject({ total: 1, hidden: 1, respondents: 2 });
    expect(r.answers.map((a) => a.id)).toEqual(["i2"]);
    const f = aggregate(def(), es, ctx({ extra: [hide("i1")], full: true }));
    expect(f.answers.find((a) => a.id === "i1")).toMatchObject({ hidden: true });
    expect(f.more).toBe(0);
  });
  it("malformed extras are ignored", () => {
    const es = [ans("a", "i1", "one", 1)];
    const extra: ExtraEntry[] = [
      { key: "mod|hide", value: 1 }, { key: "mod|hide|i1|x", value: 1 }, { key: "mod|hide|i1", value: null },
      { key: "like|b", value: { ids: ["i1"] } }, { key: "like|b|c", value: { rev: 0, at: 1, data: { ids: ["i1"] } } },
    ];
    expect(aggregate(def({ likes: true }), es, ctx({ extra }))).toMatchObject({ total: 1, hidden: 0 });
    expect(aggregate(def({ likes: true }), es, ctx({ extra })).answers[0]!.likes).toBe(0);
  });
  it("anonymous strips name and color; named keeps them", () => {
    const es = [ans("a", "i1", "one", 1, { name: "Ana", color: "#112233" })];
    expect(aggregate(def(), es, ctx()).answers[0]).not.toHaveProperty("name");
    expect(aggregate(def({ anonymous: false }), es, ctx()).answers[0]).toMatchObject({ name: "Ana", color: "#112233" });
  });
  it("likes: once per person; own, unknown, hidden and stale count nothing; off gives 0", () => {
    const es = [ans("a", "i1", "one", 1), ans("b", "i2", "two", 2)];
    const extra = [like("b", ["i1", "i1", "i2", "zz"]), like("c", ["i1", "i2"]), like("d", ["i1"], 3), hide("i2")];
    const r = aggregate(def({ likes: true }), es, ctx({ extra }));
    expect(r.answers.find((a) => a.id === "i1")!.likes).toBe(2);
    const f = aggregate(def({ likes: true }), es, ctx({ extra, full: true }));
    expect(f.answers.find((a) => a.id === "i2")!.likes).toBe(0);
    expect(aggregate(def(), es, ctx({ extra })).answers.every((a) => a.likes === 0)).toBe(true);
  });
  it("top sort orders by likes then newest; with likes off it equals newest", () => {
    const es = [ans("a", "i1", "one", 1), ans("b", "i2", "two", 2), ans("c", "i3", "three", 3)];
    const extra = [like("b", ["i1"]), like("c", ["i1"]), like("a", ["i2"])];
    expect(aggregate(def({ likes: true, sort: "top" }), es, ctx({ extra })).answers.map((a) => a.id)).toEqual(["i1", "i2", "i3"]);
    expect(aggregate(def({ sort: "top" }), es, ctx({ extra })).answers.map((a) => a.id)).toEqual(["i3", "i2", "i1"]);
  });
  it("total cap 1000", () => {
    const es = Array.from({ length: 1001 }, (_, i) => ans(`p${i % 200}`, `i${i}`, `t${i}`, i));
    const r = aggregate(def({ maxPerPerson: 10 }), es, ctx({ full: true }));
    expect(r.answers).toHaveLength(1000);
    expect(r.answers.some((a) => a.id === "i1000")).toBe(false);
  });
  it("snapshot stops at 100 answers and at 12,000 code points; more is right", () => {
    const es = Array.from({ length: 150 }, (_, i) => ans(`p${i}`, `i${i}`, `t${i}`, i));
    const r = aggregate(def(), es, ctx());
    expect(r.answers).toHaveLength(MAX_OPEN_SNAPSHOT_ANSWERS);
    expect(r.more).toBe(50);
    const long = Array.from({ length: 60 }, (_, i) => ans(`p${i}`, `i${i}`, "x".repeat(290) + i, i));
    const l = aggregate(def(), long, ctx());
    expect(l.answers.reduce((n, a) => n + a.text.length, 0)).toBeLessThanOrEqual(12_000);
    expect(l.answers.length + l.more).toBe(60);
    expect(JSON.stringify(l).length).toBeLessThan(65_536);
  });
  it("hidden results: masked, no text, counts kept", () => {
    const es = [ans("a", "i1", "secret", 1)];
    const r = aggregate(def(), es, ctx({ hidden: true }));
    expect(r).toEqual({ total: 1, hidden: 0, respondents: 1, answers: [], more: 1, masked: true });
    expect(redact(aggregate(def(), es, ctx()))).toEqual(r);
  });
  it("closed: answers stamped after closedAt + skew are not counted", () => {
    const es = [ans("a", "i1", "ok", 100), ans("b", "i2", "late", 100 + OPEN_CLOSE_SKEW_MS + 1)];
    expect(aggregate(def(), es, ctx({ state: "closed", closedAt: 100 })).total).toBe(1);
  });
  it("order-independent", () => {
    const es = Array.from({ length: 30 }, (_, i) => ans(`p${i % 7}`, `i${i}`, `t${i}`, i % 5));
    const extra = [like("p1", ["i3", "i4"]), hide("i5")];
    const a = aggregate(def({ likes: true, sort: "top" }), es, ctx({ extra }));
    const b = aggregate(def({ likes: true, sort: "top" }), [...es].reverse(), ctx({ extra }));
    expect(b).toEqual(a);
  });
  it("exportRows skips hidden, appends the name, uses def.color", () => {
    const es = [ans("a", "i1", "one", 1, { name: "Ana" }), ans("b", "i2", "two", 2)];
    const d = def({ anonymous: false, color: "blue" });
    const f = aggregate(d, es, ctx({ extra: [hide("i2")], full: true }));
    expect(openKind.exportRows(d, f)).toEqual([{ text: "one\n- Ana", color: "blue" }]);
    expect(answerStickyText({ text: "x" })).toBe("x");
  });
  it("csvRows: header plus one row per answer", () => {
    const f = aggregate(def(), [ans("a", "i1", "one", 1)], ctx({ full: true }));
    const rows = openKind.csvRows!(def(), f);
    expect(rows[0]).toEqual(["answer", "likes", "hidden", "time"]);
    expect(rows[1]!.slice(0, 3)).toEqual(["one", "0", "no"]);
  });
  it("results schema caps", () => {
    const a = { id: "i", text: "t", at: 1, likes: 0 };
    expect(OpenResults.safeParse({ total: 0, hidden: 0, respondents: 0, answers: Array(1001).fill(a), more: 0 }).success).toBe(false);
  });
});

describe("open: engage doc helpers", () => {
  function setup(over: Partial<OpenDef> = {}) {
    const e = new EngageDoc(new Y.Doc());
    e.startSession("s1", "S", rigAuthor());
    const id = "shape:card1abcdefghijk";
    const d = def(over);
    e.open(id, d as never, 1000);
    return { e, id, d };
  }
  it("send: cleaned, limit, duplicate, closed", () => {
    const { e, id } = setup({ maxPerPerson: 2 });
    const r = openSend(e, id, "me", "  Too   many\nmeetings ");
    expect(r).toMatchObject({ text: "Too many meetings", yourAnswers: 1, remaining: 1 });
    expect(() => openSend(e, id, "me", "too MANY meetings")).toThrow(/already/);
    expect(() => openSend(e, id, "me", " \u0000 ")).toThrow(/empty/);
    openSend(e, id, "me", "second");
    expect(() => openSend(e, id, "me", "third")).toThrow(/only 2/);
    e.close(id);
    expect(() => openSend(e, id, "you", "late")).toThrow(/not open/);
  });
  it("remove own only, frees the slot; not after close", () => {
    const { e, id } = setup({ maxPerPerson: 1 });
    const { answerId } = openSend(e, id, "me", "one");
    expect(() => openRemove(e, id, "you", answerId)).toThrow(/not yours/);
    openRemove(e, id, "me", answerId);
    expect(openMine(e, id, "me")).toEqual([]);
    const again = openSend(e, id, "me", "two");
    e.close(id);
    expect(() => openRemove(e, id, "me", again.answerId)).toThrow(/not open/);
  });
  it("likes: toggles, not own, not when off, not hidden results", () => {
    const { e, id } = setup({ likes: true });
    const { answerId } = openSend(e, id, "a", "one");
    expect(() => openSetLike(e, id, "a", answerId, true)).toThrow(/own/);
    expect(openSetLike(e, id, "b", answerId, true)).toEqual([answerId]);
    expect(openSetLike(e, id, "b", answerId, true)).toEqual([answerId]);
    expect(openFull(e, id)!.answers[0]!.likes).toBe(1);
    expect(openSetLike(e, id, "b", answerId, false)).toEqual([]);
    expect(openMyLikes(e, id, "b")).toEqual([]);
    expect(() => openSetLike(e, id, "b", "unknown1", true)).toThrow(/no such/);
    e.setHidden(id, true);
    expect(() => openSetLike(e, id, "b", answerId, true)).toThrow(/hidden/);
    const off = setup();
    const o = openSend(off.e, off.id, "a", "x");
    expect(() => openSetLike(off.e, off.id, "b", o.answerId, true)).toThrow(/likes are off/);
  });
  it("hide and show by kind op; mine shows hidden and it still counts", () => {
    const { e, id } = setup({ maxPerPerson: 1 });
    const { answerId } = openSend(e, id, "a", "spam");
    openSetHidden(e, id, answerId, true);
    expect(openMine(e, id, "a")).toEqual([expect.objectContaining({ id: answerId, hidden: true })]);
    expect(() => openSend(e, id, "a", "other")).toThrow(/only 1/);
    expect(() => openRemove(e, id, "a", answerId)).toThrow(/hidden/);
    expect(openFull(e, id)).toMatchObject({ total: 0, hidden: 1 });
    openSetHidden(e, id, answerId, false);
    expect(openFull(e, id)).toMatchObject({ total: 1, hidden: 0 });
  });
  it("hide / show refuse an unknown answer id; an orphan mark can still be shown", () => {
    const { e, id } = setup();
    expect(() => openSetHidden(e, id, "nosuchanswer0000", true)).toThrow(/no such answer/);
    expect(() => openSetHidden(e, id, "nosuchanswer0000", false)).toThrow(/no such answer/);
    const { answerId } = openSend(e, id, "a", "gone soon");
    openSetHidden(e, id, answerId, true);
    e.retract(id, "a", answerId); // author removed it: the mark is an orphan
    openSetHidden(e, id, answerId, false);
    expect(openHiddenSet(e, id).size).toBe(0);
  });
  it("respondOp: text, remove, like", () => {
    const { e, id } = setup({ likes: true });
    const r = openKind.respondOp!(e, id, "a", { kind: "open", text: "hi" }, {}, 5);
    expect(r).toMatchObject({ text: "hi", yourAnswers: 1, remaining: 2 });
    expect(openKind.respondOp!(e, id, "b", { like: r.answerId }, {}, 6)).toMatchObject({ on: true });
    expect(openKind.respondOp!(e, id, "a", { remove: r.answerId }, {}, 7)).toMatchObject({ yourAnswers: 0 });
    expect(() => openKind.respondOp!(e, id, "a", { text: "x", extra: 1 }, {}, 7)).toThrow();
  });
});

describe("open: two-doc sync", () => {
  const data = (rig: ReturnType<typeof createRig>) => (rig.record()!.results as { data: any }).data;
  function live(over: Partial<OpenDef> = {}) {
    const rig = createRig({ participants: 3, def: def(over) as never });
    rig.startSession();
    rig.open();
    return rig;
  }
  it("publish, three answers, snapshot newest first; record valid", () => {
    const rig = live();
    rig.parts.forEach((p, i) => openSend(p, rig.cardId, rig.keys[i]!, `answer ${i}`, undefined, { now: 2000 + i }));
    rig.bridge();
    expect(data(rig).answers.map((a: any) => a.text)).toEqual(["answer 2", "answer 1", "answer 0"]);
    expect(parseRecord(rig.record())).not.toBeNull();
  });
  it("forced extra answer over the limit is not counted", () => {
    const rig = live({ maxPerPerson: 1 });
    const p = rig.parts[0]!;
    openSend(p, rig.cardId, rig.keys[0]!, "first", undefined, { now: 2000 });
    expect(() => openSend(p, rig.cardId, rig.keys[0]!, "second")).toThrow();
    p.respond(rig.cardId, rig.keys[0]!, { text: "forced" }, undefined, { itemId: "forced1", now: 3000 });
    rig.bridge();
    expect(data(rig)).toMatchObject({ total: 1 });
    expect(data(rig).answers[0].text).toBe("first");
  });
  it("hide incoming: masked with no text; show brings text back, also after stop", () => {
    const rig = live();
    openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "secret text");
    rig.hostA.setHidden(rig.cardId, true);
    rig.bridge();
    expect(JSON.stringify(rig.record()!.results)).not.toContain("secret");
    expect(data(rig)).toMatchObject({ masked: true, total: 1 });
    rig.hostA.close(rig.cardId);
    rig.bridge();
    rig.hostA.setHidden(rig.cardId, false);
    rig.bridge();
    expect(data(rig).answers[0].text).toBe("secret text");
  });
  it("facilitator hides one answer after stop: snapshot follows; participants see it", () => {
    const rig = live();
    const { answerId } = openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "spam");
    openSend(rig.parts[1]!, rig.cardId, rig.keys[1]!, "good");
    rig.hostA.close(rig.cardId);
    rig.bridge();
    openSetHidden(rig.hostA, rig.cardId, answerId, true);
    rig.bridge();
    expect(data(rig)).toMatchObject({ total: 1, hidden: 1 });
    expect(openMine(rig.parts[0]!, rig.cardId, rig.keys[0]!)[0]!.hidden).toBe(true);
    // A forged late key after close stays out.
    rig.parts[2]!.responses.set(`${rig.cardId}|${rig.keys[2]}|late1`, { rev: 0, at: Date.now() + OPEN_CLOSE_SKEW_MS * 2, data: { text: "late" } });
    rig.bridge();
    expect(data(rig).total).toBe(1);
  });
  it("likes from two participants reach the snapshot; top sort reorders", () => {
    const rig = live({ likes: true, sort: "top" });
    const a = openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "old", undefined, { now: 1000 });
    openSend(rig.parts[1]!, rig.cardId, rig.keys[1]!, "new", undefined, { now: 2000 });
    openSetLike(rig.parts[1]!, rig.cardId, rig.keys[1]!, a.answerId, true);
    openSetLike(rig.parts[2]!, rig.cardId, rig.keys[2]!, a.answerId, true);
    rig.bridge();
    expect(data(rig).answers.map((x: any) => [x.text, x.likes])).toEqual([["old", 2], ["new", 0]]);
  });
  it("reset: old answers, marks and likes are ignored; a new answer counts", () => {
    const rig = live({ likes: true });
    const a = openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "one");
    openSetLike(rig.parts[1]!, rig.cardId, rig.keys[1]!, a.answerId, true);
    const likeKey = `${rig.cardId}|like|${rig.keys[1]}`;
    const stale = rig.parts[1]!.responses.get(likeKey);
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    rig.parts[1]!.responses.set(likeKey, stale); // a late stale like list
    rig.hostA.open(rig.cardId, rig.def() as never);
    const b = openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "one");
    rig.bridge();
    expect(data(rig).answers).toEqual([expect.objectContaining({ id: b.answerId, likes: 0 })]);
  });
  it("malformed values under answer keys are ignored and do not throw", () => {
    const rig = live();
    const m = rig.parts[0]!.doc.getMap(RESPONSES_MAP);
    m.set(`${rig.cardId}|${rig.keys[0]}|bad1`, { rev: 0, at: 1, data: { text: "a\nb" } });
    m.set(`${rig.cardId}|${rig.keys[0]}|bad2`, "nope");
    m.set(`${rig.cardId}|like|${rig.keys[0]}`, { rev: 0, at: 1, data: { ids: "x" } });
    expect(() => rig.bridge()).not.toThrow();
    expect(data(rig).total).toBe(0);
  });
  it("parseRecord rejects a snapshot with more than 100 answers (4.2)", () => {
    const rig = live();
    openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "x");
    rig.bridge();
    const rec = rig.record() as any;
    const answer = (i: number) => ({ id: `ans${i}`, text: `a${i}`, at: 1, likes: 0 });
    const withN = (n: number) => ({
      ...rec,
      results: { ...rec.results, data: { total: n, hidden: 0, respondents: 1, more: 0, answers: Array.from({ length: n }, (_, i) => answer(i)) } },
    });
    expect(parseRecord(withN(MAX_OPEN_SNAPSHOT_ANSWERS))).not.toBeNull();
    expect(parseRecord(withN(MAX_OPEN_SNAPSHOT_ANSWERS + 1))).toBeNull();
  });
  it("two bridges write equal results", () => {
    const rig = live();
    openSend(rig.parts[0]!, rig.cardId, rig.keys[0]!, "x");
    rig.bridge("A");
    const a = JSON.stringify(rig.record()!.results);
    expect(rig.bridge("B")).toEqual([]);
    expect(JSON.stringify(rig.record()!.results)).toBe(a);
  });
});

describe("open: performance (plan 9)", () => {
  it("aggregates 1000 answers with likes in under 50 ms", () => {
    const entries: ResponseEntry<R>[] = [];
    for (let i = 0; i < 1000; i++) entries.push(ans(`p${i % 400}`, `id${i}`, `answer number ${i} `.repeat(8).trim(), 1000 + i));
    const extra = Array.from({ length: 400 }, (_, p) => like(`p${p}`, Array.from({ length: 50 }, (_, j) => `id${(p * 7 + j * 13) % 1000}`)));
    const d = def({ maxPerPerson: 10, likes: true, sort: "top" });
    aggregate(d, entries, ctx({ extra, full: true })); // warm up
    let best = Infinity;
    for (let run = 0; run < 3; run++) {
      const t0 = performance.now();
      aggregate(d, entries, ctx({ extra }));
      aggregate(d, entries, ctx({ extra, full: true }));
      best = Math.min(best, (performance.now() - t0) / 2);
    }
    expect(best).toBeLessThan(50);
  });
});

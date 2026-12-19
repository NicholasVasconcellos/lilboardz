import { describe, expect, it } from "vitest";
import "./kinds";
import { createRig, recordIsValid, type Rig } from "./testing";
import { RESPONSES_MAP } from "./constants";
import { aggregateWords, applyWordCloudOp, wordcloudKind, type WordCloudDef, type WordCloudResults } from "./wordcloud";

const def = (): WordCloudDef => wordcloudKind.defaults();

function live() {
  const rig = createRig({ participants: 3, def: def() as unknown as Record<string, unknown> });
  rig.startSession();
  rig.open();
  return rig;
}
const snap = (rig: Rig) => rig.record()!.results as { respondents: number; hidden: boolean; state: string; rev: number; data: WordCloudResults | null } | null;
const words = (rig: Rig) => Object.fromEntries((snap(rig)?.data?.words ?? []).map((w) => [w.key, w.count]));
const send = (rig: Rig, i: number, ws: string[]) => rig.parts[i]!.respond(rig.cardId, rig.keys[i]!, { words: ws });
const op = (rig: Rig, o: Parameters<typeof applyWordCloudOp>[1]) =>
  rig.setDef(rig.cardId, applyWordCloudOp(rig.def() as unknown as WordCloudDef, o) as unknown as Record<string, unknown>);
/** What a participant's device computes locally from its own engage doc. */
const local = (rig: Rig, i: number) => {
  const p = rig.parts[i]!;
  const d = p.activity(rig.cardId)!.def as WordCloudDef;
  return aggregateWords(d, p.collect(rig.cardId)!.responses);
};

describe("word cloud two-doc sync", () => {
  it("publish: participants see title and maxPerPerson", () => {
    const rig = live();
    expect(rig.parts[0]!.activity(rig.cardId)!.def).toMatchObject({ title: "What word comes to mind?", maxPerPerson: 3 });
  });

  it("overlapping words -> counts on the board after one bridge tick; record valid", () => {
    const rig = live();
    send(rig, 0, ["Team", "fun"]);
    send(rig, 1, ["team!"]);
    send(rig, 2, ["TEAM", "fun", "coffee"]);
    rig.bridge();
    expect(words(rig)).toEqual({ team: 3, fun: 2, coffee: 1 });
    expect(snap(rig)!.respondents).toBe(3);
    expect(recordIsValid(rig.record())).toBe(true);
  });

  it("removing words drops counts; removing all drops respondents", () => {
    const rig = live();
    send(rig, 0, ["a", "b"]);
    send(rig, 1, ["a"]);
    rig.bridge();
    send(rig, 0, ["b"]);
    rig.bridge();
    expect(words(rig)).toEqual({ a: 1, b: 1 });
    send(rig, 1, []);
    rig.bridge();
    expect(snap(rig)!.data!.respondents).toBe(1);
  });

  it("hide on the board reaches participants and stays hidden when sent again", () => {
    const rig = live();
    send(rig, 0, ["bad", "ok"]);
    rig.bridge();
    op(rig, { op: "hide", words: ["Bad"] });
    rig.bridge();
    expect((rig.parts[1]!.activity(rig.cardId)!.def as WordCloudDef).hidden).toEqual(["bad"]);
    expect(words(rig)).toEqual({ ok: 1 });
    expect(local(rig, 1).words.map((w) => w.key)).toEqual(["ok"]);
    send(rig, 2, ["BAD!"]);
    rig.bridge();
    expect(words(rig)).toEqual({ ok: 1 });
  });

  it("merge sums people, deduped per person", () => {
    const rig = live();
    send(rig, 0, ["team work", "teamwork"]);
    send(rig, 1, ["teamwork"]);
    send(rig, 2, ["Team Work"]);
    op(rig, { op: "merge", from: ["team work"], into: "teamwork" });
    rig.bridge();
    expect(words(rig)).toEqual({ teamwork: 3 });
  });

  it("hide results: snapshot still written", () => {
    const rig = live();
    send(rig, 0, ["x"]);
    rig.hostA.setHidden(rig.cardId, true);
    rig.bridge();
    expect(snap(rig)!.hidden).toBe(true);
    expect(words(rig)).toEqual({ x: 1 });
  });

  it("stop freezes; reset bumps revision, ignores old answers, keeps hidden and merges", () => {
    const rig = live();
    send(rig, 0, ["a"]);
    op(rig, { op: "hide", words: ["z"] });
    op(rig, { op: "merge", from: ["b"], into: "a" });
    rig.bridge();
    rig.hostA.close(rig.cardId);
    rig.bridge();
    expect(snap(rig)!.state).toBe("closed");
    expect(() => send(rig, 1, ["late"])).toThrow(/not open/);
    rig.hostA.reset(rig.cardId);
    rig.hostA.responses.set(`${rig.cardId}|old`, { rev: 0, at: 1, data: { words: ["stale"] } });
    rig.open();
    rig.bridge();
    expect(snap(rig)!.rev).toBe(1);
    expect(words(rig)).toEqual({});
    expect(rig.def()).toMatchObject({ hidden: ["z"], merges: [{ from: "b", into: "a" }] });
  });

  it("hide and merge after Stop update the closed card; answers stamped after the close are not counted", () => {
    const rig = live();
    send(rig, 0, ["bad", "ok"]);
    send(rig, 1, ["okay"]);
    rig.bridge();
    rig.hostA.close(rig.cardId);
    rig.bridge();
    expect(words(rig)).toEqual({ bad: 1, ok: 1, okay: 1 });
    op(rig, { op: "hide", words: ["bad"] });
    op(rig, { op: "merge", from: ["okay"], into: "ok" });
    rig.bridge();
    expect(snap(rig)!.state).toBe("closed");
    expect(words(rig)).toEqual({ ok: 2 });
    const closedAt = rig.hostA.activity(rig.cardId)!.closedAt!;
    rig.hostA.responses.set(`${rig.cardId}|late1`, { rev: 0, at: closedAt + 60 * 60 * 1000, data: { words: ["late"] } });
    op(rig, { op: "unhide", words: ["bad"] });
    rig.bridge();
    expect(words(rig)).toEqual({ ok: 2, bad: 1 });
  });

  it("lowering maxPerPerson while open keeps earlier answers (first words count); new answers must fit", () => {
    const rig = live();
    send(rig, 0, ["a", "b", "c"]);
    rig.setDef(rig.cardId, { ...rig.def(), maxPerPerson: 1 });
    rig.bridge();
    expect(words(rig)).toEqual({ a: 1 });
    expect(snap(rig)!.respondents).toBe(1);
    expect(() => send(rig, 1, ["x", "y"])).toThrow(/only one word/);
  });

  it("junk from a hostile peer does not throw and is ignored", () => {
    const rig = live();
    const m = rig.parts[0]!.doc.getMap(RESPONSES_MAP);
    m.set(`${rig.cardId}|evil`, { rev: 0, at: 1, data: { words: "nope" } });
    m.set(`${rig.cardId}|${rig.keys[1]}`, { rev: 0, at: 1, data: { words: [1, 2, { a: 1 }] } });
    m.set(`${rig.cardId}|evil2`, "garbage");
    send(rig, 2, ["ok"]);
    expect(() => rig.bridge()).not.toThrow();
    expect(words(rig)).toEqual({ ok: 1 });
  });

  it("two bridges agree; unchanged responses write nothing", () => {
    const rig = live();
    send(rig, 0, ["a", "b"]);
    send(rig, 1, ["b"]);
    expect(rig.bridge("A")).toEqual([rig.cardId]);
    const a = JSON.stringify(rig.record()!.results);
    expect(rig.bridge("B")).toEqual([]);
    expect(JSON.stringify(rig.record()!.results)).toBe(a);
    expect(rig.bridge("A")).toEqual([]);
  });
});

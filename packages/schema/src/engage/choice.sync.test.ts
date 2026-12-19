/** Two-doc sync for the choice kind: board doc + two host engage docs + 3 participant docs (no network). */
import { describe, expect, it } from "vitest";
import { RESPONSES_MAP } from "./constants";
import { createRig, recordIsValid } from "./testing";
import "./kinds";

const def = {
  kind: "choice", title: "Lunch?", options: [{ text: "Pizza" }, { text: "Salad" }, { text: "Tacos" }],
  maxVotes: 1, showAs: "count", chart: "bars", anonymous: true, hideResults: false, presenterCanAnswer: false,
};

function live(d: Record<string, unknown> = def) {
  const rig = createRig({ participants: 3, def: d });
  rig.startSession();
  rig.open();
  return rig;
}
const snap = (rig: ReturnType<typeof createRig>) => rig.record()!.results as any;

describe("choice: two-doc sync", () => {
  it("publish, three answers, snapshot on the board", () => {
    const rig = live();
    for (const p of rig.parts) expect(p.activity(rig.cardId)!.def).toEqual(def);
    [0, 2, 0].forEach((pick, i) => rig.parts[i]!.respond(rig.cardId, rig.keys[i]!, { picks: [pick] }));
    rig.bridge();
    expect(snap(rig)).toMatchObject({ respondents: 3, state: "open", data: { respondents: 3, counts: [2, 0, 1], percents: [67, 0, 33] } });
    expect(recordIsValid(rig.record())).toBe(true);
  });
  it("changing an answer keeps the respondent count", () => {
    const rig = live();
    [0, 2, 0].forEach((pick, i) => rig.parts[i]!.respond(rig.cardId, rig.keys[i]!, { picks: [pick] }));
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [1] });
    rig.bridge();
    expect(snap(rig).data).toMatchObject({ respondents: 3, counts: [1, 1, 1] });
  });
  it("participants cannot write over the limit or out of range", () => {
    const rig = live();
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0, 1] })).toThrow(/only 1 pick/);
    expect(() => rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [3] })).toThrow(/0 to 2/);
  });
  it("a forged over-limit answer written straight into the doc is not counted", () => {
    const rig = live();
    rig.parts[0]!.doc.getMap(RESPONSES_MAP).set(`${rig.cardId}|forged`, { rev: 0, at: 1, data: { picks: [0, 1, 2] } });
    rig.parts[1]!.respond(rig.cardId, rig.keys[1]!, { picks: [2] });
    rig.bridge();
    expect(snap(rig).data).toMatchObject({ respondents: 1, counts: [0, 0, 1] });
  });
  it("retract removes the answer", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0] });
    rig.parts[0]!.retract(rig.cardId, rig.keys[0]!);
    rig.bridge();
    expect(snap(rig).data).toMatchObject({ respondents: 0, counts: [0, 0, 0] });
  });
  it("hide: snapshot still written; every participant sees hideResults", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0] });
    rig.hostA.setHidden(rig.cardId, true);
    rig.bridge();
    expect(snap(rig)).toMatchObject({ hidden: true, data: { counts: [1, 0, 0] } });
    for (const p of rig.parts) expect(p.activity(rig.cardId)!.hideResults).toBe(true);
  });
  it("stop freezes; reset clears and old answers stay out", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0] });
    rig.bridge();
    rig.hostA.close(rig.cardId);
    rig.bridge();
    expect(snap(rig)).toMatchObject({ state: "closed", data: { counts: [1, 0, 0] } });
    expect(() => rig.parts[1]!.respond(rig.cardId, rig.keys[1]!, { picks: [1] })).toThrow(/not open/);
    rig.hostA.reset(rig.cardId);
    rig.open();
    rig.parts[1]!.respond(rig.cardId, rig.keys[1]!, { picks: [1] });
    rig.bridge();
    expect(snap(rig).data).toMatchObject({ respondents: 1, counts: [0, 1, 0] });
  });
  it("option text edit while open republishes and keeps counts", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [1] });
    rig.setDef(rig.cardId, { ...def, options: [{ text: "Pizza" }, { text: "Soup" }, { text: "Tacos" }] });
    rig.bridge();
    expect((rig.parts[2]!.activity(rig.cardId)!.def as typeof def).options[1]!.text).toBe("Soup");
    expect(snap(rig).data).toMatchObject({ counts: [0, 1, 0] });
  });
  it("two hosts write the same snapshot; the second write is skipped", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [2] });
    expect(rig.bridge("A")).toEqual([rig.cardId]);
    const a = JSON.stringify(snap(rig));
    expect(rig.bridge("B")).toEqual([]);
    expect(JSON.stringify(snap(rig))).toBe(a);
  });
});

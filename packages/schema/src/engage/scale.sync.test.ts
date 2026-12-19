import { describe, expect, it } from "vitest";
import "./kinds";
import { createRig, recordIsValid } from "./testing";
import { ScaleDef } from "./scale";

const def = {
  kind: "scale", title: "How was it?", anonymous: true, hideResults: false, presenterCanAnswer: false,
  statements: [{ id: "a", text: "Pace" }, { id: "b", text: "Content" }],
  steps: 5, style: "numbers", minLabel: "Low", maxLabel: "High",
};

function live() {
  const rig = createRig({ participants: 3, def });
  rig.startSession();
  rig.open();
  return rig;
}
const snap = (rig: ReturnType<typeof createRig>) => rig.record()!.results as any;
const answerAll = (rig: ReturnType<typeof createRig>) => {
  rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { ratings: { a: 4, b: 5 } });
  rig.parts[1]!.respond(rig.cardId, rig.keys[1]!, { ratings: { a: 2 } });
  rig.parts[2]!.respond(rig.cardId, rig.keys[2]!, { ratings: { a: 3, b: 3 } });
};

describe("scale two-doc sync", () => {
  it("publish: every participant parses the def", () => {
    const rig = live();
    for (const p of rig.parts) expect(ScaleDef.safeParse(p.activity(rig.cardId)!.def).success).toBe(true);
  });

  it("respond (one skip) and bridge: snapshot on the board", () => {
    const rig = live();
    answerAll(rig);
    rig.bridge();
    expect(snap(rig)).toMatchObject({ respondents: 3, state: "open" });
    expect(snap(rig).data).toEqual({
      kind: "scale",
      respondents: 3,
      statements: [
        { id: "a", counts: [0, 1, 1, 1, 0], n: 3, skipped: 0, avg: 3, median: 3 },
        { id: "b", counts: [0, 0, 1, 0, 1], n: 2, skipped: 1, avg: 4, median: 4 },
      ],
    });
    expect(recordIsValid(rig.record())).toBe(true);
  });

  it("changing an answer updates counts, not respondents", () => {
    const rig = live();
    answerAll(rig);
    rig.parts[1]!.respond(rig.cardId, rig.keys[1]!, { ratings: { a: 5, b: 1 } });
    rig.bridge();
    expect(snap(rig).respondents).toBe(3);
    expect(snap(rig).data.statements[0].counts).toEqual([0, 0, 1, 1, 1]);
    expect(snap(rig).data.statements[1].n).toBe(3);
  });

  it("hide reaches participants and the snapshot", () => {
    const rig = live();
    rig.hostA.setHidden(rig.cardId, true);
    rig.bridge();
    expect(rig.parts[0]!.activity(rig.cardId)!.hideResults).toBe(true);
    expect(snap(rig).hidden).toBe(true);
  });

  it("stop, reset: revision bumps, an old-revision answer is ignored", () => {
    const rig = live();
    answerAll(rig);
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    expect(rig.hostA.activity(rig.cardId)!.revision).toBe(1);
    rig.parts[0]!.responses.set(`${rig.cardId}|late`, { rev: 0, at: 1, data: { ratings: { a: 1 } } });
    rig.hostA.open(rig.cardId, rig.def() as never);
    rig.bridge();
    expect(snap(rig)).toMatchObject({ rev: 1, respondents: 0 });
    expect(snap(rig).data.statements[0]).toMatchObject({ n: 0, avg: null });
  });

  it("two hosts produce byte-equal results", () => {
    const rig = live();
    answerAll(rig);
    rig.bridge("A");
    const a = JSON.stringify(snap(rig));
    expect(rig.bridge("B")).toEqual([]);
    expect(JSON.stringify(snap(rig))).toBe(a);
  });

  it("hostile writes change only their own key", () => {
    const rig = live();
    answerAll(rig);
    rig.bridge();
    const before = JSON.stringify(snap(rig).data);
    const r = rig.parts[2]!.responses;
    r.set(`${rig.cardId}|evil1`, { rev: 0, at: 1, data: "garbage" });
    r.set(`${rig.cardId}|evil2`, { rev: 0, at: 1, data: { ratings: { a: 99 } } });
    r.set(`${rig.cardId}|evil3`, { rev: 0, at: 1, data: { ratings: { zz: 3 } } });
    r.set(`${rig.cardId}|evil4`, { rev: 0, at: 1, data: { ratings: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, 1])) } });
    rig.bridge();
    expect(JSON.stringify(snap(rig).data)).toBe(before);
    r.set(`${rig.cardId}|evil5`, { rev: 0, at: 1, data: { ratings: { a: 1, zz: 4 } } });
    rig.bridge();
    expect(snap(rig).respondents).toBe(4);
    expect(snap(rig).data.statements[0].counts).toEqual([1, 1, 1, 1, 0]);
  });
});

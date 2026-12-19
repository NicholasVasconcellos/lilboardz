import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerKind } from "./registry";
import { testKind } from "./testkind";
import { createRig, recordIsValid } from "./testing";

const def = { kind: "test", title: "Pick one", anonymous: true, hideResults: false, presenterCanAnswer: false };
let un = () => {};
beforeAll(() => {
  un = registerKind(testKind);
});
afterAll(() => un());

function live() {
  const rig = createRig({ participants: 3, def });
  rig.startSession();
  rig.open();
  return rig;
}
const results = (rig: ReturnType<typeof createRig>, id = rig.cardId) => rig.record(id)!.results as Record<string, unknown> | null | undefined;

describe("two-doc sync", () => {
  it("publish: participants see the activity and current", () => {
    const rig = live();
    for (const p of rig.parts) {
      expect(p.activity(rig.cardId)?.state).toBe("open");
      expect(p.session()!.current).toBe(rig.cardId);
    }
  });
  it("respond and bridge: board results; record still valid", () => {
    const rig = live();
    rig.parts.forEach((p, i) => p.respond(rig.cardId, rig.keys[i]!, { pick: i % 2 }));
    rig.bridge();
    expect(results(rig)).toMatchObject({ respondents: 3, state: "open", data: { counts: [2, 1, 0] } });
    expect(recordIsValid(rig.record())).toBe(true);
  });
  it("two hosts: same value, no extra write when nothing changed", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { pick: 1 });
    expect(rig.bridge("A")).toEqual([rig.cardId]);
    const a = JSON.stringify(results(rig));
    expect(rig.bridge("B")).toEqual([]);
    expect(JSON.stringify(results(rig))).toBe(a);
    expect(rig.bridge("A")).toEqual([]);
  });
  it("hide and show", () => {
    const rig = live();
    rig.hostA.setHidden(rig.cardId, true);
    rig.bridge();
    expect(results(rig)!.hidden).toBe(true);
    rig.hostB.setHidden(rig.cardId, false);
    rig.bridge("B");
    expect(results(rig)!.hidden).toBe(false);
  });
  it("hideResults edited in the def hides or shows at once; Reset goes back to the def's value", () => {
    const rig = live();
    rig.setDef(rig.cardId, { ...def, hideResults: true });
    rig.bridge();
    expect(rig.parts[0]!.activity(rig.cardId)!.hideResults).toBe(true);
    expect(results(rig)!.hidden).toBe(true);
    // Shown with the control; the def still says hidden.
    rig.hostA.setHidden(rig.cardId, false);
    rig.bridge();
    expect(results(rig)!.hidden).toBe(false);
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    expect(rig.hostA.activity(rig.cardId)!.hideResults).toBe(true);
    rig.setDef(rig.cardId, { ...def, hideResults: false });
    rig.bridge();
    expect(rig.hostA.activity(rig.cardId)!.hideResults).toBe(false);
  });
  it("def edit while open is republished; tampered def is restored", () => {
    const rig = live();
    rig.setDef(rig.cardId, { ...def, title: "New title" });
    rig.bridge();
    expect((rig.parts[0]!.activity(rig.cardId)!.def as { title: string }).title).toBe("New title");
    rig.parts[1]!.activitiesMap.set(rig.cardId, { ...rig.parts[1]!.activity(rig.cardId)!, def: { ...def, title: "hacked" } });
    rig.bridge();
    expect((rig.parts[2]!.activity(rig.cardId)!.def as { title: string }).title).toBe("New title");
  });
  it("two activities opened concurrently: exactly one stays open", () => {
    const rig = live();
    const other = rig.addCard({ ...def, title: "Other" });
    rig.pause(0);
    // Simulate concurrency: B opens while A's open is in flight by writing on B directly.
    rig.hostB.open(other, rig.def(other) as never, Date.now() + 10);
    rig.hostA.activitiesMap.set(rig.cardId, { ...rig.hostA.activity(rig.cardId)!, state: "open" });
    rig.bridge("A");
    rig.bridge("B");
    rig.resume(0);
    const open = rig.hostA.activities().filter((a) => a.pub.state === "open");
    expect(open.length).toBe(1);
    expect(rig.hostB.activities().filter((a) => a.pub.state === "open").map((a) => a.id)).toEqual(open.map((a) => a.id));
  });
  it("close freezes; reopen counts late answers", () => {
    const rig = live();
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { pick: 0 });
    rig.hostA.close(rig.cardId);
    rig.bridge();
    expect(results(rig)).toMatchObject({ state: "closed", respondents: 1 });
    rig.parts[1]!.responses.set(`${rig.cardId}|${rig.keys[1]}`, { rev: 0, at: 1, data: { pick: 2 } });
    rig.bridge();
    expect(results(rig)).toMatchObject({ respondents: 1 });
    rig.hostA.open(rig.cardId, rig.def() as never);
    rig.bridge();
    expect(results(rig)).toMatchObject({ state: "open", respondents: 2 });
  });
  it("reset: revision 1; a paused participant's old answer is ignored", () => {
    const rig = live();
    rig.pause(2);
    rig.parts[2]!.respond(rig.cardId, rig.keys[2]!, { pick: 0 });
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    expect(rig.hostA.activity(rig.cardId)!.revision).toBe(1);
    rig.board.transact(() => (rig.board.getMap("records").get(rig.cardId) as import("yjs").Map<unknown>).set("results", null));
    rig.bridge();
    expect(results(rig)).toBeNull(); // reset card stays Draft
    rig.resume(2);
    rig.hostA.open(rig.cardId, rig.def() as never);
    rig.bridge();
    expect(results(rig)).toMatchObject({ respondents: 0, rev: 1 });
  });
  it("offline participant: answer while paused, resume, bridged", () => {
    const rig = live();
    rig.pause(1);
    rig.parts[1]!.respond(rig.cardId, rig.keys[1]!, { pick: 2 });
    rig.bridge();
    expect(results(rig)!.respondents).toBe(0);
    rig.resume(1);
    rig.bridge();
    expect(results(rig)!.respondents).toBe(1);
  });
  it("card removed: published activity removed, current cleared", () => {
    const rig = live();
    rig.removeCard(rig.cardId);
    rig.bridge();
    expect(rig.parts[0]!.activity(rig.cardId)).toBeNull();
    expect(rig.parts[0]!.session()!.current).toBeNull();
  });
  it("session end: all closed, endedAt set", () => {
    const rig = live();
    rig.hostA.endSession(5);
    rig.bridge();
    expect(rig.parts[0]!.session()!.endedAt).toBe(5);
    expect(results(rig)!.state).toBe("closed");
  });
});

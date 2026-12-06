/** liveFields enforcement (#116, #129, #141, #115): `lockedChanges` and the bridge's hold. */
import { describe, expect, it } from "vitest";
import { RESPONSES_MAP } from "./constants";
import { lockedChanges } from "./registry";
import { createRig } from "./testing";
import "./kinds";

const choice = {
  kind: "choice", title: "Lunch?", options: [{ text: "Pizza" }, { text: "Salad" }, { text: "Tacos" }],
  maxVotes: 1, showAs: "count", chart: "bars", anonymous: false, hideResults: false, presenterCanAnswer: false,
};
const scale = {
  kind: "scale", title: "Rate", statements: [{ id: "s1", text: "A" }, { id: "s2", text: "B" }], steps: 5, style: "numbers",
  minLabel: "", maxLabel: "", anonymous: true, hideResults: false, presenterCanAnswer: false,
};
const points = {
  kind: "points", title: "Split", items: [{ id: "a", text: "A" }, { id: "b", text: "B" }], total: 100, step: 1, mustSpendAll: false,
  anonymous: true, hideResults: false, presenterCanAnswer: false,
};
const OPEN = { open: true, respondents: 0 };
const ANSWERED = { open: false, respondents: 2 };
const DRAFT = { open: false, respondents: 0 };

describe("lockedChanges", () => {
  it("nothing locked while stopped without answers", () => {
    expect(lockedChanges(choice, { ...choice, options: [{ text: "X" }, { text: "Y" }], maxVotes: 2 }, DRAFT)).toEqual([]);
  });
  it("choice: option count and maxVotes lock; text and live fields don't", () => {
    expect(lockedChanges(choice, { ...choice, options: choice.options.slice(1) }, OPEN)).toEqual(["options"]);
    expect(lockedChanges(choice, { ...choice, maxVotes: 2 }, ANSWERED)).toEqual(["maxVotes"]);
    expect(lockedChanges(choice, { ...choice, title: "T", chart: "donut", options: [{ text: "P" }, { text: "S" }, { text: "T" }] }, OPEN)).toEqual([]);
  });
  it("scale: steps, style and statement add/remove/reorder lock; statement text doesn't", () => {
    expect(lockedChanges(scale, { ...scale, steps: 7 }, OPEN)).toEqual(["steps"]);
    expect(lockedChanges(scale, { ...scale, statements: [scale.statements[1], scale.statements[0]] }, OPEN)).toEqual(["statements"]);
    expect(lockedChanges(scale, { ...scale, statements: [...scale.statements, { id: "s3", text: "C" }] }, ANSWERED)).toEqual(["statements"]);
    expect(lockedChanges(scale, { ...scale, statements: [{ id: "s1", text: "A!" }, { id: "s2", text: "B" }], maxLabel: "hi" }, OPEN)).toEqual([]);
  });
  it("points (#115): item text, colour and order are live; ids, total, step, mustSpendAll are not", () => {
    const reordered = { ...points, items: [{ id: "b", text: "Bee", color: "blue" }, { id: "a", text: "A" }] };
    expect(lockedChanges(points, reordered, OPEN)).toEqual([]);
    expect(lockedChanges(points, { ...points, items: [...points.items, { id: "c", text: "C" }] }, OPEN)).toEqual(["items"]);
    expect(lockedChanges(points, { ...points, total: 10, mustSpendAll: true }, ANSWERED)).toEqual(["total", "mustSpendAll"]);
  });
  it("anonymous (#141): named after answers locks; going anonymous is allowed", () => {
    const anon = { ...choice, anonymous: true };
    expect(lockedChanges(anon, choice, ANSWERED)).toEqual(["anonymous"]);
    expect(lockedChanges(choice, anon, ANSWERED)).toEqual([]);
    expect(lockedChanges(anon, choice, OPEN)).toEqual([]); // open, no answers yet: as the editor
    // A kind without anonymous in liveFields (open-ended) follows the same rule.
    const open = { kind: "open", title: "Ideas?", anonymous: true };
    expect(lockedChanges(open, { ...open, anonymous: false }, ANSWERED)).toEqual(["anonymous"]);
  });
  it("pin: picture locks only while open; alt text never", () => {
    const img = { id: "0123456789abcdef0123456789abcdef", mime: "image/png", w: 100, h: 100, bytes: 10, alt: "" };
    const pin = { kind: "pin", title: "Where?", image: img };
    const other = { ...pin, image: { ...img, w: 200 } };
    expect(lockedChanges(pin, other, OPEN)).toEqual(["image"]);
    expect(lockedChanges(pin, other, ANSWERED)).toEqual([]);
    expect(lockedChanges(pin, { ...pin, image: { ...img, alt: "map" } }, OPEN)).toEqual([]);
  });
  it("kind change locks; unknown kinds can't be judged", () => {
    expect(lockedChanges(choice, { ...scale }, OPEN)).toEqual(["kind"]);
    expect(lockedChanges({ kind: "future", title: "x" }, { kind: "future", title: "y" }, OPEN)).toEqual([]);
  });
});

describe("bridge holds structural edits (#116, #129)", () => {
  const live = (d: Record<string, unknown>) => {
    const rig = createRig({ participants: 2, def: d });
    rig.startSession();
    rig.open();
    return rig;
  };
  it("choice: a removed option is not republished while answers exist; live edits still go out", () => {
    const rig = live(choice);
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [2] });
    rig.setDef(rig.cardId, { ...choice, title: "Dinner?", options: choice.options.slice(1) });
    rig.bridge();
    const pub = rig.hostA.activity(rig.cardId)!.def as typeof choice;
    expect(pub.options).toEqual(choice.options);
    expect(pub.title).toBe("Dinner?");
  });
  it("scale: steps change held while open, published after Stop + Reset", () => {
    const rig = live(scale);
    rig.setDef(rig.cardId, { ...scale, steps: 7 });
    rig.bridge();
    expect((rig.hostA.activity(rig.cardId)!.def as typeof scale).steps).toBe(5);
    rig.hostA.close(rig.cardId);
    rig.hostA.reset(rig.cardId);
    rig.bridge();
    expect((rig.hostA.activity(rig.cardId)!.def as typeof scale).steps).toBe(7);
  });
  it("reopening with answers keeps the held structure", () => {
    const rig = live(choice);
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0] });
    rig.hostA.close(rig.cardId);
    rig.setDef(rig.cardId, { ...choice, options: [...choice.options, { text: "Soup" }] });
    rig.bridge();
    expect((rig.hostA.activity(rig.cardId)!.def as typeof choice).options).toHaveLength(3);
  });
  it("named to anonymous (#141): published, and stored names are stripped", () => {
    const rig = live(choice);
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0] }, { name: "Ada", color: "#112233" });
    const key = `${rig.cardId}|${rig.keys[0]}`;
    expect(rig.hostA.responses.get(key)).toMatchObject({ name: "Ada" });
    rig.setDef(rig.cardId, { ...choice, anonymous: true });
    rig.bridge();
    expect((rig.hostA.activity(rig.cardId)!.def as typeof choice).anonymous).toBe(true);
    const env = rig.hostA.doc.getMap(RESPONSES_MAP).get(key) as Record<string, unknown>;
    expect(env).not.toHaveProperty("name");
    expect(env).not.toHaveProperty("color");
    expect(env).toMatchObject({ data: { picks: [0] } });
  });
  it("anonymous to named after answers is held", () => {
    const anon = { ...choice, anonymous: true };
    const rig = live(anon);
    rig.parts[0]!.respond(rig.cardId, rig.keys[0]!, { picks: [0] });
    rig.setDef(rig.cardId, choice);
    rig.bridge();
    expect((rig.hostA.activity(rig.cardId)!.def as typeof choice).anonymous).toBe(true);
  });
});

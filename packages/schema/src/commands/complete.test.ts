import { describe, expect, it } from "vitest";
import { applyCompletion, complete } from "./complete";
import { listCommands } from "./registry";

const at = (s: string) => {
  const i = s.indexOf("|");
  // "|" marks the caret; a line has exactly one.
  return complete(s.slice(0, i) + s.slice(i + 1), i);
};

describe("complete", () => {
  it("name phase lists all commands for '#'", () => {
    const c = complete("#", 1);
    expect(c.phase).toBe("name");
    expect(c.items.map((i) => i.label)).toEqual(listCommands().map((x) => `#${x.name}`));
    expect(c.items[0]!.hint).toBe("#swimlane [orientation], [lanes], [names…]");
  });

  it("prefix beats substring beats subsequence; recents first on ties", () => {
    // "t": table, timeline (prefix) before stickies, matrix... (substring)
    const c = complete("#t", 2);
    const labels = c.items.map((i) => i.label);
    expect(labels.slice(0, 2)).toEqual(["#table", "#timeline"]);
    expect(labels).toContain("#stickies");
    expect(labels.indexOf("#stickies")).toBeGreaterThan(1);
    const r = complete("#t", 2, ["timeline"]);
    expect(r.items[0]!.label).toBe("#timeline");
    // subsequence: "swl" only matches swimlane
    expect(complete("#swl", 4).items.map((i) => i.label)).toEqual(["#swimlane"]);
    // alias prefix ranks after name prefix
    const b = complete("#b", 2).items.map((i) => i.label);
    expect(b[0]).toBe("#kanban"); // alias "board"
  });

  it("accepting a name inserts canonical name and a space", () => {
    const c = complete("#kan", 4);
    expect(applyCompletion("#kan", c, c.items[0]!)).toEqual({ line: "#kanban ", caret: 8 });
    const a = complete("#notes", 6);
    expect(applyCompletion("#notes", a, a.items[0]!).line).toBe("#stickies ");
    const m = complete("#swim A, B", 5);
    expect(applyCompletion("#swim A, B", m, m.items[0]!).line).toBe("#swimlane A, B");
  });

  it("leading / is normalized to #", () => {
    const c = complete("/gr", 3);
    expect(applyCompletion("/gr", c, c.items[0]!).line).toBe("#grid ");
  });

  it("args phase marks the active parameter in the signature", () => {
    const c = at("#swimlane |");
    expect(c.phase).toBe("args");
    expect(c.signature!.parts[c.signature!.active]).toBe("[orientation]");
    expect(c.param!.name).toBe("orientation");
    expect(c.param!.defaultDoc).toBe("Default: horizontal");
    const d = at("#swimlane vertical, |");
    expect(d.param!.name).toBe("lanes");
  });

  it("active parameter accounts for skipped optionals", () => {
    expect(at("#swimlane Design, |").param!.name).toBe("names");
    expect(at("#swimlane Desi|").param!.name).toBe("names");
  });

  it("enum values are offered and filtered by prefix; insert adds ', '", () => {
    const c = at("#swimlane |");
    expect(c.items.map((i) => i.label)).toEqual(["horizontal", "vertical"]);
    const v = at("#swimlane ve|");
    expect(v.items.map((i) => i.label)).toEqual(["vertical"]);
    expect(applyCompletion("#swimlane ve", v, v.items[0]!)).toEqual({ line: "#swimlane vertical, ", caret: 20 });
    const f = at("#flow d|");
    expect(f.items[0]!.label).toBe("down");
  });

  it("named-only params are offered as key= when the prefix matches", () => {
    const c = at("#swimlane vertical, ti|");
    expect(c.items.map((i) => i.label)).toEqual(["title="]);
    const k = at("#kanban c|");
    expect(k.items.map((i) => i.label)).toEqual(["cards=", "color="]);
  });

  it("caret inside key=value targets that parameter", () => {
    const c = at("#flow A, B, kind=el|");
    expect(c.param!.name).toBe("kind");
    expect(c.items.map((i) => i.label)).toEqual(["ellipse"]);
    expect(applyCompletion("#flow A, B, kind=el", c, c.items[0]!).line).toBe("#flow A, B, kind=ellipse");
    expect(c.signature!.parts[c.signature!.active]).toBe("kind=…");
  });

  it("canRun and bounds are set for a valid line; errors block canRun", () => {
    const ok = at("#kanban A, B|");
    expect(ok.canRun).toBe(true);
    expect(ok.bounds!.w).toBeGreaterThan(0);
    const bad = at("#grid 3, 99|");
    expect(bad.canRun).toBe(false);
    expect(bad.errors[0]!.param).toBe("cols");
    expect(at("#kanban|").canRun).toBe(true);
    // incomplete name: no errors (the list is the feedback)
    expect(at("#kanb|").errors).toEqual([]);
  });

  it("unknown name returns a did-you-mean item", () => {
    const c = at("#kanbx|");
    expect(c.items[0]).toMatchObject({ disabled: true });
    expect(c.items[1]!.label).toBe("Did you mean #kanban?");
    expect(applyCompletion("#kanbx", c, c.items[1]!).line).toBe("#kanban ");
  });
});

import { describe, expect, it } from "vitest";
import { listCommands } from "@open-board/schema/commands";
import { initBar, reduceBar, type BarEvent, type BarState } from "./state";

const run = (s: BarState, ...events: BarEvent[]) => {
  let cur = s;
  let effect = null as ReturnType<typeof reduceBar>["effect"];
  for (const e of events) ({ state: cur, effect } = reduceBar(cur, e, []));
  return { state: cur, effect };
};
const type = (line: string): BarEvent => ({ type: "input", line, caret: line.length });
const key = (k: "ArrowDown" | "ArrowUp" | "Tab" | "Enter" | "Escape"): BarEvent => ({ type: "key", key: k });

describe("command bar state", () => {
  it("opens with '#' and the full list, first row active", () => {
    const s = initBar([]);
    expect(s.line).toBe("#");
    expect(s.caret).toBe(1);
    expect(s.listOpen).toBe(true);
    expect(s.active).toBe(0);
    expect(s.completion.items).toHaveLength(listCommands().length);
  });

  it("ArrowDown/ArrowUp wrap", () => {
    const n = listCommands().length;
    expect(run(initBar([]), key("ArrowUp")).state.active).toBe(n - 1);
    const down = run(initBar([]), ...Array.from({ length: n }, () => key("ArrowDown")));
    expect(down.state.active).toBe(0);
  });

  it("Tab accepts the active name", () => {
    const r = run(initBar([]), type("#kan"), key("Tab"));
    expect(r.state.line).toBe("#kanban ");
    expect(r.state.caret).toBe(8);
    expect(r.effect).toBeNull();
  });

  it("Enter on an exact name with defaults runs", () => {
    const r = run(initBar([]), type("#kanban"), key("Enter"));
    expect(r.effect).toEqual({ type: "run", line: "#kanban" });
    // A partial name accepts the row instead.
    const p = run(initBar([]), type("#kan"), key("Enter"));
    expect(p.effect).toBeNull();
    expect(p.state.line).toBe("#kanban ");
  });

  it("Enter in args with no row highlighted runs when valid", () => {
    const r = run(initBar([]), type("#swimlane Design, Build"), key("Enter"));
    expect(r.effect).toEqual({ type: "run", line: "#swimlane Design, Build" });
    // The args list is not preselected: "#swimlane " shows enum values but Enter runs.
    const s = run(initBar([]), type("#swimlane "));
    expect(s.state.listOpen).toBe(true);
    expect(s.state.active).toBe(-1);
    expect(reduceBar(s.state, key("Enter"), []).effect).toEqual({ type: "run", line: "#swimlane " });
  });

  it("Enter in args with a highlighted enum row accepts it instead of running", () => {
    const r = run(initBar([]), type("#swimlane v"), key("ArrowDown"), key("Enter"));
    expect(r.effect).toBeNull();
    expect(r.state.line).toBe("#swimlane vertical, ");
  });

  it("Enter with errors does nothing", () => {
    const s = run(initBar([]), type("#grid 3, 99")).state;
    const r = reduceBar(s, key("Enter"), []);
    expect(r.effect).toBeNull();
    expect(r.state.line).toBe("#grid 3, 99");
    expect(r.state.nudge).toBe(s.nudge + 1);
  });

  it("first Esc closes the list, second closes the bar", () => {
    const s = run(initBar([]), type("#t")).state;
    expect(s.listOpen).toBe(true);
    const one = reduceBar(s, key("Escape"), []);
    expect(one.effect).toBeNull();
    expect(one.state.listOpen).toBe(false);
    expect(reduceBar(one.state, key("Escape"), []).effect).toEqual({ type: "close" });
    // With only "#" typed, one Esc closes.
    expect(reduceBar(initBar([]), key("Escape"), []).effect).toEqual({ type: "close" });
  });

  it("clearing the input closes the bar", () => {
    expect(run(initBar([]), type("")).effect).toEqual({ type: "close" });
  });

  it("typing / is shown as #", () => {
    const r = run(initBar([]), type("/grid"));
    expect(r.state.line).toBe("#grid");
    expect(r.state.completion.command).toBe("grid");
  });

  it("recents rank first", () => {
    const s = initBar(["matrix"]);
    expect(s.completion.items[0]!.label).toBe("#matrix");
  });
});

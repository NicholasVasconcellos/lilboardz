import { describe, expect, it } from "vitest";
import { MAX_PLAN_LINKS, MAX_PLAN_SHAPES } from "./consts";
import { checkPlan } from "./plan";
import { listCommands } from "./registry";
import { planCommand } from "./run";
import { toRecord } from "./testUtil";

const line = (n: string) => (n === "stickies" ? "#stickies A, B, C" : `#${n}`);

describe("planCommand", () => {
  it("unknown command suggests the nearest name", () => {
    const r = planCommand("#kanbn");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toContain("Did you mean #kanban?");
  });

  it("alias resolves to the canonical command", () => {
    const r = planCommand("#lanes A, B");
    expect(r.ok && r.command).toBe("swimlane");
    expect(planCommand("/notes a").ok).toBe(true);
  });

  it("errors carry spans inside the line", () => {
    const line = "#grid 3, 99";
    const r = planCommand(line);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const e = r.errors[0]!;
    expect(line.slice(e.start, e.end)).toBe("99");
    for (const bad of ["#stickies", "#swimlane 21", "#nope", '#stickies "x']) {
      const x = planCommand(bad);
      if (x.ok) continue;
      for (const d of x.errors) {
        expect(d.start).toBeGreaterThanOrEqual(0);
        expect(d.end).toBeLessThanOrEqual(bad.length);
        expect(d.start).toBeLessThanOrEqual(d.end);
      }
    }
  });

  it("every registered command runs with no arguments except stickies (required items)", () => {
    for (const c of listCommands()) {
      const r = planCommand(`#${c.name}`);
      expect(r.ok, c.name).toBe(c.name !== "stickies");
    }
  });

  it("every plan passes checkPlan and respects MAX_PLAN_SHAPES / MAX_PLAN_LINKS", () => {
    const lines = [...listCommands().map((c) => line(c.name)), "#grid 20, 10", "#stickies " + Array.from({ length: 200 }, (_, i) => `n${i}`).join(",")];
    for (const line of lines) {
      const r = planCommand(line);
      expect(r.ok, line).toBe(true);
      if (!r.ok) continue;
      expect(checkPlan(r.plan)).toEqual([]);
      expect(r.plan.shapes.length).toBeLessThanOrEqual(MAX_PLAN_SHAPES);
      expect(r.plan.links.length).toBeLessThanOrEqual(MAX_PLAN_LINKS);
    }
  });

  it("every plan shape becomes a valid ShapeRecord after default filling", () => {
    for (const c of listCommands()) {
      const r = planCommand(line(c.name));
      if (!r.ok) throw new Error(c.name);
      r.plan.shapes.forEach((s, i) => expect(() => toRecord(s, i), `${c.name} ${s.ref}`).not.toThrow());
    }
  });

  it("never throws on odd input", () => {
    for (const s of ["", "#", "/", "#,", "#swimlane ,,,", "# kanban", "#grid rows=", "#grid =3", null as unknown as string]) {
      expect(() => planCommand(s)).not.toThrow();
    }
  });
});

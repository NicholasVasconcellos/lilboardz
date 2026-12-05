import { describe, expect, it } from "vitest";
import { HEAD, PAD, ROW_GUTTER } from "./consts";
import { planCommand } from "./run";
import { box, byRef, inside, overlaps, planOf } from "./testUtil";

const lanes = (plan: ReturnType<typeof planOf>) => plan.shapes.filter((s) => s.ref.startsWith("lane:"));

describe("swimlane", () => {
  it("horizontal lanes stack with ROW_GUTTER and equal size", () => {
    const p = planOf("#swimlane A, B, C");
    const l = lanes(p);
    expect(l).toHaveLength(3);
    for (let i = 1; i < l.length; i++) {
      expect(l[i]!.y - (l[i - 1]!.y + Number(l[i - 1]!.props.h))).toBe(ROW_GUTTER);
      expect(l[i]!.props.w).toBe(l[0]!.props.w);
      expect(l[i]!.props.h).toBe(l[0]!.props.h);
      expect(l[i]!.x).toBe(l[0]!.x);
    }
  });

  it("vertical lanes touch with no overlap", () => {
    const l = lanes(planOf("#swimlane vertical, Design, Build, Ship"));
    for (let i = 1; i < l.length; i++) {
      expect(l[i]!.x).toBe(l[i - 1]!.x + Number(l[i - 1]!.props.w));
      expect(overlaps(box(l[i]!), box(l[i - 1]!))).toBe(false);
    }
  });

  it("pool contains every lane with PAD/HEAD", () => {
    const p = planOf("#swimlane v, 4");
    const pool = byRef(p, "pool");
    for (const l of lanes(p)) expect(inside(box(l), box(pool))).toBe(true);
    const l = lanes(p);
    expect(l[0]!.x - pool.x).toBe(PAD);
    expect(l[0]!.y - pool.y).toBe(HEAD);
    const last = l[l.length - 1]!;
    expect(pool.x + Number(pool.props.w) - (last.x + Number(last.props.w))).toBe(PAD);
    expect(p.bounds).toEqual({ w: pool.props.w, h: pool.props.h });
  });

  it("lanes are children of the pool and come after it", () => {
    const p = planOf("#swimlane A, B");
    expect(p.shapes[0]!.ref).toBe("pool");
    for (const l of lanes(p)) expect(l.parent).toBe("pool");
    expect(p.select).toEqual(["pool"]);
  });

  it("count wins over names: extra names warned, missing filled", () => {
    const p = planOf("#swimlane 2, A, B, C");
    expect(lanes(p).map((l) => l.props.name)).toEqual(["A", "B"]);
    expect(p.warnings[0]).toMatch(/1 extra name ignored/);
    const q = planOf("#swimlane 4, A");
    expect(lanes(q).map((l) => l.props.name)).toEqual(["A", "Lane 2", "Lane 3", "Lane 4"]);
  });

  it("names without count set the count", () => {
    expect(lanes(planOf("#swimlane A, B, C, D, E"))).toHaveLength(5);
    expect(lanes(planOf("#swimlane"))).toHaveLength(3);
  });

  it("21 lanes is an error", () => {
    expect(planCommand("#swimlane lanes=21").ok).toBe(false);
    expect(planCommand("#swimlane " + Array.from({ length: 21 }, (_, i) => `L${i}`).join(", ")).ok).toBe(false);
  });

  it("title names the pool; long names are cut to 200", () => {
    const p = planOf(`#swimlane title=Roadmap, A`);
    expect(byRef(p, "pool").props.name).toBe("Roadmap");
    const long = "x".repeat(150);
    const q = planOf(`#swimlane ${long}${long}`);
    expect(lanes(q)[0]!.props.name).toBe("x".repeat(200));
  });
});

describe("kanban", () => {
  it("default three columns", () => {
    const p = planOf("#kanban");
    expect(p.shapes.filter((s) => s.ref.startsWith("col:")).map((s) => s.props.name)).toEqual(["To do", "Doing", "Done"]);
    expect(byRef(p, "pool").props.name).toBe("Kanban");
  });

  it("cards=2 puts two stickies inside each column as its children", () => {
    const p = planOf("#kanban Backlog, Doing, cards=2");
    const cols = p.shapes.filter((s) => s.ref.startsWith("col:"));
    expect(cols).toHaveLength(2);
    for (const c of cols) {
      const cards = p.shapes.filter((s) => s.parent === c.ref);
      expect(cards).toHaveLength(2);
      for (const k of cards) {
        expect(k.type).toBe("sticky");
        expect(inside(box(k), box(c))).toBe(true);
      }
      expect(overlaps(box(cards[0]!), box(cards[1]!))).toBe(false);
    }
  });

  it("color applies to cards only", () => {
    const p = planOf("#kanban cards=1, color=blue");
    for (const s of p.shapes) {
      if (s.type === "sticky") expect(s.props.color).toBe("blue");
      else expect(s.props.color).toBeUndefined();
    }
  });
});

describe("grid", () => {
  it("3x4 stickies with gap", () => {
    const p = planOf("#grid 3, 4");
    expect(p.shapes).toHaveLength(12);
    expect(p.shapes.every((s) => s.type === "sticky")).toBe(true);
    expect(byRef(p, "cell:0:1").x - byRef(p, "cell:0:0").x).toBe(220);
    expect(byRef(p, "cell:1:0").y - byRef(p, "cell:0:0").y).toBe(220);
    expect(p.bounds).toEqual({ w: 4 * 200 + 3 * 20, h: 3 * 200 + 2 * 20 });
  });

  it("rows*cols over 200 is an error", () => {
    expect(planCommand("#grid 15, 15").ok).toBe(false);
    expect(planCommand("#grid 20, 10").ok).toBe(true);
  });

  it("kind=node emits geo without a geo prop", () => {
    const p = planOf("#grid 1, 2, node");
    expect(p.shapes.every((s) => s.type === "geo" && !("geo" in s.props))).toBe(true);
    expect(planOf("#grid 1, 1, diamond").shapes[0]!.props.geo).toBe("diamond");
  });
});

describe("stickies", () => {
  it("one sticky per item, cols default ceil(sqrt(n))", () => {
    const p = planOf("#stickies a, b, c, d, e");
    expect(p.shapes.map((s) => s.props.text)).toEqual(["a", "b", "c", "d", "e"]);
    // 3 columns: item 3 starts the second row
    expect(p.shapes[3]!.x).toBe(0);
    expect(p.shapes[3]!.y).toBe(220);
    expect(planOf("#stickies a, b, c, cols=1").shapes[2]!.y).toBe(440);
  });

  it("no items is an error", () => {
    expect(planCommand("#stickies").ok).toBe(false);
    expect(planCommand("#stickies , ,").ok).toBe(false);
  });

  it("201 items is an error", () => {
    expect(planCommand("#stickies " + Array.from({ length: 201 }, (_, i) => i).join(",")).ok).toBe(false);
  });
});

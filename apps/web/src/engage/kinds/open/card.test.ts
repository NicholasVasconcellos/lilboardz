import { afterEach, describe, expect, it } from "vitest";
import { classic, THEMES } from "@open-board/schema";
import { OpenDef, type OpenResults } from "@open-board/schema/engage";
import { PALETTE, setActiveTheme } from "../../../app/engine/theme";
import type { CardEnv } from "../types";
import { CELL_GAP, columnsFor, EMPTY_TEXT, GRID_CELL_H, layoutWall, openCard, WAITING_TEXT } from "./card";

afterEach(() => setActiveTheme(classic));

function stubCtx() {
  const texts: string[] = [];
  const fills: unknown[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "" };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    fillText: (t) => texts.push(String(t)),
    fill: () => fills.push(state.fillStyle),
    measureText: () => ({ width: 7 }),
    getTransform: () => ({ a: 1, b: 0 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, fills };
}

const env = (over: Partial<CardEnv> = {}): CardEnv => ({
  x: 0, y: 0, w: 440, h: 240, zoom: 1, ink: "#111", accent: "#06f", muted: "#777",
  font: (px) => `${px}px sans-serif`, ...over,
});
const def = (over: Partial<OpenDef> = {}) => OpenDef.parse({ kind: "open", title: "Q", ...over });
const results = (texts: string[], over: Partial<OpenResults> = {}): OpenResults => ({
  total: texts.length, hidden: 0, respondents: texts.length, more: 0,
  answers: texts.map((text, i) => ({ id: `a${i}`, text, at: 1000 - i, likes: 0 })),
  ...over,
});
const draw = (d: OpenDef, r: OpenResults | null, e = env()) => {
  const c = stubCtx();
  openCard.drawCard(c.ctx, d, r, e);
  return c;
};

describe("open-ended card", () => {
  it("columns for 280, 480 and 900 wide bodies", () => {
    expect(columnsFor(240)).toBe(1);
    expect(columnsFor(300)).toBe(2);
    expect(columnsFor(440)).toBe(3);
    expect(columnsFor(860)).toBe(5);
  });
  it("grid: equal cells; long text gets an ellipsis", () => {
    const w = layoutWall(def(), results(["short", "word ".repeat(200).trim()]), 440, 240);
    expect(w.cells).toHaveLength(2);
    expect(new Set(w.cells.map((c) => c.h))).toEqual(new Set([GRID_CELL_H]));
    expect(w.cells[1]!.lines.at(-1)!.endsWith("…")).toBe(true);
  });
  it("flow: each answer goes to the shortest column; heights follow the text", () => {
    const w = layoutWall(def({ layout: "flow" }), results(["word ".repeat(40).trim(), "a", "b"]), 300, 600);
    const [first, second, third] = w.cells;
    expect(first!.h).toBeGreaterThan(second!.h);
    expect(second!.x).toBeGreaterThan(0); // second column
    expect(third!.x).toBe(second!.x); // the right column is shorter
    expect(third!.y).toBe(second!.y + second!.h + CELL_GAP);
  });
  it("overflow draws +N more with the right N", () => {
    const r = results(Array.from({ length: 20 }, (_, i) => `answer ${i}`), { total: 25 });
    const w = layoutWall(def(), r, 440, 240);
    expect(w.more).toBe(25 - w.cells.length);
    expect(draw(def(), r).texts).toContain(`+${w.more} more`);
  });
  it("states: draft, waiting, masked and wall", () => {
    expect(draw(def(), null).texts).toContain(EMPTY_TEXT);
    expect(draw(def(), results([])).texts).toContain(WAITING_TEXT);
    const m = draw(def(), { ...results([]), total: 12, more: 12, masked: true });
    expect(m.texts).toEqual(expect.arrayContaining(["12 answers", "Hidden"]));
    expect(draw(def(), results(["hello"])).texts).toContain("hello");
  });
  it("names and likes in the footer, likes only when n > 0", () => {
    const r = results(["one", "two"]);
    r.answers[0] = { ...r.answers[0]!, name: "Ana", likes: 3 };
    const t = draw(def({ likes: true, anonymous: false }), r).texts;
    expect(t).toContain("Ana");
    expect(t).toContain("👍 3");
    expect(t.filter((x) => x.startsWith("👍"))).toHaveLength(1);
  });
  it("level of detail: no text at very low zoom", () => {
    const c = draw(def(), results(["hello"]), env({ zoom: 0.05 }));
    expect(c.texts).toHaveLength(0);
    expect(c.fills.length).toBeGreaterThan(0);
  });
  it("cells use the sticky color of the active theme", () => {
    for (const t of THEMES) {
      setActiveTheme(t);
      const c = draw(def({ color: "blue" }), results(["x"]));
      expect(c.fills).toContain(PALETTE.blue.note);
    }
  });
  it("SVG escapes answer text", () => {
    const svg = openCard.cardSvg(def(), results(["<b>&"]), env());
    expect(svg).toContain("&lt;b&gt;&amp;");
    expect(svg).not.toContain("<b>");
  });
  it("summary", () => {
    expect(openCard.summary(def(), null)).toBe("No answers yet");
    expect(openCard.summary(def(), { ...results(["a"]), hidden: 2 })).toBe("1 answer, 2 hidden");
  });
});

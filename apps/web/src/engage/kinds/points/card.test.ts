import { afterEach, describe, expect, it } from "vitest";
import { THEMES, classic } from "@open-board/schema";
import { PointsDef, aggregatePoints, type PointsDef as Def } from "@open-board/schema/engage";
import { PALETTE, setActiveTheme } from "../../../app/engine/theme";
import type { CardEnv } from "../types";
import { canvasKinds } from "../canvas";
import { layoutPoints, pointsCard, pointsRows } from "./card";
import { activityModel, NO_ENGAGE } from "../../../app/engine/activityCard";

afterEach(() => setActiveTheme(classic));

const def = (over: Partial<Def> = {}): Def =>
  PointsDef.parse({
    kind: "points", title: "Q",
    items: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }, { id: "c", text: "Gamma" }],
    ...over,
  });
const res = (d: Def, answers: Array<Record<string, number>>) =>
  aggregatePoints(d, answers.map((points, i) => ({ key: `p${i}`, env: { rev: 0, at: 1, data: { points } } })));

const env: CardEnv = { x: 0, y: 0, w: 440, h: 200, zoom: 1, ink: "#111", accent: "#00f", muted: "#888", font: (px) => `${px}px sans-serif` };

function stubCtx() {
  const texts: string[] = [];
  const rects: Array<{ style: unknown; w: number }> = [];
  const state: Record<string, unknown> = { fillStyle: "" };
  const methods: Record<string, (...a: any[]) => unknown> = {
    fillText: (t) => texts.push(String(t)),
    fillRect: (_x, _y, w) => rects.push({ style: state.fillStyle, w }),
    measureText: () => ({ width: 10 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, rects };
}

describe("points card", () => {
  it("labels the card with its own total", () => {
    const model = (d: Def) => activityModel({ props: { def: d } } as never, NO_ENGAGE).label;
    expect(model(def())).toBe("100 points");
    expect(model(def({ total: 250 }))).toBe("250 points");
  });

  it("is registered", () => {
    expect(canvasKinds.get("points")).toBe(pointsCard);
  });

  it("draft: def order, no values", () => {
    const c = stubCtx();
    pointsCard.drawCard(c.ctx, def(), null, env);
    expect(c.texts).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("open with no answers yet: def order, no values (like draft)", () => {
    const d = def();
    const rows = pointsRows(d, res(d, []));
    expect(rows.map((x) => [x.id, x.value, x.share])).toEqual([["a", null, 0], ["b", null, 0], ["c", null, 0]]);
  });

  it("results: rank order, top bar fills the track, half average is half", () => {
    const d = def();
    const r = res(d, [{ b: 60, c: 30 }]);
    const rows = pointsRows(d, r);
    expect(rows.map((x) => [x.id, x.value, x.share])).toEqual([["b", "60", 1], ["c", "30", 0.5], ["a", "0", 0]]);
    const c = stubCtx();
    pointsCard.drawCard(c.ctx, d, r, env);
    expect(c.texts.slice(0, 2)).toEqual(["Beta", "60"]);
    const l = layoutPoints(d, r, env);
    const bars = c.rects.filter((x) => x.style === PALETTE.green.solid);
    expect(bars[0]!.w).toBeCloseTo(l.trackW);
    expect(c.rects.find((x) => x.style === PALETTE.orange.solid)!.w).toBeCloseTo(l.trackW / 2);
  });

  it("unspent note when points were left", () => {
    const d = def();
    const l = layoutPoints(d, res(d, [{ a: 92 }]), env);
    expect(l.note).toBe("avg. 8 left unspent");
    expect(layoutPoints(def({ mustSpendAll: true }), res(def({ mustSpendAll: true }), [{ a: 100 }]), env).note).toBeNull();
  });

  it("colours follow the active theme", () => {
    const other = THEMES.find((t) => t.id !== classic.id && t.palette.green.solid !== classic.palette.green.solid);
    if (!other) return;
    setActiveTheme(other);
    const d = def();
    const c = stubCtx();
    pointsCard.drawCard(c.ctx, d, res(d, [{ b: 10 }]), env);
    expect(c.rects.some((x) => x.style === other.palette.green.solid)).toBe(true);
  });

  it("long text is cut, 10 items fit the body", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: `i${i}`, text: `Item ${i} ${"long ".repeat(14)}` }));
    const d = def({ items });
    const l = layoutPoints(d, null, env);
    expect(l.rows).toHaveLength(10);
    const last = l.rows[9]!;
    expect(last.y + l.rowH).toBeLessThanOrEqual(env.y + env.h + 0.001);
    expect(last.label.endsWith("…")).toBe(true);
  });

  it("svg escapes item text", () => {
    const d = def({ items: [{ id: "a", text: "<script>" }, { id: "b", text: "B" }] });
    const svg = pointsCard.cardSvg(d, null, env);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("summary names the top item", () => {
    const d = def();
    expect(pointsCard.summary(d, null)).toBe("No answers yet");
    expect(pointsCard.summary(d, res(d, [{ c: 55 }]))).toBe("Top: Gamma (55 avg)");
  });
});

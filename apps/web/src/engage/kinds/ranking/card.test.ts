import { afterEach, describe, expect, it, vi } from "vitest";
import { classic, THEMES } from "@open-board/schema";
import { aggregateRanking, RankingDef, type ActivitySnapshot, type RankingResults } from "@open-board/schema/engage";
import type { ShapeOf } from "@open-board/schema";
vi.mock("../../../app/engine/effects", async (orig) => {
  const m = await orig<typeof import("../../../app/engine/effects")>();
  // Surfaces are drawn by the shared theme code; only the card body matters here.
  return { ...m, fillSurface: () => {} };
});

import { activitySvg, drawActivity } from "../../../app/engine/activityCard";
import { ACCENT, INK, setActiveTheme } from "../../../app/engine/theme";
import type { CardEnv } from "../types";
import { fitLine, RANK_CARD_COPY, rankingCard } from "./card";
import { RANK_ANIM_MS, resetRankAnim } from "./rankAnim";
import { canvasKinds } from "../canvas";

afterEach(() => {
  setActiveTheme(classic);
  resetRankAnim();
  vi.useRealTimers();
});

function stubCtx() {
  const texts: Array<{ t: string; x: number; y: number; fill: unknown }> = [];
  const rects: Array<{ x: number; y: number; w: number; fill: unknown; alpha: number }> = [];
  const strokes: unknown[] = [];
  const stack: Array<Record<string, unknown>> = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "" };
  const methods: Record<string, (...a: any[]) => unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    fillText: (t, x, y) => texts.push({ t: String(t), x, y, fill: state.fillStyle }),
    fillRect: (x, y, w) => rects.push({ x, y, w, fill: state.fillStyle, alpha: state.globalAlpha as number }),
    stroke: () => strokes.push(state.strokeStyle),
    getTransform: () => ({ a: 1, b: 0 }),
    measureText: (t: string) => ({ width: t.length * 7 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, rects, strokes };
}

const def = RankingDef.parse({
  kind: "ranking", title: "Rank", allowPartial: true, shuffle: false,
  items: [{ id: "A", text: "Budget" }, { id: "B", text: "Team size" }, { id: "C", text: "Scope" }],
});
const agg = (orders: string[][]) => aggregateRanking(def, orders.map((o, i) => ({ key: `k${i}`, env: { rev: 0, at: 0, data: { order: o } } })));
const example = () => agg([["A", "B", "C"], ["B", "A", "C"], ["B"]]);
const env = (over: Partial<CardEnv> = {}): CardEnv => ({
  x: 0, y: 0, w: 400, h: 200, zoom: 1, ink: "ink", accent: "accent", muted: "muted",
  font: (px) => `${px}px sans`, ...over,
});
const draw = (results: RankingResults | null, over: Partial<CardEnv> = {}) => {
  const c = stubCtx();
  rankingCard.drawCard(c.ctx, def, results, env(over));
  return c;
};
const words = (c: ReturnType<typeof stubCtx>) => c.texts.map((t) => t.t);
const rowTexts = (c: ReturnType<typeof stubCtx>) => c.texts.filter((t) => ["Budget", "Team size", "Scope"].includes(t.t)).sort((a, b) => a.y - b.y).map((t) => t.t);

describe("ranking card", () => {
  it("draft: definition order, no avg, no bars", () => {
    const c = draw(null, { state: "draft" });
    expect(rowTexts(c)).toEqual(["Budget", "Team size", "Scope"]);
    expect(words(c).some((t) => t.startsWith("avg"))).toBe(false);
    expect(c.rects).toHaveLength(0);
    expect(words(c)).not.toContain(RANK_CARD_COPY.waiting);
  });
  it("open with 0 voters: Waiting for rankings; closed with 0: No rankings", () => {
    expect(words(draw(agg([]), { state: "open" }))).toContain(RANK_CARD_COPY.waiting);
    expect(words(draw(agg([]), { state: "closed" }))).toContain(RANK_CARD_COPY.none);
  });
  it("open with results: consensus order, ranks, avg, bars full for best and empty for worst", () => {
    const c = draw(example(), { state: "open" });
    expect(rowTexts(c)).toEqual(["Team size", "Budget", "Scope"]);
    expect(words(c)).toEqual(expect.arrayContaining(["1", "2", "3", "avg 1.3", "avg 1.8", "avg 2.8"]));
    const best = agg([["A", "B", "C"]]);
    const b = draw(best, { state: "open" });
    const fills = b.rects.filter((r) => r.fill === "accent");
    const track = b.rects.find((r) => r.fill === "muted")!;
    expect(fills[0]!.w).toBeCloseTo(track.w);
    expect(fills[2]!.w).toBe(0);
    expect(b.rects.some((r) => r.fill === "accent" && r.alpha < 1)).toBe(false); // no highlight while open
  });
  it("tie: 2= drawn twice; narrow card shows only the number", () => {
    const c = draw(agg([["A", "B", "C"], ["A", "C", "B"]]), { state: "open", w: 260 });
    expect(words(c).filter((t) => t === "2=")).toHaveLength(2);
    expect(words(c)).toContain("2.5");
    expect(words(c).some((t) => t.startsWith("avg"))).toBe(false);
  });
  it("closed: highlight for rank 1 only", () => {
    const c = draw(example(), { state: "closed" });
    const hl = c.rects.filter((r) => r.fill === "accent" && Math.abs(r.alpha - 0.12) < 1e-9);
    expect(hl).toHaveLength(1);
    expect(hl[0]!.y).toBe(0);
  });
  it("long text is cut to fit", () => {
    expect(fitLine("x".repeat(500), 100, 14).endsWith("…")).toBe(true);
    expect(fitLine("short", 1000, 14)).toBe("short");
    expect(fitLine("abc", 0, 14)).toBe("");
  });
  it("animates a reorder on the live canvas; final positions when animate is off", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const live = { state: "open" as const, id: "shape:r1", animate: true };
    draw(agg([["A", "B", "C"]]), live);
    const mid = draw(agg([["C", "B", "A"], ["C", "B", "A"]]), live);
    const yOf = (c: ReturnType<typeof stubCtx>, t: string) => c.texts.find((x) => x.t === t)!.y;
    const rowH = 200 / 3;
    // Just after the change Scope is still drawn near the bottom.
    expect(yOf(mid, "Scope")).toBeGreaterThan(rowH);
    vi.advanceTimersByTime(RANK_ANIM_MS + 10);
    const done = draw(agg([["C", "B", "A"], ["C", "B", "A"]]), live);
    expect(yOf(done, "Scope")).toBeLessThan(rowH);
    const still = draw(agg([["A", "B", "C"]]), { ...live, animate: false });
    expect(yOf(still, "Budget")).toBeLessThan(rowH);
  });
  it("svg: escaped text, consensus order; summary", () => {
    const tricky = RankingDef.parse({ ...def, items: [{ id: "A", text: "<b>&" }, { id: "B", text: "b" }] });
    const svg = rankingCard.cardSvg(tricky, null, env());
    expect(svg).toContain("&lt;b&gt;&amp;");
    expect(svg).not.toContain("<b>");
    const s2 = rankingCard.cardSvg(def, example(), env({ state: "closed" }));
    expect(s2.indexOf("Team size")).toBeLessThan(s2.indexOf("Budget"));
    expect(s2).toContain('fill-opacity="0.12"');
    expect(rankingCard.summary(def, example())).toBe("1. Team size, 2. Budget, 3. Scope");
    expect(rankingCard.summary(def, null)).toBe(RANK_CARD_COPY.noneYet);
  });
});

describe("ranking card inside the activity card", () => {
  const card = (results: ActivitySnapshot | null): ShapeOf<"activity"> =>
    ({
      id: "shape:rank0001", typeName: "shape", type: "activity", parentId: "page:main", index: "a1",
      x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
      props: { w: 480, h: 360, def },
      results,
    }) as ShapeOf<"activity">;
  const snap = (over: Partial<ActivitySnapshot> = {}): ActivitySnapshot => ({ session: "s1", rev: 0, state: "closed", hidden: false, respondents: 3, data: example(), ...over });
  const engage = { liveSessionId: "s1", joinUrl: null, participants: null };

  it("is registered and gets state; invalid results fall back to definition order", () => {
    expect(canvasKinds.get("ranking")).toBe(rankingCard);
    const c = stubCtx();
    drawActivity(c.ctx, card(snap()), { zoom: 1, engage });
    expect(c.texts.map((t) => t.t)).toEqual(expect.arrayContaining(["RANKING", "Closed", "avg 1.3"]));
    const bad = stubCtx();
    expect(() => drawActivity(bad.ctx, card(snap({ data: { kind: "ranking", voters: -1 } })), { zoom: 1, engage })).not.toThrow();
    expect(bad.texts.map((t) => t.t)).not.toContain("avg 1.3");
    expect(activitySvg(card(snap()), engage)).toContain("avg 1.3");
  });
  it("hidden: items in definition order with bullets and Results hidden; no ranks, avg or bars", () => {
    const c = stubCtx();
    drawActivity(c.ctx, card(snap({ hidden: true })), { zoom: 1, engage });
    expect(rowTexts(c)).toEqual(["Budget", "Team size", "Scope"]);
    const w = words(c);
    expect(w).toContain(RANK_CARD_COPY.hidden);
    expect(w.some((t) => t.startsWith("avg") || t === "1")).toBe(false);
    expect(c.rects.some((r) => r.fill === ACCENT)).toBe(false);
    const svg = activitySvg(card(snap({ hidden: true })), engage);
    expect(svg).toContain("Results hidden");
    expect(svg).toContain("Scope");
    expect(svg).not.toContain("avg 1.3");
  });
  it("colors follow the theme", () => {
    for (const th of Object.values(THEMES).slice(0, 4)) {
      setActiveTheme(th);
      const c = stubCtx();
      drawActivity(c.ctx, card(snap()), { zoom: 1, engage });
      const fills = c.texts.filter((t) => t.t === "avg 1.3").map((t) => t.fill);
      expect(fills).toEqual([INK]);
      expect(c.rects.some((r) => r.fill === ACCENT)).toBe(true);
    }
  });
});

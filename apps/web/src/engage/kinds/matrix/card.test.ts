import { afterEach, describe, expect, it } from "vitest";
import { classic, THEMES, type ShapeOf } from "@open-board/schema";
import { MatrixDef, matrixAggregate, matrixKind, type MatrixResults } from "@open-board/schema/engage";
import { INK, PALETTE, setActiveTheme } from "../../../app/engine/theme";
import { drawActivity, drawActivityHover, drawActivityPin } from "../../../app/engine/activityCard";
import type { CardEnv } from "../types";
import { matrixCard, matrixCardHit, matrixCardLayout, matrixTooltip, MARKER_R } from "./card";
import { itemColor, toPx } from "./plot";

afterEach(() => setActiveTheme(classic));

function stubCtx() {
  const texts: Array<{ t: string; fill: unknown; alpha: number }> = [];
  const arcs: Array<{ x: number; y: number; r: number; alpha: number }> = [];
  const stack: Array<Record<string, unknown>> = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "" };
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    fillText: (t) => texts.push({ t: String(t), fill: state.fillStyle, alpha: state.globalAlpha as number }),
    arc: (x, y, r) => arcs.push({ x: x as number, y: y as number, r: r as number, alpha: state.globalAlpha as number }),
    measureText: () => ({ width: 10 }),
    getTransform: () => ({ a: 1, b: 0 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, arcs };
}

const def = (over: Partial<MatrixDef> = {}): MatrixDef => ({ ...MatrixDef.parse(matrixKind.examples.def), ...over });
const env = (w = 480, h = 420): CardEnv => ({ x: 20, y: 40, w, h, zoom: 1, ink: INK, accent: "#00f", muted: "#888", font: (px) => `${px}px sans` });
const res = (d: MatrixDef, list: Array<[string, Array<[string, number, number]>, string?]>): MatrixResults =>
  matrixAggregate(d, list.map(([key, places, name]) => ({ key, env: { rev: 0, at: 1, data: { places }, ...(name ? { name } : {}) } })));

describe("matrix card layout", () => {
  it("plot is square and inside the body for default, minimum and wide sizes", () => {
    for (const [w, h] of [[480, 420], [240, 200], [900, 400], [480, 900]] as const) {
      const e = env(w, h);
      const L = matrixCardLayout(def(), null, e);
      expect(L.plot.side).toBeGreaterThan(0);
      expect(L.plot.x).toBeGreaterThanOrEqual(e.x);
      expect(L.plot.x + L.plot.side).toBeLessThanOrEqual(e.x + e.w);
      expect(L.plot.y + L.plot.side).toBeLessThanOrEqual(e.y + e.h);
    }
  });
  it("legend cut with +N more when short", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: `item${i}a`, text: `I${i}`, color: "blue" as const }));
    const L = matrixCardLayout(def({ items }), null, env(300, 160));
    expect(L.rows.length + L.more).toBe(10);
    expect(L.more).toBeGreaterThan(0);
  });
  it("markers at the mapped averages; n 0 has none; overlapping markers fan out", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 10, 90], ["offl01", 60, 60], ["tmpl01", 60, 60]]]]);
    const L = matrixCardLayout(d, r, env());
    expect(L.markers.map((m) => m.index)).toEqual([0, 1, 2]);
    expect(L.markers[0]).toMatchObject(toPx(L.plot, 10, 90));
    expect(`${L.markers[1]!.x},${L.markers[1]!.y}`).not.toBe(`${L.markers[2]!.x},${L.markers[2]!.y}`);
    const r2 = res(d, [["a", [["dark01", 10, 90]]]]);
    expect(matrixCardLayout(d, r2, env()).markers).toHaveLength(1);
  });
  it("near markers (closer than a marker radius) fan out at least a radius apart", () => {
    const d = def();
    const L = matrixCardLayout(d, res(d, [["a", [["dark01", 50, 50], ["offl01", 51, 51]]]]), env());
    const [a, b] = L.markers;
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(MARKER_R);
  });
  it("hit: marker, legend row, elsewhere", () => {
    const d = def();
    const L = matrixCardLayout(d, res(d, [["a", [["dark01", 10, 90]]]]), env());
    const m = L.markers[0]!;
    expect(matrixCardHit(L, { x: m.x + MARKER_R - 1, y: m.y })).toBe(0);
    expect(matrixCardHit(L, { x: L.rows[2]!.x + 30, y: L.rows[2]!.y + 5 })).toBe(2);
    expect(matrixCardHit(L, { x: -100, y: -100 })).toBeNull();
  });
});

describe("matrix card drawing", () => {
  it("draft: axes, quadrant labels, legend; no plot markers", () => {
    const c = stubCtx();
    matrixCard.drawCard(c.ctx, def(), null, env());
    const t = c.texts.map((x) => x.t);
    for (const s of ["Effort", "Impact", "Quick wins", "Big bets", "Dark mode", "1", "2", "3"]) expect(t).toContain(s);
    expect(c.arcs.filter((a) => a.r === MARKER_R)).toHaveLength(0);
  });
  it("results: one marker per item with answers", () => {
    const d = def();
    const c = stubCtx();
    matrixCard.drawCard(c.ctx, d, res(d, [["a", [["dark01", 10, 90], ["tmpl01", 50, 50]]]]), env());
    expect(c.arcs.filter((a) => a.r === MARKER_R)).toHaveLength(2);
  });
  it("every theme: draws without throwing; axis names use the theme ink", () => {
    for (const th of THEMES) {
      setActiveTheme(th);
      const c = stubCtx();
      const d = def();
      expect(() => matrixCard.drawCard(c.ctx, d, res(d, [["a", [["dark01", 1, 2]]]]), env())).not.toThrow();
      expect(c.texts.find((x) => x.t === "Effort")!.fill).toBe(INK);
      expect(matrixCard.cardSvg(d, null, env())).toContain("Effort");
    }
  });
  it("item colors are the phones' fixed palette under every theme", () => {
    const d = def();
    const color = d.items[0]!.color;
    for (const th of THEMES) {
      setActiveTheme(th);
      const svg = matrixCard.cardSvg(d, res(d, [["a", [["dark01", 10, 20]]]]), env());
      expect(svg).toContain(`fill="${itemColor(color)}"`);
      expect(itemColor(color)).toBe(classic.palette[color].solid);
    }
  });
  it("describe: matrixSummary for the card's hidden description", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 62, 80]]]]);
    expect(matrixCard.describe!(d, r, false)).toContain("1, Dark mode: Effort 62 of 100, Impact 80 of 100");
    expect(matrixCard.describe!(d, r, true)).toContain("Results hidden. 1 answer.");
    expect(matrixCard.describe!(d, r, true)).not.toContain("Dark mode");
  });
  it("svg escapes text", () => {
    const d = def({ items: [{ id: "evil01", text: "<b>&", color: "red" }] });
    const svg = matrixCard.cardSvg(d, null, env());
    expect(svg).toContain("&lt;b&gt;&amp;");
    expect(svg).not.toContain("<b>");
  });
  it("summary", () => {
    const d = def();
    expect(matrixCard.summary(d, null)).toBe("No answers yet");
    expect(matrixCard.summary(d, res(d, [["a", [["dark01", 10, 90]]]]))).toContain("1 Dark mode: Quick wins");
  });
});

describe("matrix hover", () => {
  it("focus draws its dots, the tooltip, and nothing off target", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 10, 90]]], ["b", [["dark01", 20, 80]]], ["c", [["dark01", 30, 70], ["offl01", 70, 70]]]]);
    const e = env();
    const L = matrixCardLayout(d, r, e);
    const m = L.markers[0]!;
    const c = stubCtx();
    expect(matrixCard.drawHover!(c.ctx, d, r, e, { x: m.x, y: m.y })).toBe(true);
    expect(c.arcs.filter((a) => a.r === 4)).toHaveLength(3);
    expect(c.texts.map((x) => x.t)).toContain("1. Dark mode · Effort 20 · Impact 80 · 3 answers");
    expect(matrixCard.drawHover!(stubCtx().ctx, d, r, e, { x: -50, y: -50 })).toBe(false);
  });
  it("showSpread off: no dots, tooltip still shows averages", () => {
    const d = def({ showSpread: false });
    const r = res(d, [["a", [["dark01", 10, 90]]]]);
    const L = matrixCardLayout(d, r, env());
    const c = stubCtx();
    matrixCard.drawHover!(c.ctx, d, r, env(), L.markers[0]!);
    expect(c.arcs.filter((a) => a.r === 4)).toHaveLength(0);
    expect(c.texts.some((x) => x.t.startsWith("1. Dark mode · Effort 10"))).toBe(true);
  });
  it("named: a hovered dot shows the person", () => {
    const d = def({ anonymous: false });
    const r = res(d, [["a", [["dark01", 10, 90]], "Ann"]]);
    const e = env();
    const mk = matrixCardLayout(d, r, e).markers[0]!;
    const c = stubCtx();
    matrixCard.drawHover!(c.ctx, d, r, e, mk);
    expect(c.texts.map((x) => x.t)).toContain("Ann · Effort 10 · Impact 90");
  });
  it("tooltip notes the sample cap", () => {
    expect(matrixTooltip(def(), 0, { id: "dark01", n: 60, x: 1, y: 2, sx: 0, sy: 0, dots: Array.from({ length: 50 }, () => [1, 2] as [number, number]) }))
      .toBe("1. Dark mode · Effort 1 · Impact 2 · 60 answers · showing 50");
  });
});

describe("matrix pin (touch, keyboard)", () => {
  const pin = matrixCard.pin!;
  it("count caps at 10; at = the hover hit test", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 10, 90]]]]);
    const e = env();
    const L = matrixCardLayout(d, r, e);
    expect(pin.count(d, r)).toBe(d.items.length);
    expect(pin.at(d, r, e, L.markers[0]!)).toBe(0);
    expect(pin.at(d, r, e, { x: L.rows[2]!.x + 30, y: L.rows[2]!.y + 5 })).toBe(2);
    expect(pin.at(d, r, e, { x: -50, y: -50 })).toBeNull();
  });
  it("draw: same focus as hover (dots, tooltip, dimmed rest) without a pointer", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 10, 90]]], ["b", [["dark01", 20, 80], ["offl01", 70, 70]]]]);
    const c = stubCtx();
    expect(pin.draw(c.ctx, d, r, env(), 0)).toBe(true);
    expect(c.arcs.filter((a) => a.r === 4)).toHaveLength(2);
    expect(c.texts.map((x) => x.t)).toContain("1. Dark mode · Effort 15 · Impact 85 · 2 answers");
    // An item with no answers still says so; an index past the items draws nothing.
    const none = stubCtx();
    expect(pin.draw(none.ctx, d, r, env(), 2)).toBe(true);
    expect(none.texts.map((x) => x.t)).toContain("3. Templates · no answers");
    expect(pin.draw(stubCtx().ctx, d, r, env(), 9)).toBe(false);
    expect(pin.label(d, r, 1)).toBe("2. Offline export · Effort 70 · Impact 70 · 1 answer");
    expect(pin.label(d, r, 9)).toBe("");
  });
});

describe("matrix in the activity card", () => {
  const card = (results: unknown): ShapeOf<"activity"> => ({
    id: "shape:mx000001", typeName: "shape", type: "activity", parentId: "page:main", index: "a1",
    x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
    props: { w: 520, h: 600, def: def() },
    results,
  }) as ShapeOf<"activity">;
  const live = { liveSessionId: "s1", joinUrl: null, participants: null };
  const snap = (data: unknown, hidden = false) => ({ session: "s1", rev: 0, state: "open", hidden, respondents: 1, data });

  it("draws through the registry; hidden shows no markers; bad results draw the empty plot", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 10, 90]]]]);
    const c = stubCtx();
    drawActivity(c.ctx, card(snap(r)), { zoom: 1, engage: live });
    expect(c.texts.map((x) => x.t)).toContain("2X2 MATRIX");
    expect(c.arcs.filter((a) => a.r === MARKER_R)).toHaveLength(1);
    const h = stubCtx();
    drawActivity(h.ctx, card(snap(r, true)), { zoom: 1, engage: live });
    expect(h.texts.map((x) => x.t)).toContain("Results hidden");
    expect(h.arcs.filter((a) => a.r === MARKER_R)).toHaveLength(0);
    const b = stubCtx();
    drawActivity(b.ctx, card(snap({ kind: "matrix", items: "nope" })), { zoom: 1, engage: live });
    expect(b.arcs.filter((a) => a.r === MARKER_R)).toHaveLength(0);
    expect(b.texts.map((x) => x.t)).toContain("Effort");
  });
  it("hover through the card; none when hidden", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 50, 50]]]]);
    const s = card(snap(r));
    // find the marker in page coords by scanning the body
    let hit = false;
    for (let x = 0; x < 520 && !hit; x += 4) for (let y = 0; y < 600 && !hit; y += 4) hit = drawActivityHover(stubCtx().ctx, s, { zoom: 1, engage: live }, { x, y });
    expect(hit).toBe(true);
    let hidden = false;
    const hs = card(snap(r, true));
    for (let x = 0; x < 520 && !hidden; x += 8) for (let y = 0; y < 600 && !hidden; y += 8) hidden = drawActivityHover(stubCtx().ctx, hs, { zoom: 1, engage: live }, { x, y });
    expect(hidden).toBe(false);
    expect(PALETTE.blue.solid).toBeTruthy();
  });
  it("pin through the card; none when hidden or zoomed out", () => {
    const d = def();
    const r = res(d, [["a", [["dark01", 50, 50]]]]);
    const c = stubCtx();
    expect(drawActivityPin(c.ctx, card(snap(r)), { zoom: 1, engage: live }, 0)).toBe(true);
    expect(c.texts.some((x) => x.t.startsWith("1. Dark mode"))).toBe(true);
    expect(drawActivityPin(stubCtx().ctx, card(snap(r, true)), { zoom: 1, engage: live }, 0)).toBe(false);
    expect(drawActivityPin(stubCtx().ctx, card(snap(r)), { zoom: 0.1, engage: live }, 0)).toBe(false);
  });
});

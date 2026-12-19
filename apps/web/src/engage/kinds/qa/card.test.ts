import { afterEach, describe, expect, it } from "vitest";
import { classic, THEMES, type ShapeOf } from "@open-board/schema";
import { qaKind, type ActivitySnapshot, type QaDef, type QaResults, type QaRow } from "@open-board/schema/engage";
import { activitySvg, drawActivity, type EngageCardContext } from "../../../app/engine/activityCard";
import { ACCENT, INK, setActiveTheme } from "../../../app/engine/theme";
import type { CardEnv } from "../types";
import { QA_COPY, draftChips, qaCard, qaCardOps, qaFooter } from "./card";

afterEach(() => setActiveTheme(classic));

const def = (over: Partial<QaDef> = {}): QaDef => ({ ...qaKind.defaults(), ...over });
const env = (over: Partial<CardEnv> = {}): CardEnv => ({
  x: 0, y: 0, w: 380, h: 400, zoom: 1, ink: "#111111", accent: "#2255ff", muted: "#777777",
  font: (px, b) => `${b ? 700 : 400} ${px}px sans-serif`, ...over,
});
const row = (i: number, over: Partial<QaRow> = {}): QaRow => ({ id: `q${i}`, text: `Question ${i}`, votes: 10 - (i % 10), at: 1000 + i, ...over });
const res = (live: QaRow[], over: Partial<QaResults> = {}): QaResults => ({
  counts: { total: live.length, pending: 0, live: live.length, answered: 0, hidden: 0, people: 3, votes: 0 },
  current: null, live, answered: [], ...over,
});
const texts = (ops: ReturnType<typeof qaCardOps>) => ops.filter((o) => o.t === "text").map((o) => (o as { text: string }).text);

describe("qa card ops", () => {
  it("draft: placeholder and non-default chips, no list", () => {
    const t = texts(qaCardOps(def({ moderation: true, anonymous: false }), null, env()));
    expect(t.join(" ")).toContain(QA_COPY.placeholder);
    expect(t.join(" ")).toContain("Review on · Names on");
    expect(draftChips(def())).toEqual([]);
  });

  it("open: vote counts and texts in snapshot order; + N more when rows don't fit", () => {
    const live = Array.from({ length: 30 }, (_, i) => row(i));
    const t = texts(qaCardOps(def(), res(live, { counts: { ...res(live).counts, live: 40 } }), env({ h: 300 })));
    expect(t[0]).toBe("▲ 10");
    expect(t[1]).toBe("Question 0");
    const more = t.find((x) => x.startsWith("+ "))!;
    const shown = t.filter((x) => x.startsWith("Question")).length;
    expect(more).toBe(`+ ${40 - shown} more`);
  });

  it("current: the Now answering block comes before the list and is left out of it", () => {
    const live = [row(0), row(1)];
    const ops = qaCardOps(def(), res(live, { current: live[1]! }), env());
    const t = texts(ops);
    expect(t[0]).toBe("NOW ANSWERING");
    expect(t[1]).toBe("Question 1");
    expect(t.filter((x) => x === "Question 1")).toHaveLength(1);
    expect(ops[0]).toMatchObject({ t: "rect", fill: "#2255ff" });
  });

  it("hidden: no row text, current block still drawn", () => {
    const live = [row(0), row(1)];
    const t = texts(qaCardOps(def(), res(live, { current: live[0]! }), env({ hidden: true })));
    expect(t).toContain(QA_COPY.hidden);
    expect(t).toContain("Question 0");
    expect(t).not.toContain("Question 1");
  });

  it("empty list says No questions yet; upvotes off has no pills", () => {
    expect(texts(qaCardOps(def(), res([]), env()))).toContain(QA_COPY.empty);
    const ops = qaCardOps(def({ upvotes: false }), res([row(0)]), env());
    expect(ops.some((o) => o.t === "rect")).toBe(false);
  });

  it("long text is clipped to its line budget and nothing is drawn below the box", () => {
    const long = "word ".repeat(300).trim();
    const live = Array.from({ length: 10 }, (_, i) => row(i, { text: long }));
    const ops = qaCardOps(def(), res(live, { current: { ...row(99), text: long } }), env({ h: 260 }));
    for (const o of ops) expect(o.y).toBeLessThanOrEqual(260);
    expect(texts(ops).filter((x) => x.endsWith("…")).length).toBeGreaterThan(0);
  });

  it("footer counts and review", () => {
    const r = res([row(0)], { counts: { total: 4, pending: 2, live: 1, answered: 1, hidden: 0, people: 5, votes: 3 } });
    expect(qaFooter(def(), r)).toBe("4 questions · 1 answered · 5 people");
    expect(qaFooter(def({ moderation: true }), r)).toBe("4 questions · 1 answered · 5 people · 2 waiting for review");
  });

  it("summary for the panel list", () => {
    expect(qaCard.summary(def(), null)).toBe("No questions yet");
    expect(qaCard.summary(def(), res([row(0)], { current: row(0) }))).toBe("Q&A, 1 question, now answering: Question 0");
  });
});

// ---------------- through the activity card (canvas and SVG) ----------------

function stubCtx() {
  const texts: string[] = [];
  const fills: unknown[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", strokeStyle: "" };
  const stack: Array<Record<string, unknown>> = [];
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    fillText: (t) => {
      texts.push(String(t));
      fills.push(state.fillStyle);
    },
    getTransform: () => ({ a: 1, b: 0 }),
    measureText: () => ({ width: 10 }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, fills };
}

const live: EngageCardContext = { liveSessionId: "s1", joinUrl: null, participants: 3 };
const card = (results: ActivitySnapshot | null, over: Partial<QaDef> = {}): ShapeOf<"activity"> => ({
  id: "shape:qa000001", typeName: "shape", type: "activity", parentId: "page:main", index: "a1",
  x: 0, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 420, h: 520, def: def({ title: "Ask us", ...over }) },
  results,
}) as ShapeOf<"activity">;
const snap = (data: unknown, over: Partial<ActivitySnapshot> = {}): ActivitySnapshot => ({
  session: "s1", rev: 0, state: "open", hidden: false, respondents: 2, data, ...over,
});

describe("qa card on the canvas", () => {
  it("open: rows, Q&A footer instead of answers", () => {
    const c = stubCtx();
    drawActivity(c.ctx, card(snap(res([row(0), row(1)]))), { zoom: 1, engage: live });
    expect(c.texts).toContain("Question 0");
    expect(c.texts).toContain("2 questions · 0 answered · 3 people");
    expect(c.texts.join("|")).not.toContain("answers");
  });

  it("hidden: counts and current only; never the generic Results hidden", () => {
    const c = stubCtx();
    const r = res([row(0), row(1)], { current: row(0) });
    drawActivity(c.ctx, card(snap(r, { hidden: true })), { zoom: 1, engage: live });
    expect(c.texts).toContain(QA_COPY.hidden);
    expect(c.texts).not.toContain("Results hidden");
    expect(c.texts).not.toContain("Question 1");
  });

  it("closed pill; moderation footer", () => {
    const c = stubCtx();
    const r = res([row(0)], { counts: { total: 2, pending: 1, live: 1, answered: 0, hidden: 0, people: 2, votes: 0 } });
    drawActivity(c.ctx, card(snap(r, { state: "closed" }), { moderation: true }), { zoom: 1, engage: live });
    expect(c.texts).toContain("Closed");
    expect(c.texts.some((t) => t.includes("1 waiting for review"))).toBe(true);
  });

  it("bad results draw the draft look without throwing", () => {
    const c = stubCtx();
    expect(() => drawActivity(c.ctx, card(snap({ nope: 1 })), { zoom: 1, engage: live })).not.toThrow();
    expect(c.texts).toContain(QA_COPY.placeholder);
  });

  it("theme: text colors follow the active theme (classic and dark)", () => {
    for (const t of [classic, THEMES.find((x) => x.id === "dark") ?? classic]) {
      setActiveTheme(t);
      const c = stubCtx();
      drawActivity(c.ctx, card(snap(res([row(0)], { current: row(1) }))), { zoom: 1, engage: live });
      const i = c.texts.indexOf("NOW ANSWERING");
      expect(c.fills[i]).toBe(ACCENT);
      expect(c.fills[c.texts.indexOf("Question 0")]).toBe(INK);
    }
  });

  it("SVG: escaped text, no raw markup", () => {
    const svg = activitySvg(card(snap(res([row(0, { text: '<script>alert(1)</script> & "x"' })]))), live);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
  });
});

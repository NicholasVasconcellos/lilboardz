import { afterEach, describe, expect, it, vi } from "vitest";
import { classic, getTheme, THEMES, type BoardTheme } from "@open-board/schema";
import { aggregateWords, layoutCloud, wordcloudKind, type WordCloudDef, type WordCloudResults } from "@open-board/schema/engage";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setActiveTheme, PALETTE } from "../../../app/engine/theme";
import type { CardEnv } from "../types";
import { onCardFrame } from "../frame";
import { luminance } from "../../../app/engine/effects";
import { DRAFT_HINT, EMPTY_HINT, cardSurfaceColors, cloudColors, cloudLayoutFor, wordcloudCard } from "./card";
import { fontPx, paintCloud } from "./paint";
import { resetTweens, tweenPoses, TWEEN_MS } from "./tween";

afterEach(() => {
  setActiveTheme(classic);
  resetTweens();
});

function stubCtx(width = 10) {
  const texts: Array<{ t: string; x: number; y: number; font: string; fill: string; alpha: number }> = [];
  const rects: string[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1, fillStyle: "", font: "" };
  const stack: Array<Record<string, unknown>> = [];
  const methods: Record<string, (...a: any[]) => unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    fillText: (t, x, y) => texts.push({ t: String(t), x, y, font: String(state.font), fill: String(state.fillStyle), alpha: Number(state.globalAlpha) }),
    fillRect: () => rects.push(String(state.fillStyle)),
    measureText: (t: string) => ({ width: width * t.length }),
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, rects };
}

const def = (over: Partial<WordCloudDef> = {}): WordCloudDef => ({ ...wordcloudKind.defaults(), ...over });
const results = (...lists: string[][]): WordCloudResults =>
  aggregateWords(def({ maxPerPerson: 10 }), lists.map((w, i) => ({ key: `p${i}`, env: { data: { words: w } } })));
const env = (over: Partial<CardEnv> = {}): CardEnv => ({
  x: 0, y: 0, w: 440, h: 240, zoom: 1, ink: "#111111", accent: "#3355ff", muted: "#777777",
  font: (px) => `${px}px sans-serif`, ...over,
});

describe("word cloud card", () => {
  it("layout is reused for the same words in a new results object and across small resizes", () => {
    const a = results(["focus", "team"], ["focus"]);
    const b = { ...results(["focus", "team"], ["focus"]), respondents: 9 };
    const l = cloudLayoutFor(a, def(), 440, 240);
    expect(cloudLayoutFor(b, def(), 440, 240)).toBe(l);
    // 440x240 -> 1100 virtual width; a few px of resize stays in the same 50-unit step.
    expect(cloudLayoutFor(b, def(), 442, 240)).toBe(l);
    expect(l.vw % 50).toBe(0);
    expect(cloudLayoutFor(b, def(), 600, 240)).not.toBe(l);
    expect(cloudLayoutFor(results(["focus", "team"], ["team"]), def(), 440, 240)).not.toBe(l);
  });

  it("draft and empty hints", () => {
    const a = stubCtx();
    wordcloudCard.drawCard(a.ctx, def(), null, env());
    expect(a.texts.map((t) => t.t)).toEqual([DRAFT_HINT]);
    const b = stubCtx();
    wordcloudCard.drawCard(b.ctx, def(), results(), env());
    expect(b.texts.map((t) => t.t)).toEqual([EMPTY_HINT]);
  });

  it("one fillText per placed word, words as text", () => {
    const r = results(["focus", "team"], ["focus"], ["<img src=x>"]);
    const s = stubCtx();
    wordcloudCard.drawCard(s.ctx, def(), r, env());
    expect(s.texts.map((t) => t.t).sort()).toEqual(["<img src=x>", "focus", "team"].sort());
  });

  it("+N more words when words are left out", () => {
    const many = Array.from({ length: 30 }, (_, i) => Array.from({ length: 10 }, (_, j) => `word${i}-${j}`));
    const r = results(...many);
    const s = stubCtx();
    wordcloudCard.drawCard(s.ctx, def({ maxWords: 10 }), r, env({ w: 240, h: 120 }));
    expect(s.texts.some((t) => /^\+\d+ more words$/.test(t.t))).toBe(true);
  });

  it("font shrinks when measured glyphs are wider than the box; never grows", () => {
    const l = layoutCloud([{ key: "abc", text: "abc", count: 1 }], 600, 600, 50);
    const p = tweenPoses(undefined, l, 0, false).poses[0]!;
    expect(fontPx(p, 1, () => 10)).toBe(p.font);
    expect(fontPx(p, 1, () => 10_000)).toBeLessThan(p.font);
  });

  it("tiny zoom draws bars, no text", () => {
    const s = stubCtx();
    wordcloudCard.drawCard(s.ctx, def(), results(["a", "b"]), env({ zoom: 0.01 }));
    expect(s.texts).toHaveLength(0);
    expect(s.rects.length).toBe(2);
  });

  it("colors follow the theme; low contrast falls back to ink", () => {
    const light = cloudColors("#000000");
    setActiveTheme(getTheme("dark"));
    const darkColors = cloudColors("#ffffff");
    expect(darkColors).not.toEqual(light);
    for (const c of darkColors) expect(Object.values(PALETTE).some((s) => s.solid === c) || c === "#ffffff").toBe(true);
  });

  it("word colors keep 3:1 against the surface as drawn in every theme (glass tint, gradient ends)", () => {
    const ratio = (a: string, b: string) => {
      const [x, y] = [luminance(a), luminance(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const smoky: BoardTheme = {
      ...classic, id: "smoky",
      canvas: { ...classic.canvas, background: { kind: "solid", color: "#202020" } },
      geo: { ...classic.geo, glass: { alpha: 0.3, highlight: "#ffffff" } },
    };
    for (const t of [...THEMES, smoky]) {
      setActiveTheme(t);
      const ink = t.ink.text;
      const bgs = cardSurfaceColors();
      if (t.geo.glass) expect(bgs[0]).not.toBe(PALETTE.white.semi);
      for (const c of cloudColors(ink)) {
        if (c === ink) continue;
        for (const bg of bgs) expect(ratio(c, bg), `${t.id} ${c} on ${bg}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("SVG: one escaped <text> per word", () => {
    const svg = wordcloudCard.cardSvg(def(), results(["a<b&c"], ["zz"]), env());
    expect((svg.match(/<text /g) ?? []).length).toBe(2);
    expect(svg).toContain("a&lt;b&amp;c");
    expect(svg).not.toContain("<b&");
  });

  it("summary", () => {
    expect(wordcloudCard.summary(def(), null)).toBe("No words yet");
    expect(wordcloudCard.summary(def(), results(["a"], ["a", "b"]))).toBe("2 words: a (2), b (1)");
  });
});

describe("tweens", () => {
  const L1 = layoutCloud([{ key: "a", text: "a", count: 2 }, { key: "b", text: "b", count: 1 }], 600, 600, 50);
  const L2 = layoutCloud([{ key: "a", text: "a", count: 1 }, { key: "b", text: "b", count: 3 }, { key: "c", text: "c", count: 1 }], 600, 600, 50);

  it("first paint is static; a new layout interpolates; new words fade in; ends at target", () => {
    expect(tweenPoses("card", L1, 0, true).active).toBe(false);
    const mid = tweenPoses("card", L2, 1000, true);
    expect(mid.active).toBe(true);
    expect(mid.poses.find((p) => p.item.key === "c")!.alpha).toBe(0);
    const half = tweenPoses("card", L2, 1000 + TWEEN_MS / 2, true);
    const b = half.poses.find((p) => p.item.key === "b")!;
    expect(b.font).toBeGreaterThan(L1.items.find((i) => i.key === "b")!.font);
    expect(b.font).toBeLessThan(L2.items.find((i) => i.key === "b")!.font);
    const end = tweenPoses("card", L2, 1000 + TWEEN_MS, true);
    expect(end.active).toBe(false);
    for (const p of end.poses) expect(p.alpha).toBe(1);
  });

  it("removed words fade out", () => {
    tweenPoses("card", L2, 0, true);
    const r = tweenPoses("card", L1, 1000, true);
    expect(r.poses.some((p) => p.item.key === "c")).toBe(true);
    expect(tweenPoses("card", L1, 1300, true).poses.some((p) => p.item.key === "c")).toBe(false);
  });

  it("a removed word keeps fading when another change arrives mid-fade", () => {
    const L3 = layoutCloud([{ key: "a", text: "a", count: 5 }, { key: "b", text: "b", count: 1 }], 600, 600, 50);
    tweenPoses("card", L2, 0, true);
    tweenPoses("card", L1, 1000, true);
    const r = tweenPoses("card", L3, 1100, true);
    const c = r.poses.find((p) => p.item.key === "c")!;
    expect(c.alpha).toBeGreaterThan(0);
    expect(c.alpha).toBeLessThan(1);
    expect(tweenPoses("card", L3, 1100 + 200, true).poses.some((p) => p.item.key === "c")).toBe(false);
  });

  it("no animation: target at once; requestFrame only while animating", () => {
    const r = tweenPoses("card", L2, 0, false);
    expect(r.active).toBe(false);
    const frames = vi.fn();
    const off = onCardFrame(frames);
    const s = stubCtx();
    vi.spyOn(performance, "now").mockReturnValue(0);
    wordcloudCard.drawCard(s.ctx, def(), results(["a"]), env({ id: "c1", animate: true }));
    vi.spyOn(performance, "now").mockReturnValue(10);
    wordcloudCard.drawCard(s.ctx, def(), results(["a"], ["b"]), env({ id: "c1", animate: true }));
    expect(frames).toHaveBeenCalled();
    frames.mockClear();
    wordcloudCard.drawCard(s.ctx, def(), results(["a"], ["b"]), env({ id: "c2", animate: false }));
    expect(frames).not.toHaveBeenCalled();
    off();
    vi.restoreAllMocks();
  });

  it("paintCloud applies alpha from poses", () => {
    const s = stubCtx();
    const poses = tweenPoses(undefined, L1, 0, false).poses.map((p) => ({ ...p, alpha: 0.5 }));
    paintCloud(s.ctx, L1, poses, { x: 0, y: 0, w: 300, h: 300 }, { fontFamily: "sans", colors: Array(8).fill("#123456"), ink: "#000", zoom: 1, measure100: () => 1 });
    expect(s.texts.every((t) => t.alpha === 0.5)).toBe(true);
  });
});

describe("source rules", () => {
  it("paint.ts and tween.ts do not import the engine", () => {
    for (const f of ["./paint.ts", "./tween.ts", "./Participant.tsx"]) {
      const src = readFileSync(fileURLToPath(new URL(f, import.meta.url)), "utf8");
      expect(src, f).not.toMatch(/app\/engine|innerHTML/);
    }
  });
});

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLOUD_PAD, WORDCLOUD_LAYOUT_VERSION, cloudWidth, estimateWidth, fnv1a, layoutCloud, type CloudLayout, type CloudWord } from "./wordcloudLayout";

const NAMES = "focus team ship tired coffee bugs launch growth calm chaos learning planning demo release meetings design customers speed quality fun people trust energy goals data review ideas hope risk scope".split(" ");
const word = (i: number, count: number): CloudWord => {
  const base = NAMES[i % NAMES.length]!;
  const text = i < NAMES.length ? base : `${base}${i}`;
  return { key: text, text, count };
};
const linear = (n: number) => Array.from({ length: n }, (_, i) => word(i, n - i));
const rank = (n: number) => Array.from({ length: n }, (_, i) => word(i, Math.max(1, Math.round(100 / (i + 1)))));
const equal = (n: number) => Array.from({ length: n }, (_, i) => word(i, 3));
const threeBig = () => Array.from({ length: 30 }, (_, i) => word(i, i < 3 ? 40 : 2));
const SIZES: Array<[number, number]> = [[480, 300], [600, 600], [900, 300], [300, 600]];

function checkSane(l: CloudLayout, n: number) {
  expect(l.skipped).toBe(n - l.items.length);
  for (const a of l.items) {
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.x + a.w).toBeLessThanOrEqual(l.vw);
    expect(a.y + a.h).toBeLessThanOrEqual(l.vh);
  }
  for (let i = 0; i < l.items.length; i++)
    for (let j = i + 1; j < l.items.length; j++) {
      const a = l.items[i]!, b = l.items[j]!;
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(overlap, `${a.key} / ${b.key}`).toBe(false);
    }
}

describe("layoutCloud", () => {
  it("empty input -> no items; one word centered", () => {
    expect(layoutCloud([], 480, 300, 50).items).toEqual([]);
    const l = layoutCloud([word(0, 1)], 480, 300, 50);
    const it0 = l.items[0]!;
    expect(Math.abs(it0.x + it0.w / 2 - l.vw / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(it0.y + it0.h / 2 - l.vh / 2)).toBeLessThanOrEqual(1);
  });

  for (const [name, f] of [["12 linear", () => linear(12)], ["50 rank", () => rank(50)], ["50 equal", () => equal(50)], ["100 rank", () => rank(100)], ["30 three big", threeBig]] as const) {
    for (const [w, h] of SIZES) {
      it(`${name} at ${w}x${h}: inside, no overlap`, () => {
        const words = f();
        checkSane(layoutCloud(words, w, h, 100), words.length);
      });
    }
  }

  for (const [w, h] of [[480, 300], [600, 600]] as const) {
    it(`all placed at ${w}x${h} for 12, 50 rank, 100 rank`, () => {
      for (const words of [linear(12), rank(50), rank(100)]) expect(layoutCloud(words, w, h, 100).skipped).toBe(0);
    });
  }

  it("crowded fixture: skipped > 0, still no overlap", () => {
    const long = Array.from({ length: 100 }, (_, i) => ({ key: `a very long phrase number ${i}`, text: `A very long phrase number ${i}`, count: 2 }));
    const l = layoutCloud(long, 300, 600, 100);
    expect(l.skipped).toBeGreaterThan(0);
    checkSane(l, 100);
  });

  it("narrow box, every word wider than the box: words are cut with an ellipsis instead of all skipped", () => {
    const wide = Array.from({ length: 5 }, (_, i) => ({ key: `w${i}`, text: `${i}${"W".repeat(29)}`, count: 1 }));
    const l = layoutCloud(wide, 300, 600, 50);
    expect(l.vw).toBe(300);
    expect(l.items.length).toBeGreaterThan(0);
    for (const it of l.items) {
      expect(it.text.endsWith("\u2026")).toBe(true);
      expect(it.text.length).toBeLessThan(31);
      expect(it.w).toBeLessThanOrEqual(l.vw);
    }
    checkSane(l, 5);
  });

  it("font is monotonic in count; equal counts give equal fonts", () => {
    const l = layoutCloud(rank(40), 600, 600, 100);
    const sorted = [...l.items].sort((a, b) => b.count - a.count);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.font).toBeLessThanOrEqual(sorted[i - 1]!.font);
    expect(new Set(layoutCloud(equal(20), 600, 600, 100).items.map((x) => x.font)).size).toBe(1);
  });

  it("deterministic: same input, shuffled input, same aspect at another size", () => {
    const words = rank(50);
    const a = layoutCloud(words, 480, 300, 50);
    expect(layoutCloud(words, 480, 300, 50)).toEqual(a);
    expect(layoutCloud([...words].reverse(), 480, 300, 50)).toEqual(a);
    expect(layoutCloud(words, 960, 600, 50)).toEqual(a);
  });

  it("snapshot of one fixture (update with WORDCLOUD_LAYOUT_VERSION)", () => {
    expect(WORDCLOUD_LAYOUT_VERSION).toBe(3);
    const l = layoutCloud(linear(6), 480, 360, 50);
    expect(l.items.map((i) => [i.key, i.x, i.y, i.w, i.h, i.font, i.color])).toMatchSnapshot();
  });

  it("a sparse cloud grows to fill the box (10 people, 17 words: small words stay readable)", () => {
    const counts = [6, 4, 3, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    const words = counts.map((c, i) => word(i, c));
    for (const [w, h] of [[440, 200], [480, 300], [600, 600]] as const) {
      const l = layoutCloud(words, w, h, 50);
      expect(l.skipped).toBe(0);
      const s = Math.min(w / l.vw, h / l.vh);
      // The smallest word stays readable: at least 12 px on screen at zoom 1.
      const fonts = l.items.map((i) => i.font);
      expect(Math.min(...fonts) / Math.max(...fonts)).toBeGreaterThanOrEqual(0.22);
      expect(Math.min(...fonts) * s).toBeGreaterThanOrEqual(12);
    }
  });

  it("maxWords cuts; vw clamps", () => {
    expect(layoutCloud(rank(50), 480, 300, 10).items.length).toBe(10);
    expect(cloudWidth(10, 1000)).toBe(300);
    expect(cloudWidth(10000, 10)).toBe(1800);
  });

  it("performance: 100 words, median of 5 under 60 ms", () => {
    const words = rank(100);
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      layoutCloud(words.map((w) => ({ ...w, key: w.key + i, text: w.text + i })), 480, 300, 100);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    expect(times[2]!).toBeLessThan(60);
  });

  it("performance: crowded wide box (every scale, unplaced words scan the spiral) stays bounded", () => {
    const long = Array.from({ length: 100 }, (_, i) => ({ key: `w${i} ${"w".repeat(26)}`, text: `W${i} ${"W".repeat(26)}`, count: 2 }));
    const t = performance.now();
    const l = layoutCloud(long, 900, 300, 100);
    expect(performance.now() - t).toBeLessThan(400);
    expect(l.skipped).toBeGreaterThan(0);
    checkSane(l, 100);
  });
});

describe("estimateWidth and colors", () => {
  it("wide CJK and emoji, zero-width marks, integers", () => {
    expect(estimateWidth("漢", 1000)).toBe(1050);
    expect(estimateWidth("🔥", 1000)).toBe(1050);
    expect(estimateWidth("e\u0301", 100)).toBe(estimateWidth("e", 100));
    expect(estimateWidth("a\u200db", 100)).toBe(estimateWidth("ab", 100));
    expect(Number.isInteger(estimateWidth("Hello world", 37))).toBe(true);
  });
  it("color index 0..7, stable per key", () => {
    const a = layoutCloud(rank(30), 600, 600, 100);
    const b = layoutCloud(rank(30).map((w, i) => ({ ...w, count: i + 1 })), 600, 600, 100);
    for (const x of a.items) {
      expect(x.color).toBeGreaterThanOrEqual(0);
      expect(x.color).toBeLessThan(8);
      expect(x.color).toBe(fnv1a(x.key) % 8);
      expect(b.items.find((y) => y.key === x.key)?.color ?? x.color).toBe(x.color);
    }
  });
});

describe("source ban", () => {
  it("no engine-dependent or non-deterministic APIs", () => {
    const src = readFileSync(fileURLToPath(new URL("./wordcloudLayout.ts", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const re of [/Math\.(sin|cos|tan|sqrt|pow|log|exp|atan|hypot|random)/, /\bIntl\b/, /toLocale/, /\bDate\b/, /\\p\{/, /\bdocument\b/, /measureText/]) {
      expect(src, String(re)).not.toMatch(re);
    }
  });
});

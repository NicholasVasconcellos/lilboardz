/**
 * Card drawer for the `test` kind: three horizontal bars. Reference for kind authors.
 * Registered by tests and by the dev-only kind list, never in production.
 */
import { TEST_OPTIONS, type TestDef, type TestResults } from "@open-board/schema/engage/testkind";
import { esc } from "../../../app/engine/export";
import type { CardEnv, KindCanvasUI } from "../types";

const n = (v: number) => (Math.round(v * 100) / 100).toString();

interface Bar {
  label: string;
  count: number;
  /** 0..1 of the widest bar. */
  share: number;
}

/** Layout per results object (the store hands out the same object until the next write). */
const cache = new WeakMap<object, Bar[]>();
const EMPTY: Bar[] = Array.from({ length: TEST_OPTIONS }, (_, i) => ({ label: `Option ${i + 1}`, count: 0, share: 0 }));

function bars(results: TestResults | null): Bar[] {
  if (!results) return EMPTY;
  let b = cache.get(results);
  if (!b) {
    const max = Math.max(1, ...results.counts);
    b = results.counts.map((c, i) => ({ label: `Option ${i + 1}`, count: c, share: c / max }));
    cache.set(results, b);
  }
  return b;
}

function rows(env: CardEnv, count: number) {
  const gap = 8;
  const h = Math.max(4, Math.min(32, (env.h - gap * (count - 1)) / count));
  const labelW = Math.min(90, env.w * 0.3);
  return { h, gap, labelW, trackW: Math.max(0, env.w - labelW - 40) };
}

export const testCard: KindCanvasUI<TestDef, TestResults> = {
  kind: "test",
  drawCard(ctx, _def, results, env) {
    const list = bars(results);
    const r = rows(env, list.length);
    list.forEach((b, i) => {
      const y = env.y + i * (r.h + r.gap);
      ctx.font = env.font(12);
      ctx.fillStyle = env.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(b.label, env.x, y + r.h / 2);
      ctx.fillStyle = env.muted;
      ctx.globalAlpha *= 0.25;
      ctx.fillRect(env.x + r.labelW, y, r.trackW, r.h);
      ctx.globalAlpha /= 0.25;
      ctx.fillStyle = env.accent;
      ctx.fillRect(env.x + r.labelW, y, r.trackW * b.share, r.h);
      ctx.fillStyle = env.ink;
      ctx.fillText(results ? String(b.count) : "", env.x + r.labelW + r.trackW + 8, y + r.h / 2);
    });
  },
  cardSvg(_def, results, env) {
    const list = bars(results);
    const r = rows(env, list.length);
    return list
      .map((b, i) => {
        const y = env.y + i * (r.h + r.gap);
        const cy = n(y + r.h / 2);
        return `<text x="${n(env.x)}" y="${cy}" font-size="12" fill="${esc(env.ink)}" dominant-baseline="central">${esc(b.label)}</text>`
          + `<rect x="${n(env.x + r.labelW)}" y="${n(y)}" width="${n(r.trackW)}" height="${n(r.h)}" fill="${esc(env.muted)}" fill-opacity="0.25"/>`
          + `<rect x="${n(env.x + r.labelW)}" y="${n(y)}" width="${n(r.trackW * b.share)}" height="${n(r.h)}" fill="${esc(env.accent)}"/>`
          + (results ? `<text x="${n(env.x + r.labelW + r.trackW + 8)}" y="${cy}" font-size="12" fill="${esc(env.ink)}" dominant-baseline="central">${b.count}</text>` : "");
      })
      .join("");
  },
  summary(_def, results) {
    if (!results) return "No answers yet";
    return results.counts.map((c, i) => `Option ${i + 1}: ${c}`).join(", ");
  },
};

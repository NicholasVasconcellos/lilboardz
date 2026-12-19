import { describe, expect, it } from "vitest";
import type { ShapeOf } from "@open-board/schema";
import { beginMediaFrame, drawGif, endMediaFrame, loadedGifCount } from "./media";

// jsdom doesn't implement media playback.
HTMLMediaElement.prototype.pause = () => {};
HTMLMediaElement.prototype.load = () => {};

const ctx = new Proxy({} as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : () => {}),
  set: (t, k, v) => ((t[k as string] = v), true),
}) as unknown as CanvasRenderingContext2D;

const gif = (i: number) =>
  ({ id: `shape:g${i}`, type: "gif", x: 0, y: 0, props: { w: 10, h: 10, gifId: `gif${i}abc`, alt: "" } }) as unknown as ShapeOf<"gif">;

describe("GIF video cache", () => {
  it("never evicts videos still on screen when more than the cap are visible", () => {
    const many = Array.from({ length: 80 }, (_, i) => gif(i));
    const created: string[] = [];
    const orig = document.createElement.bind(document);
    document.createElement = ((tag: string) => {
      if (tag === "video") created.push(tag);
      return orig(tag);
    }) as typeof document.createElement;
    try {
      for (let f = 0; f < 5; f++) {
        beginMediaFrame();
        for (const s of many) drawGif(ctx, s, { animate: false });
        endMediaFrame();
      }
    } finally {
      document.createElement = orig;
    }
    // Loaded once (up to the cap), then the rest draw placeholders: no reload churn.
    expect(created.length).toBe(64);
    expect(loadedGifCount()).toBe(64);

    // Once old ones go off screen for a frame, new ones can take their place.
    const fresh = Array.from({ length: 10 }, (_, i) => gif(100 + i));
    beginMediaFrame();
    beginMediaFrame();
    for (const s of fresh) drawGif(ctx, s, { animate: false });
    expect(loadedGifCount()).toBe(64);
  });

  it("still drawing (export) never loads videos", () => {
    const before = loadedGifCount();
    beginMediaFrame();
    drawGif(ctx, gif(999), { animate: false, still: true });
    expect(loadedGifCount()).toBe(before);
  });
});

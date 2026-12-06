import { afterEach, describe, expect, it, vi } from "vitest";
import { MatrixDef, matrixAggregate, matrixKind } from "@open-board/schema/engage";
import "../canvas"; // registry first (card.ts -> export.ts -> activityCard.ts -> canvas.ts)
import { matrixCard } from "./card";
import { MARKER_TWEEN_MS, resetMarkerTweens, tweenMarkers } from "./tween";
import type { CardEnv } from "../types";

const frame = vi.hoisted(() => ({ reduce: false, requests: 0 }));
vi.mock("../frame", () => ({
  prefersReducedMotion: () => frame.reduce,
  requestCardFrame: () => void frame.requests++,
  onCardFrame: () => () => {},
}));

afterEach(() => {
  resetMarkerTweens();
  frame.reduce = false;
  frame.requests = 0;
});

const plot = { x: 0, y: 0, side: 100 };
const mk = (id: string, x: number, y: number) => ({ item: { id }, x, y });

describe("matrix marker tween", () => {
  it("first sight draws in place; a move glides over 300 ms and ends at the target", () => {
    expect(tweenMarkers("c", [mk("a", 10, 10)], plot, 0, true)).toMatchObject({ active: false, markers: [{ x: 10, y: 10 }] });
    const mid = tweenMarkers("c", [mk("a", 90, 10)], plot, 1000, true);
    expect(mid.active).toBe(true);
    expect(mid.markers[0]!.x).toBe(10);
    const later = tweenMarkers("c", [mk("a", 90, 10)], plot, 1000 + MARKER_TWEEN_MS / 2, true);
    expect(later.markers[0]!.x).toBeGreaterThan(10);
    expect(later.markers[0]!.x).toBeLessThan(90);
    const end = tweenMarkers("c", [mk("a", 90, 10)], plot, 1000 + MARKER_TWEEN_MS, true);
    expect(end).toMatchObject({ active: false, markers: [{ x: 90 }] });
  });

  it("no tween without animate (reduced motion, exports) or for new items; resize does not animate", () => {
    tweenMarkers("c", [mk("a", 10, 10)], plot, 0, true);
    expect(tweenMarkers("c", [mk("a", 90, 10)], plot, 10, false)).toMatchObject({ active: false, markers: [{ x: 90 }] });
    tweenMarkers("d", [mk("a", 10, 10)], plot, 0, true);
    expect(tweenMarkers("d", [mk("a", 10, 10), mk("b", 50, 50)], plot, 10, true).markers[1]).toMatchObject({ x: 50, y: 50 });
    expect(tweenMarkers("d", [mk("a", 20, 20), mk("b", 100, 100)], { x: 0, y: 0, side: 200 }, 20 + MARKER_TWEEN_MS, true)).toMatchObject({ active: false, markers: [{ x: 20 }, { x: 100 }] });
  });

  it("the card respects prefers-reduced-motion", () => {
    const d = MatrixDef.parse(matrixKind.examples.def);
    const r1 = matrixAggregate(d, [{ key: "a", env: { rev: 0, at: 1, data: { places: [["dark01", 10, 10]] } } }]);
    const r2 = matrixAggregate(d, [{ key: "a", env: { rev: 0, at: 1, data: { places: [["dark01", 90, 90]] } } }]);
    const env: CardEnv = { x: 0, y: 0, w: 480, h: 420, zoom: 1, ink: "#000", accent: "#00f", muted: "#888", font: (px) => `${px}px sans`, id: "card", animate: true };
    const ctx = new Proxy({}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : () => {}), set: () => true }) as unknown as CanvasRenderingContext2D;
    frame.reduce = true;
    matrixCard.drawCard(ctx, d, r1, env);
    matrixCard.drawCard(ctx, d, r2, env);
    expect(frame.requests).toBe(0);
    frame.reduce = false;
    matrixCard.drawCard(ctx, d, r1, { ...env, id: "card2" });
    matrixCard.drawCard(ctx, d, r2, { ...env, id: "card2" });
    expect(frame.requests).toBeGreaterThan(0);
  });
});

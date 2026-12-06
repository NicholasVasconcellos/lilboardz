import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { PinDef, aggregatePins, boardMedia, refFor, type PinImageRef } from "@open-board/schema/engage";
import { fakePng } from "@open-board/schema/engage/testing";
import type { CardEnv } from "../types";
import { attachPinMedia, onPinImageLoaded, pinImage } from "./boardImages";
import { COPY, pictureBox, pinCard, pinNote } from "./card";

const PNG = fakePng(400, 200, 3000);
const REF = { ...(refFor(PNG) as object), alt: "Map" } as PinImageRef;
const def = (over: Partial<PinDef> = {}) => PinDef.parse({ kind: "pin", title: "Q", image: REF, ...over });
const env: CardEnv = { x: 0, y: 0, w: 400, h: 300, zoom: 1, ink: "#111111", accent: "#3349c4", muted: "#666666", font: (px) => `${px}px sans-serif` };
const res = (n: number, d = def()) =>
  aggregatePins(d, Array.from({ length: n }, (_, i) => ({ key: `k${String(i).padStart(4, "0")}`, env: { rev: 0, at: i, data: { pins: [{ x: (i % 50) / 50, y: Math.floor(i / 50) / 20 }] } } })));

function stubCtx() {
  const calls: Record<string, number> = {};
  const texts: string[] = [];
  const state: Record<string, unknown> = {};
  const count = (k: string) => () => void (calls[k] = (calls[k] ?? 0) + 1);
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    fillText: (t) => void texts.push(String(t)),
    arc: count("arc"),
    ellipse: count("ellipse"),
    rect: count("rect"),
    drawImage: count("drawImage"),
    createRadialGradient: () => (count("gradient")(), { addColorStop: () => {} }),
    setLineDash: () => {},
  };
  const ctx = new Proxy(state, {
    get: (t, k: string) => (k in methods ? methods[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, texts };
}

let detach: () => void = () => {};
afterEach(() => detach());
function withBoard(bytes = true) {
  const doc = new Y.Doc();
  if (bytes) boardMedia(doc).set(REF.id, PNG);
  detach = attachPinMedia({ doc, render: () => {} });
  return doc;
}

describe("pin card", () => {
  it("a picture the browser can't decode shows as missing, not loading forever", () => {
    const made: Array<{ onerror: (() => void) | null }> = [];
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = false;
      naturalWidth = 0;
      decoding = "";
      src = "";
      constructor() {
        made.push(this);
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    try {
      withBoard();
      let redraws = 0;
      const off = onPinImageLoaded(() => redraws++);
      expect(pinImage(REF).state).toBe("loading");
      made[0]!.onerror!();
      expect(redraws).toBe(1);
      expect(pinImage(REF).state).toBe("missing");
      off();
    } finally {
      create.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it("bytes arriving later notify picture listeners (the editor form)", () => {
    const doc = withBoard(false);
    let n = 0;
    const off = onPinImageLoaded(() => n++);
    boardMedia(doc).set(REF.id, PNG);
    expect(n).toBe(1);
    off();
  });
  it("picture box keeps the aspect ratio (contain)", () => {
    expect(pictureBox(def(), { x: 0, y: 0, w: 400, h: 300 })).toEqual({ x: 0, y: 50, w: 400, h: 200 });
    const tall = def({ image: { ...REF, w: 100, h: 400 } });
    expect(pictureBox(tall, { x: 0, y: 0, w: 400, h: 300 })).toMatchObject({ h: 300, w: 75 });
  });
  it("draft without a picture: placeholder text, no drawImage", () => {
    withBoard(false);
    const c = stubCtx();
    pinCard.drawCard(c.ctx, def({ image: null }), null, env);
    expect(c.texts).toContain(COPY.add);
    expect(c.calls.drawImage).toBeUndefined();
    const c2 = stubCtx();
    pinCard.drawCard(c2.ctx, def({ image: null, source: { type: "shapes", ids: ["shape:abcdef"] } }), null, env);
    expect(c2.texts).toContain(COPY.capturing);
  });
  it("missing bytes say so", () => {
    withBoard(false);
    const c = stubCtx();
    pinCard.drawCard(c.ctx, def(), null, env);
    expect(c.texts).toContain(COPY.missing);
  });
  it("dots: three arcs per point; heatmap: one gradient per cell", () => {
    withBoard();
    const c = stubCtx();
    const r = res(10);
    pinCard.drawCard(c.ctx, def(), r, env);
    expect(c.calls.arc).toBe(30);
    const h = stubCtx();
    pinCard.drawCard(h.ctx, def({ display: "heatmap" }), r, env);
    expect(h.calls.gradient).toBe(r.grid.filter((x) => x > 0).length);
    expect(h.calls.arc).toBeUndefined();
    const e = stubCtx();
    pinCard.drawCard(e.ctx, def({ display: "heatmap" }), res(0), env);
    expect(e.calls.gradient).toBeUndefined();
  });
  it("areas: drawn in draft and when revealed, not when open and hidden", () => {
    withBoard();
    const areas = [{ shape: "ellipse" as const, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { shape: "rect" as const, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }];
    const draft = stubCtx();
    pinCard.drawCard(draft.ctx, def({ correct: areas }), null, env);
    expect(draft.calls.ellipse).toBe(1);
    const open = stubCtx();
    pinCard.drawCard(open.ctx, def({ correct: areas }), res(3), env);
    expect(open.calls.ellipse).toBeUndefined();
    const shown = stubCtx();
    const d = def({ correct: areas, revealCorrect: true });
    pinCard.drawCard(shown.ctx, d, res(3, d), env);
    expect(shown.calls.ellipse).toBe(1);
    expect(shown.texts.join("|")).toMatch(/in the correct area/);
  });
  it("truncated results add 'showing N of M'", () => {
    const d = def({ maxPins: 10 });
    const r = aggregatePins(d, Array.from({ length: 70 }, (_, i) => ({ key: `k${String(i).padStart(3, "0")}`, env: { rev: 0, at: i, data: { pins: Array.from({ length: 10 }, (_, j) => ({ x: i / 70, y: j / 10 })) } } })));
    expect(pinNote(d, r)).toBe("700 pins · showing 600 of 700");
  });
  it("SVG: embeds the picture as a data URL and dots as circles; placeholder without bytes", () => {
    withBoard();
    const svg = pinCard.cardSvg(def(), res(4), env);
    expect(svg).toContain('href="data:image/png;base64,');
    expect(svg.match(/<circle /g)).toHaveLength(4);
    detach();
    withBoard(false);
    expect(pinCard.cardSvg(def(), null, env)).toContain(COPY.missing);
  });
  it("summary", () => {
    expect(pinCard.summary(def({ image: null }), null)).toBe(COPY.add);
    expect(pinCard.summary(def(), null)).toBe("No pins yet");
  });
});

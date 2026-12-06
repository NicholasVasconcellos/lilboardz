import { describe, expect, it } from "vitest";
import { getTheme, type BoardTheme } from "@open-board/schema";
import { drawHover, hoverAlpha, hoverPaint, HOVER_RING_ALPHA, HOVER_RING_WIDTH, type HoverPaint } from "./hover";
import { EFFECT_MIN_ZOOM } from "./effects";

/** A 2D context stand-in that logs method calls and property sets in order. */
function recorder() {
  const log: Array<[string, unknown]> = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) => (...args: unknown[]) => void log.push([String(k), args]),
    set: (_t, k, v) => {
      log.push([`=${String(k)}`, v]);
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log, names: () => log.map(([n]) => n) };
}

const node = { node: true, zoom: 1, motionOff: false };
const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
const opts = { alpha: 1, scale: 2, dpr: 2, w: 100, h: 100 };

describe("hoverPaint", () => {
  it("classic: default ring from canvasUi.selection, 1.5px, half alpha, no glow/shadow, no fade", () => {
    const c = getTheme("classic");
    expect(hoverPaint(c, node)).toEqual({
      ring: { color: c.canvasUi.selection, width: HOVER_RING_WIDTH, alpha: HOVER_RING_ALPHA }, glow: null, shadow: null, fadeMs: 0,
    });
  });

  it("glass node: ring + glow; non-node (arrow) gets ring only", () => {
    const g = getTheme("glass");
    const p = hoverPaint(g, node);
    expect(p.ring).toEqual({ ...g.hover!.ring!, alpha: 1 });
    expect(p.glow).toEqual(g.hover!.glow);
    expect(p.fadeMs).toBe(g.hover!.fadeMs);
    const a = hoverPaint(g, { ...node, node: false });
    expect(a.glow).toBeNull();
    expect(a.shadow).toBeNull();
    expect(a.ring).not.toBeNull();
  });

  it("zoomed out below EFFECT_MIN_ZOOM: no glow/shadow, ring stays", () => {
    const p = hoverPaint(getTheme("amorphous"), { ...node, zoom: EFFECT_MIN_ZOOM / 2 });
    expect(p.shadow).toBeNull();
    expect(p.glow).toBeNull();
    expect(p.ring).not.toBeNull();
  });

  it("reduced motion forces fadeMs 0 and keeps ring/glow/shadow", () => {
    const t = getTheme("3d");
    const p = hoverPaint(t, { ...node, motionOff: true });
    expect(p.fadeMs).toBe(0);
    expect(p.shadow).toEqual(t.hover!.shadow);
    expect(p.ring).not.toBeNull();
  });

  it("ring:null with effects gated off falls back to the default ring", () => {
    const t = { ...getTheme("classic"), hover: { ring: null, glow: { color: "#fff", blur: 10 } } } as BoardTheme;
    expect(hoverPaint(t, node).ring).toBeNull();
    expect(hoverPaint(t, { ...node, node: false }).ring).toEqual({ color: t.canvasUi.selection, width: HOVER_RING_WIDTH, alpha: HOVER_RING_ALPHA });
  });

  it("fade is clamped to 200ms", () => {
    const t = { ...getTheme("classic"), hover: { fadeMs: 9999 } } as BoardTheme;
    expect(hoverPaint(t, node).fadeMs).toBe(200);
  });
});

describe("hoverAlpha", () => {
  it("0 at t0, 0.5 halfway, 1 after, 1 when fadeMs 0", () => {
    expect(hoverAlpha(100, 100, 120)).toBe(0);
    expect(hoverAlpha(160, 100, 120)).toBe(0.5);
    expect(hoverAlpha(500, 100, 120)).toBe(1);
    expect(hoverAlpha(100, 100, 0)).toBe(1);
  });
});

describe("drawHover", () => {
  const full: HoverPaint = {
    ring: { color: "#00f", width: 1.5, alpha: 1 },
    glow: { color: "#0f0", blur: 10 },
    shadow: { color: "#000", x: 0, y: 4, blur: 8 },
    fadeMs: 0,
  };

  it("clips to outside before filling shadow/glow, then strokes the ring", () => {
    const r = recorder();
    drawHover(r.ctx, square, true, full, opts);
    const n = r.names();
    const iRect = n.indexOf("rect");
    const iClip = n.indexOf("clip");
    const iFill = n.indexOf("fill");
    const iStroke = n.indexOf("stroke");
    expect(iRect).toBeGreaterThanOrEqual(0);
    expect(iRect).toBeLessThan(iClip);
    expect(iClip).toBeLessThan(iFill);
    expect(iFill).toBeLessThan(iStroke);
    expect(r.log[iClip]![1]).toEqual(["evenodd"]);
    expect(n.filter((x) => x === "fill")).toHaveLength(3); // shadow, glow, then the interior cut
    expect(n.filter((x) => x === "save").length).toBe(n.filter((x) => x === "restore").length);
  });

  it("erases the nonzero interior inside the clip, so self-crossing outlines get no inner glow", () => {
    const r = recorder();
    const bowtie = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    drawHover(r.ctx, bowtie, true, full, opts);
    const n = r.names();
    const fills = n.flatMap((x, i) => (x === "fill" ? [i] : []));
    const cut = fills[fills.length - 1]!;
    expect(r.log[cut]![1]).toEqual(["nonzero"]);
    const iMode = r.log.findIndex(([k, v]) => k === "=globalCompositeOperation" && v === "destination-out");
    expect(iMode).toBeGreaterThan(fills[fills.length - 2]!);
    expect(iMode).toBeLessThan(cut);
    // The cut sits inside the clip's save/restore: the ring stroke is unaffected.
    const iRestore = n.indexOf("restore", cut);
    expect(iRestore).toBeLessThan(n.indexOf("stroke"));
  });

  it("scales blur and offsets by zoom and dpr", () => {
    const r = recorder();
    drawHover(r.ctx, square, true, full, opts);
    const sets = (k: string) => r.log.filter(([n]) => n === `=${k}`).map(([, v]) => v);
    expect(sets("shadowBlur")).toEqual([8 * 4, 10 * 4]);
    expect(sets("shadowOffsetY")).toEqual([4 * 4, 0]);
  });

  it("does nothing for fewer than 2 points", () => {
    const r = recorder();
    drawHover(r.ctx, [{ x: 0, y: 0 }], true, full, opts);
    expect(r.log).toHaveLength(0);
  });

  it("open paths are stroked without closePath and without effects", () => {
    const r = recorder();
    drawHover(r.ctx, square, false, full, opts);
    const n = r.names();
    expect(n).not.toContain("closePath");
    expect(n).not.toContain("clip");
    expect(n).not.toContain("fill");
    expect(n).toContain("stroke");
  });

  it("ring alpha multiplies the fade alpha", () => {
    const r = recorder();
    drawHover(r.ctx, square, true, { ...full, glow: null, shadow: null, ring: { color: "#00f", width: 1, alpha: 0.5 } }, { ...opts, alpha: 0.5 });
    const alphas = r.log.filter(([n]) => n === "=globalAlpha").map(([, v]) => v);
    expect(alphas).toEqual([0.5, 0.25]);
  });
});

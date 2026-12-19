/**
 * Pin card body (plan 11, 5.2): the picture with dots or a heatmap over it, and the correct
 * areas in draft or once revealed. Board data is drawn with drawImage / fillText or escaped
 * SVG, never as HTML.
 */
import {
  PIN_GRID, PIN_POINT_SCALE, type PinArea, type PinDef, type PinResults,
} from "@open-board/schema/engage";
import type { CardEnv, KindCanvasUI } from "../types";
import { pinBytes, pinImage } from "./boardImages";

/** Escape for SVG text and attributes (same rules as the board export; local to avoid an import cycle). */
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const esc = (s: string) =>
  s.replace(XML_INVALID, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
const n = (v: number) => (Math.round(v * 100) / 100).toString();
export const DOT_R = 7;
const RING = "#ffffff";
const OUTER = "rgba(0,0,0,0.35)";
const AREA = "#16a34a";

export const COPY = {
  add: "Add a picture",
  capturing: "Capturing the picture…",
  missing: "Picture missing",
  bad: "This picture can't be shown",
  loading: "Loading the picture…",
} as const;

/** Picture box: "contain" fit of the picture's aspect ratio inside the body. */
export function pictureBox(def: PinDef, env: { x: number; y: number; w: number; h: number }) {
  const ar = def.image ? def.image.w / def.image.h : 4 / 3;
  let w = env.w, h = w / ar;
  if (h > env.h) {
    h = env.h;
    w = h * ar;
  }
  return { x: env.x + (env.w - w) / 2, y: env.y + (env.h - h) / 2, w, h };
}

/** Footer-ish line drawn under the picture inside the body. */
export function pinNote(def: PinDef, s: PinResults | null): string {
  if (!s) return def.maxPins === 1 ? "1 pin per person" : `${def.maxPins} pins per person`;
  const parts = [s.pins === 1 ? "1 pin" : `${s.pins} pins`];
  if (s.truncated) parts.push(`showing ${s.points.length / 2} of ${s.pins}`);
  if (def.revealCorrect && s.correct) parts.push(`${s.correct.respondents} of ${s.respondents} in the correct area`);
  return parts.join(" · ");
}

const showAreas = (def: PinDef, s: PinResults | null) => def.correct.length > 0 && (s === null || def.revealCorrect);

function placeholder(def: PinDef): string {
  if (!def.image) return def.source?.type === "shapes" ? COPY.capturing : COPY.add;
  return COPY.missing;
}

/** Heat blobs: one per non-empty cell. */
export function heatCells(s: PinResults): Array<{ cx: number; cy: number; a: number }> {
  const max = Math.max(1, ...s.grid);
  const out: Array<{ cx: number; cy: number; a: number }> = [];
  s.grid.forEach((c, i) => {
    if (c > 0) out.push({ cx: ((i % PIN_GRID) + 0.5) / PIN_GRID, cy: (Math.floor(i / PIN_GRID) + 0.5) / PIN_GRID, a: 0.15 + (0.6 * c) / max });
  });
  return out;
}

function areaPath(ctx: CanvasRenderingContext2D, a: PinArea, b: { x: number; y: number; w: number; h: number }) {
  const x = b.x + a.x * b.w, y = b.y + a.y * b.h, w = a.w * b.w, h = a.h * b.h;
  ctx.beginPath();
  if (a.shape === "rect") ctx.rect(x, y, w, h);
  else ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
}

function hexA(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1]!, 16);
  return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a.toFixed(3)})`;
}

export const pinCard: KindCanvasUI<PinDef, PinResults> = {
  kind: "pin",
  drawCard(ctx, def, s, env) {
    const noteH = 18;
    const body = { x: env.x, y: env.y, w: env.w, h: Math.max(0, env.h - noteH) };
    const b = pictureBox(def, body);
    const pic = pinImage(def.image);
    if (pic.state === "ready") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.drawImage(pic.img, b.x, b.y, b.w, b.h);
    } else {
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = env.muted;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.restore();
      ctx.font = env.font(14);
      ctx.fillStyle = env.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pic.state === "loading" ? COPY.loading : pic.state === "bad" ? COPY.bad : placeholder(def), b.x + b.w / 2, b.y + b.h / 2);
    }
    if (s && def.display === "heatmap") {
      const r = (1.6 * Math.max(b.w, b.h)) / PIN_GRID;
      for (const c of heatCells(s)) {
        const x = b.x + c.cx * b.w, y = b.y + c.cy * b.h;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, hexA(env.accent, c.a));
        g.addColorStop(1, hexA(env.accent, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    } else if (s) {
      for (let i = 0; i + 1 < s.points.length; i += 2) {
        const x = b.x + (s.points[i]! / PIN_POINT_SCALE) * b.w, y = b.y + (s.points[i + 1]! / PIN_POINT_SCALE) * b.h;
        ctx.beginPath();
        ctx.arc(x, y, DOT_R + 1.5, 0, Math.PI * 2);
        ctx.fillStyle = OUTER;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, DOT_R + 0.5, 0, Math.PI * 2);
        ctx.fillStyle = RING;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, DOT_R - 1.5, 0, Math.PI * 2);
        ctx.fillStyle = hexA(env.accent, 0.85);
        ctx.fill();
      }
    }
    if (showAreas(def, s)) {
      for (const a of def.correct) {
        ctx.save();
        areaPath(ctx, a, b);
        ctx.lineWidth = 4;
        ctx.strokeStyle = RING;
        ctx.stroke();
        ctx.setLineDash([7, 5]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = AREA;
        ctx.stroke();
        ctx.restore();
        if (def.revealCorrect) {
          ctx.font = env.font(14, true);
          ctx.fillStyle = AREA;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText("✓", b.x + a.x * b.w + 3, b.y + a.y * b.h + 2);
        }
      }
    }
    ctx.font = env.font(12);
    ctx.fillStyle = env.muted;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(pinNote(def, s), env.x, env.y + env.h - noteH / 2);
  },
  cardSvg(def, s, env) {
    const noteH = 18;
    const b = pictureBox(def, { x: env.x, y: env.y, w: env.w, h: Math.max(0, env.h - noteH) });
    let out = "";
    const bytes = pinBytes(def.image);
    if (bytes && def.image) {
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      out += `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="#ffffff"/>`;
      out += `<image x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" preserveAspectRatio="none" href="data:${def.image.mime};base64,${btoa(bin)}"/>`;
    } else {
      out += `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="none" stroke="${esc(env.muted)}" stroke-width="1.5" stroke-dasharray="6 5"/>`;
      out += `<text x="${n(b.x + b.w / 2)}" y="${n(b.y + b.h / 2)}" font-size="14" fill="${esc(env.muted)}" text-anchor="middle" dominant-baseline="central">${esc(placeholder(def))}</text>`;
    }
    if (s) {
      // The heatmap exports as dots.
      for (let i = 0; i + 1 < s.points.length; i += 2) {
        const x = b.x + (s.points[i]! / PIN_POINT_SCALE) * b.w, y = b.y + (s.points[i + 1]! / PIN_POINT_SCALE) * b.h;
        out += `<circle cx="${n(x)}" cy="${n(y)}" r="${DOT_R}" fill="${esc(env.accent)}" fill-opacity="0.85" stroke="${RING}" stroke-width="2"/>`;
      }
    }
    if (showAreas(def, s)) {
      for (const a of def.correct) {
        const x = b.x + a.x * b.w, y = b.y + a.y * b.h, w = a.w * b.w, h = a.h * b.h;
        const shape = a.shape === "rect"
          ? (attrs: string) => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" ${attrs}/>`
          : (attrs: string) => `<ellipse cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${attrs}/>`;
        out += shape(`fill="none" stroke="${RING}" stroke-width="4"`) + shape(`fill="none" stroke="${AREA}" stroke-width="2" stroke-dasharray="7 5"`);
      }
    }
    out += `<text x="${n(env.x)}" y="${n(env.y + env.h - noteH / 2)}" font-size="12" fill="${esc(env.muted)}" dominant-baseline="central">${esc(pinNote(def, s))}</text>`;
    return out;
  },
  summary(def, s) {
    if (!def.image) return COPY.add;
    if (!s) return "No pins yet";
    return pinNote(def, s);
  },
};

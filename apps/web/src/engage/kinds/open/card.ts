/**
 * Open-ended card body (plan 03, 3.3 and 3.4): a wall of small sticky-colored cells.
 * Cells follow the board theme's sticky colors (PALETTE[def.color]); text drawn with
 * fillText / escaped SVG text only.
 */
import type { OpenDef, OpenResults } from "@open-board/schema/engage";
import { layoutText, measure } from "../../../app/engine/text";
import { cssFont, textStyleOf, type TextStyle } from "../../../app/engine/textStyle";
import { onThemeChange, PALETTE } from "../../../app/engine/theme";
import type { CardEnv, KindCanvasUI } from "../types";

export const CELL_W = 140;
export const CELL_GAP = 8;
export const GRID_CELL_H = 96;
const PAD = 8;
const FONT = 13;
const FOOT = 11;
const FOOT_H = 16;
const FLOW_LINES = 8;
const RADIUS = 6;
/** Below this on-screen cell width only filled cells are drawn. */
export const CELL_LOD_PX = 24;
const ELLIPSIS = "…";
export const EMPTY_TEXT = "Answers will show up here";
export const WAITING_TEXT = "Waiting for answers...";

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  lineHeight: number;
  name: string;
  likes: string;
}
export interface Wall {
  cells: Cell[];
  /** "+N more" when not every answer fits (or the snapshot held only part of them). */
  more: number;
}

const cellStyle = (): TextStyle => textStyleOf({}, "sticky");
const footStyle = (): TextStyle => textStyleOf({}, "geo");
/** XML-escape for SVG text and attributes (local: importing the export module would cycle back here). */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (v: number) => (Math.round(v * 100) / 100).toString();

/** Columns for a body width. */
export const columnsFor = (w: number) => Math.max(1, Math.floor((w + CELL_GAP) / (CELL_W + CELL_GAP)));

/** Cut lines to `max`, ending the last with an ellipsis that fits `w`. */
function clip(lines: string[], max: number, w: number, st: TextStyle): string[] {
  if (lines.length <= max) return lines;
  const out = lines.slice(0, max);
  let last = out[max - 1]!;
  while (last && measure(last + ELLIPSIS, FONT, st) > w) last = [...last].slice(0, -1).join("");
  out[max - 1] = last.trimEnd() + ELLIPSIS;
  return out;
}

let themeGen = 0;
onThemeChange(() => themeGen++);
const cache = new WeakMap<object, Map<string, Wall>>();

/** Cell boxes relative to the body's top left. Cached per results object, size and theme. */
export function layoutWall(def: OpenDef, r: OpenResults, w: number, h: number): Wall {
  const key = `${def.layout}|${def.likes}|${Math.round(w)}|${Math.round(h)}|${themeGen}`;
  let per = cache.get(r);
  const hit = per?.get(key);
  if (hit) return hit;
  let wall = place(def, r, w, h);
  // Not everything fits: leave room for the "+N more" pill under the cells.
  if (wall.more > 0) wall = place(def, r, w, h - MORE_ROOM);
  if (!per) cache.set(r, (per = new Map()));
  per.set(key, wall);
  return wall;
}

const MORE_ROOM = 26;

function place(def: OpenDef, r: OpenResults, w: number, h: number): Wall {
  const cols = columnsFor(w);
  const cw = (w - CELL_GAP * (cols - 1)) / cols;
  const st = cellStyle();
  const inner = Math.max(1, cw - PAD * 2);
  const heights = Array.from({ length: cols }, () => 0);
  const cells: Cell[] = [];
  for (const a of r.answers) {
    if (a.hidden) continue;
    const name = a.name ?? "";
    const likes = def.likes && a.likes > 0 ? `👍 ${a.likes}` : "";
    const foot = name || likes ? FOOT_H : 0;
    const l = layoutText(a.text, FONT, inner, st);
    let ch: number;
    let max: number;
    if (def.layout === "grid") {
      ch = GRID_CELL_H;
      max = Math.max(1, Math.floor((GRID_CELL_H - PAD * 2 - foot) / l.lineHeight));
    } else {
      max = Math.min(FLOW_LINES, l.lines.length);
      ch = PAD * 2 + max * l.lineHeight + foot;
    }
    // Grid fills row by row; flow puts each answer in the shortest column (left on a tie).
    let col = 0;
    if (def.layout === "grid") col = cells.length % cols;
    else for (let i = 1; i < cols; i++) if (heights[i]! < heights[col]!) col = i;
    const y = def.layout === "grid" ? Math.floor(cells.length / cols) * (GRID_CELL_H + CELL_GAP) : heights[col]!;
    if (y + ch > h) break; // stop at the first cell that does not fit
    cells.push({ x: col * (cw + CELL_GAP), y, w: cw, h: ch, lines: clip(l.lines, max, inner, st), lineHeight: l.lineHeight, name, likes });
    heights[col] = y + ch + CELL_GAP;
  }
  return { cells, more: Math.max(0, r.total - cells.length) };
}

function centered(ctx: CanvasRenderingContext2D, env: CardEnv, lines: Array<[string, number, boolean]>) {
  const total = lines.reduce((s, [, px]) => s + px * 1.4, 0);
  let y = env.y + (env.h - total) / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [t, px, bold] of lines) {
    ctx.font = env.font(px, bold);
    ctx.fillStyle = bold ? env.ink : env.muted;
    ctx.fillText(t, env.x + env.w / 2, y + (px * 1.4) / 2);
    y += px * 1.4;
  }
}

/** Three ghost cells and the empty hint (draft). */
function ghostBoxes(env: CardEnv) {
  const cols = Math.min(3, columnsFor(env.w));
  const cw = Math.min(CELL_W, (env.w - CELL_GAP * (cols - 1)) / cols);
  const total = cols * cw + CELL_GAP * (cols - 1);
  const h = Math.min(64, Math.max(0, env.h - 30));
  const x0 = env.x + (env.w - total) / 2;
  return { boxes: Array.from({ length: cols }, (_, i) => ({ x: x0 + i * (cw + CELL_GAP), y: env.y + 4, w: cw, h })), textY: env.y + 4 + h + 16 };
}

const countText = (r: OpenResults) => (r.total === 1 ? "1 answer" : `${r.total} answers`);

export const openCard: KindCanvasUI<OpenDef, OpenResults> = {
  kind: "open",
  drawCard(ctx, def, r, env) {
    if (!r) {
      const g = ghostBoxes(env);
      ctx.strokeStyle = env.muted;
      ctx.lineWidth = 1;
      for (const b of g.boxes) {
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, RADIUS);
        ctx.stroke();
      }
      ctx.font = env.font(13);
      ctx.fillStyle = env.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(EMPTY_TEXT, env.x + env.w / 2, g.textY);
      return;
    }
    if (r.masked) return centered(ctx, env, [[countText(r), 28, true], ["Hidden", 13, false]]);
    if (r.total === 0) return centered(ctx, env, [[WAITING_TEXT, 14, false]]);
    const wall = layoutWall(def, r, env.w, env.h);
    const sw = PALETTE[def.color];
    const text = env.zoom * (wall.cells[0]?.w ?? CELL_W) >= CELL_LOD_PX;
    const st = cellStyle();
    const fs = footStyle();
    for (const c of wall.cells) {
      const x = env.x + c.x, y = env.y + c.y;
      ctx.beginPath();
      ctx.roundRect(x, y, c.w, c.h, RADIUS);
      ctx.fillStyle = sw.note;
      ctx.fill();
      if (!text) continue;
      ctx.fillStyle = sw.noteText;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = cssFont(FONT, st);
      c.lines.forEach((line, i) => ctx.fillText(line, x + PAD, y + PAD + i * c.lineHeight + c.lineHeight / 2));
      if (c.name || c.likes) {
        ctx.font = cssFont(FOOT, fs);
        const fy = y + c.h - PAD - FOOT / 2;
        if (c.name) ctx.fillText(c.name, x + PAD, fy, Math.max(1, c.w - PAD * 3 - (c.likes ? 36 : 0)));
        if (c.likes) {
          ctx.textAlign = "right";
          ctx.fillText(c.likes, x + c.w - PAD, fy);
        }
      }
    }
    if (wall.more > 0) drawMore(ctx, env, wall.more);
  },
  cardSvg(def, r, env) {
    if (!r) {
      const g = ghostBoxes(env);
      return (
        g.boxes.map((b) => `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" rx="${RADIUS}" fill="none" stroke="${esc(env.muted)}"/>`).join("") +
        svgText(EMPTY_TEXT, env.x + env.w / 2, g.textY, 13, env.muted, "middle")
      );
    }
    if (r.masked) {
      return svgText(countText(r), env.x + env.w / 2, env.y + env.h / 2 - 10, 28, env.ink, "middle", true) + svgText("Hidden", env.x + env.w / 2, env.y + env.h / 2 + 18, 13, env.muted, "middle");
    }
    if (r.total === 0) return svgText(WAITING_TEXT, env.x + env.w / 2, env.y + env.h / 2, 14, env.muted, "middle");
    const wall = layoutWall(def, r, env.w, env.h);
    const sw = PALETTE[def.color];
    let out = "";
    for (const c of wall.cells) {
      const x = env.x + c.x, y = env.y + c.y;
      out += `<rect x="${n(x)}" y="${n(y)}" width="${n(c.w)}" height="${n(c.h)}" rx="${RADIUS}" fill="${esc(sw.note)}"/>`;
      c.lines.forEach((line, i) => (out += svgText(line, x + PAD, y + PAD + i * c.lineHeight + c.lineHeight / 2, FONT, sw.noteText, "start")));
      const fy = y + c.h - PAD - FOOT / 2;
      if (c.name) out += svgText(c.name, x + PAD, fy, FOOT, sw.noteText, "start");
      if (c.likes) out += svgText(c.likes, x + c.w - PAD, fy, FOOT, sw.noteText, "end");
    }
    if (wall.more > 0) {
      const t = `+${wall.more} more`;
      out += svgText(t, env.x + env.w, env.y + env.h - 9, 12, env.ink, "end", true);
    }
    return out;
  },
  summary(_def, r) {
    if (!r || r.total + r.hidden === 0) return "No answers yet";
    return countText(r) + (r.hidden ? `, ${r.hidden} hidden` : "");
  },
};

function drawMore(ctx: CanvasRenderingContext2D, env: CardEnv, more: number) {
  const t = `+${more} more`;
  ctx.font = env.font(12, true);
  const w = measure(t, 12, footStyle()) + 20;
  const x = env.x + env.w - w, y = env.y + env.h - 20;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 20, 10);
  ctx.fillStyle = env.accent;
  ctx.globalAlpha *= 0.15;
  ctx.fill();
  ctx.globalAlpha /= 0.15;
  ctx.fillStyle = env.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(t, x + w / 2, y + 10);
}

function svgText(t: string, x: number, y: number, px: number, color: string, anchor: "start" | "middle" | "end", bold = false): string {
  return `<text x="${n(x)}" y="${n(y)}" font-size="${px}"${bold ? ' font-weight="700"' : ""} fill="${esc(color)}" text-anchor="${anchor}" dominant-baseline="central">${esc(t)}</text>`;
}

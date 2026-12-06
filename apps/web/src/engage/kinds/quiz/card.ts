/**
 * Card bodies for `quiz` and `leaderboard` (plan 08, 3.1 and 3.2). One draw-op list per body
 * feeds both the canvas and the SVG export. Theme tokens only (player dots use the player's
 * validated presence color). Board text is drawn with fillText or escaped SVG text.
 *
 * The quiz card never marks a correct answer before the reveal: marks come from
 * `results.revealed`, not from the def (the board may be on a projector).
 */
import {
  LEADERBOARD_TOP, MAX_QUIZ_NAME, formatScore, quizLetter, type LeaderboardDef, type LeaderboardResults, type QuizDef, type QuizResults,
} from "@open-board/schema/engage";
import { cleanText } from "@open-board/schema/collab";
import { esc } from "../../../app/engine/export";
import { textStyleOf } from "../../../app/engine/textStyle";
import type { CardEnv, KindCanvasUI } from "../types";
import { fitText } from "../choice/card";

const HEX = /^#[0-9a-f]{6}$/i;
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const regular = () => textStyleOf({}, "geo");
const bold = () => textStyleOf({ bold: true }, "geo");

type Fill = "ink" | "muted" | "accent" | `#${string}`;
export type Op =
  | { t: "text"; x: number; y: number; s: string; px: number; fill: Fill; bold?: boolean; align?: "left" | "right" | "center" }
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: Fill; alpha?: number; stroke?: boolean }
  | { t: "dot"; x: number; y: number; r: number; fill: Fill };

/** "0:12" */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The line above the options. `now` is this tab's wall clock (drawing only). */
export function quizStatus(def: QuizDef, results: QuizResults | null, now: number): string {
  if (!results) return def.timeLimitSec === null ? "No time limit" : `${def.timeLimitSec} s${def.speedBonus ? ", speed bonus" : ""}`;
  if (results.closedAt === null) {
    const left = results.endsAt === null ? "No time limit" : clock(results.endsAt - now);
    return `${left} · ${results.answered} answered`;
  }
  if (results.revealed) return `${results.correctCount} of ${results.answered} correct`;
  return "Answers locked";
}

export function quizOps(def: QuizDef, results: QuizResults | null, box: { x: number; y: number; w: number; h: number }, now = Date.now()): Op[] {
  const ops: Op[] = [];
  const headPx = Math.max(11, Math.min(16, box.h * 0.07));
  const open = !!results && results.closedAt === null;
  ops.push({ t: "text", x: box.x, y: box.y + headPx / 2 + 2, s: quizStatus(def, results, now), px: open ? headPx * 1.2 : headPx, fill: open ? "accent" : "muted", bold: open });
  const top = box.y + headPx + 12;
  const count = def.options.length;
  const rowH = Math.max(22, Math.min(52, (box.y + box.h - top) / Math.max(1, count)));
  const px = Math.max(11, Math.min(18, rowH * 0.36));
  const showBars = !!results && results.closedAt !== null;
  const max = Math.max(1, ...(results?.counts ?? [0]));
  const fits = Math.max(1, Math.floor((box.y + box.h - top) / rowH));
  def.options.slice(0, fits).forEach((o, i) => {
    const y = top + i * rowH;
    const correct = !!results?.revealed && def.correct.includes(i);
    const chip = Math.min(rowH * 0.6, 24);
    const textMid = showBars ? y + (rowH - 10) / 2 : y + rowH / 2;
    ops.push({ t: "rect", x: box.x, y: textMid - chip / 2, w: chip, h: chip, fill: correct ? "accent" : "muted", alpha: correct ? 1 : 0.25 });
    ops.push({ t: "text", x: box.x + chip / 2, y: textMid, s: correct ? "✓" : quizLetter(i), px: px * 0.8, fill: "ink", bold: true, align: "center" });
    const value = showBars ? String(results!.counts[i] ?? 0) : "";
    const vw = value ? px * 2.2 : 0;
    const label = fitText(cleanText(o.text, 200), box.w - chip - 8 - vw, px, correct ? bold() : regular());
    ops.push({ t: "text", x: box.x + chip + 8, y: textMid, s: label, px, fill: "ink", bold: correct });
    if (value) ops.push({ t: "text", x: box.x + box.w, y: textMid, s: value, px, fill: "ink", bold: true, align: "right" });
    if (showBars) {
      const by = y + rowH - 8;
      const bx = box.x + chip + 8;
      const bw = box.w - chip - 8;
      const share = (results!.counts[i] ?? 0) / max;
      ops.push({ t: "rect", x: bx, y: by, w: bw, h: 6, fill: "muted", alpha: 0.2 });
      if (share > 0) {
        // Revealed: the correct answer is solid, the others hollow (not color alone).
        if (results!.revealed && !correct) ops.push({ t: "rect", x: bx, y: by, w: bw * share, h: 6, fill: "muted", stroke: true });
        else ops.push({ t: "rect", x: bx, y: by, w: bw * share, h: 6, fill: "accent" });
      }
    }
  });
  if (fits < count) ops.push({ t: "text", x: box.x, y: box.y + box.h - 8, s: `+${count - fits} more`, px: 11, fill: "muted" });
  return ops;
}

export function leaderboardOps(_def: LeaderboardDef, results: LeaderboardResults | null, box: { x: number; y: number; w: number; h: number }): Op[] {
  const ops: Op[] = [];
  if (!results || results.rows.length === 0) {
    ops.push({ t: "text", x: box.x + box.w / 2, y: box.y + box.h * 0.35, s: "🏆", px: Math.min(48, box.h * 0.2), fill: "ink", align: "center" });
    ops.push({ t: "text", x: box.x + box.w / 2, y: box.y + box.h * 0.6, s: "Scores appear after the first quiz is revealed.", px: 13, fill: "muted", align: "center" });
    return ops;
  }
  const footH = 22;
  const rowH = Math.max(20, Math.min(40, (box.h - footH) / LEADERBOARD_TOP));
  const fits = Math.max(1, Math.min(LEADERBOARD_TOP, Math.floor((box.h - footH) / rowH)));
  const px = Math.max(11, Math.min(18, rowH * 0.45));
  const rankW = px * 2;
  const pointsW = px * 4;
  results.rows.slice(0, fits).forEach((r, i) => {
    const mid = box.y + i * rowH + rowH / 2;
    ops.push({ t: "text", x: box.x + rankW - 6, y: mid, s: `${r.rank}.`, px, fill: "muted", bold: true, align: "right" });
    ops.push({ t: "dot", x: box.x + rankW + 6, y: mid, r: Math.min(6, px * 0.35), fill: r.color && HEX.test(r.color) ? (r.color as Fill) : "accent" });
    const name = fitText(cleanText(r.name, MAX_QUIZ_NAME) || "Player", box.w - rankW - 18 - pointsW, px, i === 0 ? bold() : regular());
    ops.push({ t: "text", x: box.x + rankW + 18, y: mid, s: name, px, fill: "ink", bold: r.rank === 1 });
    ops.push({ t: "text", x: box.x + box.w, y: mid, s: formatScore(r.points), px, fill: "ink", bold: true, align: "right" });
  });
  const pl = results.players === 1 ? "1 player" : `${results.players} players`;
  const qz = results.quizzes === 1 ? "1 quiz" : `${results.quizzes} quizzes`;
  ops.push({ t: "text", x: box.x, y: box.y + box.h - footH / 2, s: `${pl}, ${qz}`, px: 12, fill: "muted" });
  return ops;
}

const color = (f: Fill, env: CardEnv) => (f === "ink" ? env.ink : f === "muted" ? env.muted : f === "accent" ? env.accent : f);

export function drawOps(ctx: CanvasRenderingContext2D, ops: Op[], env: CardEnv) {
  ctx.textBaseline = "middle";
  for (const o of ops) {
    if (o.t === "text") {
      ctx.font = env.font(o.px, o.bold);
      ctx.fillStyle = color(o.fill, env);
      ctx.textAlign = o.align ?? "left";
      ctx.fillText(o.s, o.x, o.y);
    } else if (o.t === "rect") {
      const a = o.alpha ?? 1;
      ctx.globalAlpha *= a;
      if (o.stroke) {
        ctx.strokeStyle = color(o.fill, env);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(o.x, o.y, o.w, o.h);
      } else {
        ctx.fillStyle = color(o.fill, env);
        ctx.fillRect(o.x, o.y, o.w, o.h);
      }
      ctx.globalAlpha /= a;
    } else {
      ctx.fillStyle = color(o.fill, env);
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function svgOps(ops: Op[], env: CardEnv): string {
  let out = "";
  for (const o of ops) {
    const fill = esc(color(o.fill, env));
    if (o.t === "text") {
      const anchor = o.align === "right" ? ' text-anchor="end"' : o.align === "center" ? ' text-anchor="middle"' : "";
      out += `<text x="${n(o.x)}" y="${n(o.y)}" font-size="${n(o.px)}"${o.bold ? ' font-weight="700"' : ""}${anchor} fill="${fill}" dominant-baseline="central">${esc(o.s)}</text>`;
    } else if (o.t === "rect") {
      const a = o.alpha !== undefined && o.alpha !== 1 ? ` ${o.stroke ? "stroke" : "fill"}-opacity="${n(o.alpha)}"` : "";
      out += o.stroke
        ? `<rect x="${n(o.x)}" y="${n(o.y)}" width="${n(o.w)}" height="${n(o.h)}" fill="none" stroke="${fill}" stroke-width="1.5"${a}/>`
        : `<rect x="${n(o.x)}" y="${n(o.y)}" width="${n(o.w)}" height="${n(o.h)}" fill="${fill}"${a}/>`;
    } else {
      out += `<circle cx="${n(o.x)}" cy="${n(o.y)}" r="${n(o.r)}" fill="${fill}"/>`;
    }
  }
  return out;
}

export const quizCard: KindCanvasUI<QuizDef, QuizResults> = {
  kind: "quiz",
  drawCard: (ctx, def, results, env) => drawOps(ctx, quizOps(def, results, env), env),
  cardSvg: (def, results, env) => svgOps(quizOps(def, results, env), env),
  summary: (def, results) => (results ? quizStatus(def, results, Date.now()) : `${def.options.length} answers`),
};

export const leaderboardCard: KindCanvasUI<LeaderboardDef, LeaderboardResults> = {
  kind: "leaderboard",
  drawCard: (ctx, def, results, env) => drawOps(ctx, leaderboardOps(def, results, env), env),
  cardSvg: (def, results, env) => svgOps(leaderboardOps(def, results, env), env),
  summary: (_def, results) => {
    const top = results?.rows[0];
    return top ? `Leader: ${cleanText(top.name, MAX_QUIZ_NAME)} (${formatScore(top.points)})` : "No scores yet";
  },
};

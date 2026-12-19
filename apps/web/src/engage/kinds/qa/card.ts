/**
 * Q&A card body (plan 09, 3.2): "Now answering" block, then the live list in the card's
 * sort order with vote pills, "+ N more" when rows don't fit. Drawn on the canvas with
 * fillText and as escaped SVG text from one list of draw ops; never HTML.
 * Colors come from the card env (theme ink, accent, muted).
 */
import { QaResults, type QaDef, type QaRow } from "@open-board/schema/engage";
import { esc } from "../../../app/engine/export";
import { layoutText, measure } from "../../../app/engine/text";
import { textStyleOf, type TextStyle } from "../../../app/engine/textStyle";
import type { CardEnv, KindCanvasUI } from "../types";

export const QA_COPY = {
  placeholder: "Questions from the audience show here",
  empty: "No questions yet",
  hidden: "Questions are hidden",
  nowAnswering: "Now answering",
  anonymous: "Anonymous",
} as const;

const ELLIPSIS = "…";
const ROW_PX = 14;
const SMALL_PX = 11;
const CUR_MAX = 22;
const CUR_LINES = 6;
const ROW_LINES = 2;
const PILL_W = 44;
const PILL_H = 24;
const GAP = 8;
const n = (v: number) => (Math.round(v * 100) / 100).toString();

export type QaOp =
  | { t: "text"; x: number; y: number; px: number; bold: boolean; color: string; text: string; anchor?: "start" | "middle" }
  | { t: "rect"; x: number; y: number; w: number; h: number; r: number; fill?: string; alpha?: number; stroke?: string };

const reg = (): TextStyle => textStyleOf({}, "geo");
const bold = (): TextStyle => textStyleOf({ bold: true }, "geo");

/** Wrap and cut to `max` lines with an ellipsis on the last one. */
export function clampLines(text: string, px: number, w: number, max: number, st: TextStyle): string[] {
  const l = layoutText(text, px, Math.max(1, w), st);
  if (l.lines.length <= max) return l.lines;
  const lines = l.lines.slice(0, max);
  let last = lines[max - 1]!;
  while (last && measure(last + ELLIPSIS, px, st) > w) last = [...last].slice(0, -1).join("");
  lines[max - 1] = last.trimEnd() + ELLIPSIS;
  return lines;
}

const lh = (px: number) => Math.round(px * 1.3);

/** Settings that differ from the defaults, shown on a draft card. */
export function draftChips(def: QaDef): string[] {
  const out: string[] = [];
  if (def.moderation) out.push("Review on");
  if (!def.anonymous) out.push("Names on");
  if (!def.upvotes) out.push("Upvotes off");
  if (def.sort === "recent") out.push("Newest first");
  return out;
}

/** Layout model for the card body. Pure (measuring only); tests read it directly. */
export function qaCardOps(def: QaDef, results: QaResults | null, env: CardEnv): QaOp[] {
  const ops: QaOp[] = [];
  const { x, w } = env;
  let y = env.y;
  const bottom = env.y + env.h;
  const line = (text: string, px: number, color: string, isBold = false, anchor: "start" | "middle" = "start", lx = x) =>
    ops.push({ t: "text", x: anchor === "middle" ? x + w / 2 : lx, y, px, bold: isBold, color, text, anchor });

  if (!results) {
    y = env.y + env.h / 2 - lh(ROW_PX);
    for (const l of clampLines(QA_COPY.placeholder, ROW_PX, w, 2, reg())) {
      line(l, ROW_PX, env.muted, false, "middle");
      y += lh(ROW_PX);
    }
    const chips = draftChips(def);
    if (chips.length) {
      y += GAP;
      line(chips.join(" · "), SMALL_PX, env.muted, true, "middle");
    }
    return ops;
  }

  // "Now answering" block: up to 45% of the body.
  const cur = results.current;
  if (cur) {
    const maxH = env.h * 0.45;
    const inner = w - 2 * 12;
    let px = CUR_MAX;
    let lines: string[] = [];
    for (; px >= ROW_PX; px -= 2) {
      lines = layoutText(cur.text, px, inner, bold()).lines;
      if (lines.length <= CUR_LINES && 12 + lh(SMALL_PX) + lines.length * lh(px) + lh(SMALL_PX) + 12 <= maxH) break;
    }
    px = Math.max(px, ROW_PX);
    const room = Math.max(1, Math.floor((maxH - 24 - 2 * lh(SMALL_PX)) / lh(px)));
    lines = clampLines(cur.text, px, inner, Math.min(CUR_LINES, room), bold());
    const h = 12 + lh(SMALL_PX) + lines.length * lh(px) + lh(SMALL_PX) + 12;
    ops.push({ t: "rect", x, y, w, h, r: 10, fill: env.accent, alpha: 0.14, stroke: env.accent });
    y += 12 + lh(SMALL_PX) / 2;
    line(QA_COPY.nowAnswering.toUpperCase(), SMALL_PX, env.accent, true, "start", x + 12);
    y += lh(SMALL_PX) / 2 + lh(px) / 2;
    for (const l of lines) {
      line(l, px, env.ink, true, "start", x + 12);
      y += lh(px);
    }
    y += lh(SMALL_PX) / 2 - lh(px) / 2;
    const meta = [cur.name ?? QA_COPY.anonymous, def.upvotes ? `▲ ${cur.votes}` : ""].filter(Boolean).join(" · ");
    line(meta, SMALL_PX, env.muted, false, "start", x + 12);
    y = env.y + h + GAP * 1.5;
  }

  if (env.hidden) {
    y += lh(ROW_PX) / 2;
    line(QA_COPY.hidden, ROW_PX, env.muted, false, "middle");
    return ops;
  }

  const rows = results.live.filter((r) => r.id !== cur?.id);
  const liveTotal = results.counts.live - (cur ? 1 : 0);
  if (rows.length === 0) {
    y += lh(ROW_PX) / 2;
    line(QA_COPY.empty, ROW_PX, env.muted, false, "middle");
    return ops;
  }
  const textX = def.upvotes ? x + PILL_W + 10 : x;
  const textW = w - (textX - x);
  const moreH = lh(SMALL_PX) + GAP;
  let shown = 0;
  for (const r of rows) {
    const lines = rowLines(r, textW);
    const h = Math.max(def.upvotes ? PILL_H : 0, lines.length * lh(ROW_PX));
    const isLast = shown === rows.length - 1 && liveTotal <= rows.length;
    if (y + h + (isLast ? 0 : moreH) > bottom) break;
    if (def.upvotes) {
      ops.push({ t: "rect", x, y, w: PILL_W, h: PILL_H, r: PILL_H / 2, stroke: env.muted });
      ops.push({ t: "text", x: x + PILL_W / 2, y: y + PILL_H / 2, px: 12, bold: true, color: env.ink, text: `▲ ${r.votes}`, anchor: "middle" });
    }
    let ly = y + lh(ROW_PX) / 2 + (def.upvotes && lines.length === 1 ? (PILL_H - lh(ROW_PX)) / 2 : 0);
    for (const l of lines) {
      ops.push({ t: "text", x: textX, y: ly, px: ROW_PX, bold: false, color: env.ink, text: l });
      ly += lh(ROW_PX);
    }
    y += h + GAP;
    shown++;
  }
  const more = liveTotal - shown;
  if (more > 0 && y + lh(SMALL_PX) <= bottom + 1) {
    y += lh(SMALL_PX) / 2;
    line(`+ ${more} more`, SMALL_PX, env.muted, true);
  }
  return ops;
}

/** Row text: "question · name", 2 lines at most. */
function rowLines(r: QaRow, w: number): string[] {
  return clampLines(r.name ? `${r.text} · ${r.name}` : r.text, ROW_PX, w, ROW_LINES, reg());
}

/** Results parsed per object (the store hands out the same object until the next write). */
const parsed = new WeakMap<object, QaResults | null>();
function asResults(v: unknown): QaResults | null {
  if (!v || typeof v !== "object") return null;
  if (!parsed.has(v)) {
    const r = QaResults.safeParse(v);
    parsed.set(v, r.success ? r.data : null);
  }
  return parsed.get(v)!;
}

export function qaFooter(def: QaDef, results: QaResults | null): string {
  if (!results) return "";
  const c = results.counts;
  const parts = [`${c.total} ${c.total === 1 ? "question" : "questions"}`, `${c.answered} answered`, `${c.people} ${c.people === 1 ? "person" : "people"}`];
  if (def.moderation && c.pending > 0) parts.push(`${c.pending} waiting for review`);
  return parts.join(" · ");
}

export const qaCard: KindCanvasUI<QaDef, QaResults> = {
  kind: "qa",
  drawsHidden: true,
  drawCard(ctx, def, results, env) {
    for (const op of qaCardOps(def, asResults(results), env)) {
      if (op.t === "rect") {
        ctx.beginPath();
        ctx.roundRect(op.x, op.y, op.w, op.h, op.r);
        if (op.fill) {
          ctx.fillStyle = op.fill;
          const a = ctx.globalAlpha;
          ctx.globalAlpha = a * (op.alpha ?? 1);
          ctx.fill();
          ctx.globalAlpha = a;
        }
        if (op.stroke) {
          ctx.strokeStyle = op.stroke;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      } else {
        ctx.font = env.font(op.px, op.bold);
        ctx.fillStyle = op.color;
        ctx.textAlign = op.anchor === "middle" ? "center" : "left";
        ctx.textBaseline = "middle";
        ctx.fillText(op.text, op.x, op.y);
      }
    }
  },
  cardSvg(def, results, env) {
    return qaCardOps(def, asResults(results), env)
      .map((op) => {
        if (op.t === "rect") {
          return `<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" rx="${n(op.r)}"`
            + ` fill="${op.fill ? esc(op.fill) : "none"}"${op.fill && op.alpha !== undefined ? ` fill-opacity="${op.alpha}"` : ""}`
            + `${op.stroke ? ` stroke="${esc(op.stroke)}" stroke-width="1.2"` : ""}/>`;
        }
        const st = op.bold ? bold() : reg();
        return `<text x="${n(op.x)}" y="${n(op.y)}" font-size="${op.px}" font-family="${esc(st.family)}" font-weight="${st.weight}" fill="${esc(op.color)}"`
          + ` text-anchor="${op.anchor ?? "start"}" dominant-baseline="central">${esc(op.text)}</text>`;
      })
      .join("");
  },
  summary(def, results) {
    const r = asResults(results);
    if (!r) return "No questions yet";
    const head = `Q&A, ${r.counts.total} ${r.counts.total === 1 ? "question" : "questions"}`;
    return r.current ? `${head}, now answering: ${r.current.text}` : head + (def.moderation && r.counts.pending ? `, ${r.counts.pending} waiting for review` : "");
  },
  footer: qaFooter,
};

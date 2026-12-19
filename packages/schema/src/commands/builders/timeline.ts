import { TEXT_MAX } from "../consts";
import { normalizePlan, TEXT_H } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { list, p, reconcile } from "./util";

const MAX_ITEMS = 30;
const STEP = 220, DOT = 16, LABEL_W = 180, LABEL_GAP = 24;

export const timeline: CommandSpec = {
  name: "timeline",
  aliases: [],
  summary: "Timeline: an axis with a dot and a label per item",
  noun: "a timeline",
  params: [
    p.rest("items", TEXT_MAX, `item labels, up to ${MAX_ITEMS}`, ["Q1", "Q2", "Q3", "Q4"]),
    p.enum("orientation", ["horizontal", "vertical"], "axis direction", "horizontal", { h: "horizontal", v: "vertical" }, false),
  ],
  build(a, out) {
    const given = list(a.items).map((s) => s.trim()).filter(Boolean);
    const items = reconcile(undefined, given.length ? given : ["Q1", "Q2", "Q3", "Q4"], (i) => `Item ${i + 1}`, 4, out, MAX_ITEMS, "items");
    const vertical = a.orientation === "vertical";
    const len = items.length * STEP;
    const shapes: PlanShape[] = [];
    if (!vertical) {
      const axisY = LABEL_GAP + TEXT_H + 8;
      shapes.push({ ref: "axis", type: "arrow", x: 0, y: axisY, props: { start: { x: 0, y: 0 }, end: { x: len, y: 0 } } });
      items.forEach((text, i) => {
        const cx = STEP / 2 + i * STEP;
        shapes.push({ ref: `dot:${i}`, type: "geo", x: cx - DOT / 2, y: axisY - DOT / 2, props: { w: DOT, h: DOT, geo: "ellipse", fill: "solid" } });
        const y = i % 2 === 0 ? axisY - LABEL_GAP - TEXT_H : axisY + LABEL_GAP;
        shapes.push({ ref: `label:${i}`, type: "text", x: cx - LABEL_W / 2, y, props: { w: LABEL_W, autoSize: true, align: "middle", text } });
      });
    } else {
      const axisX = LABEL_W + LABEL_GAP;
      shapes.push({ ref: "axis", type: "arrow", x: axisX, y: 0, props: { start: { x: 0, y: 0 }, end: { x: 0, y: len } } });
      items.forEach((text, i) => {
        const cy = STEP / 2 + i * STEP;
        shapes.push({ ref: `dot:${i}`, type: "geo", x: axisX - DOT / 2, y: cy - DOT / 2, props: { w: DOT, h: DOT, geo: "ellipse", fill: "solid" } });
        const left = i % 2 === 0;
        shapes.push({
          ref: `label:${i}`, type: "text", x: left ? 0 : axisX + LABEL_GAP, y: cy - TEXT_H / 2,
          props: { w: LABEL_W, autoSize: true, align: left ? "end" : "start", text },
        });
      });
    }
    return normalizePlan({ shapes, links: [], select: shapes.map((s) => s.ref) });
  },
};

import { MAX_PLAN_SHAPES, STICKY, TEXT_MAX } from "../consts";
import { normalizePlan } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { list, num, p } from "./util";

const GAP = 20;

export const stickies: CommandSpec = {
  name: "stickies",
  aliases: ["notes"],
  summary: "One sticky note per item, in a grid",
  noun: "sticky notes",
  params: [
    p.rest("items", TEXT_MAX, "note texts (required)", [], "none: add at least one"),
    p.color("color", "note color (palette name or #rrggbb)"),
    p.int("cols", 1, 20, "columns", undefined, false, "about the square root of the item count"),
  ],
  build(a, out) {
    const items = list(a.items).map((s) => s.trim()).filter(Boolean);
    if (!items.length) out.errors.push({ start: 0, end: 0, param: "items", message: "items: add at least one note, e.g. #stickies Idea one, Idea two" });
    if (items.length > MAX_PLAN_SHAPES) out.errors.push({ start: 0, end: 0, param: "items", message: `items: at most ${MAX_PLAN_SHAPES}, got ${items.length}` });
    const kept = items.slice(0, MAX_PLAN_SHAPES);
    const cols = num(a.cols) ?? Math.min(20, Math.max(1, Math.ceil(Math.sqrt(kept.length))));
    const shapes: PlanShape[] = kept.map((text, i) => {
      const props: Record<string, unknown> = { w: STICKY, h: STICKY, text };
      if (typeof a.color === "string") props.color = a.color;
      return { ref: `note:${i}`, type: "sticky", x: (i % cols) * (STICKY + GAP), y: Math.floor(i / cols) * (STICKY + GAP), props };
    });
    return normalizePlan({ shapes, links: [], select: shapes.map((s) => s.ref) });
  },
};

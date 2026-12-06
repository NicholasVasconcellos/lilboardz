import { HEAD, MAX_LANES, PAD, STICKY, TEXT_MAX } from "../consts";
import { frameName, normalizePlan } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { list, num, p, reconcile, str } from "./util";

const COL_W = 248;
const COL_GAP = 16;
const CARD_GAP = 16;
const INSET = (COL_W - STICKY) / 2;

export const kanban: CommandSpec = {
  name: "kanban",
  aliases: ["board"],
  summary: "Kanban board: one column frame per stage",
  noun: "a kanban board",
  params: [
    p.rest("columns", TEXT_MAX, "column names", ["To do", "Doing", "Done"]),
    p.int("cards", 0, 10, "empty sticky notes per column", 0, false),
    p.color("color", "sticky note color (palette name or #rrggbb)"),
    p.text("title", TEXT_MAX, "name of the outer frame", "Kanban", false),
  ],
  build(a, out) {
    const given = list(a.columns);
    const names = reconcile(undefined, given.length ? given : ["To do", "Doing", "Done"], (i) => `Column ${i + 1}`, 3, out, MAX_LANES, "columns");
    const cards = num(a.cards) ?? 0;
    const colH = Math.max(520, HEAD + cards * (STICKY + CARD_GAP) + PAD);
    const n = names.length;
    const shapes: PlanShape[] = [
      { ref: "pool", type: "frame", x: 0, y: 0, props: { w: n * COL_W + (n - 1) * COL_GAP + 2 * PAD, h: HEAD + colH + PAD, name: frameName(str(a.title).trim() || "Kanban") } },
    ];
    names.forEach((name, i) => {
      const x = PAD + i * (COL_W + COL_GAP);
      shapes.push({ ref: `col:${i}`, parent: "pool", type: "frame", x, y: HEAD, props: { w: COL_W, h: colH, name: frameName(name) } });
      for (let j = 0; j < cards; j++) {
        const props: Record<string, unknown> = { w: STICKY, h: STICKY, text: "" };
        if (typeof a.color === "string") props.color = a.color;
        shapes.push({ ref: `card:${i}:${j}`, parent: `col:${i}`, type: "sticky", x: x + INSET, y: HEAD + HEAD + j * (STICKY + CARD_GAP), props });
      }
    });
    return normalizePlan({ shapes, links: [], select: ["pool"] });
  },
};

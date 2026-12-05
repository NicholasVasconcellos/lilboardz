import { HEAD, MAX_LANES, PAD, ROW_GUTTER, TEXT_MAX } from "../consts";
import { frameName, normalizePlan } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { list, num, p, reconcile, str } from "./util";

/** Row lanes are this tall; column lanes this wide. */
const ROW_H = 240;
const COL_W = 320;

export const swimlane: CommandSpec = {
  name: "swimlane",
  aliases: ["lanes", "swimlanes"],
  summary: "Swimlanes: lane frames inside an outer frame",
  noun: "swimlanes",
  params: [
    p.enum("orientation", ["horizontal", "vertical"], "lane direction: horizontal (rows) or vertical (columns)", "horizontal",
      { h: "horizontal", rows: "horizontal", row: "horizontal", v: "vertical", cols: "vertical", columns: "vertical", col: "vertical" }),
    p.int("lanes", 1, MAX_LANES, `how many lanes, 1-${MAX_LANES}`, undefined, true, "number of names, or 3"),
    p.rest("names", TEXT_MAX, "lane names", [], "Lane 1, Lane 2, …"),
    p.text("title", TEXT_MAX, "name of the outer frame", "Swimlanes", false),
    p.int("size", 200, 4000, "lane length", undefined, false, "960 for rows, 640 for columns"),
  ],
  build(a, out) {
    const vertical = a.orientation === "vertical";
    const names = reconcile(num(a.lanes), list(a.names), (i) => `Lane ${i + 1}`, 3, out, MAX_LANES);
    const size = num(a.size) ?? (vertical ? 640 : 960);
    const n = names.length;
    const shapes: PlanShape[] = [];
    const laneW = vertical ? COL_W : size;
    const laneH = vertical ? size : ROW_H;
    const innerW = vertical ? n * COL_W : size;
    const innerH = vertical ? size : n * ROW_H + Math.max(0, n - 1) * ROW_GUTTER;
    shapes.push({ ref: "pool", type: "frame", x: 0, y: 0, props: { w: innerW + 2 * PAD, h: HEAD + innerH + PAD, name: frameName(str(a.title).trim() || "Swimlanes") } });
    names.forEach((name, i) => {
      shapes.push({
        ref: `lane:${i}`, parent: "pool", type: "frame",
        x: PAD + (vertical ? i * COL_W : 0),
        y: HEAD + (vertical ? 0 : i * (ROW_H + ROW_GUTTER)),
        props: { w: laneW, h: laneH, name: frameName(name) },
      });
    });
    return normalizePlan({ shapes, links: [], select: ["pool"] });
  },
};

import { HEAD, PAD, ROW_GUTTER, TEXT_MAX } from "../consts";
import { frameName, normalizePlan, TEXT_H } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { list, num, p, str } from "./util";

const QUADRANTS = ["Quick wins", "Big bets", "Fill-ins", "Time sinks"];
const LABEL_W = 180, LABEL_GAP = 20;

export const matrix: CommandSpec = {
  name: "matrix",
  aliases: ["2x2", "quadrant"],
  summary: "2×2 matrix: four quadrant frames with axis labels",
  noun: "a matrix",
  params: [
    p.text("x", TEXT_MAX, "horizontal axis label", "Effort"),
    p.text("y", TEXT_MAX, "vertical axis label", "Impact"),
    p.rest("quadrants", TEXT_MAX, "quadrant names, row by row (up to 4)", QUADRANTS),
    p.int("size", 200, 2000, "quadrant size", 400, false),
  ],
  build(a, out) {
    const given = list(a.quadrants).map((s) => s.trim());
    if (given.length > 4) {
      const extra = given.length - 4;
      out.warnings.push({ start: 0, end: 0, param: "quadrants", message: `${extra} extra ${extra === 1 ? "name" : "names"} ignored` });
    }
    const names = QUADRANTS.map((d, i) => given[i] || d);
    const size = num(a.size) ?? 400;
    const x = str(a.x, "Effort").trim() || "Effort", y = str(a.y, "Impact").trim() || "Impact";
    const ox = LABEL_W + LABEL_GAP;
    const poolW = 2 * size + 2 * PAD, poolH = HEAD + 2 * size + ROW_GUTTER + PAD;
    const shapes: PlanShape[] = [{ ref: "pool", type: "frame", x: ox, y: 0, props: { w: poolW, h: poolH, name: frameName(`${y} / ${x}`) } }];
    names.forEach((name, i) => {
      const r = Math.floor(i / 2), c = i % 2;
      shapes.push({ ref: `q:${i}`, parent: "pool", type: "frame", x: ox + PAD + c * size, y: HEAD + r * (size + ROW_GUTTER), props: { w: size, h: size, name: frameName(name) } });
    });
    shapes.push({ ref: "xlabel", type: "text", x: ox + poolW / 2 - LABEL_W / 2, y: poolH + LABEL_GAP, props: { w: LABEL_W, autoSize: true, align: "middle", text: `${x} →` } });
    shapes.push({ ref: "ylabel", type: "text", x: 0, y: poolH / 2 - TEXT_H / 2, props: { w: LABEL_W, autoSize: true, align: "end", text: `${y} ↑` } });
    return normalizePlan({ shapes, links: [], select: ["pool", "xlabel", "ylabel"] });
  },
};

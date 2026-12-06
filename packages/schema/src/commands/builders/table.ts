import { HEAD, PAD, TEXT_MAX } from "../consts";
import { normalizePlan } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { list, num, p, reconcile } from "./util";

const ROW_H = 48;
const MAX_COLS = 10;

export const table: CommandSpec = {
  name: "table",
  aliases: [],
  summary: "Table: a frame of rectangles laid edge to edge, header row on top",
  noun: "a table",
  params: [
    p.int("rows", 1, 20, "rows including the header row, 1-20", 3),
    p.int("cols", 1, MAX_COLS, `columns, 1-${MAX_COLS}`, undefined, true, "number of headers, or 3"),
    p.rest("headers", TEXT_MAX, "header row texts", []),
    p.int("cell", 60, 400, "cell width", 160, false),
  ],
  build(a, out) {
    const rows = num(a.rows) ?? 3;
    const headers = reconcile(num(a.cols), list(a.headers), () => "", 3, out, MAX_COLS, "headers");
    const cols = headers.length;
    const cw = num(a.cell) ?? 160;
    const shapes: PlanShape[] = [
      { ref: "table", type: "frame", x: 0, y: 0, props: { w: cols * cw + 2 * PAD, h: HEAD + rows * ROW_H + PAD, name: "Table" } },
    ];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const props: Record<string, unknown> = { w: cw, h: ROW_H, geo: "rectangle", text: r === 0 ? headers[c]! : "" };
        if (r === 0) Object.assign(props, { fill: "solid", bold: true });
        shapes.push({ ref: `cell:${r}:${c}`, parent: "table", type: "geo", x: PAD + c * cw, y: HEAD + r * ROW_H, props });
      }
    }
    return normalizePlan({ shapes, links: [], select: ["table"] });
  },
};

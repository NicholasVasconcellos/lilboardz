import { MAX_PLAN_SHAPES, STICKY } from "../consts";
import { normalizePlan } from "../plan";
import type { CommandSpec, PlanShape } from "../types";
import { num, p, str } from "./util";

/** Plan kind -> geo kind (undefined: the adapter's default node). */
export const GEO_OF: Record<string, string | undefined> = { rect: "rectangle", ellipse: "ellipse", diamond: "diamond", node: undefined };

/** A one-cell shape of `kind` ("sticky" or a geo kind), w/h for geo cells. */
export function cell(ref: string, kind: string, x: number, y: number, w: number, h: number, text = ""): PlanShape {
  if (kind === "sticky") return { ref, type: "sticky", x, y, props: { w: STICKY, h: STICKY, text } };
  const props: Record<string, unknown> = { w, h, text };
  const geo = GEO_OF[kind];
  if (geo) props.geo = geo;
  return { ref, type: "geo", x, y, props };
}

export const grid: CommandSpec = {
  name: "grid",
  aliases: [],
  summary: "Grid of empty sticky notes or shapes",
  noun: "a grid",
  params: [
    p.int("rows", 1, 20, "rows, 1-20", 3),
    p.int("cols", 1, 20, "columns, 1-20", 3),
    p.enum("kind", ["sticky", "rect", "ellipse", "diamond", "node"], "what each cell is", "sticky", { rectangle: "rect", note: "sticky", circle: "ellipse" }),
    p.int("gap", 0, 400, "space between cells", 20, false),
  ],
  build(a, out) {
    const rows = num(a.rows) ?? 3, cols = num(a.cols) ?? 3;
    const kind = str(a.kind, "sticky");
    const gap = num(a.gap) ?? 20;
    if (rows * cols > MAX_PLAN_SHAPES) {
      out.errors.push({ start: 0, end: 0, param: "rows", message: `rows × cols: at most ${MAX_PLAN_SHAPES} cells, got ${rows * cols}` });
      return normalizePlan({ shapes: [], links: [], select: [] });
    }
    const w = kind === "sticky" ? STICKY : 160, h = kind === "sticky" ? STICKY : 100;
    const shapes: PlanShape[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) shapes.push(cell(`cell:${r}:${c}`, kind, c * (w + gap), r * (h + gap), w, h));
    return normalizePlan({ shapes, links: [], select: shapes.map((s) => s.ref) });
  },
};

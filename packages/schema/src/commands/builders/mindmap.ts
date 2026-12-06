import { TEXT_MAX } from "../consts";
import { normalizePlan } from "../plan";
import type { CommandSpec, PlanLink, PlanShape } from "../types";
import { list, p, reconcile, str } from "./util";

const MAX_BRANCHES = 24;
const ROOT_W = 200, ROOT_H = 100;
const BR_W = 160, BR_H = 60, BR_GAP = 24, REACH = 120;

export const mindmap: CommandSpec = {
  name: "mindmap",
  aliases: ["mind"],
  summary: "Mind map: a central topic with branches left and right",
  noun: "a mind map",
  params: [
    p.text("root", TEXT_MAX, "the central topic", "Topic"),
    p.rest("branches", TEXT_MAX, `branch texts, up to ${MAX_BRANCHES}`, []),
  ],
  build(a, out) {
    const given = list(a.branches).map((s) => s.trim()).filter(Boolean);
    const branches = given.length ? reconcile(undefined, given, () => "", 0, out, MAX_BRANCHES, "branches") : [];
    const shapes: PlanShape[] = [{ ref: "root", type: "geo", x: 0, y: 0, props: { w: ROOT_W, h: ROOT_H, geo: "ellipse", text: str(a.root, "Topic") } }];
    const links: PlanLink[] = [];
    const right = Math.ceil(branches.length / 2);
    const column = (items: string[], offset: number, side: "right" | "left") => {
      const total = items.length * BR_H + Math.max(0, items.length - 1) * BR_GAP;
      const y0 = ROOT_H / 2 - total / 2;
      items.forEach((text, j) => {
        const i = offset + j;
        const x = side === "right" ? ROOT_W + REACH : -REACH - BR_W;
        shapes.push({ ref: `branch:${i}`, type: "geo", x, y: y0 + j * (BR_H + BR_GAP), props: { w: BR_W, h: BR_H, geo: "rectangle", text } });
        links.push({ from: "root", to: `branch:${i}`, fromSide: side, toSide: side === "right" ? "left" : "right", props: { kind: "curved" } });
      });
    };
    column(branches.slice(0, right), 0, "right");
    column(branches.slice(right), right, "left");
    return normalizePlan({ shapes, links, select: shapes.map((s) => s.ref) });
  },
};

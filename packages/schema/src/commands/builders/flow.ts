import { GAP, STICKY, TEXT_MAX } from "../consts";
import { normalizePlan } from "../plan";
import type { ConnectionSide } from "../../index";
import type { CommandSpec, PlanLink, PlanShape } from "../types";
import { cell } from "./grid";
import { list, p, reconcile, str } from "./util";

const MAX_STEPS = 50;
const NODE_W = 160, NODE_H = 80;

export const DIRS: Record<string, { dx: number; dy: number; from: ConnectionSide; to: ConnectionSide }> = {
  right: { dx: 1, dy: 0, from: "right", to: "left" },
  left: { dx: -1, dy: 0, from: "left", to: "right" },
  down: { dx: 0, dy: 1, from: "bottom", to: "top" },
  up: { dx: 0, dy: -1, from: "top", to: "bottom" },
};

export const flow: CommandSpec = {
  name: "flow",
  aliases: ["chain"],
  summary: "Flow: steps in a line joined by arrows",
  noun: "a flow",
  params: [
    p.enum("direction", ["right", "down", "left", "up"], "which way the flow runs", "right", { r: "right", d: "down", l: "left", u: "up", horizontal: "right", vertical: "down" }),
    p.rest("steps", TEXT_MAX, `step texts, up to ${MAX_STEPS}`, ["Start", "Step", "End"]),
    p.enum("kind", ["node", "rect", "ellipse", "diamond", "sticky", "flow"], "shape of each step (flow: ellipse ends, rectangles between)", "node", { rectangle: "rect", note: "sticky", circle: "ellipse" }, false),
  ],
  build(a, out) {
    const given = list(a.steps);
    const steps = reconcile(undefined, given.length ? given : ["Start", "Step", "End"], (i) => `Step ${i + 1}`, 3, out, MAX_STEPS, "steps");
    const d = DIRS[str(a.direction, "right")] ?? DIRS.right!;
    const kind = str(a.kind, "node");
    const w = kind === "sticky" ? STICKY : NODE_W, h = kind === "sticky" ? STICKY : NODE_H;
    const shapes: PlanShape[] = steps.map((text, i) => {
      const k = kind === "flow" ? (i === 0 || i === steps.length - 1 ? "ellipse" : "rect") : kind;
      return cell(`step:${i}`, k, d.dx * i * (w + GAP), d.dy * i * (h + GAP), w, h, text);
    });
    const links: PlanLink[] = [];
    for (let i = 1; i < steps.length; i++) links.push({ from: `step:${i - 1}`, to: `step:${i}`, fromSide: d.from, toSide: d.to });
    return normalizePlan({ shapes, links, select: shapes.map((s) => s.ref) });
  },
};

import type { ShapeRecord, ShapeOf } from "@open-board/schema";
import type { Box, Vec } from "./camera";
import {
  boundsOfPoints, boxCenter, boxContainsPoint, boxCorners, distToPolyline, ellipsePolygon,
  pointInPolygon, polyIntersectsBox, rotateAround,
} from "./geom";
import { arrowRoute } from "./arrows";
import { layoutText, measure } from "./text";
import { DRAW_SIZE, STROKE_WIDTH } from "./theme";
import { fontSizeOf, textStyleOf } from "./textStyle";

export interface ShapeGeom {
  /** Page-space box before rotation. */
  box: Box;
  rotation: number;
  /** Page-space outline (rotated). Closed polygon unless `closed` is false. */
  outline: Vec[];
  closed: boolean;
  /** Arrows only: the drawn route (outline holds just the two ends). */
  path?: Vec[];
  /** Axis-aligned page bounds of the outline (plus stroke). */
  bounds: Box;
}

export interface ArrowEnds {
  a: Vec;
  b: Vec;
}

export type ArrowResolver = (s: ShapeOf<"arrow">) => ArrowEnds;

export const TEXT_PAD = 4;

export function textLayoutFor(s: ShapeOf<"text">) {
  const size = fontSizeOf("text", s.props);
  const t = s.props.text || " ";
  return layoutText(t, size, s.props.autoSize ? Infinity : Math.max(1, s.props.w - TEXT_PAD * 2), textStyleOf(s.props));
}

export function textBox(s: ShapeOf<"text">): Box {
  const l = textLayoutFor(s);
  const w = s.props.autoSize ? Math.max(l.width + TEXT_PAD * 2, fontSizeOf("text", s.props)) : s.props.w;
  return { x: s.x, y: s.y, w, h: l.height + TEXT_PAD * 2 };
}

export function drawPoints(s: ShapeOf<"draw">): Vec[] {
  return s.props.points.map(([x, y]) => ({ x: s.x + x, y: s.y + y }));
}

/** Regular polygon with `n` corners, first corner at the top, stretched to the box. */
function regular(b: Box, n: number, rot = -Math.PI / 2): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i * Math.PI * 2) / n;
    out.push({ x: b.x + b.w / 2 + (Math.cos(a) * b.w) / 2, y: b.y + b.h / 2 + (Math.sin(a) * b.h) / 2 });
  }
  return out;
}

/** Corner points for polygon geo kinds (null for curved ones: ellipse, rounded). */
export function geoPoints(geo: string, b: Box): Vec[] | null {
  const { x, y, w, h } = b;
  const P = (px: number, py: number) => ({ x: x + px * w, y: y + py * h });
  switch (geo) {
    case "triangle":
      return [P(0.5, 0), P(1, 1), P(0, 1)];
    case "diamond":
      return [P(0.5, 0), P(1, 0.5), P(0.5, 1), P(0, 0.5)];
    case "parallelogram":
      return [P(0.25, 0), P(1, 0), P(0.75, 1), P(0, 1)];
    case "trapezoid":
      return [P(0.2, 0), P(0.8, 0), P(1, 1), P(0, 1)];
    case "hexagon":
      return [P(0.25, 0), P(0.75, 0), P(1, 0.5), P(0.75, 1), P(0.25, 1), P(0, 0.5)];
    case "pentagon":
      return regular(b, 5);
    case "octagon":
      return regular(b, 8, -Math.PI / 2 + Math.PI / 8);
    case "star": {
      const out: Vec[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.4 : 1;
        out.push({ x: x + w / 2 + (Math.cos(a) * w * r) / 2, y: y + h / 2 + 0.05 * h + (Math.sin(a) * h * r) / 2 });
      }
      return out;
    }
    case "cross":
      return [P(0.33, 0), P(0.67, 0), P(0.67, 0.33), P(1, 0.33), P(1, 0.67), P(0.67, 0.67), P(0.67, 1), P(0.33, 1), P(0.33, 0.67), P(0, 0.67), P(0, 0.33), P(0.33, 0.33)];
    case "arrow-right":
      return [P(0, 0.25), P(0.6, 0.25), P(0.6, 0), P(1, 0.5), P(0.6, 1), P(0.6, 0.75), P(0, 0.75)];
    case "arrow-left":
      return [P(1, 0.25), P(0.4, 0.25), P(0.4, 0), P(0, 0.5), P(0.4, 1), P(0.4, 0.75), P(1, 0.75)];
    case "speech":
      return [P(0, 0), P(1, 0), P(1, 0.8), P(0.4, 0.8), P(0.18, 1), P(0.22, 0.8), P(0, 0.8)];
    default:
      return null;
  }
}

export function geoPolygon(geo: string, b: Box): Vec[] {
  const pts = geoPoints(geo, b);
  if (pts) return pts;
  switch (geo) {
    case "ellipse":
      return ellipsePolygon(b);
    case "triangle":
      return [{ x: b.x + b.w / 2, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
    case "diamond":
      return [
        { x: b.x + b.w / 2, y: b.y }, { x: b.x + b.w, y: b.y + b.h / 2 },
        { x: b.x + b.w / 2, y: b.y + b.h }, { x: b.x, y: b.y + b.h / 2 },
      ];
    default:
      return boxCorners(b);
  }
}

function strokePad(s: ShapeRecord): number {
  switch (s.type) {
    case "geo":
      return s.props.strokeWidth ?? STROKE_WIDTH[s.props.size];
    case "arrow":
      return STROKE_WIDTH[s.props.size] + 12;
    case "draw":
      return DRAW_SIZE[s.props.size];
    case "sticky":
      return 8; // shadow
    case "emoji":
      return s.props.sticker ? 8 : 0;
    default:
      return 0;
  }
}

export function computeGeom(s: ShapeRecord, resolveArrow: ArrowResolver): ShapeGeom {
  let box: Box;
  let outline: Vec[];
  let closed = true;
  let path: Vec[] | undefined;
  const rotation = s.type === "arrow" || s.type === "frame" ? 0 : s.rotation;
  switch (s.type) {
    case "sticky":
    case "frame":
    case "icon":
    case "emoji":
    case "gif":
      box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
      outline = boxCorners(box);
      break;
    case "geo":
      box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
      outline = geoPolygon(s.props.geo, box);
      break;
    case "text":
      box = textBox(s);
      outline = boxCorners(box);
      break;
    case "arrow": {
      const { a, b } = resolveArrow(s);
      outline = [a, b];
      path = arrowRoute(s.props.kind, a, b, s.props.bend);
      closed = false;
      box = boundsOfPoints(path);
      break;
    }
    case "draw": {
      outline = drawPoints(s);
      closed = false;
      box = boundsOfPoints(outline);
      break;
    }
  }
  if (rotation) {
    const c = boxCenter(box);
    outline = outline.map((p) => rotateAround(p, c, rotation));
  }
  const pad = strokePad(s);
  const ob = boundsOfPoints(path ?? outline);
  const bounds = { x: ob.x - pad, y: ob.y - pad, w: ob.w + pad * 2, h: ob.h + pad * 2 };
  return path ? { box, rotation, outline, closed, bounds, path } : { box, rotation, outline, closed, bounds };
}

/** Frame title, kept at constant screen size. */
export const FRAME_LABEL_PX = 12;
export function frameLabelBox(s: ShapeOf<"frame">, zoom: number): Box {
  const fs = FRAME_LABEL_PX / zoom;
  const w = Math.min(s.props.w, measure(s.props.name || "Frame", fs) + 8 / zoom);
  return { x: s.x, y: s.y - fs * 1.9, w: Math.max(w, 40 / zoom), h: fs * 1.7 };
}

export function hitShape(s: ShapeRecord, g: ShapeGeom, p: Vec, margin: number, zoom: number): boolean {
  switch (s.type) {
    case "frame":
      return boxContainsPoint(frameLabelBox(s, zoom), p) || distToPolyline(p, g.outline, true) <= margin;
    case "arrow":
      return distToPolyline(p, g.path ?? g.outline) <= margin + STROKE_WIDTH[s.props.size] / 2;
    case "draw":
      return distToPolyline(p, g.outline) <= margin + DRAW_SIZE[s.props.size] / 2;
    default:
      return pointInPolygon(p, g.outline) || distToPolyline(p, g.outline, true) <= margin;
  }
}

/** Frames are only marquee-selected when fully inside. */
export function shapeTouchesBox(s: ShapeRecord, g: ShapeGeom, b: Box): boolean {
  if (s.type === "frame") {
    return g.box.x >= b.x && g.box.y >= b.y && g.box.x + g.box.w <= b.x + b.w && g.box.y + g.box.h <= b.y + b.h;
  }
  return polyIntersectsBox(g.path ?? g.outline, b, g.closed);
}

export const canRotate = (s: ShapeRecord) => s.type !== "frame" && s.type !== "arrow";
/** Media shapes keep their aspect ratio when resized. */
export const keepsAspect = (s: ShapeRecord) => s.type === "emoji" || s.type === "gif";
export const hasText = (s: ShapeRecord) => s.type === "sticky" || s.type === "text" || s.type === "geo";

import { embedKeepsAspect, type ShapeRecord, type ShapeOf } from "@open-board/schema";
import { hitOutline } from "@open-board/shapes";
import type { Box, Vec } from "./camera";
import {
  boundsOfPoints, boxCenter, boxContainsPoint, boxCorners, distToPolyline,
  pointInPolygon, polyIntersectsBox, rotateAround,
} from "./geom";
import { elbowLayout, lanesToPage, manualRouteFits, routeFromLanes, type ElbowBoxes } from "@open-board/schema";
import { arrowRoute } from "./arrows";
import { layoutText, measure } from "./text";
import { DRAW_SIZE, STROKE_WIDTH } from "./theme";
import { fontSizeOf, FRAME_TITLE, frameTitleScale, textStyleOf } from "./textStyle";

export interface ShapeGeom {
  /** Page-space box before rotation. */
  box: Box;
  rotation: number;
  /** Page-space outline (rotated). Closed polygon unless `closed` is false. */
  outline: Vec[];
  closed: boolean;
  /** Arrows only: the drawn route (outline holds just the two ends). */
  path?: Vec[];
  /** The shape's own outline when `outline` is the theme's drawn one (rounded / wobbly): connections snap to it. */
  baseOutline?: Vec[];
  /** Arrows only: outward directions of bound ends (see `ArrowEnds`). */
  ends?: { da?: Vec; db?: Vec; boxes?: ElbowBoxes };
  /** Elbow arrows only: the segment the bend handle moves, and which coordinate bend shifts. */
  bendSeg?: number;
  bendAxis?: "x" | "y";
  /** Axis-aligned page bounds of the outline (plus stroke). */
  bounds: Box;
}

export interface ArrowEnds {
  a: Vec;
  b: Vec;
  /** Outward axis direction at a bound start / end (elbow routing). */
  da?: Vec;
  db?: Vec;
  /** Bound shapes' page bounds, so elbow routes can go around them. */
  boxes?: ElbowBoxes;
}

export type ArrowResolver = (s: ShapeOf<"arrow">) => ArrowEnds;

export const TEXT_PAD = 4;

export function textLayoutFor(s: ShapeOf<"text">) {
  const size = fontSizeOf("text", s.props);
  const t = s.props.text || " ";
  return layoutText(t, size, s.props.autoSize ? Infinity : Math.max(1, s.props.w - TEXT_PAD * 2), textStyleOf(s.props, "text"));
}

export function textBox(s: ShapeOf<"text">): Box {
  const l = textLayoutFor(s);
  const w = s.props.autoSize ? Math.max(l.width + TEXT_PAD * 2, fontSizeOf("text", s.props)) : s.props.w;
  return { x: s.x, y: s.y, w, h: l.height + TEXT_PAD * 2 };
}

export function drawPoints(s: ShapeOf<"draw">): Vec[] {
  return s.props.points.map(([x, y]) => ({ x: s.x + x, y: s.y + y }));
}

/** Page-space outline of a geo shape (from the shape registry). */
export function geoPolygon(geo: string, b: Box, flipX = false, flipY = false): Vec[] {
  return hitOutline(geo, b.w, b.h, flipX, flipY).map((p) => ({ x: b.x + p.x, y: b.y + p.y }));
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
  let ends: ShapeGeom["ends"];
  let bendSeg: number | undefined;
  let bendAxis: ShapeGeom["bendAxis"];
  const rotation = s.type === "arrow" || s.type === "frame" || s.type === "embed" || s.type === "activity" || s.type === "joincard" ? 0 : s.rotation;
  switch (s.type) {
    case "sticky":
    case "frame":
    case "icon":
    case "emoji":
    case "gif":
    case "embed":
    case "activity":
    case "joincard":
      box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
      outline = boxCorners(box);
      break;
    case "geo":
      box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
      outline = geoPolygon(s.props.geo, box, !!s.props.flipX, !!s.props.flipY);
      break;
    case "text":
      box = textBox(s);
      outline = boxCorners(box);
      break;
    case "arrow": {
      const { a, b, da, db, boxes } = resolveArrow(s);
      outline = [a, b];
      ends = { da, db, boxes };
      const manual = s.props.kind === "elbow" && s.props.route && manualRouteFits(s.props.route, da, db) ? s.props.route : null;
      if (manual) {
        // Hand-edited: lanes stay put (relative to the arrow), ends stretch to the shapes.
        path = routeFromLanes(a, b, lanesToPage(manual, { x: s.x, y: s.y }));
        bendSeg = -1;
        bendAxis = "x";
      } else if (s.props.kind === "elbow") {
        const layout = elbowLayout(a, b, s.props.bend, da, db, boxes);
        path = layout.route;
        bendSeg = layout.seg;
        bendAxis = layout.axis;
      } else path = arrowRoute(s.props.kind, a, b, s.props.bend);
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
  if (!path) return { box, rotation, outline, closed, bounds };
  const g: ShapeGeom = { box, rotation, outline, closed, bounds, path };
  if (ends && (ends.da || ends.db)) g.ends = ends;
  if (bendSeg !== undefined) {
    g.bendSeg = bendSeg;
    g.bendAxis = bendAxis;
  }
  return g;
}

/** Frame title, kept at constant screen size. */
export const FRAME_LABEL_PX = 12;
/** Frame name font size in page px at `zoom` (screen-constant, scaled by the theme's title). */
export const frameLabelPx = (zoom: number) => (FRAME_LABEL_PX * frameTitleScale()) / zoom;
export function frameLabelBox(s: ShapeOf<"frame">, zoom: number): Box {
  const fs = frameLabelPx(zoom);
  const w = Math.min(s.props.w, measure(s.props.name || "Frame", fs, FRAME_TITLE) + 8 / zoom);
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

/** Shapes that never rotate (no rotation handle, no turn commands). */
export const noRotate = (s: ShapeRecord) => s.type === "frame" || s.type === "arrow" || s.type === "embed" || s.type === "activity" || s.type === "joincard";
export const canRotate = (s: ShapeRecord) => !noRotate(s);
/** Media shapes (and video embeds) keep their aspect ratio when resized. */
export const keepsAspect = (s: ShapeRecord) =>
  s.type === "emoji" || s.type === "gif" || (s.type === "embed" && embedKeepsAspect(s.props.source.provider));
export const hasText = (s: ShapeRecord) => s.type === "sticky" || s.type === "text" || s.type === "geo";

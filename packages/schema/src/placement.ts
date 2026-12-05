/**
 * Where the "next" shape goes when building a flow (app fast build, hover dots,
 * MCP add_next_shape/build_flow). Pure math, no runtime deps.
 *
 * chain: beside `src` in `dir`; if taken, step further the same way.
 * fork:  first child in the chain spot; later children keep the same distance
 *        from src and stack on the cross axis (down for left/right, right for
 *        top/bottom) into the first free slot.
 */
import type { ConnectionSide } from "./index";

export interface PlaceBox { x: number; y: number; w: number; h: number }
export type PlaceMode = "chain" | "fork";
export interface PlaceOptions {
  /** Default "chain". */
  mode?: PlaceMode;
  /** Default PLACE_GAP. */
  gap?: number;
  /** Size of the new box. Default: src's size. */
  size?: { w: number; h: number };
}

export const PLACE_GAP = 80;
export const PLACE_CHAIN_STEPS = 10;
export const PLACE_FORK_SLOTS = 20;

const UNIT: Record<ConnectionSide, readonly [number, number]> = {
  top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0],
};

/** Strict overlap: boxes that only touch do not overlap. */
export function boxesOverlap(a: PlaceBox, b: PlaceBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function dims(src: PlaceBox, opts?: PlaceOptions) {
  const s = opts?.size ?? src;
  return { w: s.w, h: s.h, g: opts?.gap ?? PLACE_GAP };
}

/** First candidate slot: beside src in dir, centred on the cross axis. */
export function placeBase(src: PlaceBox, dir: ConnectionSide, opts?: PlaceOptions): PlaceBox {
  const { w, h, g } = dims(src, opts);
  const cx = src.x + (src.w - w) / 2, cy = src.y + (src.h - h) / 2;
  switch (dir) {
    case "right": return { x: src.x + src.w + g, y: cy, w, h };
    case "left": return { x: src.x - g - w, y: cy, w, h };
    case "bottom": return { x: cx, y: src.y + src.h + g, w, h };
    case "top": return { x: cx, y: src.y - g - h, w, h };
  }
}

function chainStep(src: PlaceBox, dir: ConnectionSide, opts?: PlaceOptions): [number, number] {
  const { w, h, g } = dims(src, opts);
  const [ux, uy] = UNIT[dir];
  return [ux * (w + g), uy * (h + g)];
}

function forkStep(src: PlaceBox, dir: ConnectionSide, opts?: PlaceOptions): [number, number] {
  const { w, h, g } = dims(src, opts);
  return dir === "left" || dir === "right" ? [0, h + g / 2] : [w + g / 2, 0];
}

const shift = (b: PlaceBox, [dx, dy]: [number, number], k: number): PlaceBox => ({ ...b, x: b.x + dx * k, y: b.y + dy * k });
const free = (b: PlaceBox, occupied: readonly PlaceBox[]) => !occupied.some((o) => boxesOverlap(o, b));

function placeChain(src: PlaceBox, dir: ConnectionSide, occupied: readonly PlaceBox[], opts?: PlaceOptions): PlaceBox {
  const base = placeBase(src, dir, opts);
  const step = chainStep(src, dir, opts);
  let box = base;
  for (let i = 0; i < PLACE_CHAIN_STEPS; i++) {
    if (free(box, occupied)) return box;
    box = shift(base, step, i + 1);
  }
  return box;
}

/** Where the next shape goes. `occupied` = boxes that block (caller leaves out src, arrows, frames). */
export function placeNext(src: PlaceBox, dir: ConnectionSide, occupied: readonly PlaceBox[], opts?: PlaceOptions): PlaceBox {
  if ((opts?.mode ?? "chain") === "chain") return placeChain(src, dir, occupied, opts);
  const base = placeBase(src, dir, opts);
  const step = forkStep(src, dir, opts);
  for (let k = 0; k < PLACE_FORK_SLOTS; k++) {
    const slot = shift(base, step, k);
    if (free(slot, occupied)) return slot;
  }
  return placeChain(src, dir, occupied, opts);
}

function union(a: PlaceBox, b: PlaceBox): PlaceBox {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Bounding box of every slot placeNext can return, for one spatial query. */
export function placeReach(src: PlaceBox, dir: ConnectionSide, opts?: PlaceOptions): PlaceBox {
  const base = placeBase(src, dir, opts);
  let r = union(base, shift(base, chainStep(src, dir, opts), PLACE_CHAIN_STEPS));
  if (opts?.mode === "fork") r = union(r, shift(base, forkStep(src, dir, opts), PLACE_FORK_SLOTS - 1));
  return r;
}

/** The single candidate overlapping the base slot, or null if there are zero or several. */
export function slotNeighbor<T extends PlaceBox>(src: PlaceBox, dir: ConnectionSide, candidates: readonly T[], opts?: PlaceOptions): T | null {
  const base = placeBase(src, dir, opts);
  const hits = candidates.filter((c) => boxesOverlap(c, base));
  return hits.length === 1 ? hits[0]! : null;
}

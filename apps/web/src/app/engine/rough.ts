/**
 * Hand-drawn (rough.js) outlines and arrow shafts for themes with a `rough`
 * token. Only strokes are roughened; fills stay the clean path.
 *
 * Speed: rough output is generated once per shape and cached as an SVG path
 * string in shape-local coords (origin = shape x/y, or the arrow's first point),
 * so moving or panning reuses it; only a resize/reshape regenerates that one
 * shape. The seed comes from the shape id, so a shape never jitters between
 * frames, peers or exports. Far zoomed out, callers draw plain paths instead.
 */
import rough from "roughjs";
import { onShapesChanged, type Ops } from "@open-board/shapes";
import type { Vec } from "./camera";
import { ACTIVE_THEME, onThemeChange } from "./theme";

/** Below this zoom, plain paths are drawn (the wobble is invisible anyway). */
export const ROUGH_MIN_ZOOM = 0.3;
export const ROUGH_CACHE_MAX = 4000;

type Gen = ReturnType<typeof rough.generator>;
let gen: Gen | null = null;
const generator = () => (gen ??= rough.generator());

/** Stable non-zero seed from a shape id (rough treats 0 as "random"). */
export function roughSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 1) || 1;
}

/** True when the active theme draws rough strokes at this zoom (`force`: exports ignore zoom). */
export function roughActive(zoom: number, force = false): boolean {
  return !!ACTIVE_THEME.rough && (force || zoom >= ROUGH_MIN_ZOOM);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** SVG path data for path ops (M/L/C/Z), unchanged coords. */
export function opsToD(ops: Ops): string {
  let d = "";
  for (const o of ops) {
    if (o[0] === "Z") d += "Z";
    else d += o[0] + o.slice(1).map((v) => r2(v as number)).join(" ");
  }
  return d;
}

/** Rounded rectangle at the origin as SVG path data. */
export function roundedRectD(w: number, h: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (!r) return `M0 0L${r2(w)} 0L${r2(w)} ${r2(h)}L0 ${r2(h)}Z`;
  const k = r * 0.5523;
  return [
    `M${r2(r)} 0`, `L${r2(w - r)} 0`, `C${r2(w - r + k)} 0 ${r2(w)} ${r2(r - k)} ${r2(w)} ${r2(r)}`,
    `L${r2(w)} ${r2(h - r)}`, `C${r2(w)} ${r2(h - r + k)} ${r2(w - r + k)} ${r2(h)} ${r2(w - r)} ${r2(h)}`,
    `L${r2(r)} ${r2(h)}`, `C${r2(r - k)} ${r2(h)} 0 ${r2(h - r + k)} 0 ${r2(h - r)}`,
    `L0 ${r2(r)}`, `C0 ${r2(r - k)} ${r2(r - k)} 0 ${r2(r)} 0`, "Z",
  ].join("");
}

/** What to roughen: SVG path data, or a polyline (optionally smoothed into a curve). */
export type RoughSource = { d: string } | { points: Vec[]; curve: boolean };

const cache = new Map<string, { d: string; path?: Path2D; slot: string }>();
/** Latest cache key per shape outline (`kind|id`): a resize or reshape replaces the old sketch instead of piling up entries. */
const slots = new Map<string, string>();
const slotOf = (key: string) => key.split("|", 2).join("|");
let builds = 0;
/** Number of rough generations so far (tests). */
export const roughBuilds = () => builds;
/** Number of cached rough outlines (tests). */
export const roughCacheSize = () => cache.size;
export function clearRoughCache() {
  cache.clear();
  slots.clear();
}
onThemeChange(clearRoughCache);
// A (re)registered shape pack can change a geo kind's outline under the same id.
onShapesChanged(clearRoughCache);

function entry(key: string, seed: number, build: () => RoughSource) {
  const t = ACTIVE_THEME.rough ?? { roughness: 0.45, bowing: 0.25 };
  const k = `${key}|${t.roughness}|${t.bowing}`;
  let e = cache.get(k);
  if (e) {
    // LRU: most recently used last.
    cache.delete(k);
    cache.set(k, e);
    return e;
  }
  const slot = slotOf(key);
  const prev = slots.get(slot);
  if (prev !== undefined) cache.delete(prev);
  if (cache.size >= ROUGH_CACHE_MAX) {
    let n = Math.ceil(ROUGH_CACHE_MAX / 10);
    for (const [old, v] of cache) {
      cache.delete(old);
      if (slots.get(v.slot) === old) slots.delete(v.slot);
      if (--n <= 0) break;
    }
  }
  builds++;
  const g = generator();
  const opts = { roughness: t.roughness, bowing: t.bowing, seed, preserveVertices: true, disableMultiStroke: true };
  const src = build();
  let drawable;
  if ("d" in src) drawable = g.path(src.d, opts);
  else {
    const pts = src.points.map((p) => [p.x, p.y] as [number, number]);
    if (src.curve && pts.length > 2) {
      drawable = g.curve(pts, opts);
      pinCurveEnds(drawable.sets, pts[0]!, pts[pts.length - 1]!);
    } else drawable = g.linearPath(pts, opts);
  }
  const d = drawable.sets.filter((s) => s.type === "path").map((s) => g.opsToPath(s, 2)).join("");
  e = { d, slot };
  cache.set(k, e);
  slots.set(slot, k);
  return e;
}

/** rough's curve() ignores preserveVertices: pin its ends to the route ends so they meet the arrowheads. */
function pinCurveEnds(sets: Array<{ type: string; ops: Array<{ op: string; data: number[] }> }>, a: [number, number], b: [number, number]) {
  for (const set of sets) {
    if (set.type !== "path" || set.ops.length < 2) continue;
    const first = set.ops[0]!;
    const last = set.ops[set.ops.length - 1]!;
    if (first.op === "move") first.data = [a[0], a[1]];
    if (last.op !== "move" && last.data.length >= 2) last.data = [...last.data.slice(0, -2), b[0], b[1]];
  }
}

/** Rough SVG path data (local coords) for a cache key; `build` runs only on a miss. */
export function roughD(key: string, id: string, build: () => RoughSource): string {
  return entry(key, roughSeed(id), build).d;
}

/** Same as roughD, as a cached Path2D (local coords: draw under ctx.translate). */
export function roughPath(key: string, id: string, build: () => RoughSource): Path2D {
  const e = entry(key, roughSeed(id), build);
  return (e.path ??= new Path2D(e.d));
}

/** Curved arrow routes are dense polylines; a few points are enough for a smooth rough curve. */
export function decimate(points: Vec[], max = 12): Vec[] {
  if (points.length <= max) return points;
  const out: Vec[] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.round((i * (points.length - 1)) / (max - 1))]!);
  return out;
}

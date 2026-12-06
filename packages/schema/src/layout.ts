/**
 * Shared layout math for arranging a selection: align, distribute, tidy up
 * (grid) and auto-layout (layered flow along arrows). Used by the app's
 * commands and the MCP server, so both write identical numbers.
 *
 * Pure and deterministic: no randomness, no clock, no imports from ./index.
 * Every *Moves function returns one move per unit, in input order, rounded to
 * 2 decimals.
 */

export interface LayoutBox { x: number; y: number; w: number; h: number }
export interface LayoutUnit { id: string; box: LayoutBox }
export interface LayoutMove { id: string; dx: number; dy: number }
export type AlignKind = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type LayoutAxis = "x" | "y";
export type LayoutDirection = "right" | "down";
export type LayoutSide = "top" | "right" | "bottom" | "left";

export const ALIGN_KINDS: readonly AlignKind[] = ["left", "center", "right", "top", "middle", "bottom"];
export const LAYOUT_RANK_GAP = 80;
export const LAYOUT_NODE_GAP = 40;
export const TIDY_GAP = { min: 16, max: 120, fallback: 40 } as const;

const r2 = (v: number) => {
  const n = Math.round(v * 100) / 100;
  return n === 0 ? 0 : n;
};
const move = (id: string, dx: number, dy: number): LayoutMove => ({ id, dx: r2(dx), dy: r2(dy) });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Min / max of a list without spreading it into arguments (no stack limit on huge lists). */
const minOf = (vs: readonly number[]) => vs.reduce((a, v) => (v < a ? v : a), Infinity);
const maxOf = (vs: readonly number[]) => vs.reduce((a, v) => (v > a ? v : a), -Infinity);

/** Axis-aligned box of `box` rotated by `rotation` (radians) around its center. */
export function rotatedAabb(box: LayoutBox, rotation: number): LayoutBox {
  if (!rotation) return box;
  const c = Math.abs(Math.cos(rotation)), s = Math.abs(Math.sin(rotation));
  const w = box.w * c + box.h * s, h = box.w * s + box.h * c;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function union(boxes: readonly LayoutBox[]): LayoutBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------
export interface LayoutItem {
  id: string;
  /** Already rotated: pass rotatedAabb(box, rotation). */
  box: LayoutBox;
  parentId: string;
  /** Parent chain, nearest first (parentId, its parent, ...). Defaults to [parentId]. */
  ancestorIds?: readonly string[];
  locked: boolean;
  groupId: string | null;
  /** Arrow with at least one bound end. */
  boundArrow: boolean;
}
export interface UnitSet {
  units: LayoutUnit[];
  /** Unit id -> ids that take the unit's move (the unit itself, or the group's members). */
  members: Map<string, string[]>;
  /** Input ids that are not part of any unit because they are locked or bound arrows. */
  skipped: string[];
}

/**
 * What moves as one item: locked shapes and bound arrows are skipped, shapes
 * inside a selected (unlocked) frame, at any depth, travel with it, a group is
 * one block unless the whole selection is that one group. Unit id = first
 * member id; units keep input order.
 */
export function collectUnits(items: readonly LayoutItem[]): UnitSet {
  // Selected shapes that move and so carry everything inside them.
  const carriers = new Set(items.filter((i) => !i.locked && !i.boundArrow).map((i) => i.id));
  const skipped: string[] = [];
  const order: string[] = [];
  const byKey = new Map<string, LayoutItem[]>();
  for (const it of items) {
    if (it.locked) { skipped.push(it.id); continue; }
    if ((it.ancestorIds ?? [it.parentId]).some((a) => carriers.has(a))) continue;
    if (it.boundArrow) { skipped.push(it.id); continue; }
    const key = it.groupId ? `g:${it.groupId}` : `s:${it.id}`;
    const list = byKey.get(key);
    if (list) list.push(it);
    else { byKey.set(key, [it]); order.push(key); }
  }
  const units: LayoutUnit[] = [];
  const members = new Map<string, string[]>();
  const single = (it: LayoutItem) => {
    units.push({ id: it.id, box: it.box });
    members.set(it.id, [it.id]);
  };
  if (order.length === 1) {
    // One group (or one shape): arrange its members individually.
    for (const it of byKey.get(order[0]!)!) single(it);
  } else {
    for (const key of order) {
      const list = byKey.get(key)!;
      if (list.length === 1) { single(list[0]!); continue; }
      const id = list[0]!.id;
      units.push({ id, box: union(list.map((i) => i.box)) });
      members.set(id, list.map((i) => i.id));
    }
  }
  return { units, members, skipped };
}

// ---------------------------------------------------------------------
// Align and distribute
// ---------------------------------------------------------------------
export function alignMoves(units: readonly LayoutUnit[], kind: AlignKind): LayoutMove[] {
  if (units.length < 2) return [];
  const all = union(units.map((u) => u.box));
  return units.map(({ id, box: b }) => {
    switch (kind) {
      case "left": return move(id, all.x - b.x, 0);
      case "center": return move(id, all.x + all.w / 2 - (b.x + b.w / 2), 0);
      case "right": return move(id, all.x + all.w - (b.x + b.w), 0);
      case "top": return move(id, 0, all.y - b.y);
      case "middle": return move(id, 0, all.y + all.h / 2 - (b.y + b.h / 2));
      case "bottom": return move(id, 0, all.y + all.h - (b.y + b.h));
    }
  });
}

/** Equal gaps between units along `axis`, keeping the outermost two in place. */
export function distributeMoves(units: readonly LayoutUnit[], axis: LayoutAxis): LayoutMove[] {
  if (units.length < 3) return [];
  const pos = (b: LayoutBox) => (axis === "x" ? b.x : b.y);
  const len = (b: LayoutBox) => (axis === "x" ? b.w : b.h);
  const items = units.map((u, i) => ({ u, i }));
  items.sort((p, q) => pos(p.u.box) + len(p.u.box) / 2 - (pos(q.u.box) + len(q.u.box) / 2) || p.i - q.i);
  const first = items[0]!.u.box;
  const last = items[items.length - 1]!.u.box;
  const span = pos(last) + len(last) - pos(first);
  const total = items.reduce((a, it) => a + len(it.u.box), 0);
  const gap = (span - total) / (items.length - 1);
  const d = new Array<number>(units.length).fill(0);
  let cursor = pos(first);
  for (const { u, i } of items) {
    d[i] = cursor - pos(u.box);
    cursor += len(u.box) + gap;
  }
  return units.map((u, i) => (axis === "x" ? move(u.id, d[i]!, 0) : move(u.id, 0, d[i]!)));
}

// ---------------------------------------------------------------------
// Tidy up
// ---------------------------------------------------------------------
function lowerMedian(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)]!;
}

/**
 * Snap units into a grid: rows and columns detected from where they are now,
 * reading order kept, the typical existing gap reused, union top-left fixed.
 */
export function tidyMoves(units: readonly LayoutUnit[], opts: { gap?: number; cols?: number } = {}): LayoutMove[] {
  const n = units.length;
  if (n < 2) return [];
  const idx = units.map((u, i) => ({ u, i, b: u.box }));
  const cy = (b: LayoutBox) => b.y + b.h / 2;
  const cx = (b: LayoutBox) => b.x + b.w / 2;
  const sorted = [...idx].sort((p, q) => cy(p.b) - cy(q.b) || cx(p.b) - cx(q.b) || p.i - q.i);

  // 1. Rows: an item can join a row while its center is above the bottom of the
  // row's first item, or it overlaps that item vertically by at least half the
  // smaller height (a tall item top-aligned with a short one). Measuring from the first
  // item, not the growing row, stops a staircase of items from chaining into one row.
  // Of the rows it can join, it takes the one it overlaps most (the upper one on a tie),
  // so a tall item beside a column of small ones lands the same whichever side it is on.
  const rows: Array<typeof idx> = [];
  const maxH = maxOf(units.map((x) => x.box.h));
  for (const it of sorted) {
    let best: (typeof idx) | null = null;
    let bestScore = -Infinity;
    // Rows start in center order, so scan back only while a first item could reach this one.
    for (let k = rows.length - 1; k >= 0; k--) {
      const row = rows[k]!;
      const first = row[0]!.b;
      if (cy(first) + maxH / 2 <= it.b.y) break;
      const overlap = Math.min(it.b.y + it.b.h, first.y + first.h) - Math.max(it.b.y, first.y);
      const minH = Math.min(it.b.h, first.h);
      if (cy(it.b) >= first.y + first.h && overlap < 0.5 * minH) continue;
      const score = minH > 0 ? overlap / minH : overlap;
      if (score >= bestScore) { best = row; bestScore = score; }
    }
    if (best) best.push(it);
    else rows.push([it]);
  }
  // 2. Each row left to right.
  for (const row of rows) row.sort((p, q) => p.b.x - q.b.x || p.i - q.i);

  // 3. Gap.
  const hGaps: number[] = [];
  for (const row of rows) {
    for (let k = 1; k < row.length; k++) {
      const g = row[k]!.b.x - (row[k - 1]!.b.x + row[k - 1]!.b.w);
      if (g > 0) hGaps.push(g);
    }
  }
  const vGaps: number[] = [];
  for (let k = 1; k < rows.length; k++) {
    const bottom = maxOf(rows[k - 1]!.map((it) => it.b.y + it.b.h));
    const top = minOf(rows[k]!.map((it) => it.b.y));
    if (top - bottom > 0) vGaps.push(top - bottom);
  }
  let gap: number;
  if (opts.gap !== undefined && Number.isFinite(opts.gap)) gap = clamp(opts.gap, 0, 1000);
  else {
    const m = lowerMedian([...hGaps, ...vGaps]);
    gap = Math.round(clamp(m ?? TIDY_GAP.fallback, TIDY_GAP.min, TIDY_GAP.max));
  }

  // 4. Grid shape.
  const lens = rows.map((r) => r.length);
  const ragged = rows.length > 1 && maxOf(lens) / minOf(lens) > 2;
  const pile = rows.length === 1 && n > 3 && hGaps.length === 0;
  const colsOpt = opts.cols !== undefined && Number.isFinite(opts.cols) ? clamp(Math.round(opts.cols), 1, 100) : undefined;
  let grid: Array<typeof idx> = rows;
  if (colsOpt !== undefined || ragged || pile) {
    const cols = colsOpt ?? Math.ceil(Math.sqrt(n));
    const flat = rows.flat();
    grid = [];
    for (let k = 0; k < flat.length; k += cols) grid.push(flat.slice(k, k + cols));
  }

  // 5. Cells.
  const colW: number[] = [];
  const rowH: number[] = [];
  grid.forEach((row, r) => row.forEach((it, c) => {
    colW[c] = Math.max(colW[c] ?? 0, it.b.w);
    rowH[r] = Math.max(rowH[r] ?? 0, it.b.h);
  }));
  const origin = union(units.map((u) => u.box));
  const colX: number[] = [];
  let x = origin.x;
  for (let c = 0; c < colW.length; c++) { colX[c] = x; x += colW[c]! + gap; }
  const out = new Array<LayoutMove>(n);
  let y = origin.y;
  grid.forEach((row, r) => {
    row.forEach((it, c) => { out[it.i] = move(it.u.id, colX[c]! - it.b.x, y - it.b.y); });
    y += rowH[r]! + gap;
  });
  return out;
}

// ---------------------------------------------------------------------
// Auto-layout (layered flow along edges)
// ---------------------------------------------------------------------
export interface LayoutEdge { from: string; to: string }
export interface FlowLayout {
  moves: LayoutMove[];
  /** Layer of every unit that has at least one edge. Units without edges are absent. */
  ranks: Map<string, number>;
}

/** Sides arrows should use for a flow: right -> right/left, down -> bottom/top. */
export function flowSides(direction: LayoutDirection): { out: LayoutSide; in: LayoutSide } {
  return direction === "right" ? { out: "right", in: "left" } : { out: "bottom", in: "top" };
}

/**
 * Layered layout: sources first, each node one layer after its furthest parent,
 * crossings reduced by barycenter sweeps, parents centered on their children.
 * Loops are broken for placement only. The first source keeps its top-left.
 */
export function layoutMoves(
  units: readonly LayoutUnit[], edges: readonly LayoutEdge[],
  opts: { direction: LayoutDirection; rankGap?: number; nodeGap?: number },
): FlowLayout {
  const n = units.length;
  const ranksOut = new Map<string, number>();
  if (n < 2) return { moves: [], ranks: ranksOut };
  const rankGap = opts.rankGap ?? LAYOUT_RANK_GAP;
  const nodeGap = opts.nodeGap ?? LAYOUT_NODE_GAP;
  const right = opts.direction === "right";
  const mainPos = (b: LayoutBox) => (right ? b.x : b.y);
  const crossPos = (b: LayoutBox) => (right ? b.y : b.x);
  const mainLen = (b: LayoutBox) => (right ? b.w : b.h);
  const crossLen = (b: LayoutBox) => (right ? b.h : b.w);

  // 1. Reading index (top to bottom, left to right).
  const index = new Map<string, number>();
  units.forEach((u, i) => { if (!index.has(u.id)) index.set(u.id, i); });
  const byRead = units.map((_, i) => i).sort((a, b) =>
    units[a]!.box.y - units[b]!.box.y || units[a]!.box.x - units[b]!.box.x || a - b);
  const read = new Array<number>(n);
  byRead.forEach((u, k) => { read[u] = k; });

  // 2. Clean edges.
  const seen = new Set<string>();
  const out: number[][] = units.map(() => []);
  for (const e of edges) {
    const a = index.get(e.from), b = index.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    const key = `${a}>${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out[a]!.push(b);
  }
  for (const list of out) list.sort((a, b) => read[a]! - read[b]!);

  // 3. Weak components (union-find).
  const parent = units.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; }
    return i;
  };
  const hasEdge = new Array<boolean>(n).fill(false);
  out.forEach((list, a) => list.forEach((b) => {
    hasEdge[a] = hasEdge[b] = true;
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  }));

  // 4. Cycle removal: iterative DFS; an edge to a node on the stack is reversed.
  const inDeg = new Array<number>(n).fill(0);
  out.forEach((list) => list.forEach((b) => { inDeg[b]!++; }));
  const state = new Array<number>(n).fill(0); // 0 new, 1 on stack, 2 done
  const dag: number[][] = units.map(() => []);
  const starts = [...byRead.filter((i) => hasEdge[i] && inDeg[i] === 0), ...byRead.filter((i) => hasEdge[i])];
  for (const s of starts) {
    if (state[s]) continue;
    const stack: Array<[number, number]> = [[s, 0]];
    state[s] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const [v, k] = top;
      const list = out[v]!;
      if (k >= list.length) { state[v] = 2; stack.pop(); continue; }
      top[1] = k + 1;
      const w = list[k]!;
      if (state[w] === 1) dag[w]!.push(v); // back edge: reversed
      else {
        dag[v]!.push(w);
        if (state[w] === 0) { state[w] = 1; stack.push([w, 0]); }
      }
    }
  }
  // Dedupe reversed edges that duplicate a forward one (a>b and b>a).
  for (let v = 0; v < n; v++) if (dag[v]!.length > 1) dag[v] = [...new Set(dag[v])];
  const preds: number[][] = units.map(() => []);
  dag.forEach((list, v) => list.forEach((w) => preds[w]!.push(v)));

  // 5. Ranks: longest path from sources (Kahn), then pull sources next to their nearest child.
  const rank = new Array<number>(n).fill(0);
  const deg = preds.map((p) => p.length);
  const queue = byRead.filter((i) => hasEdge[i] && deg[i] === 0);
  for (let q = 0; q < queue.length; q++) {
    const v = queue[q]!;
    for (const w of dag[v]!) {
      rank[w] = Math.max(rank[w]!, rank[v]! + 1);
      if (--deg[w]! === 0) queue.push(w);
    }
  }
  for (let v = 0; v < n; v++) {
    if (!hasEdge[v] || preds[v]!.length || !dag[v]!.length) continue;
    rank[v] = minOf(dag[v]!.map((w) => rank[w]!)) - 1;
  }

  // Group nodes into components, ordered by their first node in reading order.
  const compOf = new Map<number, number[]>();
  const comps: number[][] = [];
  for (const v of byRead) {
    if (!hasEdge[v]) continue;
    const root = find(v);
    let c = compOf.get(root);
    if (!c) { c = []; compOf.set(root, c); comps.push(c); }
    c.push(v);
  }

  const mainAt = new Array<number>(n).fill(0); // final main start
  const crossAt = new Array<number>(n).fill(0); // final cross start
  const ccenter = (v: number) => crossAt[v]! + crossLen(units[v]!.box) / 2;
  let crossCursor = 0;
  let anchor = -1;

  for (const comp of comps) {
    // Normalize ranks so the component starts at layer 0.
    const minRank = minOf(comp.map((v) => rank[v]!));
    for (const v of comp) rank[v] = rank[v]! - minRank;
    const layerCount = maxOf(comp.map((v) => rank[v]!)) + 1;
    const layers: number[][] = Array.from({ length: layerCount }, () => []);
    for (const v of comp) layers[rank[v]!]!.push(v);

    // 6. Ordering: current cross position, then barycenter sweeps.
    const pos = new Map<number, number>();
    const curCross = (v: number) => crossPos(units[v]!.box) + crossLen(units[v]!.box) / 2;
    for (const layer of layers) {
      layer.sort((a, b) => curCross(a) - curCross(b) || read[a]! - read[b]!);
      layer.forEach((v, k) => pos.set(v, k));
    }
    const reorder = (r: number, adj: number, nbrs: (v: number) => number[]) => {
      const layer = layers[r]!;
      const key = new Map<number, number>();
      for (const v of layer) {
        const ns = nbrs(v).filter((w) => rank[w] === adj);
        key.set(v, ns.length ? ns.reduce((a, w) => a + pos.get(w)!, 0) / ns.length : pos.get(v)!);
      }
      layer.sort((a, b) => key.get(a)! - key.get(b)! || pos.get(a)! - pos.get(b)!);
      layer.forEach((v, k) => pos.set(v, k));
    };
    for (let sweep = 0; sweep < 4; sweep++) {
      if (sweep % 2 === 0) for (let r = 1; r < layerCount; r++) reorder(r, r - 1, (v) => preds[v]!);
      else for (let r = layerCount - 2; r >= 0; r--) reorder(r, r + 1, (v) => dag[v]!);
    }

    // 7. Main coordinate: layers one after another, nodes centered in their layer.
    let m = 0;
    for (const layer of layers) {
      const thick = maxOf(layer.map((v) => mainLen(units[v]!.box)));
      for (const v of layer) mainAt[v] = m + (thick - mainLen(units[v]!.box)) / 2;
      m += thick + rankGap;
    }

    // 8. Cross coordinate: pack, then center under parents / over children.
    const place = (layer: number[], desired: (v: number) => number) => {
      let prevEnd = -Infinity;
      for (const v of layer) {
        const size = crossLen(units[v]!.box);
        const start = Math.max(desired(v) - size / 2, prevEnd + nodeGap);
        crossAt[v] = start;
        prevEnd = start + size;
      }
    };
    for (const layer of layers) {
      let c = 0;
      for (const v of layer) { crossAt[v] = c; c += crossLen(units[v]!.box) + nodeGap; }
    }
    for (let round = 0; round < 2; round++) {
      for (let r = 1; r < layerCount; r++) {
        const want = new Map<number, number>();
        for (const v of layers[r]!) {
          const ps = preds[v]!.map(ccenter).sort((a, b) => a - b);
          want.set(v, ps.length ? (ps.length % 2 ? ps[(ps.length - 1) / 2]! : (ps[ps.length / 2 - 1]! + ps[ps.length / 2]!) / 2) : ccenter(v));
        }
        place(layers[r]!, (v) => want.get(v)!);
      }
      for (let r = layerCount - 2; r >= 0; r--) {
        const want = new Map<number, number>();
        for (const v of layers[r]!) {
          const cs = dag[v]!.map(ccenter);
          want.set(v, cs.length ? (minOf(cs) + maxOf(cs)) / 2 : ccenter(v));
        }
        place(layers[r]!, (v) => want.get(v)!);
      }
    }
    // Then center nodes with several parents between them (a diamond's bottom), and
    // let a lone child follow its parent down the chain.
    for (let r = 1; r < layerCount; r++) {
      const want = new Map<number, number>();
      for (const v of layers[r]!) {
        const ps = preds[v]!;
        if (ps.length > 1) {
          const pc = ps.map(ccenter);
          want.set(v, (minOf(pc) + maxOf(pc)) / 2);
        } else if (ps.length === 1 && dag[ps[0]!]!.length === 1) want.set(v, ccenter(ps[0]!));
        else want.set(v, ccenter(v));
      }
      place(layers[r]!, (v) => want.get(v)!);
    }

    // 9. Stack components across the flow.
    let lo = Infinity, hi = -Infinity;
    for (const v of comp) { lo = Math.min(lo, crossAt[v]!); hi = Math.max(hi, crossAt[v]! + crossLen(units[v]!.box)); }
    for (const v of comp) crossAt[v] = crossAt[v]! - lo + crossCursor;
    crossCursor += hi - lo + rankGap;

    // 10. Anchor: the first source of the first component.
    if (anchor < 0) {
      anchor = layers[0]![0]!;
      for (const v of layers[0]!) if (read[v]! < read[anchor]!) anchor = v;
    }
    for (const v of comp) ranksOut.set(units[v]!.id, rank[v]!);
  }

  // Loose units: one line after the last component.
  let m = 0;
  for (const v of byRead) {
    if (hasEdge[v]) continue;
    mainAt[v] = m;
    crossAt[v] = crossCursor;
    m += mainLen(units[v]!.box) + nodeGap;
  }

  if (anchor < 0) {
    // No edges: nothing to lay out along; keep everything where it is.
    return { moves: units.map((u) => move(u.id, 0, 0)), ranks: ranksOut };
  }
  const offMain = mainPos(units[anchor]!.box) - mainAt[anchor]!;
  const offCross = crossPos(units[anchor]!.box) - crossAt[anchor]!;
  const moves = units.map((u, v) => {
    const dm = mainAt[v]! + offMain - mainPos(u.box);
    const dc = crossAt[v]! + offCross - crossPos(u.box);
    return right ? move(u.id, dm, dc) : move(u.id, dc, dm);
  });
  return { moves, ranks: ranksOut };
}

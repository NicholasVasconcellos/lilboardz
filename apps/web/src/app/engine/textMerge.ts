/**
 * Small 3-way text merge for the text editing overlay. Board text is stored as
 * a whole string (last writer wins), so while someone types we merge remote
 * changes into the textarea ourselves instead of dropping them.
 */

/** Replace base[start, end) with text. */
export interface Hunk {
  start: number;
  end: number;
  text: string;
}

/** Edit distance budget for the char diff; past it we fall back to one hunk. */
const MAX_D = 1000;

/** Hunks that turn `a` into `b`, in order, non-overlapping. */
export function diff(a: string, b: string): Hunk[] {
  if (a === b) return [];
  let p = 0;
  const minLen = Math.min(a.length, b.length);
  while (p < minLen && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let s = 0;
  while (s < minLen - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  const am = a.slice(p, a.length - s);
  const bm = b.slice(p, b.length - s);
  if (!am || !bm) return [{ start: p, end: p + am.length, text: bm }];
  const hunks = myers(am, bm) ?? [{ start: 0, end: am.length, text: bm }];
  for (const h of hunks) {
    h.start += p;
    h.end += p;
  }
  return hunks;
}

/** Myers O((N+M)D) diff. Returns null when the edit distance passes MAX_D. */
function myers(a: string, b: string): Hunk[] | null {
  const N = a.length;
  const M = b.length;
  const max = Math.min(N + M, MAX_D);
  const off = max + 1;
  const V = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    // Snapshot of V before step d, for k in [-d-1, d+1].
    trace.push(V.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && V[off + k - 1]! < V[off + k + 1]!) ? V[off + k + 1]! : V[off + k - 1]! + 1;
      let y = x - k;
      while (x < N && y < M && a.charCodeAt(x) === b.charCodeAt(y)) {
        x++;
        y++;
      }
      V[off + k] = x;
      if (x >= N && y >= M) return backtrack(a, b, trace, d);
    }
  }
  return null;
}

function backtrack(a: string, b: string, trace: Int32Array[], D: number): Hunk[] {
  // Ops from the end: 0 equal, 1 delete a[x], 2 insert b[y].
  const ops: Array<[number, number]> = [];
  let x = a.length;
  let y = b.length;
  for (let d = D; d >= 0; d--) {
    const Vd = trace[d]!;
    const at = (k: number) => Vd[k + d + 1]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      ops.push([0, x]);
    }
    if (d > 0) {
      if (x === prevX) ops.push([2, prevY]);
      else ops.push([1, prevX]);
    }
    x = prevX;
    y = prevY;
  }
  ops.reverse();
  const hunks: Hunk[] = [];
  let ai = 0;
  let cur: Hunk | null = null;
  for (const [op, i] of ops) {
    if (op === 0) {
      cur = null;
      ai++;
      continue;
    }
    if (!cur) {
      cur = { start: ai, end: ai, text: "" };
      hunks.push(cur);
    }
    if (op === 1) {
      ai++;
      cur.end = ai;
    } else cur.text += b[i];
  }
  return hunks;
}

function apply(base: string, start: number, end: number, hunks: Hunk[]): string {
  let out = "";
  let pos = start;
  for (const h of hunks) {
    out += base.slice(pos, h.start) + h.text;
    pos = h.end;
  }
  return out + base.slice(pos, end);
}

const overlaps = (a: Hunk, b: Hunk) =>
  a.start === b.start || (a.start < b.end && b.start < a.end);

/**
 * Merge two edits of `base`. Changes to different parts of the text both
 * survive. When both sides changed the same part, both versions are kept
 * (local first) unless one already contains the other.
 */
export function merge3(base: string, local: string, remote: string): string {
  if (local === remote || remote === base) return local;
  if (local === base) return remote;
  const L = diff(base, local);
  const R = diff(base, remote);
  let out = "";
  let pos = 0;
  let i = 0;
  let j = 0;
  while (i < L.length || j < R.length) {
    const l = L[i];
    const r = R[j];
    if (l && r && overlaps(l, r)) {
      // Grow a conflict cluster over every hunk that touches it.
      const cl: Hunk[] = [];
      const cr: Hunk[] = [];
      let start = Math.min(l.start, r.start);
      let end = Math.max(l.end, r.end);
      let grew = true;
      while (grew) {
        grew = false;
        const box = { start, end, text: "" };
        while (i < L.length && (overlaps(L[i]!, box) || L[i]!.start < end)) {
          cl.push(L[i]!);
          end = Math.max(end, L[i]!.end);
          start = Math.min(start, L[i]!.start);
          i++;
          grew = true;
        }
        while (j < R.length && (overlaps(R[j]!, box) || R[j]!.start < end)) {
          cr.push(R[j]!);
          end = Math.max(end, R[j]!.end);
          start = Math.min(start, R[j]!.start);
          j++;
          grew = true;
        }
      }
      const lv = apply(base, start, end, cl);
      const rv = apply(base, start, end, cr);
      const mid = lv === rv || lv.includes(rv) ? lv : rv.includes(lv) ? rv : lv + rv;
      out += base.slice(pos, start) + mid;
      pos = end;
      continue;
    }
    const h = !r || (l && l.start <= r.start) ? (i++, l!) : (j++, r);
    out += base.slice(pos, h.start) + h.text;
    pos = h.end;
  }
  return out + base.slice(pos);
}

/** Where offset `pos` in `from` lands in `to`. Text inserted at `pos` goes after it. */
export function mapOffset(from: string, to: string, pos: number): number {
  let shift = 0;
  for (const h of diff(from, to)) {
    if (h.start >= pos) break;
    if (h.end > pos) return h.start + shift + h.text.length;
    shift += h.text.length - (h.end - h.start);
  }
  return Math.max(0, Math.min(to.length, pos + shift));
}

/** Size of the change from a to b (chars deleted + inserted). */
export function editSize(a: string, b: string): number {
  let n = 0;
  for (const h of diff(a, b)) n += h.end - h.start + h.text.length;
  return n;
}

/**
 * Text is stored whole and last write wins, so a remote value carries no
 * record of what it was based on. Guess: the version we have seen (our own
 * writes and earlier remote values) that is closest to it. Ties go to the
 * most recent one.
 */
export function pickBase(seen: readonly string[], remote: string): string {
  let best = seen[seen.length - 1] ?? "";
  let bestSize = Infinity;
  for (let i = seen.length - 1; i >= 0; i--) {
    const v = seen[i]!;
    const size = editSize(v, remote);
    if (size < bestSize) {
      best = v;
      bestSize = size;
      if (size === 0) break;
    }
  }
  return best;
}

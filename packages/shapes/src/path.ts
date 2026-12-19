/**
 * Tiny path model shared by the canvas renderer, SVG export, hit testing and icons.
 * Only absolute M / L / C / Z: arcs and quadratics are converted to cubics up front,
 * so every consumer stays a few lines long.
 */
export type Seg =
  | ["M", number, number]
  | ["L", number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];
export type Ops = Seg[];
export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export class Path {
  ops: Ops = [];
  private cx = 0;
  private cy = 0;
  private sx = 0;
  private sy = 0;
  private open = false;

  M(x: number, y: number) {
    this.ops.push(["M", x, y]);
    this.cx = this.sx = x;
    this.cy = this.sy = y;
    this.open = true;
    return this;
  }
  L(x: number, y: number) {
    if (!this.open) return this.M(x, y);
    this.ops.push(["L", x, y]);
    this.cx = x;
    this.cy = y;
    return this;
  }
  C(x1: number, y1: number, x2: number, y2: number, x: number, y: number) {
    if (!this.open) this.M(this.cx, this.cy);
    this.ops.push(["C", x1, y1, x2, y2, x, y]);
    this.cx = x;
    this.cy = y;
    return this;
  }
  Q(qx: number, qy: number, x: number, y: number) {
    const { cx, cy } = this;
    return this.C(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
  }
  Z() {
    if (this.open) this.ops.push(["Z"]);
    this.cx = this.sx;
    this.cy = this.sy;
    this.open = false;
    return this;
  }
  /** Elliptical arc from angle a0 to a1 (radians, y down: PI/2 is the bottom). Lines to its start unless `move`. */
  arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, move = false) {
    const px = (a: number) => cx + rx * Math.cos(a);
    const py = (a: number) => cy + ry * Math.sin(a);
    if (move || !this.open) this.M(px(a0), py(a0));
    else this.L(px(a0), py(a0));
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9));
    const d = (a1 - a0) / n;
    const k = (4 / 3) * Math.tan(d / 4);
    for (let i = 0; i < n; i++) {
      const s = a0 + d * i;
      const e = s + d;
      this.C(
        px(s) - k * rx * Math.sin(s), py(s) + k * ry * Math.cos(s),
        px(e) + k * rx * Math.sin(e), py(e) - k * ry * Math.cos(e),
        px(e), py(e),
      );
    }
    return this;
  }
  ellipse(cx: number, cy: number, rx: number, ry: number) {
    return this.arc(cx, cy, rx, ry, 0, Math.PI * 2, true).Z();
  }
  poly(pts: Array<[number, number]>, close = true) {
    pts.forEach(([x, y], i) => (i ? this.L(x, y) : this.M(x, y)));
    return close ? this.Z() : this;
  }
  rect(x: number, y: number, w: number, h: number) {
    return this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  }
  /** Rounded rectangle; r is one radius or [topLeft, topRight, bottomRight, bottomLeft]. */
  rrect(x: number, y: number, w: number, h: number, r: number | [number, number, number, number]) {
    const lim = Math.min(w, h) / 2;
    const [tl, tr, br, bl] = (typeof r === "number" ? [r, r, r, r] : r).map((v) => Math.max(0, Math.min(v, lim))) as [number, number, number, number];
    const H = Math.PI / 2;
    this.M(x + tl, y).L(x + w - tr, y);
    if (tr) this.arc(x + w - tr, y + tr, tr, tr, -H, 0);
    this.L(x + w, y + h - br);
    if (br) this.arc(x + w - br, y + h - br, br, br, 0, H);
    this.L(x + bl, y + h);
    if (bl) this.arc(x + bl, y + h - bl, bl, bl, H, 2 * H);
    this.L(x, y + tl);
    if (tl) this.arc(x + tl, y + tl, tl, tl, 2 * H, 3 * H);
    return this.Z();
  }
  line(x1: number, y1: number, x2: number, y2: number) {
    return this.M(x1, y1).L(x2, y2);
  }
  add(ops: Ops) {
    for (const s of ops) {
      if (s[0] === "M") this.M(s[1], s[2]);
      else if (s[0] === "L") this.L(s[1], s[2]);
      else if (s[0] === "C") this.C(s[1], s[2], s[3], s[4], s[5], s[6]);
      else this.Z();
    }
    return this;
  }
}

export const path = () => new Path();

/** Apply x' = x*sx + tx, y' = y*sy + ty. */
export function transform(ops: Ops, sx: number, sy: number, tx = 0, ty = 0): Ops {
  return ops.map((s): Seg => {
    switch (s[0]) {
      case "M":
      case "L":
        return [s[0], s[1] * sx + tx, s[2] * sy + ty];
      case "C":
        return ["C", s[1] * sx + tx, s[2] * sy + ty, s[3] * sx + tx, s[4] * sy + ty, s[5] * sx + tx, s[6] * sy + ty];
      default:
        return s;
    }
  });
}

export const mirrorX = (ops: Ops, w: number) => transform(ops, -1, 1, w, 0);
export const mirrorY = (ops: Ops, h: number) => transform(ops, 1, -1, 0, h);

/** Flatten into polylines, one per subpath. `closed` tells whether each ended with Z. */
export function flatten(ops: Ops, steps = 8): Array<{ pts: Pt[]; closed: boolean }> {
  const out: Array<{ pts: Pt[]; closed: boolean }> = [];
  let cur: { pts: Pt[]; closed: boolean } | null = null;
  let x = 0, y = 0;
  for (const s of ops) {
    if (s[0] === "M") {
      cur = { pts: [{ x: s[1], y: s[2] }], closed: false };
      out.push(cur);
      x = s[1];
      y = s[2];
    } else if (s[0] === "L") {
      if (!cur) out.push((cur = { pts: [{ x, y }], closed: false }));
      cur.pts.push({ x: s[1], y: s[2] });
      x = s[1];
      y = s[2];
    } else if (s[0] === "C") {
      if (!cur) out.push((cur = { pts: [{ x, y }], closed: false }));
      const [, x1, y1, x2, y2, x3, y3] = s;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        cur.pts.push({
          x: u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          y: u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        });
      }
      x = x3;
      y = y3;
    } else if (cur) {
      cur.closed = true;
      x = cur.pts[0]!.x;
      y = cur.pts[0]!.y;
      cur = null;
    }
  }
  return out.filter((p) => p.pts.length > 1);
}

export function opsBounds(ops: Ops): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sp of flatten(ops, 16)) {
    for (const p of sp.pts) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Scale and move ops so their drawn bounds fill the w x h box exactly. */
export function fit(ops: Ops, w: number, h: number): Ops {
  const b = opsBounds(ops);
  const sx = b.w ? w / b.w : 1, sy = b.h ? h / b.h : 1;
  return transform(ops, sx, sy, -b.x * sx, -b.y * sy);
}

/** Convex hull (monotone chain). */
export function hull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop();
    hi.push(q);
  }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

const num = (v: number) => (Math.round(v * 100) / 100).toString();

/** SVG path data. */
export function toSvgPath(ops: Ops, dx = 0, dy = 0): string {
  return ops
    .map((s) => {
      switch (s[0]) {
        case "M":
        case "L":
          return `${s[0]}${num(s[1] + dx)} ${num(s[2] + dy)}`;
        case "C":
          return `C${num(s[1] + dx)} ${num(s[2] + dy)} ${num(s[3] + dx)} ${num(s[4] + dy)} ${num(s[5] + dx)} ${num(s[6] + dy)}`;
        default:
          return "Z";
      }
    })
    .join("");
}

/** Minimal canvas/Path2D surface (keeps this package free of DOM types). */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void;
  closePath(): void;
}

export function trace(sink: PathSink, ops: Ops, dx = 0, dy = 0) {
  for (const s of ops) {
    if (s[0] === "M") sink.moveTo(s[1] + dx, s[2] + dy);
    else if (s[0] === "L") sink.lineTo(s[1] + dx, s[2] + dy);
    else if (s[0] === "C") sink.bezierCurveTo(s[1] + dx, s[2] + dy, s[3] + dx, s[4] + dy, s[5] + dx, s[6] + dy);
    else sink.closePath();
  }
}

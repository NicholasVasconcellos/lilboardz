import { Path, type Ops } from "./path";

/** Max length of one SVG path string accepted from a pack. */
export const MAX_PATH_CHARS = 20_000;

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/**
 * Parse SVG path data (all commands, absolute and relative, arcs included) into Ops.
 * Throws on malformed input. Pure parsing: no DOM, no eval.
 */
export function parseSvgPath(d: string): Ops {
  if (d.length > MAX_PATH_CHARS) throw new Error(`path longer than ${MAX_PATH_CHARS} characters`);
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  if (d.replace(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?|[\s,]/g, "").length) throw new Error("bad path data");
  const p = new Path();
  let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0;
  let lcx = 0, lcy = 0, lastCmd = ""; // last control point, for S/T
  const isCmd = (t: string) => /^[a-zA-Z]$/.test(t);
  const n = () => {
    const t = tokens[i++];
    if (t === undefined || isCmd(t)) throw new Error("bad path data");
    const v = Number(t);
    if (!Number.isFinite(v)) throw new Error("bad number");
    return v;
  };
  /** Arc flag: a single 0/1, which may be packed with what follows ("1100" = 1, 1, "00"). */
  const flag = () => {
    const t = tokens[i];
    if (t === undefined || !/^[01]/.test(t)) throw new Error("bad arc flag");
    if (t.length === 1) { i++; return t === "1"; }
    tokens[i] = t.slice(1);
    return t[0] === "1";
  };
  const fin = (...v: number[]) => {
    for (const k of v) if (!Number.isFinite(k)) throw new Error("path coordinates out of range");
  };
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (isCmd(t)) {
      cmd = t;
      i++;
      if (!(cmd.toLowerCase() in ARGS)) throw new Error(`unsupported command ${cmd}`);
    } else if (!cmd || cmd === "z" || cmd === "Z") throw new Error("bad path data");
    const lc = cmd.toLowerCase();
    const rel = cmd !== cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (lc) {
      case "m": {
        x = ox + n(); y = oy + n();
        p.M(x, y);
        sx = x; sy = y;
        cmd = rel ? "l" : "L"; // implicit lineto
        break;
      }
      case "l": x = ox + n(); y = oy + n(); p.L(x, y); break;
      case "h": x = ox + n(); p.L(x, y); break;
      case "v": y = oy + n(); p.L(x, y); break;
      case "c": {
        const x1 = ox + n(), y1 = oy + n(), x2 = ox + n(), y2 = oy + n();
        x = ox + n(); y = oy + n();
        p.C(x1, y1, x2, y2, x, y);
        lcx = x2; lcy = y2;
        break;
      }
      case "s": {
        const r = lastCmd === "c" || lastCmd === "s";
        const x1 = r ? 2 * x - lcx : x, y1 = r ? 2 * y - lcy : y;
        const x2 = ox + n(), y2 = oy + n();
        x = ox + n(); y = oy + n();
        p.C(x1, y1, x2, y2, x, y);
        lcx = x2; lcy = y2;
        break;
      }
      case "q": {
        const qx = ox + n(), qy = oy + n();
        x = ox + n(); y = oy + n();
        p.Q(qx, qy, x, y);
        lcx = qx; lcy = qy;
        break;
      }
      case "t": {
        const r = lastCmd === "q" || lastCmd === "t";
        const qx = r ? 2 * x - lcx : x, qy = r ? 2 * y - lcy : y;
        x = ox + n(); y = oy + n();
        p.Q(qx, qy, x, y);
        lcx = qx; lcy = qy;
        break;
      }
      case "a": {
        const rx = n(), ry = n(), rot = n(), large = flag(), sweep = flag();
        const ex = ox + n(), ey = oy + n();
        fin(ex, ey);
        arcTo(p, x, y, rx, ry, rot, large, sweep, ex, ey);
        x = ex; y = ey;
        break;
      }
      case "z":
        p.Z();
        x = sx; y = sy;
        break;
    }
    fin(x, y, lcx, lcy);
    lastCmd = lc;
  }
  return p.ops;
}

/** SVG endpoint arc -> cubic beziers (SVG spec, appendix F.6). */
function arcTo(p: Path, x1: number, y1: number, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, x2: number, y2: number) {
  if ((x1 === x2 && y1 === y2)) return;
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) { p.L(x2, y2); return; }
  const phi = (rotDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const d = dt / segs, k = (4 / 3) * Math.tan(d / 4);
  const pt = (t: number) => ({
    x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
  });
  const dv = (t: number) => ({
    x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
  });
  for (let i = 0; i < segs; i++) {
    const a = t1 + d * i, b = a + d;
    const pa = pt(a), pb = pt(b), da = dv(a), db = dv(b);
    p.C(pa.x + k * da.x, pa.y + k * da.y, pb.x - k * db.x, pb.y - k * db.y, i === segs - 1 ? x2 : pb.x, i === segs - 1 ? y2 : pb.y);
  }
}

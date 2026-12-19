/**
 * Built-in shapes. All original geometry, drawn from first principles.
 * Each `body/lines/ink` gets the shape's own w x h and works in box space (0,0 top-left).
 */
import { defineCategory, defineShape, type ShapeDef } from "./registry";
import { fit, mirrorX, path, type Ops, type Rect } from "./path";

const PI = Math.PI;
const H = PI / 2;
const min = Math.min;

/** Polygon from unit points [0..1], stretched to the box. */
const unitPoly = (pts: Array<[number, number]>) => (w: number, h: number) => path().poly(pts.map(([x, y]) => [x * w, y * h])).ops;
/** Regular n-gon (pointy top) fitted to the box. */
function ngon(n: number, w: number, h: number, inner = 0): Ops {
  const pts: Array<[number, number]> = [];
  const count = inner ? n * 2 : n;
  for (let i = 0; i < count; i++) {
    const a = -H + (i * 2 * PI) / count;
    const r = inner && i % 2 ? inner : 1;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return fit(path().poly(pts).ops, w, h);
}
/** Bumpy closed outline around an ellipse (clouds, bursts). */
function bumps(n: number, depth: number, w: number, h: number): Ops {
  const p = path();
  const pt = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
  const step = (2 * PI) / n;
  for (let i = 0; i < n; i++) {
    const a0 = -H + i * step, a1 = a0 + step;
    const [x0, y0] = pt(a0, 1);
    const [x1, y1] = pt(a1, 1);
    if (!i) p.M(x0, y0);
    const [c1x, c1y] = pt(a0 + step * 0.05, 1 + depth);
    const [c2x, c2y] = pt(a1 - step * 0.05, 1 + depth);
    p.C(c1x, c1y, c2x, c2y, x1, y1);
  }
  return fit(p.Z().ops, w, h);
}
const inset = (w: number, h: number, l: number, t: number, r = l, b = t): Rect => ({ x: l, y: t, w: Math.max(1, w - l - r), h: Math.max(1, h - t - b) });
const centerBox = (w: number, h: number, fx: number, fy: number): Rect => inset(w, h, (w * (1 - fx)) / 2, (h * (1 - fy)) / 2);
/** Label under the shape (BPMN events and gateways, icons). */
const below = (w: number, h: number): Rect => ({ x: -Math.max(w, 120) / 2 + w / 2, y: h + 2, w: Math.max(w, 120), h: 44 });
const ellipseText = (w: number, h: number) => centerBox(w, h, 0.72, 0.72);
const roundR = (w: number, h: number) => min(24, w * 0.2, h * 0.2);
const capOf = (w: number, h: number) => min(h * 0.15, w * 0.25);
const cut = (w: number, h: number) => min(w, h) * 0.22;

function brace(w: number, h: number): Ops {
  // "{" filling the box: tip at the left, ends at the right.
  const m = w * 0.5;
  return path()
    .M(w, 0).C(m, 0, m, h * 0.04, m, h * 0.16).L(m, h * 0.38)
    .C(m, h * 0.47, w * 0.25, h * 0.5, 0, h * 0.5)
    .C(w * 0.25, h * 0.5, m, h * 0.53, m, h * 0.62).L(m, h * 0.84)
    .C(m, h * 0.96, m, h, w, h).ops;
}
const textLines = (x: number, y: number, w: number, h: number) => {
  const p = path();
  [0.25, 0.5, 0.75].forEach((f, i) => p.line(x, y + h * f, x + w * (i === 2 ? 0.65 : 1), y + h * f));
  return p.ops;
};
function cylinder(w: number, h: number) {
  const e = capOf(w, h);
  return path().M(0, e).L(0, h - e).arc(w / 2, h - e, w / 2, e, PI, 0).L(w, e).arc(w / 2, e, w / 2, e, 0, -PI).Z().ops;
}
const cylinderRim = (w: number, h: number) => path().arc(w / 2, capOf(w, h), w / 2, capOf(w, h), PI, 0, true).ops;
function documentShape(w: number, h: number): Ops {
  const a = h * 0.1;
  return path().M(0, 0).L(w, 0).L(w, h - a).C(w * 0.72, h - 3.2 * a, w * 0.28, h + 1.2 * a, 0, h - a * 0.6).Z().ops;
}
const ellipse = (w: number, h: number) => path().ellipse(w / 2, h / 2, w / 2, h / 2).ops;
const rect = (w: number, h: number) => path().rect(0, 0, w, h).ops;
const diamond = unitPoly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
const at = (w: number, h: number, a: number, f = 1) => [w / 2 + (w / 2) * f * Math.cos(a), h / 2 + (h / 2) * f * Math.sin(a)] as const;

const S: ShapeDef[] = [
  // ---------- basic ----------
  { id: "rectangle", label: "Rectangle", keywords: ["square", "box", "process"], size: [180, 110], body: rect },
  { id: "rounded", label: "Rounded rectangle", keywords: ["box", "card"], size: [180, 110], body: (w, h) => path().rrect(0, 0, w, h, roundR(w, h)).ops },
  { id: "ellipse", label: "Circle", keywords: ["ellipse", "oval", "round", "connector"], size: [140, 140], body: ellipse, text: ellipseText },
  {
    id: "triangle", label: "Triangle", keywords: ["extract"], size: [140, 140],
    body: unitPoly([[0.5, 0], [1, 1], [0, 1]]), text: (w, h) => inset(w, h, w * 0.22, h * 0.4, w * 0.22, 0),
  },
  { id: "diamond", label: "Diamond", keywords: ["decision", "rhombus"], size: [150, 150], body: diamond, text: (w, h) => centerBox(w, h, 0.56, 0.56) },
  {
    id: "speech", label: "Speech bubble", keywords: ["callout", "comment", "chat", "talk"], size: [180, 130],
    body: (w, h) => {
      const bh = h * 0.8, r = min(16, w * 0.15, bh * 0.2);
      return path().M(r, 0).L(w - r, 0).arc(w - r, r, r, r, -H, 0).L(w, bh - r).arc(w - r, bh - r, r, r, 0, H)
        .L(w * 0.36, bh).L(w * 0.14, h).L(w * 0.2, bh).L(r, bh).arc(r, bh - r, r, r, H, PI).L(0, r).arc(r, r, r, r, PI, PI + H).Z().ops;
    },
    text: (w, h) => inset(w, h * 0.8, 6, 4),
  },
  {
    id: "parallelogram", label: "Parallelogram", keywords: ["data", "input", "output", "io"], size: [180, 110],
    body: (w, h) => { const o = min(w * 0.25, h * 0.5); return path().poly([[o, 0], [w, 0], [w - o, h], [0, h]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.25, h * 0.5) * 0.6, 0),
  },
  { id: "star", label: "Star", keywords: ["favorite", "rating"], size: [150, 145], body: (w, h) => ngon(5, w, h, 0.45), text: (w, h) => inset(w, h, w * 0.3, h * 0.35, w * 0.3, h * 0.2) },
  {
    id: "arrow-right", label: "Right arrow", keywords: ["block arrow", "next"], size: [180, 110],
    body: (w, h) => { const x = w - min(w * 0.45, h * 0.6); return path().poly([[0, h * 0.25], [x, h * 0.25], [x, 0], [w, h / 2], [x, h], [x, h * 0.75], [0, h * 0.75]]).ops; },
    text: (w, h) => inset(w, h, 0, h * 0.25, min(w * 0.45, h * 0.6) * 0.5, h * 0.25),
  },
  {
    id: "arrow-left", label: "Left arrow", keywords: ["block arrow", "back", "previous"], size: [180, 110],
    body: (w, h) => { const x = min(w * 0.45, h * 0.6); return path().poly([[w, h * 0.25], [x, h * 0.25], [x, 0], [0, h / 2], [x, h], [x, h * 0.75], [w, h * 0.75]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.45, h * 0.6) * 0.5, h * 0.25, 0, h * 0.25),
  },
  {
    id: "arrow-both", label: "Double arrow", keywords: ["block arrow", "both", "left right", "exchange"], size: [200, 110],
    body: (w, h) => {
      const s = min(w * 0.3, h * 0.6);
      return path().poly([[0, h / 2], [s, 0], [s, h * 0.25], [w - s, h * 0.25], [w - s, 0], [w, h / 2], [w - s, h], [w - s, h * 0.75], [s, h * 0.75], [s, h]]).ops;
    },
    text: (w, h) => inset(w, h, min(w * 0.3, h * 0.6) * 0.6, h * 0.25),
  },
  { id: "pentagon", label: "Pentagon", size: [150, 145], body: (w, h) => ngon(5, w, h), text: (w, h) => inset(w, h, w * 0.18, h * 0.25, w * 0.18, h * 0.05) },
  {
    id: "octagon", label: "Octagon", keywords: ["stop"], size: [150, 150],
    body: (w, h) => { const c = min(w, h) * 0.29; return path().poly([[c, 0], [w - c, 0], [w, c], [w, h - c], [w - c, h], [c, h], [0, h - c], [0, c]]).ops; },
  },
  {
    id: "hexagon", label: "Hexagon", keywords: ["preparation"], size: [170, 130],
    body: (w, h) => { const c = min(w * 0.25, h * 0.5); return path().poly([[c, 0], [w - c, 0], [w, h / 2], [w - c, h], [c, h], [0, h / 2]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.25, h * 0.5) * 0.6, 0),
  },
  {
    id: "predefined-process", label: "Predefined process", keywords: ["subroutine", "process", "function"], size: [180, 110],
    body: rect,
    lines: (w, h) => { const d = min(w * 0.12, 28); return path().line(d, 0, d, h).line(w - d, 0, w - d, h).ops; },
    text: (w, h) => inset(w, h, min(w * 0.12, 28), 0),
  },
  {
    id: "trapezoid", label: "Trapezoid", size: [180, 110],
    body: (w, h) => { const o = min(w * 0.2, h * 0.5); return path().poly([[o, 0], [w - o, 0], [w, h], [0, h]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.2, h * 0.5), 0),
  },
  { id: "cloud", label: "Cloud", keywords: ["internet", "network", "idea", "thought"], size: [190, 130], body: (w, h) => bumps(9, 0.32, w, h), text: (w, h) => centerBox(w, h, 0.7, 0.62) },
  {
    id: "cross", label: "Cross", keywords: ["plus", "add"], size: [140, 140],
    body: (w, h) => {
      const a = w / 3, b = h / 3;
      return path().poly([[a, 0], [w - a, 0], [w - a, b], [w, b], [w, h - b], [w - a, h - b], [w - a, h], [a, h], [a, h - b], [0, h - b], [0, b], [a, b]]).ops;
    },
    text: (w, h) => inset(w, h, 0, h / 3),
  },
  {
    id: "cylinder", label: "Cylinder", keywords: ["database", "db", "storage", "disk"], size: [130, 160],
    body: cylinder, lines: cylinderRim, text: (w, h) => inset(w, h, 0, capOf(w, h) * 2, 0, capOf(w, h)),
  },
  { id: "brace-left", label: "Left brace", keywords: ["curly", "bracket", "{"], size: [50, 160], open: true, body: brace },
  { id: "brace-right", label: "Right brace", keywords: ["curly", "bracket", "}"], size: [50, 160], open: true, body: (w, h) => mirrorX(brace(w, h), w) },
  {
    id: "chevron", label: "Chevron", keywords: ["step", "stage", "process"], size: [180, 100],
    body: (w, h) => { const n = min(w * 0.3, h * 0.5); return path().poly([[0, 0], [w - n, 0], [w, h / 2], [w - n, h], [0, h], [n, h / 2]]).ops; },
    text: (w, h) => { const n = min(w * 0.3, h * 0.5); return inset(w, h, n, 0, n, 0); },
  },
  {
    id: "tag", label: "Tag", keywords: ["label", "pentagon arrow", "home plate", "flag"], size: [180, 100],
    body: (w, h) => { const n = min(w * 0.3, h * 0.5); return path().poly([[0, 0], [w - n, 0], [w, h / 2], [w - n, h], [0, h]]).ops; },
    text: (w, h) => inset(w, h, 0, 0, min(w * 0.3, h * 0.5) * 0.6, 0),
  },

  // ---------- flowchart ----------
  { id: "terminator", label: "Terminator", keywords: ["start", "end", "stadium", "pill", "capsule"], size: [180, 80], body: (w, h) => path().rrect(0, 0, w, h, min(w, h) / 2).ops, text: (w, h) => inset(w, h, min(w, h) * 0.3, 0) },
  { id: "document", label: "Document", keywords: ["file", "paper", "report"], size: [180, 120], body: documentShape, text: (w, h) => inset(w, h, 0, 0, 0, h * 0.12) },
  {
    id: "multi-document", label: "Multiple documents", keywords: ["files", "documents", "stack"], size: [180, 130], layered: true,
    body: (w, h) => {
      const o = min(w, h) * 0.07, dw = w - 2 * o, dh = h - 2 * o;
      const p = path();
      for (let i = 2; i >= 0; i--) {
        const d = documentShape(dw, dh);
        p.add(d.map((s) => (s[0] === "Z" ? s : s[0] === "C" ? ["C", s[1] + o * i, s[2] + o * (2 - i), s[3] + o * i, s[4] + o * (2 - i), s[5] + o * i, s[6] + o * (2 - i)] : [s[0], s[1] + o * i, s[2] + o * (2 - i)])) as Ops);
      }
      return p.ops;
    },
    text: (w, h) => { const o = min(w, h) * 0.07; return inset(w, h, 0, o * 2, o * 2, h * 0.12); },
  },
  {
    id: "manual-input", label: "Manual input", keywords: ["keyboard", "entry"], size: [180, 110],
    body: (w, h) => path().poly([[0, h * 0.28], [w, 0], [w, h], [0, h]]).ops, text: (w, h) => inset(w, h, 0, h * 0.2, 0, 0),
  },
  {
    id: "direct-access-storage", label: "Direct access storage", keywords: ["drum", "hard drive", "horizontal cylinder"], size: [180, 100],
    body: (w, h) => { const e = min(w * 0.15, h * 0.25); return path().M(e, 0).L(w - e, 0).arc(w - e, h / 2, e, h / 2, -H, H).L(e, h).arc(e, h / 2, e, h / 2, H, PI + H).Z().ops; },
    lines: (w, h) => { const e = min(w * 0.15, h * 0.25); return path().arc(w - e, h / 2, e, h / 2, -H, -PI - H, true).ops; },
    text: (w, h) => { const e = min(w * 0.15, h * 0.25); return inset(w, h, e, 0, e * 2, 0); },
  },
  {
    id: "internal-storage", label: "Internal storage", keywords: ["memory", "table", "grid"], size: [150, 120],
    body: rect, lines: (w, h) => { const d = min(w, h) * 0.18; return path().line(d, 0, d, h).line(0, d, w, d).ops; },
    text: (w, h) => { const d = min(w, h) * 0.18; return inset(w, h, d, d, 0, 0); },
  },
  {
    id: "manual-operation", label: "Manual operation", keywords: ["trapezoid", "inverted"], size: [180, 110],
    body: (w, h) => { const o = min(w * 0.2, h * 0.5); return path().poly([[0, 0], [w, 0], [w - o, h], [o, h]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.2, h * 0.5), 0),
  },
  {
    id: "delay", label: "Delay", keywords: ["wait", "d shape"], size: [160, 110],
    body: (w, h) => { const r = min(w * 0.5, h * 0.5); return path().M(0, 0).L(w - r, 0).arc(w - r, h / 2, r, h / 2, -H, H).L(0, h).Z().ops; },
    text: (w, h) => inset(w, h, 0, 0, min(w * 0.5, h * 0.5) * 0.4, 0),
  },
  {
    id: "stored-data", label: "Stored data", keywords: ["data storage", "bow"], size: [180, 110],
    body: (w, h) => { const e = min(w * 0.15, h * 0.25); return path().M(e, 0).L(w, 0).arc(w, h / 2, e, h / 2, -H, -PI - H).L(e, h).arc(e, h / 2, e, h / 2, H, PI + H).Z().ops; },
    text: (w, h) => { const e = min(w * 0.15, h * 0.25); return inset(w, h, e, 0, e, 0); },
  },
  { id: "merge", label: "Merge", keywords: ["inverted triangle", "funnel"], size: [140, 120], body: unitPoly([[0, 0], [1, 0], [0.5, 1]]), text: (w, h) => inset(w, h, w * 0.22, 0, w * 0.22, h * 0.45) },
  {
    id: "or", label: "Or", keywords: ["circle plus", "junction"], size: [100, 100], body: ellipse,
    lines: (w, h) => path().line(w / 2, 0, w / 2, h).line(0, h / 2, w, h / 2).ops,
  },
  {
    id: "summing-junction", label: "Summing junction", keywords: ["circle x", "and"], size: [100, 100], body: ellipse,
    lines: (w, h) => { const [ax, ay] = at(w, h, -PI / 4), [bx, by] = at(w, h, (3 * PI) / 4), [cx, cy] = at(w, h, PI / 4), [dx, dy] = at(w, h, (-3 * PI) / 4); return path().line(ax, ay, bx, by).line(cx, cy, dx, dy).ops; },
  },
  {
    id: "display", label: "Display", keywords: ["monitor", "screen", "output"], size: [180, 100],
    body: (w, h) => { const c = min(w * 0.2, h * 0.5), r = min(w * 0.2, h * 0.5); return path().M(0, h / 2).L(c, 0).L(w - r, 0).arc(w - r, h / 2, r, h / 2, -H, H).L(c, h).Z().ops; },
    text: (w, h) => inset(w, h, min(w * 0.2, h * 0.5), 0, min(w * 0.2, h * 0.5) * 0.5, 0),
  },
  {
    id: "off-page", label: "Off-page connector", keywords: ["page reference", "shield", "pentagon down"], size: [120, 130],
    body: unitPoly([[0, 0], [1, 0], [1, 0.62], [0.5, 1], [0, 0.62]]), text: (w, h) => inset(w, h, 0, 0, 0, h * 0.35),
  },
  {
    id: "annotation-right", label: "Annotation (brace, text right)", keywords: ["comment", "note", "brace"], size: [200, 120], open: true,
    body: (w, h) => { const bw = min(w * 0.2, 28); return mirrorX(brace(bw, h), bw); },
    text: (w, h) => inset(w, h, min(w * 0.2, 28) + 6, 0, 0, 0),
    preview: (w, h) => { const bw = min(w * 0.2, 28); return textLines(bw + w * 0.12, h * 0.2, w - bw - w * 0.15, h * 0.6); },
  },
  {
    id: "annotation-left", label: "Annotation (brace, text left)", keywords: ["comment", "note", "brace"], size: [200, 120], open: true,
    body: (w, h) => { const bw = min(w * 0.2, 28); return brace(bw, h).map((s) => (s[0] === "Z" ? s : s[0] === "C" ? ["C", s[1] + w - bw, s[2], s[3] + w - bw, s[4], s[5] + w - bw, s[6]] : [s[0], s[1] + w - bw, s[2]])) as Ops; },
    text: (w, h) => inset(w, h, 0, 0, min(w * 0.2, 28) + 6, 0),
    preview: (w, h) => { const bw = min(w * 0.2, 28); return textLines(w * 0.03, h * 0.2, w - bw - w * 0.15, h * 0.6); },
  },
  {
    id: "annotation", label: "Text annotation", keywords: ["comment", "note", "bracket", "bpmn"], size: [200, 110], open: true,
    body: (w, h) => { const bw = min(w * 0.15, 20); return path().poly([[bw, 0], [0, 0], [0, h], [bw, h]], false).ops; },
    text: (w, h) => inset(w, h, 10, 0, 0, 0),
    preview: (w, h) => textLines(min(w * 0.15, 20) + w * 0.08, h * 0.2, w * 0.65, h * 0.6),
  },
  {
    id: "sequential-access-storage", label: "Sequential access storage", keywords: ["tape", "magnetic tape", "q"], size: [130, 120],
    body: (w, h) => { const d = min(w * 0.85, h); return path().ellipse(d / 2, h / 2, d / 2, h / 2).ops; },
    lines: (w, h) => path().line(min(w * 0.85, h) / 2, h, w, h).ops,
    text: (w, h) => { const d = min(w * 0.85, h); return inset(w, h, d * 0.15, h * 0.15, w - d * 0.85, h * 0.15); },
  },
  {
    id: "multi-process", label: "Multiple processes", keywords: ["stack", "processes", "pages"], size: [180, 120], layered: true,
    body: (w, h) => {
      const o = min(w, h) * 0.08, r = min(8, w * 0.1);
      return path().rrect(2 * o, 0, w - 2 * o, h - 2 * o, r).rrect(o, o, w - 2 * o, h - 2 * o, r).rrect(0, 2 * o, w - 2 * o, h - 2 * o, r).ops;
    },
    text: (w, h) => { const o = min(w, h) * 0.08; return inset(w, h, 0, 2 * o, 2 * o, 0); },
  },
  {
    id: "paper-tape", label: "Paper tape", keywords: ["punched tape", "flag", "wave"], size: [180, 110],
    body: (w, h) => { const a = h * 0.1; return path().M(0, a).C(w / 3, -a, (2 * w) / 3, 3 * a, w, a).L(w, h - a).C((2 * w) / 3, h - 3 * a, w / 3, h + a, 0, h - a).Z().ops; },
    text: (w, h) => inset(w, h, 0, h * 0.15),
  },
  {
    id: "window", label: "Window", keywords: ["browser", "screen", "card", "header"], size: [180, 120],
    body: (w, h) => path().rrect(0, 0, w, h, min(10, w * 0.1, h * 0.1)).ops,
    lines: (w, h) => { const b = min(h * 0.25, 26); return path().line(0, b, w, b).ops; },
    text: (w, h) => inset(w, h, 0, min(h * 0.25, 26), 0, 0),
  },
  {
    id: "window-filled", label: "Window with title bar", keywords: ["browser", "card", "header", "title"], size: [180, 120],
    body: (w, h) => path().rrect(0, 0, w, h, min(10, w * 0.1, h * 0.1)).ops,
    ink: (w, h) => { const r = min(10, w * 0.1, h * 0.1), b = min(h * 0.25, 26); return path().rrect(0, 0, w, b, [r, r, 0, 0]).ops; },
    text: (w, h) => inset(w, h, 0, min(h * 0.25, 26), 0, 0),
  },
  {
    id: "parallelogram-left", label: "Parallelogram (left)", keywords: ["data", "slant"], size: [180, 110],
    body: (w, h) => { const o = min(w * 0.25, h * 0.5); return path().poly([[0, 0], [w - o, 0], [w, h], [o, h]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.25, h * 0.5) * 0.6, 0),
  },
  {
    id: "step", label: "Step", keywords: ["chevron", "notch", "flag"], size: [180, 100],
    body: (w, h) => { const n = min(w * 0.2, h * 0.4); return path().poly([[0, 0], [w, 0], [w, h], [0, h], [n, h / 2]]).ops; },
    text: (w, h) => inset(w, h, min(w * 0.2, h * 0.4), 0, 0, 0),
  },
  {
    id: "double-circle", label: "Double circle", keywords: ["intermediate event", "ring"], size: [110, 110], body: ellipse, text: ellipseText,
    lines: (w, h) => { const d = min(6, w * 0.08, h * 0.08); return path().ellipse(w / 2, h / 2, w / 2 - d, h / 2 - d).ops; },
  },
  {
    id: "circle-dot", label: "Circle with dot", keywords: ["target", "point"], size: [110, 110], body: ellipse,
    ink: (w, h) => path().ellipse(w / 2, h / 2, w * 0.16, h * 0.16).ops,
  },
  { id: "dot", label: "Filled circle", keywords: ["end", "solid", "point"], size: [100, 100], body: ellipse, ink: ellipse },
  {
    id: "card", label: "Card", keywords: ["punch card", "cut corner"], size: [170, 120],
    body: (w, h) => { const c = cut(w, h); return path().poly([[c, 0], [w, 0], [w, h], [0, h], [0, c]]).ops; },
  },
  {
    id: "note", label: "Note", keywords: ["page", "folded corner", "dog ear"], size: [160, 130],
    body: (w, h) => { const c = cut(w, h) * 0.8; return path().poly([[0, 0], [w, 0], [w, h - c], [w - c, h], [0, h]]).ops; },
    lines: (w, h) => { const c = cut(w, h) * 0.8; return path().poly([[w, h - c], [w - c, h - c], [w - c, h]], false).ops; },
  },
  {
    id: "loop-limit", label: "Loop limit", keywords: ["loop", "cut corners"], size: [180, 100],
    body: (w, h) => { const c = cut(w, h); return path().poly([[c, 0], [w - c, 0], [w, c], [w, h], [0, h], [0, c]]).ops; },
  },
  { id: "collate", label: "Collate", keywords: ["hourglass", "sort"], size: [110, 130], body: (w, h) => path().poly([[0, 0], [w, 0], [0, h], [w, h]]).ops, text: below },
  { id: "sort", label: "Sort", keywords: ["diamond line"], size: [140, 140], body: diamond, lines: (w, h) => path().line(0, h / 2, w, h / 2).ops, text: (w, h) => centerBox(w, h, 0.56, 0.56) },
  { id: "lightning", label: "Lightning", keywords: ["bolt", "event", "trigger", "power"], size: [80, 130], body: unitPoly([[0.62, 0], [0.12, 0.58], [0.46, 0.58], [0.3, 1], [0.88, 0.38], [0.54, 0.38], [0.74, 0]]), text: below },
  {
    id: "text-lines", label: "Text block", keywords: ["paragraph", "lines", "comment"], size: [160, 90], open: true,
    body: (w, h) => { const p = path(); [0.12, 0.37, 0.62, 0.87].forEach((f, i) => p.line(0, h * f, w * (i === 3 ? 0.6 : 1), h * f)); return p.ops; },
  },
  {
    id: "braces", label: "Braces", keywords: ["curly", "group", "{ }"], size: [180, 120], open: true,
    body: (w, h) => { const bw = min(w * 0.2, 28); return [...brace(bw, h), ...mirrorX(brace(bw, h), bw).map((s) => (s[0] === "Z" ? s : s[0] === "C" ? ["C", s[1] + w - bw, s[2], s[3] + w - bw, s[4], s[5] + w - bw, s[6]] : [s[0], s[1] + w - bw, s[2]])) as Ops]; },
    text: (w, h) => inset(w, h, min(w * 0.2, 28) + 4, 0),
  },
  { id: "burst", label: "Bumpy shape", keywords: ["cloud", "callout", "starburst", "badge"], size: [180, 120], body: (w, h) => bumps(22, 0.14, w, h), text: (w, h) => centerBox(w, h, 0.76, 0.7) },
  {
    id: "folder", label: "Folder", keywords: ["directory", "files"], size: [170, 130],
    body: (w, h) => { const t = min(h * 0.16, 22); return path().poly([[0, 0], [w * 0.38, 0], [w * 0.46, t], [w, t], [w, h], [0, h]]).ops; },
    text: (w, h) => inset(w, h, 0, min(h * 0.16, 22), 0, 0),
  },
  {
    id: "bucket", label: "Bucket", keywords: ["bowl", "cup", "pool", "basket"], size: [150, 130],
    body: (w, h) => { const e = capOf(w, h); return path().M(0, e).L(w * 0.12, h - e).arc(w / 2, h - e, w * 0.38, e, PI, 0).L(w, e).arc(w / 2, e, w / 2, e, 0, -PI).Z().ops; },
    lines: cylinderRim, text: (w, h) => inset(w, h, w * 0.12, capOf(w, h) * 2, w * 0.12, capOf(w, h)),
  },

  // ---------- BPMN ----------
  { id: "bpmn-task", label: "Task", keywords: ["activity", "bpmn"], size: [180, 110], body: (w, h) => path().rrect(0, 0, w, h, min(12, w * 0.1, h * 0.1)).ops },
  {
    id: "bpmn-subprocess", label: "Sub-process", keywords: ["collapsed", "activity", "bpmn"], size: [180, 110],
    body: (w, h) => path().rrect(0, 0, w, h, min(12, w * 0.1, h * 0.1)).ops,
    lines: (w, h) => { const s = min(16, h * 0.22, w * 0.2), x = w / 2 - s / 2, y = h - s - min(5, h * 0.06); return path().rect(x, y, s, s).line(x + s * 0.25, y + s / 2, x + s * 0.75, y + s / 2).line(x + s / 2, y + s * 0.25, x + s / 2, y + s * 0.75).ops; },
    text: (w, h) => inset(w, h, 0, 0, 0, min(16, h * 0.22) + 6),
  },
  {
    id: "bpmn-call-activity", label: "Call activity", keywords: ["global task", "thick", "bpmn"], size: [180, 110],
    body: (w, h) => path().rrect(0, 0, w, h, min(12, w * 0.1, h * 0.1)).ops,
    ink: (w, h) => { const r = min(12, w * 0.1, h * 0.1), d = min(5, w * 0.05, h * 0.05); return path().rrect(0, 0, w, h, r).rrect(d, d, w - 2 * d, h - 2 * d, Math.max(0, r - d)).ops; },
  },
  { id: "bpmn-start", label: "Start event", keywords: ["event", "circle", "bpmn"], size: [80, 80], body: ellipse, text: below },
  {
    id: "bpmn-intermediate", label: "Intermediate event", keywords: ["event", "double circle", "bpmn"], size: [80, 80], body: ellipse, text: below,
    lines: (w, h) => { const d = min(5, w * 0.08, h * 0.08); return path().ellipse(w / 2, h / 2, w / 2 - d, h / 2 - d).ops; },
  },
  {
    id: "bpmn-end", label: "End event", keywords: ["event", "thick circle", "stop", "bpmn"], size: [80, 80], body: ellipse, text: below,
    ink: (w, h) => { const d = min(6, w * 0.1, h * 0.1); return path().ellipse(w / 2, h / 2, w / 2, h / 2).ellipse(w / 2, h / 2, w / 2 - d, h / 2 - d).ops; },
  },
  {
    id: "bpmn-message", label: "Message event", keywords: ["envelope", "email", "event", "bpmn"], size: [80, 80], body: ellipse,
    lines: (w, h) => { const x = w * 0.28, y = h * 0.34, ew = w * 0.44, eh = h * 0.32; return path().rect(x, y, ew, eh).poly([[x, y], [x + ew / 2, y + eh * 0.55], [x + ew, y]], false).ops; },
    text: below,
  },
  {
    id: "bpmn-timer", label: "Timer event", keywords: ["clock", "time", "event", "bpmn"], size: [80, 80], body: ellipse,
    lines: (w, h) => path().ellipse(w / 2, h / 2, w * 0.32, h * 0.32).poly([[w / 2, h * 0.3], [w / 2, h / 2], [w * 0.64, h * 0.58]], false).ops,
    text: below,
  },
  {
    id: "bpmn-gateway", label: "Exclusive gateway", keywords: ["xor", "decision", "diamond x", "bpmn"], size: [90, 90], body: diamond,
    lines: (w, h) => path().line(w * 0.36, h * 0.36, w * 0.64, h * 0.64).line(w * 0.64, h * 0.36, w * 0.36, h * 0.64).ops, text: below,
  },
  {
    id: "bpmn-parallel", label: "Parallel gateway", keywords: ["and", "fork", "join", "diamond plus", "bpmn"], size: [90, 90], body: diamond,
    lines: (w, h) => path().line(w / 2, h * 0.3, w / 2, h * 0.7).line(w * 0.3, h / 2, w * 0.7, h / 2).ops, text: below,
  },
  {
    id: "bpmn-inclusive", label: "Inclusive gateway", keywords: ["or", "diamond circle", "bpmn"], size: [90, 90], body: diamond,
    lines: (w, h) => path().ellipse(w / 2, h / 2, w * 0.22, h * 0.22).ops, text: below,
  },
  {
    id: "bpmn-event-gateway", label: "Event-based gateway", keywords: ["event", "diamond", "bpmn"], size: [90, 90], body: diamond,
    lines: (w, h) => path().ellipse(w / 2, h / 2, w * 0.25, h * 0.25).ellipse(w / 2, h / 2, w * 0.2, h * 0.2).add(ngon(5, w * 0.22, h * 0.21).map((s) => (s[0] === "Z" ? s : s[0] === "C" ? s : [s[0], s[1] + w * 0.39, s[2] + h * 0.4])) as Ops).ops,
    text: below,
  },
  {
    id: "bpmn-data-object", label: "Data object", keywords: ["document", "file", "page", "bpmn"], size: [90, 120],
    body: (w, h) => { const f = min(w, h) * 0.28; return path().poly([[0, 0], [w - f, 0], [w, f], [w, h], [0, h]]).ops; },
    lines: (w, h) => { const f = min(w, h) * 0.28; return path().poly([[w - f, 0], [w - f, f], [w, f]], false).ops; },
    text: (w, h) => inset(w, h, 0, min(w, h) * 0.28, 0, 0),
  },
  {
    id: "bpmn-data-store", label: "Data store", keywords: ["database", "cylinder", "storage", "bpmn"], size: [110, 110],
    body: cylinder,
    lines: (w, h) => { const e = capOf(w, h); return path().add(cylinderRim(w, h)).arc(w / 2, e * 1.5, w / 2, e, PI, 0, true).arc(w / 2, e * 2, w / 2, e, PI, 0, true).ops; },
    text: (w, h) => inset(w, h, 0, capOf(w, h) * 3, 0, capOf(w, h)),
  },
  { id: "bpmn-group", label: "Group", keywords: ["dashed", "boundary", "bpmn"], size: [240, 160], dash: "dashed", body: (w, h) => path().rrect(0, 0, w, h, min(14, w * 0.1, h * 0.1)).ops },
  {
    id: "bpmn-pool", label: "Pool", keywords: ["lane", "swimlane", "participant", "bpmn"], size: [400, 160],
    body: rect, lines: (w, h) => { const b = min(32, w * 0.15); return path().line(b, 0, b, h).ops; },
    text: (w, h) => inset(w, h, min(32, w * 0.15), 0, 0, 0),
  },
];

for (const s of S) defineShape(s);

export const BASIC = [
  "rectangle", "rounded", "ellipse", "triangle", "diamond", "speech",
  "parallelogram", "star", "arrow-right", "arrow-left", "arrow-both", "pentagon",
  "octagon", "hexagon", "predefined-process", "trapezoid", "cloud", "cross",
  "cylinder", "brace-left", "brace-right", "chevron", "tag",
];
export const FLOWCHART = [
  "rectangle", "diamond", "terminator", "predefined-process", "document", "multi-document",
  "manual-input", "hexagon", "parallelogram", "cylinder", "direct-access-storage", "internal-storage",
  "manual-operation", "delay", "stored-data", "merge", "ellipse", "or",
  "summing-junction", "display", "off-page", "annotation-right", "annotation-left", "annotation",
  "sequential-access-storage", "multi-process", "paper-tape", "window", "window-filled",
  "trapezoid", "step", "parallelogram-left",
  "double-circle", "circle-dot", "dot", "card", "note", "loop-limit",
  "collate", "sort", "triangle", "lightning", "text-lines", "braces",
  "cloud", "burst", "folder", "bucket",
];
export const BPMN = [
  "bpmn-task", "bpmn-subprocess", "bpmn-call-activity", "bpmn-start", "bpmn-intermediate", "bpmn-end",
  "bpmn-message", "bpmn-timer", "bpmn-gateway", "bpmn-parallel", "bpmn-inclusive", "bpmn-event-gateway",
  "bpmn-data-object", "bpmn-data-store", "annotation", "bpmn-group", "bpmn-pool",
];

defineCategory({ id: "basic", label: "Basic shapes", shapes: BASIC });
defineCategory({ id: "flowchart", label: "Flowchart", shapes: FLOWCHART });
defineCategory({ id: "bpmn", label: "BPMN", shapes: BPMN });

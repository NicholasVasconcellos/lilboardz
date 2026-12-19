/** PNG and SVG export of the selection or the whole board. */
import { headFrom, polylineMid } from "./arrows";
import { embedOpenUrl, embedSiteName, gifMediaUrl, type ShapeRecord } from "@open-board/schema";
import { safeLinkHref } from "../../security/links";
import { EMOJI_FONT } from "./media";
import { toSvgPath, type Ops } from "@open-board/shapes";
import type { Box, Vec } from "./camera";
import type { Editor } from "./editor";
import { boxCenter } from "./geom";
import {
  arrowHeadPoints, dashArray, drawOutline, drawShape, geoColors, geoGlassAlpha, geoLayout, geoStrokeWidth, geoTextBox, geoVisibleFill, iconBackground, readableOn, stickyLayout, textPaint, textX,
  geoParts, geoRough, rectRough, arrowRough, dashAlpha, type RoughSpec,
} from "./render";
import { roughD, roundedRectD } from "./rough";
import { ensureThemeFonts } from "./fonts";
import { svgFontStyle } from "./svgFonts";
import { textLayoutFor, TEXT_PAD, type ShapeGeom } from "./shapes";
import { invalidateTextMetrics, layoutText, type TextLayout } from "./text";
import { iconColor, preloadIcons } from "./iconImages";
import { svgDataUrl, tintSvg } from "@open-board/schema";
import { FRAME_TITLE, frameTitleScale, PLAIN, textStyleOf, type TextStyle } from "./textStyle";
import {
  ACTIVE_THEME, CANVAS_BG, FONT_FAMILY, FONT_SIZE, FRAME_BG, FRAME_BORDER, FRAME_LABEL, INK, LABEL_BG, OUTLINE, PALETTE, swatch,
  STICKY_PADDING, STROKE_WIDTH,
} from "./theme";
import { beginGlassFrame, paintBackground } from "./effects";
import type { SurfaceToken } from "@open-board/schema";
import { activitySvg, joinCardSvg, NO_ENGAGE, type EngageCardContext } from "./activityCard";
import { preloadPinImages } from "../../engage/kinds/pin/boardImages";

const PAD = 32;
const MAX_SIDE = 8192;
const MAX_AREA = 16_000_000;

function exportShapes(editor: Editor, ids?: Iterable<string> | null): ShapeRecord[] {
  const set = ids ? editor.withDescendants(ids) : new Set(editor.zOrder());
  return editor.sortByZ(set).map((id) => editor.store.getShape(id)!).filter((s) => s && !editor.isHidden(s));
}

function exportBounds(editor: Editor, shapes: ShapeRecord[]): Box | null {
  if (!shapes.length) return null;
  const b = editor.contentBounds(shapes.map((s) => s.id))!;
  // Frame titles sit above the frame.
  const extra = shapes.some((s) => s.type === "frame") ? 24 : 0;
  return { x: b.x - PAD, y: b.y - PAD - extra, w: b.w + PAD * 2, h: b.h + PAD * 2 + extra };
}

export async function exportPng(editor: Editor, ids?: Iterable<string> | null): Promise<Blob | null> {
  const canvas = await renderShapesToCanvas(editor, exportShapes(editor, ids), { scale: 2 });
  if (!canvas) return null;
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

/**
 * Draw shapes onto a new canvas (PNG export, pin picture capture). `maxSide` caps the longest
 * side in px; `skipTypes` leaves shape types out; `pad` false crops to the shapes' bounds.
 */
export async function renderShapesToCanvas(
  editor: Editor,
  list: ShapeRecord[],
  o: { scale?: number; maxSide?: number; skipTypes?: ReadonlySet<string>; pad?: boolean; background?: string } = {},
): Promise<HTMLCanvasElement | null> {
  const shapes = o.skipTypes ? list.filter((s) => !o.skipTypes!.has(s.type)) : list;
  let b = exportBounds(editor, shapes);
  if (!b) return null;
  if (o.pad === false) {
    const c = editor.contentBounds(shapes.map((s) => s.id));
    if (!c || c.w <= 0 || c.h <= 0) return null;
    b = c;
  }
  let scale = o.scale ?? 2;
  if (o.maxSide) scale = Math.min(scale, o.maxSide / Math.max(b.w, b.h));
  scale = Math.min(scale, MAX_SIDE / b.w, MAX_SIDE / b.h, Math.sqrt(MAX_AREA / (b.w * b.h)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(b.w * scale));
  canvas.height = Math.max(1, Math.round(b.h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (o.background) {
    ctx.fillStyle = o.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else paintBackground(ctx, canvas.width, canvas.height, ACTIVE_THEME.canvas.background);
  ctx.setTransform(scale, 0, 0, scale, -b.x * scale, -b.y * scale);
  await preloadIcons(shapes);
  await preloadPinImages(shapes);
  await ensureThemeFonts(ACTIVE_THEME);
  // Fonts may have just loaded: measure text with them now, not on the next frame.
  invalidateTextMetrics();
  const env = { ...editor.renderEnv(1), editingId: null, faded: new Set<string>(), badges: false, animate: false, stillMedia: true, exporting: true };
  beginGlassFrame(Infinity);
  for (const s of shapes) drawShape(ctx, s, env);
  return canvas;
}

/** Shapes a capture of `ids` draws (with frame children, z-ordered, visible). */
export function shapesFor(editor: Editor, ids: Iterable<string>): ShapeRecord[] {
  return exportShapes(editor, ids);
}

// ---------------------------------------------------------------------
/** Characters XML 1.0 forbids (C0 controls except tab/LF/CR, lone surrogates, U+FFFE/FFFF). */
export { esc } from "./esc";
import { esc } from "./esc";
const n = (v: number) => (Math.round(v * 100) / 100).toString();

/** Id of the shared glass sheen gradient in exported SVG `<defs>`. */
const SHEEN_ID = "ob-glass-sheen";

/**
 * Glass overlay for a rect-like surface: top sheen plus a bright inner rim.
 * SVG export has no backdrop blur (viewers differ); glass is a translucent tint.
 */
function glassRectSvg(x: number, y: number, w: number, h: number, rx: string, tok: SurfaceToken): string {
  const g = tok.glass;
  if (!g) return "";
  const sheen = g.sheen ? `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${rx} fill="url(#${SHEEN_ID})" fill-opacity="${n(g.sheen)}"/>` : "";
  const r = tok.radius ? ` rx="${n(Math.max(0, tok.radius - 0.75))}"` : "";
  return sheen + `<rect x="${n(x + 0.75)}" y="${n(y + 0.75)}" width="${n(Math.max(0, w - 1.5))}" height="${n(Math.max(0, h - 1.5))}"${r} fill="none" stroke="${esc(g.highlight)}" stroke-width="1.5"/>`;
}
const fillOpacity = (a: number | null | undefined) => (a === null || a === undefined || a >= 1 ? "" : ` fill-opacity="${n(a)}"`);

function svgText(l: TextLayout, box: Box, align: string, color: string, vCenter: boolean, st: TextStyle = PLAIN): string {
  if (!l.lines.length) return "";
  const top = vCenter ? box.y + (box.h - l.height) / 2 : box.y;
  const t = textX(align, box.x, box.w);
  const anchor = t.align === "center" ? "middle" : t.align === "right" ? "end" : "start";
  const spans = l.lines
    .map((line, i) => `<tspan x="${n(t.x)}" y="${n(top + i * l.lineHeight + l.lineHeight / 2)}">${esc(line) || " "}</tspan>`)
    .join("");
  const deco = [st.underline && "underline", st.strike && "line-through"].filter(Boolean).join(" ");
  const style = ` font-family="${esc(st.family)}" font-weight="${st.weight}"`
    + (st.letterSpacing ? ` letter-spacing="${n(st.letterSpacing * l.fontSize)}"` : "")
    + (st.italic ? ` font-style="italic"` : "") + (deco ? ` text-decoration="${deco}"` : "");
  return `<text font-size="${n(l.fontSize)}"${style} fill="${color}" text-anchor="${anchor}" dominant-baseline="central" xml:space="preserve">${spans}</text>`;
}

function rotAttr(g: ShapeGeom): string {
  if (!g.rotation) return "";
  const c = boxCenter(g.box);
  return ` transform="rotate(${n((g.rotation * 180) / Math.PI)} ${n(c.x)} ${n(c.y)})"`;
}

function dashAttr(dash: string, w: number): string {
  const d = dashArray(dash, w);
  const a = dashAlpha(dash);
  return (d.length ? ` stroke-dasharray="${d.map(n).join(" ")}"` : "") + (a < 1 ? ` stroke-opacity="${n(a)}"` : "");
}

/** Hand-drawn outline (themes with `rough`) as an SVG path at (x, y). */
function roughSvg(id: string, spec: RoughSpec, x: number, y: number, stroke: string, width: number, extra = ""): string {
  return `<path d="${roughD(spec.key, id, spec.src)}" transform="translate(${n(x)} ${n(y)})" fill="none" stroke="${esc(stroke)}" stroke-width="${n(width)}" stroke-linejoin="round" stroke-linecap="round"${extra}/>`;
}

function geoSvg(s: Extract<ShapeRecord, { type: "geo" }>): string {
  const c = geoColors(s);
  const w = geoStrokeWidth(s);
  const p = geoParts(s);
  const lw = w > 0 ? w : STROKE_WIDTH[s.props.size];
  const stroke = `stroke="${w > 0 ? c.stroke : "none"}" stroke-width="${n(w)}" stroke-linejoin="round" stroke-linecap="round"`;
  const dash = dashAttr(p.def.dash ?? s.props.dash, w);
  const fill = p.def.open ? "none" : c.fill ?? "none";
  const fo = fill === "none" ? "" : fillOpacity(geoGlassAlpha(s));
  const subpaths = p.def.layered ? splitSubpaths(p.body) : [p.body];
  const tok = ACTIVE_THEME.geo;
  const rough = ACTIVE_THEME.rough && w > 0 ? geoRough(s) : null;
  // Rectangles take the theme's corner radius (as on canvas).
  const rounded = !p.def.layered && s.props.geo === "rectangle" && !!tok.radius && !tok.wobble;
  const body = (o: Ops, dx = 0, dy = 0) => rounded
    ? `d="${roundedRectD(s.props.w, s.props.h, tok.radius!)}" transform="translate(${n(s.x + dx)} ${n(s.y + dy)})"`
    : `d="${toSvgPath(o, s.x + dx, s.y + dy)}"`;
  let out = "";
  const sh = tok.shadow;
  // Hard (unblurred) shadow under filled shapes, as on canvas.
  if (sh && !sh.blur && !tok.glass && fill !== "none" && !p.def.layered) out += `<path ${body(p.body, sh.x, sh.y)} fill="${esc(sh.color)}"/>`;
  out += subpaths.map((o) => `<path ${body(o)} fill="${esc(fill)}"${fo} ${rough ? `stroke="none"` : `${stroke}${dash}`}/>`).join("");
  if (rough) out += roughSvg(s.id, rough, s.x, s.y, c.stroke, w, dash);
  const detail = s.props.fill === "solid" && c.fill && !p.def.open ? readableOn(geoVisibleFill(s, c.fill)) : c.stroke;
  if (p.ink.length) out += `<path d="${toSvgPath(p.ink, s.x, s.y)}" fill="${detail}" fill-rule="evenodd"/>`;
  if (p.lines.length) out += `<path d="${toSvgPath(p.lines, s.x, s.y)}" fill="none" stroke="${detail}" stroke-width="${n(lw)}" stroke-linejoin="round" stroke-linecap="round"/>`;
  return out;
}

function splitSubpaths(ops: Ops): Ops[] {
  const out: Ops[] = [];
  for (const seg of ops) {
    if (seg[0] === "M" || !out.length) out.push([]);
    out[out.length - 1]!.push(seg);
  }
  return out;
}

export function shapeToSvg(s: ShapeRecord, g: ShapeGeom, engage: EngageCardContext = NO_ENGAGE): string {
  const op = s.opacity < 1 ? ` opacity="${n(s.opacity)}"` : "";
  const open = `<g${rotAttr(g)}${op}>`;
  switch (s.type) {
    case "sticky": {
      const sw = swatch(s.props.color);
      const { x, y } = s;
      const { w, h } = s.props;
      const inner = { x: x + STICKY_PADDING, y: y + STICKY_PADDING, w: w - STICKY_PADDING * 2, h: h - STICKY_PADDING * 2 };
      const tok = ACTIVE_THEME.sticky;
      const rx = tok.radius ? ` rx="${n(tok.radius)}"` : "";
      const sh = tok.shadow;
      const border = tok.border === undefined ? (s.props.color === "white" ? OUTLINE : null) : tok.border;
      // A hard shadow under see-through glass would grey its body: glass skips it.
      return `${open}` + (sh && !tok.glass ? `<rect x="${n(x + sh.x)}" y="${n(y + sh.y)}" width="${n(w)}" height="${n(h)}"${rx} fill="${esc(sh.color)}"/>` : "")
        + `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${rx} fill="${esc(sw.note)}"${fillOpacity(tok.glass?.alpha)}${border && !ACTIVE_THEME.rough ? ` stroke="${esc(border)}"${tok.borderWidth ? ` stroke-width="${n(tok.borderWidth)}"` : ""}` : ""}/>`
        + (border && ACTIVE_THEME.rough ? roughSvg(s.id, rectRough("sticky", s.id, w, h, tok.radius ?? 0), x, y, border, tok.borderWidth ?? 1) : "")
        + glassRectSvg(x, y, w, h, rx, tok)
        + (s.props.text ? svgText(stickyLayout(s), inner, s.props.align, textPaint(s).color, true, textStyleOf(s.props, "sticky")) : "")
        + `</g>`;
    }
    case "text": {
      const b = g.box;
      const c = textPaint(s).color;
      return `${open}${svgText(textLayoutFor(s), { x: b.x + TEXT_PAD, y: b.y + TEXT_PAD, w: b.w - TEXT_PAD * 2, h: b.h }, s.props.align, c, false, textStyleOf(s.props, "text"))}</g>`;
    }
    case "geo": {
      return `${open}${geoSvg(s)}`
        + (s.props.text ? svgText(geoLayout(s), geoTextBox(s), s.props.align, textPaint(s).color, true, textStyleOf(s.props, "geo")) : "")
        + `</g>`;
    }
    case "arrow": {
      const route = g.path ?? g.outline;
      const a = route[0]!;
      const b = route[route.length - 1]!;
      const w = STROKE_WIDTH[s.props.size];
      const color = swatch(s.props.color).solid;
      const head = (tip: Vec, from: Vec, kind: string) => {
        if (kind === "arrow") {
          const [p0, p1, p2] = arrowHeadPoints(tip, from, w);
          return `<polygon points="${n(p1.x)},${n(p1.y)} ${n(p0.x)},${n(p0.y)} ${n(p2.x)},${n(p2.y)}" fill="${color}" stroke="${color}" stroke-width="${n(w)}" stroke-linejoin="round"/>`;
        }
        if (kind === "dot") return `<circle cx="${n(tip.x)}" cy="${n(tip.y)}" r="${n(Math.max(4, w * 1.5))}" fill="${color}"/>`;
        return "";
      };
      let label = "";
      if (s.props.text) {
        const l = layoutText(s.props.text, FONT_SIZE[s.props.size], 240, PLAIN);
        const m = polylineMid(route);
        const box = { x: m.x - l.width / 2, y: m.y - l.height / 2, w: l.width, h: l.height };
        label = `<rect x="${n(box.x - 4)}" y="${n(box.y - 2)}" width="${n(box.w + 8)}" height="${n(box.h + 4)}" fill="${esc(LABEL_BG)}"/>` + svgText(l, box, "middle", color, false);
      }
      const pts = route.map((p) => `${n(p.x)},${n(p.y)}`).join(" ");
      const shaft = ACTIVE_THEME.rough
        ? roughSvg(s.id, arrowRough(s, route), a.x, a.y, color, w, dashAttr(s.props.dash, w))
        : `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(s.props.dash, w)}/>`;
      return `${open}${shaft}`
        + head(b, headFrom(route, "end"), s.props.arrowheadEnd) + head(a, headFrom(route, "start"), s.props.arrowheadStart) + label + `</g>`;
    }
    case "draw": {
      const o = drawOutline(s);
      if (!o.length) return "";
      const d = "M" + o.map((p) => `${n(p[0]! + s.x)},${n(p[1]! + s.y)}`).join("L") + "Z";
      const alpha = s.props.isHighlighter ? ` fill-opacity="0.35"` : "";
      return `${open}<path d="${d}" fill="${swatch(s.props.color).solid}"${alpha}/></g>`;
    }
    case "icon": {
      // Embedded as an image: the icon's SVG stays isolated from the exported document.
      const href = esc(svgDataUrl(tintSvg(s.props.svg, iconColor(s))));
      const bg = iconBackground(s);
      const box = bg.fill || bg.stroke
        ? `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.props.w)}" height="${n(s.props.h)}" rx="${n(bg.radius)}" fill="${bg.fill ? esc(bg.fill) : "none"}"` +
          (bg.stroke ? ` stroke="${esc(bg.stroke)}" stroke-width="${n(bg.width)}"` : "") + "/>"
        : "";
      const { flipX, flipY } = s.props;
      const mirror = flipX || flipY
        ? ` transform="translate(${n(flipX ? 2 * s.x + s.props.w : 0)} ${n(flipY ? 2 * s.y + s.props.h : 0)}) scale(${flipX ? -1 : 1} ${flipY ? -1 : 1})"`
        : "";
      return `${open}${box}<image${mirror} x="${n(s.x)}" y="${n(s.y)}" width="${n(s.props.w)}" height="${n(s.props.h)}" preserveAspectRatio="none" href="${href}"/></g>`;
    }
    case "emoji": {
      const { w, h, emoji, sticker } = s.props;
      const side = Math.min(w, h);
      const cx = s.x + w / 2, cy = s.y + h / 2;
      const fs = side * (sticker ? 0.72 : 0.86);
      const text = `<text x="${n(cx)}" y="${n(cy + fs * 0.06)}" font-size="${n(fs)}" font-family="${esc(EMOJI_FONT)}" text-anchor="middle" dominant-baseline="central"`;
      const outline = sticker
        ? `${text} stroke="#ffffff" stroke-width="${n(side * 0.09)}" stroke-linejoin="round" paint-order="stroke">${esc(emoji)}</text>`
        : "";
      return `${open}${outline}${text}>${esc(emoji)}</text></g>`;
    }
    case "gif": {
      const { w, h, gifId, alt } = s.props;
      // Links to GIPHY's static .gif; viewers that block remote images show nothing.
      return `${open}<image x="${n(s.x)}" y="${n(s.y)}" width="${n(w)}" height="${n(h)}" href="${esc(gifMediaUrl(gifId, "gif"))}" preserveAspectRatio="xMidYMid slice"><title>${esc(alt)}</title></image></g>`;
    }
    case "embed": {
      // A linked card, never an iframe: exported files must not load anything by themselves.
      const { x, y } = s;
      const { w, h, title, source } = s.props;
      let href: string | null = null;
      try {
        href = safeLinkHref(embedOpenUrl(source));
      } catch {
        href = null;
      }
      const ff = esc(PLAIN.family);
      // Text sits in a nested <svg> viewport, which clips it to the card (like the canvas ellipsis) without ids.
      const card = `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(Math.min(12, w / 8, h / 8))}" fill="${esc(FRAME_BG)}" stroke="${esc(FRAME_BORDER)}"/>`
        + `<svg x="${n(x + 12)}" y="${n(y)}" width="${n(Math.max(0, w - 24))}" height="${n(h)}" overflow="hidden">`
        + `<text x="0" y="${n(h - 30)}" font-size="14" font-weight="700" font-family="${ff}" fill="${esc(INK)}">${esc(title)}</text>`
        + `<text x="0" y="${n(h - 12)}" font-size="12" font-family="${ff}" fill="${esc(INK)}" fill-opacity="0.7">${esc(embedSiteName(source))}</text>`
        + `</svg>`;
      return `${open}${href ? `<a href="${esc(href)}">${card}</a>` : card}</g>`;
    }
    case "activity":
      return `${open}${activitySvg(s, engage)}</g>`;
    case "joincard":
      return `${open}${joinCardSvg(s, engage)}</g>`;
    case "frame": {
      const { x, y } = s;
      const { w, h } = s.props;
      const tok = ACTIVE_THEME.frame;
      const rx = tok.radius ? ` rx="${n(tok.radius)}"` : "";
      const sh = tok.shadow;
      const bw = tok.borderWidth;
      const fs = 12 * frameTitleScale(); // FRAME_LABEL_PX at zoom 1, as on canvas and PNG
      const T = FRAME_TITLE;
      return `${open}` + (sh && !sh.blur && !tok.glass ? `<rect x="${n(x + sh.x)}" y="${n(y + sh.y)}" width="${n(w)}" height="${n(h)}"${rx} fill="${esc(sh.color)}"/>` : "")
        + `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${rx} fill="${esc(FRAME_BG)}"${fillOpacity(tok.glass?.alpha)}${ACTIVE_THEME.rough ? "" : ` stroke="${esc(FRAME_BORDER)}"${bw ? ` stroke-width="${n(bw)}"` : ""}`}/>`
        + (ACTIVE_THEME.rough ? roughSvg(s.id, rectRough("frame", s.id, w, h, tok.radius ?? 0), x, y, FRAME_BORDER, bw ?? 1) : "")
        + glassRectSvg(x, y, w, h, rx, tok)
        + `<text x="${n(x)}" y="${n(y - 8)}" font-size="${n(fs)}" font-family="${esc(T.family)}" font-weight="${T.weight}"${T.letterSpacing ? ` letter-spacing="${n(T.letterSpacing * fs)}"` : ""}${T.underline ? ` text-decoration="underline"` : ""} fill="${FRAME_LABEL}">${esc(s.props.name || "Frame")}</text></g>`;
    }
  }
}

/** Shared `<defs>` for glass themes (empty otherwise). */
export function glassDefs(): string {
  const t = ACTIVE_THEME;
  if (!t.sticky.glass && !t.geo.glass && !t.frame.glass) return "";
  return `<defs><linearGradient id="${SHEEN_ID}" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="#ffffff" stop-opacity="1"/><stop offset="0.45" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs>\n`;
}

/** SVG of the selection or board, without embedded fonts (sync; see `exportSvg`). */
export function exportSvgMarkup(editor: Editor, ids?: Iterable<string> | null): string | null {
  const shapes = exportShapes(editor, ids);
  const b = exportBounds(editor, shapes);
  if (!b) return null;
  const body = shapes.map((s) => shapeToSvg(s, editor.geom(s), editor.engageCard)).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(b.x)} ${n(b.y)} ${n(b.w)} ${n(b.h)}" width="${n(b.w)}" height="${n(b.h)}" font-family="${esc(FONT_FAMILY)}">\n`
    + glassDefs()
    + `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="${esc(CANVAS_BG)}"/>\n${body}\n</svg>`;
}

/** SVG export with the bundled theme fonts it uses inlined (base64 `@font-face`), so it renders the same anywhere. */
export async function exportSvg(editor: Editor, ids?: Iterable<string> | null, fetchFn?: typeof fetch): Promise<string | null> {
  // Like PNG export: lay text out with the real webfonts, not fallback metrics.
  await ensureThemeFonts(ACTIVE_THEME);
  invalidateTextMetrics();
  const svg = exportSvgMarkup(editor, ids);
  if (!svg) return null;
  const style = await svgFontStyle(svg, fetchFn);
  if (!style) return svg;
  const open = svg.indexOf(">\n") + 2;
  return svg.slice(0, open) + style + svg.slice(open);
}

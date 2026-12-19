/**
 * Activity card and join card (plan 01, 3.2 and 3.4): canvas drawing and SVG export.
 * Theme tokens only (the QR tile is always black on white, for scanners).
 * Board data is drawn with fillText / escaped SVG text, never as HTML.
 */
import type { ShapeOf } from "@open-board/schema";
import { cardState, getKind, parseDef, parseResults, type ActivitySnapshot, type AnyDef } from "@open-board/schema/engage";
import { kindLabel } from "@open-board/schema/engage";
import { cleanText } from "@open-board/schema/collab";
import type { Box } from "./camera";
import { fillSurface, rectSurfacePath } from "./effects";
import { esc } from "./export";
import { layoutText, measure, type TextLayout } from "./text";
import { cssFont, FONT_STACKS, textStyleOf, type TextStyle } from "./textStyle";
import { ACCENT, ACTIVE_THEME, FRAME_LABEL, INK, OUTLINE, PALETTE } from "./theme";
import { canvasKinds } from "../../engage/kinds/canvas";
import type { CardEnv, KindCanvasUI } from "../../engage/kinds/types";
import { displayLink, qrMatrix, qrPath, QR_QUIET } from "../../engage/qr";

/** What the cards need from the engage session, read at draw time (never stored on the card). */
export interface EngageCardContext {
  /** Live session id from the board's collab link, or null. */
  liveSessionId: string | null;
  /** Join URL of the live session, or null. */
  joinUrl: string | null;
  /** Participant count (host tabs only), else null. */
  participants: number | null;
}
export const NO_ENGAGE: EngageCardContext = { liveSessionId: null, joinUrl: null, participants: null };

export const CARD_PAD = 20;
export const CARD_RADIUS = 16;
const SMALL_PX = 12;
const TITLE_MIN = 14;
const TITLE_MAX = 28;
const TITLE_LINES = 3;
/** Below this on-screen width only the surface, label and pill are drawn. */
export const CARD_LOD_PX = 120;
const PILL_H = 20;
const PILL_PX = 11;
const ELLIPSIS = "…";
/** QR tile colors: fixed for scanners, whatever the theme. */
export const QR_LIGHT = "#ffffff";
export const QR_DARK = "#000000";

const regular = (): TextStyle => textStyleOf({}, "geo");
const bold = (): TextStyle => textStyleOf({ bold: true }, "geo");
const mono = (): TextStyle => ({ ...regular(), family: FONT_STACKS.mono, letterSpacing: 0, key: "card-mono" });
const n = (v: number) => (Math.round(v * 100) / 100).toString();

// ---------------------------------------------------------------------------
// Model (shared by canvas and SVG)
// ---------------------------------------------------------------------------

export interface CardPill {
  text: string;
  tone: "accent" | "muted";
  dot: boolean;
  eyeOff: boolean;
}
export type CardBody =
  | { kind: "chart"; ui: KindCanvasUI | undefined; def: AnyDef; data: unknown | null; hidden?: boolean; state?: "draft" | "open" | "closed" }
  | { kind: "text"; text: string };
export interface ActivityModel {
  label: string;
  title: string;
  pill: CardPill;
  body: CardBody;
  footer: string;
}

export const answersText = (n: number) => (n === 0 ? "No answers yet" : n === 1 ? "1 answer" : `${n} answers`);

/** Parsed results per snapshot object (kinds cache layout per results object). */
const parsedCache = new WeakMap<object, { def: unknown; data: unknown | null }>();
function parsedData(def: unknown, snap: ActivitySnapshot): unknown | null {
  const hit = parsedCache.get(snap);
  if (hit && hit.def === def) return hit.data;
  const data = parseResults(def, snap.data);
  parsedCache.set(snap, { def, data });
  return data;
}

/**
 * Parsed def per stored def object. The store hands out the same `props.def` object until
 * the next write, so the per-kind layout caches (keyed by the parsed def) hit across frames.
 */
const defCache = new WeakMap<object, { kind: unknown; def: AnyDef | null }>();
function cachedDef(raw: Record<string, unknown>): AnyDef | null {
  const kind = getKind(raw.kind);
  if (!kind) return null;
  const hit = defCache.get(raw);
  if (hit && hit.kind === kind) return hit.def;
  const def = parseDef(raw);
  defCache.set(raw, { kind, def });
  return def;
}

export function activityModel(s: ShapeOf<"activity">, ctx: EngageCardContext): ActivityModel {
  const raw = s.props.def as Record<string, unknown>;
  const results = (s as { results?: ActivitySnapshot | null }).results ?? null;
  const kind = getKind(raw.kind);
  const def = kind ? cachedDef(raw) : null;
  if (!kind || !def) {
    return {
      label: "Activity",
      title: cleanText(typeof raw.title === "string" ? raw.title : "", 200),
      pill: { text: "Update needed", tone: "muted", dot: false, eyeOff: false },
      body: { kind: "text", text: "This activity needs a newer version of the app." },
      footer: "",
    };
  }
  const state = cardState(results, ctx.liveSessionId);
  const title = cleanText(def.title, 200);
  const label = kindLabel(kind, def);
  if (state === "draft" || !results) {
    return {
      label, title,
      pill: { text: "Draft", tone: "muted", dot: false, eyeOff: false },
      body: { kind: "chart", ui: canvasKinds.get(def.kind), def, data: null, state: "draft" },
      footer: "Not started",
    };
  }
  const open = state === "open";
  const pill: CardPill = { text: open ? "Live" : "Closed", tone: open ? "accent" : "muted", dot: open, eyeOff: results.hidden };
  const ui = canvasKinds.get(def.kind);
  const data = parsedData(raw, results);
  const body: CardBody =
    results.hidden && !ui?.drawsHidden
      ? { kind: "text", text: "Results hidden" }
      : { kind: "chart", ui, def, data, hidden: results.hidden, state: open ? "open" : "closed" };
  let footer = answersText(results.respondents);
  if (ui?.footer) {
    try {
      footer = ui.footer(def, data) || footer;
    } catch {
      /* keep the answer count */
    }
  }
  return { label, title, pill, body, footer };
}

const sentence = (t: string) => (!t ? "" : /[.!?]$/.test(t) ? t : `${t}.`);

/**
 * Screen reader description of a card (the hidden description slot, every kind): the kind's
 * `describe` when it has one, else label, title and its one-line `summary`; then the status.
 * Built on demand (not per frame).
 */
export function activityDescription(m: ActivityModel): string {
  const status = sentence(m.pill.text);
  const head = sentence(m.title ? `${m.label}: ${m.title}` : m.label);
  const b = m.body;
  if (b.kind === "text") return [head, status, sentence(b.text), sentence(m.footer)].filter(Boolean).join(" ");
  let core = "";
  try {
    if (b.ui?.describe) core = b.ui.describe(b.def, b.data, !!b.hidden);
    // Hidden results never reach the generic text (kinds that draw while hidden decide in `describe`).
    else core = [head, b.hidden ? "Results hidden." : b.ui ? sentence(b.ui.summary(b.def, b.data)) : "", sentence(m.footer)].filter(Boolean).join(" ");
  } catch {
    core = head;
  }
  return [sentence(core), status].filter(Boolean).join(" ");
}

/** Title: bold, auto-fit 14..28 px, at most 3 lines, ellipsis after that. */
export function titleLayout(title: string, w: number): TextLayout {
  const st = bold();
  for (let size = TITLE_MAX; size >= TITLE_MIN; size -= 2) {
    const l = layoutText(title, size, w, st);
    const longest = Math.max(0, ...title.split(/\s+/).map((t) => measure(t, size, st)));
    if (l.lines.length <= TITLE_LINES && longest <= w) return l;
  }
  const l = layoutText(title, TITLE_MIN, w, st);
  if (l.lines.length <= TITLE_LINES) return l;
  const lines = l.lines.slice(0, TITLE_LINES);
  let last = lines[TITLE_LINES - 1]!;
  while (last && measure(last + ELLIPSIS, TITLE_MIN, st) > w) last = [...last].slice(0, -1).join("");
  lines[TITLE_LINES - 1] = last.trimEnd() + ELLIPSIS;
  return { ...l, lines, height: lines.length * l.lineHeight };
}

/** Cut the middle of `text` so it fits `w` at `px`. */
export function middleEllipsis(text: string, w: number, px: number, st: TextStyle): string {
  if (measure(text, px, st) <= w) return text;
  const chars = [...text];
  let lo = 0, hi = chars.length;
  while (hi - lo > 1) {
    const k = (lo + hi) >> 1;
    const t = chars.slice(0, Math.ceil(k / 2)).join("") + ELLIPSIS + chars.slice(chars.length - Math.floor(k / 2)).join("");
    if (measure(t, px, st) <= w) lo = k;
    else hi = k;
  }
  return chars.slice(0, Math.ceil(lo / 2)).join("") + ELLIPSIS + chars.slice(chars.length - Math.floor(lo / 2)).join("");
}

interface ActivityLayout {
  header: { y: number; h: number };
  title: { x: number; y: number; w: number; layout: TextLayout | null };
  body: Box;
  footerY: number;
}

export function layoutActivity(box: Box, title: string): ActivityLayout {
  const x = box.x + CARD_PAD;
  const w = Math.max(1, box.w - CARD_PAD * 2);
  const headerY = box.y + CARD_PAD;
  const titleY = headerY + PILL_H + 10;
  const tl = title ? titleLayout(title, w) : null;
  const titleBottom = titleY + (tl?.height ?? 0);
  const footerY = box.y + box.h - CARD_PAD - SMALL_PX / 2;
  const bodyY = titleBottom + 12;
  const bodyBottom = footerY - SMALL_PX / 2 - 10;
  return {
    header: { y: headerY, h: PILL_H },
    title: { x, y: titleY, w, layout: tl },
    body: { x, y: bodyY, w, h: Math.max(0, bodyBottom - bodyY) },
    footerY,
  };
}

const cardEnv = (b: Box, zoom: number, extra?: Pick<CardEnv, "id" | "animate" | "state" | "hidden">): CardEnv => ({
  ...b, zoom, ink: INK, accent: ACCENT, muted: FRAME_LABEL,
  font: (px, b2) => cssFont(px, b2 ? bold() : regular()),
  ...extra,
});

const pillColor = (p: CardPill) => (p.tone === "accent" ? ACCENT : FRAME_LABEL);
function pillWidth(p: CardPill): number {
  return measure(p.text, PILL_PX, bold()) + 20 + (p.dot ? 12 : 0) + (p.eyeOff ? 16 : 0);
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

function drawSurface(ctx: CanvasRenderingContext2D, id: string, box: Box, zoom: number, frost: boolean): Path2D {
  const tok = { ...ACTIVE_THEME.geo, radius: CARD_RADIUS };
  const path = rectSurfacePath(box, tok, id);
  fillSurface(ctx, path, box, PALETTE.white.semi, tok, zoom, { frost });
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = Math.max(1, 1.5);
  ctx.stroke(path);
  return path;
}

function text(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, px: number, st: TextStyle, color: string, align: CanvasTextAlign = "left") {
  if (!t) return;
  ctx.font = cssFont(px, st);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(t, x, y);
}

function eyeOff(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 6, 3.6, 0, 0, Math.PI * 2);
  ctx.moveTo(cx - 6, cy + 5);
  ctx.lineTo(cx + 6, cy - 5);
  ctx.stroke();
  ctx.restore();
}

function drawPill(ctx: CanvasRenderingContext2D, p: CardPill, right: number, top: number) {
  const w = pillWidth(p);
  const x = right - w;
  const color = pillColor(p);
  ctx.beginPath();
  ctx.roundRect(x, top, w, PILL_H, PILL_H / 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  let tx = x + 10;
  const cy = top + PILL_H / 2;
  if (p.dot) {
    ctx.beginPath();
    ctx.arc(tx + 3, cy, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    tx += 12;
  }
  text(ctx, p.text, tx, cy, PILL_PX, bold(), color);
  if (p.eyeOff) eyeOff(ctx, x + w - 16, cy, color);
}

export interface CardDrawOpts {
  zoom: number;
  engage: EngageCardContext;
  frost?: boolean;
  /** Live canvas (card animations). Off for exports. */
  animate?: boolean;
}

export function drawActivity(ctx: CanvasRenderingContext2D, s: ShapeOf<"activity">, o: CardDrawOpts) {
  const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  const m = activityModel(s, o.engage);
  drawSurface(ctx, s.id, box, o.zoom, o.frost !== false);
  const L = layoutActivity(box, box.w * o.zoom < CARD_LOD_PX ? "" : m.title);
  const cy = L.header.y + L.header.h / 2;
  const pw = pillWidth(m.pill);
  ctx.save();
  ctx.beginPath();
  ctx.rect(L.title.x, L.header.y, Math.max(0, L.title.w - pw - 8), L.header.h);
  ctx.clip();
  text(ctx, m.label.toUpperCase(), L.title.x, cy, SMALL_PX, bold(), FRAME_LABEL);
  ctx.restore();
  drawPill(ctx, m.pill, box.x + box.w - CARD_PAD, L.header.y);
  if (box.w * o.zoom < CARD_LOD_PX) return; // level of detail
  const tl = L.title.layout;
  if (tl) tl.lines.forEach((line, i) => text(ctx, line, L.title.x, L.title.y + i * tl.lineHeight + tl.lineHeight / 2, tl.fontSize, bold(), INK));
  const b = L.body;
  if (b.h > 8) {
    if (m.body.kind === "text") {
      const l = layoutText(m.body.text, 14, b.w, regular());
      const top = b.y + (b.h - l.height) / 2;
      l.lines.forEach((line, i) => text(ctx, line, b.x + b.w / 2, top + i * l.lineHeight + l.lineHeight / 2, 14, regular(), FRAME_LABEL, "center"));
    } else if (m.body.ui) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(b.x, b.y, b.w, b.h);
      ctx.clip();
      try {
        m.body.ui.drawCard(ctx, m.body.def, m.body.data, cardEnv(b, o.zoom, { id: s.id, animate: !!o.animate, state: m.body.state, hidden: m.body.hidden }));
      } catch {
        /* a kind's drawer must never break the board */
      }
      ctx.restore();
    }
  }
  text(ctx, m.footer, L.title.x, L.footerY, SMALL_PX, regular(), FRAME_LABEL);
}

/**
 * Hover focus for a card (overlay canvas, page transform already applied): lets a kind
 * show detail under the pointer. True when the kind drew something.
 */
export function drawActivityHover(ctx: CanvasRenderingContext2D, s: ShapeOf<"activity">, o: CardDrawOpts, point: { x: number; y: number }): boolean {
  const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  if (box.w * o.zoom < CARD_LOD_PX || s.rotation) return false;
  const m = activityModel(s, o.engage);
  if (m.body.kind !== "chart" || !m.body.ui?.drawHover || m.body.data === null) return false;
  const b = layoutActivity(box, m.title).body;
  if (b.h <= 8 || point.x < b.x || point.x > b.x + b.w || point.y < b.y || point.y > b.y + b.h) return false;
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
  try {
    return m.body.ui.drawHover(ctx, m.body.def, m.body.data, cardEnv(b, o.zoom), point);
  } catch {
    return false;
  } finally {
    ctx.restore();
  }
}

/** The card's chart when its kind supports pinned focus and results are shown, else null. */
function pinTarget(s: ShapeOf<"activity">, engage: EngageCardContext) {
  const m = activityModel(s, engage);
  if (m.body.kind !== "chart" || !m.body.ui?.pin || m.body.data === null || s.rotation) return null;
  const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  return { pin: m.body.ui.pin, def: m.body.def, data: m.body.data, body: layoutActivity(box, m.title).body };
}

/** Number of items that can be pinned on a card (0: none). */
export function activityPinCount(s: ShapeOf<"activity">, engage: EngageCardContext): number {
  const t = pinTarget(s, engage);
  if (!t) return 0;
  try {
    return t.pin.count(t.def, t.data);
  } catch {
    return 0;
  }
}

/** Item under a page point on a card's body (tap to pin), or null. */
export function activityPinAt(s: ShapeOf<"activity">, o: CardDrawOpts, point: { x: number; y: number }): number | null {
  const t = pinTarget(s, o.engage);
  const b = t?.body;
  if (!t || !b || b.h <= 8 || point.x < b.x || point.x > b.x + b.w || point.y < b.y || point.y > b.y + b.h) return null;
  try {
    return t.pin.at(t.def, t.data, cardEnv(b, o.zoom), point);
  } catch {
    return null;
  }
}

/** Screen reader text for a pinned item, or "" when there is none. */
export function activityPinLabel(s: ShapeOf<"activity">, engage: EngageCardContext, index: number): string {
  const t = pinTarget(s, engage);
  if (!t) return "";
  try {
    return t.pin.label(t.def, t.data, index);
  } catch {
    return "";
  }
}

/** Pinned focus on a card (overlay canvas, page transform applied). True when drawn. */
export function drawActivityPin(ctx: CanvasRenderingContext2D, s: ShapeOf<"activity">, o: CardDrawOpts, index: number): boolean {
  if (s.props.w * o.zoom < CARD_LOD_PX) return false;
  const t = pinTarget(s, o.engage);
  if (!t || t.body.h <= 8) return false;
  const b = t.body;
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
  try {
    return t.pin.draw(ctx, t.def, t.data, cardEnv(b, o.zoom), index);
  } catch {
    return false;
  } finally {
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Join card
// ---------------------------------------------------------------------------

export const JOIN_TITLE = "Join in";
export const JOIN_NO_SESSION = "Start a session to show the join code.";
export const JOIN_OPEN_LINK = "Open this link to join";

interface JoinLayout {
  titleY: number;
  /** QR (or placeholder) square. */
  qr: Box;
  linkY: number;
  linkPx: number;
  hintY: number | null;
  footerY: number | null;
  innerX: number;
  innerW: number;
}

function layoutJoin(box: Box, hideQr: boolean, footer: boolean): JoinLayout {
  const innerX = box.x + CARD_PAD;
  const innerW = Math.max(1, box.w - CARD_PAD * 2);
  const titleY = box.y + CARD_PAD + 12;
  const footerY = footer ? box.y + box.h - CARD_PAD - SMALL_PX / 2 : null;
  const bottom = (footerY ?? box.y + box.h - CARD_PAD + 6) - SMALL_PX - 6;
  if (hideQr) {
    const mid = (titleY + 20 + bottom) / 2;
    return { titleY, qr: { x: innerX, y: mid, w: 0, h: 0 }, hintY: mid - 14, linkY: mid + 14, linkPx: 18, footerY, innerX, innerW };
  }
  const linkY = bottom;
  const top = titleY + 22;
  const side = Math.max(0, Math.min(innerW, linkY - 14 - top));
  const qr = { x: innerX + (innerW - side) / 2, y: top, w: side, h: side };
  return { titleY, qr, hintY: null, linkY, linkPx: SMALL_PX, footerY, innerX, innerW };
}

const joinedText = (n: number) => `${n} joined`;

export function drawJoinCard(ctx: CanvasRenderingContext2D, s: ShapeOf<"joincard">, o: CardDrawOpts) {
  const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  drawSurface(ctx, s.id, box, o.zoom, o.frost !== false);
  const url = o.engage.joinUrl;
  const footer = url !== null && o.engage.participants !== null;
  const L = layoutJoin(box, s.props.hideQr, footer);
  text(ctx, JOIN_TITLE, L.innerX, L.titleY, 20, bold(), INK);
  if (box.w * o.zoom < CARD_LOD_PX) return;
  const q = L.qr;
  if (!url) {
    // No session: dashed placeholder and a hint.
    if (q.w > 0) {
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(q.x, q.y, q.w, q.h, 12);
      ctx.stroke();
      ctx.restore();
    }
    const area = q.w > 0 ? q : { x: L.innerX, y: L.titleY + 20, w: L.innerW, h: Math.max(20, box.y + box.h - L.titleY - 40) };
    const l = layoutText(JOIN_NO_SESSION, 14, Math.max(1, area.w - 24), regular());
    const top = area.y + (area.h - l.height) / 2;
    l.lines.forEach((line, i) => text(ctx, line, area.x + area.w / 2, top + i * l.lineHeight + l.lineHeight / 2, 14, regular(), FRAME_LABEL, "center"));
    return;
  }
  const link = displayLink(url);
  if (s.props.hideQr) {
    text(ctx, JOIN_OPEN_LINK, L.innerX + L.innerW / 2, L.hintY!, 14, regular(), FRAME_LABEL, "center");
  } else if (q.w > 0) {
    const m = qrMatrix(url);
    const unit = q.w / (m.size + QR_QUIET * 2);
    ctx.fillStyle = QR_LIGHT;
    ctx.fillRect(q.x, q.y, q.w, q.h);
    ctx.fillStyle = QR_DARK;
    const ox = q.x + QR_QUIET * unit, oy = q.y + QR_QUIET * unit;
    for (let y = 0; y < m.size; y++) {
      for (let x = 0; x < m.size; x++) if (m.dark[y * m.size + x]) ctx.fillRect(ox + x * unit, oy + y * unit, unit, unit);
    }
  }
  const st = mono();
  text(ctx, middleEllipsis(link, L.innerW, L.linkPx, st), L.innerX + L.innerW / 2, L.linkY, L.linkPx, st, INK, "center");
  if (L.footerY !== null) text(ctx, joinedText(o.engage.participants!), L.innerX, L.footerY, SMALL_PX, regular(), FRAME_LABEL);
}

// ---------------------------------------------------------------------------
// SVG export
// ---------------------------------------------------------------------------

function svgSurface(box: Box): string {
  return `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="${CARD_RADIUS}" fill="${esc(PALETTE.white.semi)}" stroke="${esc(OUTLINE)}" stroke-width="1.5"/>`;
}

function svgText(t: string, x: number, y: number, px: number, st: TextStyle, color: string, anchor: "start" | "middle" | "end" = "start"): string {
  if (!t) return "";
  return `<text x="${n(x)}" y="${n(y)}" font-size="${n(px)}" font-family="${esc(st.family)}" font-weight="${st.weight}" fill="${esc(color)}" text-anchor="${anchor}" dominant-baseline="central">${esc(t)}</text>`;
}

function svgPill(p: CardPill, right: number, top: number): string {
  const w = pillWidth(p);
  const x = right - w;
  const color = esc(pillColor(p));
  const cy = top + PILL_H / 2;
  let out = `<rect x="${n(x)}" y="${n(top)}" width="${n(w)}" height="${PILL_H}" rx="${PILL_H / 2}" fill="none" stroke="${color}" stroke-width="1.2"/>`;
  let tx = x + 10;
  if (p.dot) {
    out += `<circle cx="${n(tx + 3)}" cy="${n(cy)}" r="3.5" fill="${color}"/>`;
    tx += 12;
  }
  out += svgText(p.text, tx, cy, PILL_PX, bold(), pillColor(p));
  if (p.eyeOff) {
    const ex = x + w - 16;
    out += `<path d="M${n(ex - 6)} ${n(cy)}a6 3.6 0 1 0 12 0a6 3.6 0 1 0 -12 0M${n(ex - 6)} ${n(cy + 5)}L${n(ex + 6)} ${n(cy - 5)}" fill="none" stroke="${color}" stroke-width="1.4"/>`;
  }
  return out;
}

export function activitySvg(s: ShapeOf<"activity">, engage: EngageCardContext = NO_ENGAGE): string {
  const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  const m = activityModel(s, engage);
  const L = layoutActivity(box, m.title);
  const cy = L.header.y + L.header.h / 2;
  let out = `<g>${svgSurface(box)}`;
  out += svgText(m.label.toUpperCase(), L.title.x, cy, SMALL_PX, bold(), FRAME_LABEL);
  out += svgPill(m.pill, box.x + box.w - CARD_PAD, L.header.y);
  const tl = L.title.layout;
  if (tl) tl.lines.forEach((line, i) => (out += svgText(line, L.title.x, L.title.y + i * tl.lineHeight + tl.lineHeight / 2, tl.fontSize, bold(), INK)));
  const b = L.body;
  if (b.h > 8) {
    if (m.body.kind === "text") {
      const l = layoutText(m.body.text, 14, b.w, regular());
      const top = b.y + (b.h - l.height) / 2;
      l.lines.forEach((line, i) => (out += svgText(line, b.x + b.w / 2, top + i * l.lineHeight + l.lineHeight / 2, 14, regular(), FRAME_LABEL, "middle")));
    } else if (m.body.ui) {
      try {
        out += m.body.ui.cardSvg(m.body.def, m.body.data, cardEnv(b, 1, { id: s.id, animate: false, state: m.body.state, hidden: m.body.hidden }));
      } catch {
        /* skip a broken kind drawer */
      }
    }
  }
  out += svgText(m.footer, L.title.x, L.footerY, SMALL_PX, regular(), FRAME_LABEL);
  return out + "</g>";
}

export function joinCardSvg(s: ShapeOf<"joincard">, engage: EngageCardContext = NO_ENGAGE): string {
  const box = { x: s.x, y: s.y, w: s.props.w, h: s.props.h };
  const url = engage.joinUrl;
  const footer = url !== null && engage.participants !== null;
  const L = layoutJoin(box, s.props.hideQr, footer);
  let out = `<g>${svgSurface(box)}` + svgText(JOIN_TITLE, L.innerX, L.titleY, 20, bold(), INK);
  const q = L.qr;
  if (!url) {
    if (q.w > 0) out += `<rect x="${n(q.x)}" y="${n(q.y)}" width="${n(q.w)}" height="${n(q.h)}" rx="12" fill="none" stroke="${esc(OUTLINE)}" stroke-width="1.5" stroke-dasharray="6 5"/>`;
    const area = q.w > 0 ? q : { x: L.innerX, y: L.titleY + 20, w: L.innerW, h: Math.max(20, box.y + box.h - L.titleY - 40) };
    const l = layoutText(JOIN_NO_SESSION, 14, Math.max(1, area.w - 24), regular());
    const top = area.y + (area.h - l.height) / 2;
    l.lines.forEach((line, i) => (out += svgText(line, area.x + area.w / 2, top + i * l.lineHeight + l.lineHeight / 2, 14, regular(), FRAME_LABEL, "middle")));
    return out + "</g>";
  }
  if (s.props.hideQr) out += svgText(JOIN_OPEN_LINK, L.innerX + L.innerW / 2, L.hintY!, 14, regular(), FRAME_LABEL, "middle");
  else if (q.w > 0) {
    const p = qrPath(url);
    const unit = q.w / (p.size + QR_QUIET * 2);
    out += `<rect x="${n(q.x)}" y="${n(q.y)}" width="${n(q.w)}" height="${n(q.h)}" fill="${QR_LIGHT}"/>`;
    out += `<path transform="translate(${n(q.x + QR_QUIET * unit)} ${n(q.y + QR_QUIET * unit)}) scale(${n(unit)})" d="${p.d}" fill="${QR_DARK}" shape-rendering="crispEdges"/>`;
  }
  const st = mono();
  out += svgText(middleEllipsis(displayLink(url), L.innerW, L.linkPx, st), L.innerX + L.innerW / 2, L.linkY, L.linkPx, st, INK, "middle");
  if (L.footerY !== null) out += svgText(joinedText(engage.participants!), L.innerX, L.footerY, SMALL_PX, regular(), FRAME_LABEL);
  return out + "</g>";
}

/**
 * Adapter over the app's shared schema (@open-board/schema).
 * The shared schema defines what a valid record is. This file adds what the MCP layer needs on top:
 * friendly defaults for model input, partial-update parsing, and stricter limits for untrusted callers.
 */
import { z } from 'zod';
import * as S from '@open-board/schema';
import * as Shapes from '@open-board/shapes';
import { cleanText } from '@open-board/schema';
import { MAX_DEF_BYTES, getKind, isStorableDef } from '@open-board/schema/engage';

export const RECORDS_KEY = S.ROOT_MAP;
export const META_KEY = S.META_MAP;
export const BOARD_ICONS = S.BOARD_ICONS;
export const MAX_BOARD_NAME = S.MAX_BOARD_NAME;
export const parseBoardIcon = S.parseBoardIcon;
export const parseBoardName = S.parseBoardName;
export const DEFAULT_PAGE = S.DEFAULT_PAGE_ID;
export const COLORS = S.COLORS;
/** Palette name (follows the board theme) or a fixed custom color '#rrggbb'. */
export const ColorInput = S.Color.describe(`Palette name (${S.COLORS.join('|')}; follows the board theme) or custom '#rrggbb' (fixed on every theme)`);
const COLOR_KEYS = ['color', 'fillColor', 'strokeColor', 'textColor', 'highlight'] as const;
/** Custom colors are stored lowercase so equal colors compare equal. */
function lowerHex(props: Record<string, unknown>) {
  for (const k of COLOR_KEYS) if (S.isHexColor(props[k])) props[k] = (props[k] as string).toLowerCase();
}
/** True for a built-in or loaded shape kind. */
export const hasGeoKind = (id: string): boolean => Shapes.hasShape(id);

/** Built-in geo shape kinds (basic, flowchart, BPMN). Pack shapes use `<packId>/<shapeId>`. */
export const GEO_KINDS: readonly string[] = [...new Set(Shapes.listCategories().filter((c) => !c.pack).flatMap((c) => c.shapes))];

export interface ShapeKind { id: string; label: string; categories: string[]; w: number; h: number }
/** Built-in shape kinds for models, optionally filtered by search words and/or category id. */
export function shapeKinds(q: { query?: string; category?: string } = {}): ShapeKind[] {
  const cats = Shapes.listCategories().filter((c) => !c.pack);
  const allowed = q.query?.trim() ? new Set(Shapes.searchShapes(q.query).map((d) => d.id)) : null;
  const out = new Map<string, ShapeKind>();
  for (const c of cats) {
    if (q.category && c.id !== q.category) continue;
    for (const id of c.shapes) {
      if (allowed && !allowed.has(id)) continue;
      const known = out.get(id);
      if (known) { known.categories.push(c.id); continue; }
      const d = Shapes.getShapeDef(id);
      const [w, h] = d.size ?? [160, 100];
      out.set(id, { id, label: d.label, categories: [c.id], w, h });
    }
  }
  return [...out.values()];
}
export const SHAPE_CATEGORIES = Shapes.listCategories().filter((c) => !c.pack).map((c) => c.id);

/** Stricter than the app (+-1e7) so float32 renderers stay precise. */
export const WORLD_LIMIT = 1_000_000;
export const MAX_TEXT = 10_000;
/** Hard caps that keep any single board cheap to process. */
export const MAX_SHAPES_PER_BOARD = S.MAX_RECORDS;
export const MAX_TOTAL_POINTS = S.MAX_TOTAL_POINTS;
export const MAX_DOC_BYTES = 20 * 1024 * 1024;

export const SHAPE_TYPES = ['sticky', 'text', 'geo', 'arrow', 'draw', 'frame', 'emoji', 'gif', 'icon', 'embed', 'activity', 'joincard'] as const satisfies readonly S.ShapeType[];
export type ShapeType = (typeof SHAPE_TYPES)[number];
export const ShapeTypeEnum = z.enum(SHAPE_TYPES);
export type ShapeRecord = S.ShapeRecord;

export const ShapeId = S.ShapeId;
/** MVP boards have one page. Frames are the only shape parents. */
export const ParentId = z.union([z.literal(DEFAULT_PAGE), S.ShapeId]);

const DEFAULTS: Record<ShapeType, Record<string, unknown>> = {
  sticky: { w: 200, h: 200, color: 'yellow', size: 'm', align: 'middle', text: '' },
  text: { w: 200, color: 'black', size: 'm', align: 'start', autoSize: true, text: '' },
  geo: { w: 160, h: 100, geo: 'rectangle', color: 'black', fill: 'white', dash: 'solid', size: 'm', align: 'middle', text: '' },
  arrow: { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, bend: 0, color: 'black', dash: 'solid', size: 'm', arrowheadStart: 'none', arrowheadEnd: 'arrow', text: '' },
  draw: { color: 'black', size: 'm', isHighlighter: false, isComplete: true },
  frame: { w: 800, h: 600, name: 'Frame' },
  emoji: { w: 96, h: 96, sticker: false },
  gif: { w: 240, h: 180, provider: 'giphy', alt: '' },
  icon: { w: 64, h: 64, name: 'Icon', color: 'black' },
  embed: { w: 640, h: 360, title: '' },
  // Audience activity card: props.def is the activity definition (see create_activity).
  activity: { w: S.ACTIVITY_DEFAULT_W, h: S.ACTIVITY_DEFAULT_H },
  joincard: { w: S.JOINCARD_DEFAULT_W, h: S.JOINCARD_DEFAULT_H, hideQr: false },
};

const PROPS: Record<ShapeType, z.ZodObject<z.ZodRawShape>> = {
  sticky: S.StickyProps, text: S.TextProps, geo: S.GeoProps, arrow: S.ArrowProps, draw: S.DrawProps, frame: S.FrameProps, emoji: S.EmojiProps, gif: S.GifProps,
  icon: S.IconProps, embed: S.EmbedProps, activity: S.ActivityProps, joincard: S.JoinCardProps,
};

/** Icons: models may pass any SVG; it is cleaned with the app's sanitizer before validation. */
function cleanIconSvg(props: Record<string, unknown>) {
  if (typeof props.svg !== 'string') return;
  try {
    props.svg = S.sanitizeSvg(props.svg).svg;
  } catch (e) {
    throw new z.ZodError([{ code: 'custom', path: ['svg'], message: e instanceof Error ? e.message : 'bad svg', input: '' }]);
  }
}

/** Embeds: callers pass props.url; it is parsed into a provider source. The raw URL is kept only for generic web pages. */
function embedFromUrl(props: Record<string, unknown>, given: Record<string, unknown>, create: boolean): void {
  if (props.url === undefined) return;
  if (props.source !== undefined) {
    throw new z.ZodError([{ code: 'custom', path: ['url'], message: 'pass url or source, not both', input: props.url }]);
  }
  const ref = typeof props.url === 'string' ? S.parseEmbedUrl(props.url) : null;
  if (!ref) {
    throw new z.ZodError([{
      code: 'custom', path: ['url'], input: props.url,
      message: 'url must be an https page link (YouTube, Vimeo, Loom, Figma, Google Docs or any public https URL)',
    }]);
  }
  props.source = ref.source;
  if (given.title === undefined) props.title = ref.title;
  if (create) {
    // A missing side follows the provider's ratio (16:9 video, 4:3 docs), like the app's insert.
    const gw = typeof given.w === 'number' && given.w > 0 ? given.w : undefined;
    const gh = typeof given.h === 'number' && given.h > 0 ? given.h : undefined;
    if (given.w === undefined) props.w = gh !== undefined ? Math.min(1e6, Math.max(1, Math.round((gh * ref.w) / ref.h))) : ref.w;
    if (given.h === undefined) props.h = gw !== undefined ? Math.min(1e6, Math.max(1, Math.round((gw * ref.h) / ref.w))) : ref.h;
  }
  delete props.url;
}

/** MCP-side tightening on top of the shared schema. */
function tighten(type: ShapeType, props: Record<string, unknown>) {
  // Pack shapes (`pack/shape`) may not be loaded here; plain ids must be real built-ins (catches typos).
  if (type === 'geo' && typeof props.geo === 'string' && !props.geo.includes('/') && !Shapes.hasShape(props.geo)) {
    throw new z.ZodError([{ code: 'custom', path: ['geo'], message: `unknown shape kind "${props.geo}"; see list_shape_kinds`, input: props.geo }]);
  }
  for (const k of ['text', 'name'] as const) {
    if (typeof props[k] === 'string' && (props[k] as string).length > MAX_TEXT) throw new z.ZodError([{ code: 'custom', path: [k], message: `max ${MAX_TEXT} characters`, input: props[k] }]);
  }
  for (const k of ['start', 'end'] as const) {
    const p = props[k] as { x: number; y: number } | undefined;
    if (p && (Math.abs(p.x) > WORLD_LIMIT || Math.abs(p.y) > WORLD_LIMIT)) throw new z.ZodError([{ code: 'custom', path: [k], message: 'outside the world bounds', input: p }]);
  }
  if (props.link !== undefined && !isSafeLink(props.link)) {
    throw new z.ZodError([{ code: 'custom', path: ['link'], message: 'link must be an http, https or mailto URL', input: props.link }]);
  }
  if (type === 'draw' && Array.isArray(props.points) && props.points.length > 5000) {
    throw new z.ZodError([{ code: 'custom', path: ['points'], message: 'max 5000 points', input: props.points.length }]);
  }
}

/** Accept [x,y] ink points from models and add the default pressure. */
function normalizeDraw(props: Record<string, unknown>) {
  if (Array.isArray(props.points)) props.points = props.points.map((p) => (Array.isArray(p) && p.length === 2 ? [p[0], p[1], 0.5] : p));
}

/** Strip control and bidi characters from every string in a def (keys and nesting kept). */
export function cleanDefStrings(v: unknown, depth = 0): unknown {
  if (depth > 20) throw new z.ZodError([{ code: 'custom', path: ['def'], message: 'definition is nested too deeply', input: '' }]);
  if (typeof v === 'string') return cleanText(v, MAX_DEF_BYTES);
  if (Array.isArray(v)) return v.map((x) => cleanDefStrings(x, depth + 1));
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!RESERVED.has(k)) out[k] = cleanDefStrings(x, depth + 1);
    return out;
  }
  return v;
}

/**
 * An activity definition from a model: strings cleaned, then parsed by its kind (defaults applied).
 * Kinds with `input`/`fromInput` accept plain texts and generate stable item ids.
 * Unknown kinds are refused here (the board keeps unknown kinds other clients wrote, but MCP never makes one).
 */
export function parseActivityDef(input: unknown): S.StoredDef {
  const raw = cleanDefStrings(input);
  if (!isPlainObject(raw)) throw new z.ZodError([{ code: 'custom', path: ['def'], message: 'def must be an object', input: '' }]);
  const kind = getKind(raw.kind);
  if (!kind) throw new z.ZodError([{ code: 'custom', path: ['def', 'kind'], message: `unknown activity kind "${String(raw.kind)}"`, input: raw.kind }]);
  let def: unknown;
  if (kind.input && kind.fromInput) {
    // The tool advertises the kind's plain input; a full def (with item ids) is accepted too.
    const r = kind.input.safeParse(raw);
    if (r.success) def = kind.def.parse(kind.fromInput(r.data));
    else {
      const d = kind.def.safeParse(raw);
      if (!d.success) throw r.error;
      def = d.data;
    }
  } else def = kind.def.parse(raw);
  if (!isStorableDef(def)) throw new z.ZodError([{ code: 'custom', path: ['def'], message: `definition is too large (max ${MAX_DEF_BYTES} characters of JSON)`, input: '' }]);
  return def as S.StoredDef;
}

export function parseProps(type: ShapeType, input: unknown): Record<string, unknown> {
  const given = isPlainObject(input) ? input : {};
  const raw = { ...DEFAULTS[type], ...given };
  if (type === 'activity') raw.def = parseActivityDef(raw.def);
  // Each geo kind has its own natural size (circle 140x140, terminator 180x80, ...).
  if (type === 'geo' && typeof given.geo === 'string' && Shapes.hasShape(given.geo)) {
    const size = Shapes.getShapeDef(given.geo).size;
    if (size) { if (given.w === undefined) raw.w = size[0]; if (given.h === undefined) raw.h = size[1]; }
  }
  if (type === 'draw') normalizeDraw(raw);
  if (type === 'icon') cleanIconSvg(raw);
  if (type === 'embed') embedFromUrl(raw, given, true);
  const out = PROPS[type].strict().parse(raw) as Record<string, unknown>;
  tighten(type, out);
  lowerHex(out);
  return out;
}

const partialCache = new Map<ShapeType, z.ZodType>();
/** Partial props for updates: unknown keys rejected, nothing defaulted. */
export function parsePartialProps(type: ShapeType, input: unknown): Record<string, unknown> {
  let schema = partialCache.get(type);
  if (!schema) { schema = PROPS[type].partial().strict(); partialCache.set(type, schema); }
  const raw = isPlainObject(input) ? { ...input } : {};
  // null clears an optional prop (textColor, link, ...); returned as undefined for the caller to drop.
  const clears = Object.keys(raw).filter((k) => raw[k] === null);
  for (const k of clears) delete raw[k];
  if (type === 'draw') normalizeDraw(raw);
  if (type === 'icon') cleanIconSvg(raw);
  if (type === 'embed') embedFromUrl(raw, { ...raw }, false);
  if (type === 'activity' && raw.def !== undefined) raw.def = parseActivityDef(raw.def);
  const out = schema.parse(raw) as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  tighten(type, out);
  lowerHex(out);
  for (const k of clears) {
    if (!(k in PROPS[type].shape)) throw new z.ZodError([{ code: 'custom', path: [k], message: 'unknown prop', input: null }]);
    out[k] = undefined;
  }
  return out;
}

/** Same rule as the app's safeLinkHref: only http, https and mailto links. */
function isSafeLink(v: unknown): boolean {
  if (typeof v !== 'string' || !v.trim() || v.length > 2048) return false;
  try { return ['http:', 'https:', 'mailto:'].includes(new URL(v.trim()).protocol); } catch { return false; }
}


const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
/** meta is free-form JSON for integrations. Small, plain, no reserved keys. */
export const Meta = z
  .record(z.string().max(64), z.unknown())
  .refine((m) => Object.keys(m).every((k) => !RESERVED.has(k)), 'reserved key in meta')
  .refine((m) => { try { return JSON.stringify(m).length <= 4096; } catch { return false; } }, 'meta must be JSON under 4 KB');

export function validateRecord(rec: unknown): S.ShapeRecord {
  return S.ShapeRecord.parse(rec);
}
export const parseRecord = S.parseRecord;
export const BindingRecord = S.BindingRecord;
export const createShapeId = S.createShapeId;
export const createBindingId = S.createBindingId;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

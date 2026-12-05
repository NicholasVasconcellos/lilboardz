/**
 * Adapter over the app's shared schema (@open-board/schema).
 * The shared schema defines what a valid record is. This file adds what the MCP layer needs on top:
 * friendly defaults for model input, partial-update parsing, and stricter limits for untrusted callers.
 */
import { z } from 'zod';
import * as S from '@open-board/schema';

export const RECORDS_KEY = S.ROOT_MAP;
export const META_KEY = S.META_MAP;
export const BOARD_ICONS = S.BOARD_ICONS;
export const MAX_BOARD_NAME = S.MAX_BOARD_NAME;
export const parseBoardIcon = S.parseBoardIcon;
export const parseBoardName = S.parseBoardName;
export const DEFAULT_PAGE = S.DEFAULT_PAGE_ID;
export const COLORS = S.COLORS;
export const GEO_KINDS = S.Geo.options;

/** Stricter than the app (+-1e7) so float32 renderers stay precise. */
export const WORLD_LIMIT = 1_000_000;
export const MAX_TEXT = 10_000;
/** Hard caps that keep any single board cheap to process. */
export const MAX_SHAPES_PER_BOARD = S.MAX_RECORDS;
export const MAX_TOTAL_POINTS = S.MAX_TOTAL_POINTS;
export const MAX_DOC_BYTES = 20 * 1024 * 1024;

export const SHAPE_TYPES = ['sticky', 'text', 'geo', 'arrow', 'draw', 'frame', 'emoji', 'gif', 'icon'] as const satisfies readonly S.ShapeType[];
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
};

const PROPS: Record<ShapeType, z.ZodObject<z.ZodRawShape>> = {
  sticky: S.StickyProps, text: S.TextProps, geo: S.GeoProps, arrow: S.ArrowProps, draw: S.DrawProps, frame: S.FrameProps, emoji: S.EmojiProps, gif: S.GifProps,
  icon: S.IconProps,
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

/** MCP-side tightening on top of the shared schema. */
function tighten(type: ShapeType, props: Record<string, unknown>) {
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

export function parseProps(type: ShapeType, input: unknown): Record<string, unknown> {
  const raw = { ...DEFAULTS[type], ...(isPlainObject(input) ? input : {}) };
  if (type === 'draw') normalizeDraw(raw);
  if (type === 'icon') cleanIconSvg(raw);
  const out = PROPS[type].strict().parse(raw) as Record<string, unknown>;
  tighten(type, out);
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
  const out = schema.parse(raw) as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  tighten(type, out);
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

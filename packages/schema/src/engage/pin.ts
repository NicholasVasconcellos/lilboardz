/**
 * Pin on image (plan 11, kind "pin"). Participants tap a picture to drop 1 to 10 pins; the
 * card shows dots or a heatmap; an optional correct area is revealed by the host.
 * Pure: no yjs, no DOM. The picture bytes live in media maps (see media.ts), never in the def.
 */
import { z } from "zod";
import { ShapeIdRef } from "../comments";
import { MAX_RESPONDENTS } from "./constants";
import { MAX_PIN_IMAGE_BYTES, MAX_PIN_IMAGE_SIDE, MEDIA_ID_RE, MIN_PIN_IMAGE_SIDE, PIN_IMAGE_MIMES } from "./media";
import type { ActivityKind, ExportRow, ResponseEntry } from "./registry";
import { CommonDef } from "./types";

z.config({ jitless: true });

export const MAX_PIN_ALT = 300;
export const MAX_PINS_PER_PERSON = 10;
export const MAX_PIN_AREAS = 4;
/** Min width and height of a correct area, normalized. */
export const MIN_PIN_AREA = 0.02;
/** Heat grid is PIN_GRID x PIN_GRID, row-major. */
export const PIN_GRID = 24;
/** Picker grid (A1 to F6). PIN_GRID / PIN_PICKER is an integer. */
export const PIN_PICKER = 6;
/** Dots stored in the board snapshot. */
export const MAX_PIN_RESULT_POINTS = 600;
/** Snapshot points are integers 0..PIN_POINT_SCALE. */
export const PIN_POINT_SCALE = 1000;
export const PIN_DEFAULT_TITLE = "Where would you put your pin?";

const unit = z.number().finite().min(0).max(1);
export const MediaId = z.string().regex(MEDIA_ID_RE);

export const PinImageRef = z.object({
  id: MediaId,
  mime: z.enum(PIN_IMAGE_MIMES),
  w: z.number().int().min(MIN_PIN_IMAGE_SIDE).max(MAX_PIN_IMAGE_SIDE),
  h: z.number().int().min(MIN_PIN_IMAGE_SIDE).max(MAX_PIN_IMAGE_SIDE),
  bytes: z.number().int().min(1).max(MAX_PIN_IMAGE_BYTES),
  alt: z.string().max(MAX_PIN_ALT).default(""),
});
export type PinImageRef = z.infer<typeof PinImageRef>;

export const PinSource = z.discriminatedUnion("type", [
  z.object({ type: z.literal("upload") }),
  /** A frame or the selection, captured by a board tab. */
  z.object({ type: z.literal("shapes"), ids: z.array(ShapeIdRef).min(1).max(50) }),
]);
export type PinSource = z.infer<typeof PinSource>;

export const PinArea = z
  .object({
    shape: z.enum(["rect", "ellipse"]),
    x: unit,
    y: unit,
    w: z.number().finite().min(MIN_PIN_AREA).max(1),
    h: z.number().finite().min(MIN_PIN_AREA).max(1),
  })
  .refine((a) => a.x + a.w <= 1 + 1e-9 && a.y + a.h <= 1 + 1e-9, "area outside the picture");
export type PinArea = z.infer<typeof PinArea>;

export const PinDef = CommonDef.extend({
  kind: z.literal("pin"),
  /** null: no picture yet; the activity can't start. */
  image: PinImageRef.nullable().default(null),
  source: PinSource.nullable().default(null),
  maxPins: z.number().int().min(1).max(MAX_PINS_PER_PERSON).default(1),
  correct: z.array(PinArea).max(MAX_PIN_AREAS).default([]),
  revealCorrect: z.boolean().default(false),
  display: z.enum(["dots", "heatmap"]).default("dots"),
});
export type PinDef = z.infer<typeof PinDef>;

export const PinPoint = z.object({ x: unit, y: unit });
export type PinPoint = z.infer<typeof PinPoint>;
export const PinResponse = z.object({ pins: z.array(PinPoint).min(1).max(MAX_PINS_PER_PERSON) });
export type PinResponse = z.infer<typeof PinResponse>;

export const PinResults = z.object({
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  pins: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_PINS_PER_PERSON),
  /** Counts of all pins, row-major. */
  grid: z.array(z.number().int().min(0)).length(PIN_GRID * PIN_GRID),
  /** [x0, y0, x1, y1, ...], integers 0..1000, sorted by (x, y). */
  points: z
    .array(z.number().int().min(0).max(PIN_POINT_SCALE))
    .max(MAX_PIN_RESULT_POINTS * 2)
    .refine((p) => p.length % 2 === 0, "odd points length"),
  truncated: z.boolean(),
  /** People with a pin inside a correct area, and pins inside. null without areas. */
  correct: z.object({ respondents: z.number().int().min(0), pins: z.number().int().min(0) }).nullable(),
});
export type PinResults = z.infer<typeof PinResults>;

/** MCP input: the def fields plus one picture source (resolved by the server before parsing). */
export const PinInput = PinDef.partial()
  .extend({
    kind: z.literal("pin"),
    title: z.string().min(1).max(200).optional(),
    imageFromShapeIds: z.array(ShapeIdRef).min(1).max(50).optional().describe("A frame id, or shapes: a browser tab with the board open captures them as the picture"),
    imageBase64: z
      .string()
      // Base64 of the byte cap, plus room for a data: URL prefix and line breaks (MIME wraps at 76).
      .max(Math.ceil(MAX_PIN_IMAGE_BYTES / 3) * 4 + 8192)
      .optional()
      .describe(`JPEG, PNG or WebP, at most ${MAX_PIN_IMAGE_BYTES / 1000} kB and ${MAX_PIN_IMAGE_SIDE} px per side; strip metadata first`),
    imageMediaId: MediaId.optional().describe("Reuse a picture already on this board (def.image.id of another pin card)"),
    imageAlt: z.string().max(MAX_PIN_ALT).optional().describe("Describe the picture for people who can't see it"),
  });
export type PinInput = z.infer<typeof PinInput>;

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

const round4 = (v: number) => Math.round(v * 10_000) / 10_000;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Clamp to 0..1 and round to 4 decimals (phones, MCP). */
export function normPoint(p: { x: number; y: number }): PinPoint {
  return { x: round4(clamp01(p.x)), y: round4(clamp01(p.y)) };
}

export function inArea(p: PinPoint, a: PinArea): boolean {
  if (a.shape === "rect") return p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h;
  const rx = a.w / 2, ry = a.h / 2;
  const dx = (p.x - (a.x + rx)) / rx, dy = (p.y - (a.y + ry)) / ry;
  return dx * dx + dy * dy <= 1 + 1e-9;
}
export const inAnyArea = (p: PinPoint, areas: readonly PinArea[]) => areas.some((a) => inArea(p, a));

const COLS = "ABCDEF";
/** Picker square of a point: "A1" (top left) to "F6" (bottom right). */
export function squareOf(p: PinPoint): string {
  const c = Math.min(PIN_PICKER - 1, Math.floor(p.x * PIN_PICKER));
  const r = Math.min(PIN_PICKER - 1, Math.floor(p.y * PIN_PICKER));
  return `${COLS[c]}${r + 1}`;
}
/** Centre of a picker square, or null for a bad name. */
export function squareCentre(name: string): PinPoint | null {
  const m = /^([A-F])([1-6])$/.exec(name);
  if (!m) return null;
  const c = COLS.indexOf(m[1]!), r = Number(m[2]) - 1;
  return { x: round4((c + 0.5) / PIN_PICKER), y: round4((r + 0.5) / PIN_PICKER) };
}
/** All picker square names in reading order. */
export const SQUARES: readonly string[] = Array.from({ length: PIN_PICKER * PIN_PICKER }, (_, i) => `${COLS[i % PIN_PICKER]}${Math.floor(i / PIN_PICKER) + 1}`);

/** Heat grid summed into picker squares: rows[r][c]. */
export function pickerCounts(grid: readonly number[]): number[][] {
  const f = PIN_GRID / PIN_PICKER;
  const out = Array.from({ length: PIN_PICKER }, () => Array.from({ length: PIN_PICKER }, () => 0));
  for (let y = 0; y < PIN_GRID; y++) for (let x = 0; x < PIN_GRID; x++) out[Math.floor(y / f)]![Math.floor(x / f)]! += grid[y * PIN_GRID + x] ?? 0;
  return out;
}

/** Non-empty picker squares, busiest first, ties in reading order. */
export function hotspots(grid: readonly number[]): Array<{ square: string; pins: number }> {
  const rows = pickerCounts(grid);
  const out: Array<{ square: string; pins: number; i: number }> = [];
  rows.forEach((row, r) => row.forEach((n, c) => n > 0 && out.push({ square: `${COLS[c]}${r + 1}`, pins: n, i: r * PIN_PICKER + c })));
  return out.sort((a, b) => b.pins - a.pins || a.i - b.i).map(({ square, pins }) => ({ square, pins }));
}

/** Pins of one response: rounded, exact duplicates once, at most maxPins. */
export function cleanPins(pins: readonly PinPoint[], maxPins: number): PinPoint[] {
  const seen = new Set<string>();
  const out: PinPoint[] = [];
  for (const p of pins) {
    const q = normPoint(p);
    const k = `${q.x},${q.y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(q);
    if (out.length >= maxPins) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

/** Results from responses already filtered by `collect` (rev, caps, malformed). Deterministic. */
export function aggregatePins(def: PinDef, entries: ResponseEntry<PinResponse>[]): PinResults {
  const people: PinPoint[][] = [];
  const sorted = [...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const e of sorted) {
    const r = PinResponse.safeParse(e.env.data);
    if (!r.success) continue;
    const pins = cleanPins(r.data.pins, def.maxPins);
    if (pins.length) people.push(pins);
  }
  const grid = Array.from({ length: PIN_GRID * PIN_GRID }, () => 0);
  let total = 0;
  for (const pins of people) {
    for (const p of pins) {
      const cx = Math.min(PIN_GRID - 1, Math.floor(p.x * PIN_GRID));
      const cy = Math.min(PIN_GRID - 1, Math.floor(p.y * PIN_GRID));
      grid[cy * PIN_GRID + cx]!++;
      total++;
    }
  }
  // Dots: over the cap, pin 1 of everyone, then pin 2, ... so every person shows.
  const picked: PinPoint[] = [];
  for (let i = 0; picked.length < MAX_PIN_RESULT_POINTS && i < MAX_PINS_PER_PERSON; i++) {
    for (const pins of people) {
      if (picked.length >= MAX_PIN_RESULT_POINTS) break;
      if (pins[i]) picked.push(pins[i]!);
    }
  }
  const q = picked
    .map((p) => [Math.round(p.x * PIN_POINT_SCALE), Math.round(p.y * PIN_POINT_SCALE)] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let correct: PinResults["correct"] = null;
  if (def.correct.length > 0) {
    let resp = 0, pins = 0;
    for (const ps of people) {
      const n = ps.filter((p) => inAnyArea(p, def.correct)).length;
      pins += n;
      if (n > 0) resp++;
    }
    correct = { respondents: resp, pins };
  }
  return { respondents: people.length, pins: total, grid, points: q.flat(), truncated: total > picked.length, correct };
}

const pinsText = (n: number) => (n === 1 ? "1 pin" : `${n} pins`);

export function pinExportRows(_def: PinDef, s: PinResults): ExportRow[] {
  const rows: ExportRow[] = [];
  if (s.correct) rows.push({ text: `In the correct area: ${s.correct.respondents} of ${s.respondents} people`, value: s.correct.respondents });
  for (const h of hotspots(s.grid)) rows.push({ text: `${h.square}: ${pinsText(h.pins)}`, value: h.pins });
  return rows;
}

/** The def phones receive: never the source; correct areas only once revealed. */
export function pinToPublic(def: PinDef): PinDef {
  return { ...def, source: null, correct: def.revealCorrect ? def.correct : [] };
}

/** "B3: 12 pins" -> "B3" (no regex: CSV text can be long). */
function squareLabel(text: string): string {
  const i = text.indexOf(": ");
  return i < 0 ? text : text.slice(0, i);
}

export const pinKind: ActivityKind<PinDef, PinResponse, PinResults> = {
  kind: "pin",
  label: "Pin on image",
  def: PinDef,
  response: PinResponse,
  results: PinResults,
  keys: "single",
  canChange: true,
  liveFields: ["title", "hideResults", "presenterCanAnswer", "display", "revealCorrect", "correct"],
  // As the editor: the picture and pin count lock only while open; its alt text never does.
  liveChange: (f, a, b, ctx) => {
    if (!ctx.open && (f === "image" || f === "source" || f === "maxPins")) return true;
    if (f === "image" && a.image && b.image) return JSON.stringify({ ...a.image, alt: "" }) === JSON.stringify({ ...b.image, alt: "" });
    return undefined;
  },
  defaults: () => PinDef.parse({ kind: "pin", title: PIN_DEFAULT_TITLE }),
  aggregate: (def, entries) => aggregatePins(def, entries),
  exportRows: pinExportRows,
  csvRows: (def, s) => [["square", "pins"], ...pinExportRows(def, s).map((r) => [squareLabel(r.text), String(r.value ?? "")])],
  check: (def, data) => (data.pins.length <= def.maxPins ? true : `at most ${def.maxPins} ${def.maxPins === 1 ? "pin" : "pins"} per person`),
  toPublic: pinToPublic,
  // Areas follow def.revealCorrect, so the core reveal flag changes nothing; `source` never leaves the board.
  toPublicRevealed: pinToPublic,
  // The reveal lives in the board def: Reset hides the correct area again.
  onReset: (def) => (def.revealCorrect ? { revealCorrect: false } : null),
  input: PinInput,
  fromInput: (i: PinInput) => {
    const { imageFromShapeIds, imageBase64: _b, imageMediaId: _m, imageAlt, ...rest } = i;
    const def = PinDef.parse({ title: PIN_DEFAULT_TITLE, ...rest });
    if (def.image && imageAlt !== undefined) def.image = { ...def.image, alt: imageAlt };
    if (!def.image && imageFromShapeIds) def.source = { type: "shapes", ids: imageFromShapeIds };
    return def;
  },
  examples: {
    def: {
      kind: "pin", title: "Where should the new office be?", anonymous: true, hideResults: false, presenterCanAnswer: false,
      image: null, source: null, maxPins: 1, correct: [{ shape: "ellipse", x: 0.4, y: 0.3, w: 0.2, h: 0.2 }], revealCorrect: false, display: "dots",
    },
    responses: [{ pins: [{ x: 0.42, y: 0.31 }] }, { pins: [{ x: 0.8, y: 0.75 }] }],
  },
};

/** Results as an agent reads them (MCP): 6 x 6 counts, hotspots, points as fractions. */
export function pinResultsView(s: PinResults) {
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < s.points.length; i += 2) points.push({ x: s.points[i]! / PIN_POINT_SCALE, y: s.points[i + 1]! / PIN_POINT_SCALE });
  return {
    respondents: s.respondents,
    pins: s.pins,
    grid: { cols: PIN_PICKER, rows: PIN_PICKER, columns: "A-F", counts: pickerCounts(s.grid) },
    hotspots: hotspots(s.grid).slice(0, 5),
    points,
    truncated: s.truncated,
    correct: s.correct,
  };
}
export const PIN_RESULTS_NOTE = "x and y are fractions of the picture width and height, from the top-left corner. Squares: columns A-F left to right, rows 1-6 top to bottom.";

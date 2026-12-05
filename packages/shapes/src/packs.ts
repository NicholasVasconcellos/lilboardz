/**
 * Shape packs: plain JSON, so people (or an AI) can make one without writing code.
 * A pack becomes one category in the shapes panel. Shapes are stored as `<packId>/<shapeId>`.
 * Only path data is accepted (no SVG markup, no scripts, no URLs), so a pack can't run code.
 */
import { z } from "zod";
import { defineCategory, defineShape, getCategory, removeCategory, type CategoryInfo } from "./registry";
import { parseSvgPath, MAX_PATH_CHARS } from "./svgPath";
import { transform, type Ops } from "./path";

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "lowercase letters, digits and dashes");
const d = z.string().min(1).max(MAX_PATH_CHARS);
const n = z.number().finite();

export const PackShape = z.object({
  id: slug,
  label: z.string().min(1).max(80),
  keywords: z.array(z.string().max(40)).max(20).optional(),
  /** Coordinate space of the paths: [width, height]. */
  viewBox: z.tuple([n.positive().max(1e5), n.positive().max(1e5)]),
  /** Outline (SVG path data), filled + stroked. */
  path: d,
  /** Stroke-only inner details. */
  lines: d.optional(),
  /** Details filled with the stroke color (even-odd). */
  ink: d.optional(),
  /** Outline is stroke-only (brackets, lines). */
  open: z.boolean().optional(),
  /** Fill and stroke each subpath in order (stacks). */
  layered: z.boolean().optional(),
  /** Label area in viewBox units: [x, y, w, h]. */
  text: z.tuple([n, n, n.nonnegative(), n.nonnegative()]).optional(),
  /** Size when placed with a click, in board px. */
  size: z.tuple([n.min(8).max(4000), n.min(8).max(4000)]).optional(),
}).strict();
export type PackShape = z.infer<typeof PackShape>;

export const ShapePack = z.object({
  /** Format version of this JSON. */
  format: z.literal(1).default(1),
  id: slug,
  label: z.string().min(1).max(80),
  version: z.string().max(40).optional(),
  author: z.string().max(120).optional(),
  /** SPDX id, e.g. "MIT", "CC0-1.0", "CC-BY-4.0". */
  license: z.string().max(60).optional(),
  /** Where the artwork came from (attribution). */
  source: z.string().max(300).optional(),
  shapes: z.array(PackShape).min(1).max(2000),
}).strict();
export type ShapePack = z.input<typeof ShapePack>;

const BUILTIN_CATEGORIES = new Set(["basic", "flowchart", "bpmn"]);

/** Scale viewBox-space ops to the shape box. */
const scaled = (ops: Ops, vb: [number, number]) => (w: number, h: number) => transform(ops, w / vb[0], h / vb[1]);

/**
 * Validate and register a pack. Throws a readable error if invalid.
 * Re-registering the same pack id replaces it.
 */
export function registerPack(input: unknown): CategoryInfo {
  const r = ShapePack.safeParse(input);
  if (!r.success) throw new Error(`Invalid shape pack: ${r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).slice(0, 5).join("; ")}`);
  const pack = r.data;
  if (BUILTIN_CATEGORIES.has(pack.id)) throw new Error(`Pack id "${pack.id}" is reserved`);
  const seen = new Set<string>();
  const parsed = pack.shapes.map((s) => {
    if (seen.has(s.id)) throw new Error(`Duplicate shape id "${s.id}"`);
    seen.add(s.id);
    try {
      return { s, body: parseSvgPath(s.path), lines: s.lines ? parseSvgPath(s.lines) : null, ink: s.ink ? parseSvgPath(s.ink) : null };
    } catch (e) {
      throw new Error(`Shape "${s.id}": ${(e as Error).message}`);
    }
  });
  if (getCategory(pack.id)) removeCategory(pack.id);
  const ids: string[] = [];
  for (const { s, body, lines, ink } of parsed) {
    const id = `${pack.id}/${s.id}`;
    const vb = s.viewBox;
    const t = s.text;
    defineShape({
      id,
      label: s.label,
      keywords: s.keywords,
      size: s.size,
      open: s.open,
      layered: s.layered,
      body: scaled(body, vb),
      lines: lines ? scaled(lines, vb) : undefined,
      ink: ink ? scaled(ink, vb) : undefined,
      text: t ? (w, h) => ({ x: (t[0] * w) / vb[0], y: (t[1] * h) / vb[1], w: (t[2] * w) / vb[0], h: (t[3] * h) / vb[1] }) : undefined,
    });
    ids.push(id);
  }
  const info: CategoryInfo = {
    id: pack.id, label: pack.label, shapes: ids,
    pack: { id: pack.id, version: pack.version, license: pack.license, source: pack.source, author: pack.author },
  };
  defineCategory(info);
  return info;
}

export function unregisterPack(id: string) {
  if (!BUILTIN_CATEGORIES.has(id)) removeCategory(id);
}

/**
 * Shape packs: named sets of SVG shapes that show up as categories in the shapes panel.
 *
 * A pack is one JSON manifest. Shapes carry their SVG inline (`svg`) or, when imported
 * as a folder or zip, point at a file next to the manifest (`file`). See docs/shape-packs.md.
 *
 *   {
 *     "format": "lilboardz.shapepack/1",
 *     "id": "my-pack", "name": "My pack", "license": "MIT",
 *     "shapes": [{ "id": "server", "name": "Server", "tags": ["infra"], "svg": "<svg ...>" }]
 *   }
 */
import { z } from "zod";
import { sanitizeSvg, SvgError } from "./svg";

export const PACK_FORMAT = "lilboardz.shapepack/1";
export const MAX_PACK_SHAPES = 10_000;
/** Max size of a pack file we read (JSON or zip). */
export const MAX_PACK_BYTES = 30_000_000;

const slug = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "use lowercase letters, digits, . _ -");

export const PackShapeInput = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(120).optional(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  svg: z.string().max(2_000_000).optional(),
  file: z.string().max(500).optional(),
});
export type PackShapeInput = z.infer<typeof PackShapeInput>;

export const PackManifestInput = z.object({
  format: z.literal(PACK_FORMAT).optional(),
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
  version: z.string().max(40).optional(),
  license: z.string().max(200).optional(),
  author: z.string().max(200).optional(),
  homepage: z.string().max(500).optional(),
  attribution: z.string().max(2000).optional(),
  shapes: z.array(PackShapeInput).min(1).max(MAX_PACK_SHAPES),
});
export type PackManifestInput = z.infer<typeof PackManifestInput>;

/** A cleaned, ready-to-use shape. */
export interface PackShape {
  id: string;
  name: string;
  tags?: string[];
  svg: string;
  /** Intrinsic width / height from the viewBox. */
  w: number;
  h: number;
  /** Uses currentColor: follows the board color picker. */
  recolor?: boolean;
}

export interface ShapePack {
  format: typeof PACK_FORMAT;
  id: string;
  name: string;
  description?: string;
  version?: string;
  license: string;
  author?: string;
  homepage?: string;
  attribution?: string;
  shapes: PackShape[];
}

/** Catalog entry for bundled packs (`/packs/index.json`): metadata plus a few previews. */
export interface PackCatalogEntry {
  id: string;
  name: string;
  description?: string;
  license: string;
  homepage?: string;
  attribution?: string;
  count: number;
  /** Path of the full pack JSON, relative to the catalog. */
  file: string;
  preview: PackShape[];
}
export interface PackCatalog {
  format: typeof PACK_FORMAT;
  packs: PackCatalogEntry[];
}

export class PackError extends Error {}

export interface NormalizeResult {
  pack: ShapePack;
  /** Shapes that were dropped, with the reason. */
  skipped: Array<{ id: string; reason: string }>;
}

/** Make a safe slug out of any name. */
export function toSlug(s: string, fallback = "pack"): string {
  const dashed = s.slice(0, 500).toLowerCase().normalize("NFKD").replace(/[^a-z0-9._-]+/g, "-");
  // Trim separators with index scans, not an anchored regex (linear time on any input).
  const sep = (c: string) => c === "-" || c === "." || c === "_";
  let a = 0;
  let b = dashed.length;
  while (a < b && sep(dashed[a]!)) a++;
  while (b > a && sep(dashed[b - 1]!)) b--;
  const out = dashed.slice(a, b).slice(0, 64);
  return out || fallback;
}

/** "aws-lambda_64" -> "Aws lambda 64" */
export function titleFromFile(path: string): string {
  const base = path.split("/").pop()!.replace(/\.svg$/i, "")
    // Vendor file-name noise: "10021-icon-service-X", "Arch_X_64", "Res_X_48_Light".
    .replace(/^\d+[-_]/, "")
    .replace(/^icon[-_]service[-_]/i, "")
    .replace(/^(Arch|Res|Arch-Category|Arch-Group)[-_]/i, "")
    .replace(/[-_]\d{2,3}(?=([-_](Light|Dark))?$)/i, "");
  const words = base.replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 120) || "Shape";
}

/**
 * Validate a pack manifest and clean every SVG. Bad shapes are skipped (not fatal);
 * a pack with no usable shapes throws. `files` resolves `file` entries (folder/zip import).
 */
export function normalizePack(input: unknown, files?: ReadonlyMap<string, string>): NormalizeResult {
  const parsed = PackManifestInput.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    throw new PackError(`Invalid pack: ${i.path.join(".") || "manifest"}: ${i.message}`);
  }
  const m = parsed.data;
  const skipped: NormalizeResult["skipped"] = [];
  const shapes: PackShape[] = [];
  const seen = new Set<string>();
  for (const s of m.shapes) {
    const id = toSlug(s.id, "");
    if (!id) { skipped.push({ id: s.id, reason: "bad id" }); continue; }
    if (seen.has(id)) { skipped.push({ id: s.id, reason: "duplicate id" }); continue; }
    let raw = s.svg;
    if (raw === undefined && s.file !== undefined) raw = files?.get(normPath(s.file));
    if (raw === undefined) { skipped.push({ id: s.id, reason: s.file ? `file not found: ${s.file}` : "no svg" }); continue; }
    try {
      const c = sanitizeSvg(raw);
      seen.add(id);
      const tags = s.tags?.map((t: string) => t.trim().toLowerCase()).filter(Boolean);
      shapes.push({
        id, name: s.name?.trim() || titleFromFile(s.file ?? s.id), svg: c.svg,
        w: round(c.width), h: round(c.height),
        ...(tags?.length ? { tags } : {}),
        ...(c.recolorable ? { recolor: true } : {}),
      });
    } catch (e) {
      skipped.push({ id: s.id, reason: e instanceof SvgError ? e.message : "bad svg" });
    }
  }
  if (!shapes.length) throw new PackError(`Pack "${m.name}" has no usable shapes${skipped[0] ? ` (${skipped[0].reason})` : ""}`);
  const pack: ShapePack = {
    format: PACK_FORMAT,
    id: toSlug(m.id),
    name: m.name.trim(),
    license: m.license?.trim() || "unknown",
    shapes,
  };
  for (const k of ["description", "version", "author", "homepage", "attribution"] as const) if (m[k]) pack[k] = m[k]!.trim();
  if (pack.homepage && !/^https:\/\//i.test(pack.homepage)) delete pack.homepage;
  return { pack, skipped };
}

/**
 * Build a pack from loose files (a folder, a zip, or several dropped files).
 * A `pack.json` / `*.shapepack.json` manifest in the set wins; otherwise every SVG becomes a shape
 * and the folder names become tags.
 */
export function packFromFiles(name: string, files: ReadonlyMap<string, string>): NormalizeResult {
  const paths = [...files.keys()];
  const manifestPath = paths.find((p) => /(^|\/)(pack|manifest)\.json$|\.shapepack\.json$/i.test(p));
  if (manifestPath) {
    let json: unknown;
    try { json = JSON.parse(files.get(manifestPath)!); } catch { throw new PackError(`${manifestPath} is not valid JSON`); }
    // Resolve shape files relative to the manifest's folder.
    const dir = manifestPath.includes("/") ? manifestPath.slice(0, manifestPath.lastIndexOf("/") + 1) : "";
    const rel = new Map<string, string>();
    for (const [p, t] of files) if (p.startsWith(dir)) rel.set(normPath(p.slice(dir.length)), t);
    return normalizePack(json, rel);
  }
  const svgs = dedupeSizes(paths.filter((p) => /\.svg$/i.test(p) && !/(^|\/)(__MACOSX|\.)/.test(p)).sort());
  if (!svgs.length) throw new PackError("No SVG files found");
  const prefix = commonDir(svgs);
  const usedIds = new Set<string>();
  const shapes = svgs.slice(0, MAX_PACK_SHAPES).map((p) => {
    const rel = p.slice(prefix.length);
    let id = toSlug(rel.replace(/\.svg$/i, "").replace(/\//g, "-"), "shape");
    for (let n = 2; usedIds.has(id); n++) id = `${id}-${n}`;
    usedIds.add(id);
    const folders = rel.split("/").slice(0, -1).filter((f) => !/^\d+$/.test(f)).map((f) => f.replace(/[_-]+/g, " ").toLowerCase()).filter(Boolean);
    return { id, name: titleFromFile(rel), file: p, ...(folders.length ? { tags: folders.slice(-3) } : {}) };
  });
  return normalizePack({ format: PACK_FORMAT, id: toSlug(name), name: name.slice(0, 80) || "Imported shapes", license: "unknown", shapes }, files);
}

/** Search shapes by name, id and tags. Every word must match. */
export function searchShapes<T extends Pick<PackShape, "id" | "name" | "tags">>(shapes: readonly T[], query: string, limit = 200): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return shapes.slice(0, limit);
  const out: Array<[number, T]> = [];
  for (const s of shapes) {
    const name = s.name.toLowerCase();
    const hay = `${name} ${s.id} ${(s.tags ?? []).join(" ")}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const score = name === words.join(" ") ? 0 : name.startsWith(words[0]!) ? 1 : 2;
    out.push([score, s]);
    if (out.length > limit * 4) break;
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, limit).map((x) => x[1]);
}

/**
 * Vendor icon downloads ship each icon at several sizes ("64/Arch_EC2_64.svg", "Arch_EC2_32.svg").
 * Keep only the largest copy of each.
 */
function dedupeSizes(paths: string[]): string[] {
  const best = new Map<string, [number, string]>();
  for (const p of paths) {
    let size = 0;
    const key = p
      .replace(/\/(\d{2,3})(?=\/)/g, (_, n: string) => { size = Math.max(size, +n); return ""; })
      .replace(/[_-](\d{2,3})(?=\.svg$)/i, (_, n: string) => { size = Math.max(size, +n); return ""; });
    const cur = best.get(key);
    if (!cur || size > cur[0]) best.set(key, [size, p]);
  }
  return [...best.values()].map((v) => v[1]).sort();
}

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.?\//, "");
}
function commonDir(paths: string[]): string {
  if (paths.length === 1) return paths[0]!.slice(0, paths[0]!.lastIndexOf("/") + 1);
  let prefix = paths[0]!.slice(0, paths[0]!.lastIndexOf("/") + 1);
  for (const p of paths) while (prefix && !p.startsWith(prefix)) prefix = prefix.slice(0, prefix.slice(0, -1).lastIndexOf("/") + 1);
  return prefix;
}
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Copy-paste prompt for making a pack with any AI chat. */
export const aiPackPrompt = (appName: string) => `Make a shape pack for the ${appName} whiteboard.

Output ONE JSON object only (no prose, no code fences) in this format:
{
  "format": "${PACK_FORMAT}",
  "id": "<short-lowercase-id>",
  "name": "<Pack name>",
  "description": "<one line>",
  "license": "CC0-1.0",
  "author": "<your name or 'AI generated'>",
  "shapes": [
    { "id": "<lowercase-id>", "name": "<Display name>", "tags": ["<search word>", "..."], "svg": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 64 64\\">...</svg>" }
  ]
}

Rules for every SVG:
- Self-contained: no <script>, no event attributes, no external links, images or fonts.
- Use a viewBox (for example 0 0 64 64) and simple shapes/paths.
- Use stroke="currentColor" or fill="currentColor" for single-color icons so users can recolor them; use fixed colors only for multi-color icons.
- Escape quotes inside the JSON string.
- Under 20 KB each.

Topic of the pack: <DESCRIBE THE SHAPES YOU WANT, e.g. "20 icons for a coffee shop customer journey">`;

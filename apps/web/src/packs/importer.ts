/**
 * Turn whatever the user gives us (pack JSON, SVG files, a folder, a zip, pasted text)
 * into a clean ShapePack. All SVG goes through the shared sanitizer.
 */
import {
  MAX_PACK_BYTES, normalizePack, packFromFiles, PackError, sanitizeSvg, titleFromFile, toSlug,
  type NormalizeResult, type PackShape,
} from "@open-board/schema";
// Static: version history already loads fflate with the board app, so a lazy import wouldn't split it.
import { unzip } from "fflate";

const MAX_FILES = 12_000;

export type Picked = { path: string; file: File };

/** Files from a drop, including whole folders (webkitGetAsEntry). */
export async function filesFromDrop(dt: DataTransfer): Promise<Picked[]> {
  const items = [...(dt.items ?? [])];
  const entries = items.map((i) => (i.kind === "file" ? i.webkitGetAsEntry?.() : null));
  if (entries.some((e) => e?.isDirectory)) {
    const out: Picked[] = [];
    for (const e of entries) if (e) await walk(e, out);
    return out;
  }
  return [...dt.files].map((f) => ({ path: f.name, file: f }));
}

async function walk(entry: FileSystemEntry, out: Picked[]): Promise<void> {
  if (out.length >= MAX_FILES) return;
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    out.push({ path: entry.fullPath.replace(/^\//, ""), file });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    for (const e of batch) await walk(e, out);
  }
}

/** Files from an <input type=file> (webkitRelativePath keeps folder structure). */
export function filesFromInput(list: FileList): Picked[] {
  return [...list].map((f) => ({ path: f.webkitRelativePath || f.name, file: f }));
}

/** True when the drop is just SVG files to place on the board (not a pack). */
export function isLooseSvgs(files: Picked[]): boolean {
  return files.length > 0 && files.length <= 20 && files.every((f) => /\.svg$/i.test(f.path) && !f.path.includes("/"));
}

/** Clean SVG files into shapes for direct placement. Bad files are skipped. */
export async function svgShapes(files: Picked[]): Promise<PackShape[]> {
  const out: PackShape[] = [];
  for (const { path, file } of files) {
    try {
      const c = sanitizeSvg(await file.text());
      out.push({ id: toSlug(path.replace(/\.svg$/i, ""), "shape"), name: titleFromFile(path), svg: c.svg, w: c.width, h: c.height, ...(c.recolorable ? { recolor: true } : {}) });
    } catch { /* skipped */ }
  }
  return out;
}

/** Build a pack from picked files: a pack .json, a .zip, or SVGs (with or without a pack.json). */
export async function packFromPicked(files: Picked[]): Promise<NormalizeResult> {
  if (!files.length) throw new PackError("No files");
  const total = files.reduce((n, f) => n + f.file.size, 0);
  if (total > MAX_PACK_BYTES) throw new PackError("That's over 30 MB. Try a smaller set.");
  if (files.length === 1 && /\.json$/i.test(files[0]!.path)) return packFromJsonText(await files[0]!.file.text());
  const map = new Map<string, string>();
  let name = "";
  for (const { path, file } of files.slice(0, MAX_FILES)) {
    if (/\.zip$/i.test(path)) {
      name ||= path.replace(/\.zip$/i, "").split("/").pop()!;
      await addZip(file, map);
    } else if (/\.(svg|json)$/i.test(path)) {
      map.set(path, await file.text());
    }
  }
  if (!name) {
    const first = files[0]!.path;
    name = first.includes("/") ? first.split("/")[0]! : "My shapes";
  }
  return packFromFiles(prettify(name), map);
}

/** A pack pasted as JSON text (e.g. straight from an AI chat). Code fences are tolerated. */
export function packFromJsonText(text: string): NormalizeResult {
  const s = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end < start) throw new PackError("No JSON object found. Paste the whole pack.");
  let json: unknown;
  try { json = JSON.parse(s.slice(start, end + 1)); } catch { throw new PackError("That isn't valid JSON. Ask the AI to output only the JSON."); }
  return normalizePack(json);
}

async function addZip(file: File, map: Map<string, string>) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let budget = MAX_PACK_BYTES * 2; // uncompressed cap (zip bombs)
  const files = await new Promise<Record<string, Uint8Array>>((res, rej) =>
    unzip(buf, {
      filter: (f) => {
        if (!/\.(svg|json)$/i.test(f.name) || /(^|\/)(__MACOSX|\.)/.test(f.name)) return false;
        budget -= f.originalSize;
        return budget > 0 && map.size < MAX_FILES;
      },
    }, (err, data) => (err ? rej(new PackError("Couldn't read the zip file")) : res(data))),
  );
  const dec = new TextDecoder();
  for (const [p, bytes] of Object.entries(files)) map.set(p, dec.decode(bytes));
  // Nested zips (vendor downloads often wrap a zip in a zip) are not opened.
  if (!map.size) throw new PackError("No SVG files in the zip");
}

const prettify = (s: string) => s.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "My shapes";

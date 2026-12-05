/** Native .openboard files: { schemaVersion, name, records }. */
import { MAX_RECORDS, MAX_TOTAL_POINTS, MAX_TOTAL_SVG_BYTES, SCHEMA_VERSION, parseRecord, type AnyRecord } from "@open-board/schema";
import { MAX_BOARD_MEDIA_BYTES, MEDIA_ID_RE, checkMedia, pinImageOf, type MediaRef } from "@open-board/schema/engage";

export const FILE_EXT = ".openboard";
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** Pin pictures referenced by these records (id -> verified bytes). */
export function referencedPictures(records: Iterable<AnyRecord>, get: (id: string) => unknown): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const r of records) {
    const ref = "type" in r && r.type === "activity" ? pinImageOf((r.props as { def?: unknown }).def) : null;
    const v = ref && get(ref.id);
    if (ref && checkMedia(ref, v)) out.set(ref.id, v);
  }
  return out;
}

function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(s: string): Uint8Array | null {
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** `media`: pin pictures (plan 11), written only when given and non-empty. Old readers ignore it. */
export function serializeBoard(name: string, records: Iterable<AnyRecord>, media?: Map<string, Uint8Array>): string {
  const out: Record<string, unknown> = { schemaVersion: SCHEMA_VERSION, name, records: [...records] };
  if (media && media.size) out.media = Object.fromEntries([...media].map(([id, b]) => [id, toBase64(b)]));
  return JSON.stringify(out);
}

export interface ParsedBoard {
  name: string;
  records: AnyRecord[];
  skipped: number;
  /** Valid records left out because the file is over MAX_RECORDS / MAX_TOTAL_POINTS / MAX_TOTAL_SVG_BYTES. */
  overLimit: number;
  /** Pin pictures that match a record's reference (checked), within MAX_BOARD_MEDIA_BYTES. */
  media: Map<string, Uint8Array>;
}

export function parseBoardFile(text: string): ParsedBoard {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a valid board file.");
  }
  if (!data || typeof data !== "object") throw new Error("This file isn't a valid board file.");
  const d = data as { schemaVersion?: unknown; name?: unknown; records?: unknown; media?: unknown };
  if (typeof d.schemaVersion !== "number" || !Array.isArray(d.records)) throw new Error("This file isn't a valid board file.");
  if (d.schemaVersion > SCHEMA_VERSION) throw new Error("This board was saved by a newer version. Update and try again.");
  const records: AnyRecord[] = [];
  let skipped = 0;
  let overLimit = 0;
  let points = 0;
  let svgBytes = 0;
  const seen = new Set<string>();
  for (const r of d.records) {
    if (records.length >= MAX_RECORDS) {
      overLimit++;
      continue;
    }
    const rec = parseRecord(r);
    if (!rec || seen.has(rec.id)) {
      skipped++;
      continue;
    }
    const n = "type" in rec && rec.type === "draw" ? rec.props.points.length : 0;
    const b = "type" in rec && rec.type === "icon" ? rec.props.svg.length : 0;
    if (points + n > MAX_TOTAL_POINTS || svgBytes + b > MAX_TOTAL_SVG_BYTES) {
      overLimit++;
      continue;
    }
    points += n;
    svgBytes += b;
    seen.add(rec.id);
    records.push(rec);
  }
  const name = typeof d.name === "string" ? d.name.slice(0, 200) : "";
  return { name, records, skipped, overLimit, media: parseMedia(d.media, records) };
}

function parseMedia(raw: unknown, records: AnyRecord[]): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const refs = new Map<string, MediaRef>();
  for (const r of records) {
    const ref = "type" in r && r.type === "activity" ? pinImageOf((r.props as { def?: unknown }).def) : null;
    if (ref) refs.set(ref.id, ref);
  }
  let total = 0;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const ref = refs.get(id);
    if (!MEDIA_ID_RE.test(id) || !ref || typeof v !== "string" || v.length > ref.bytes * 2) continue;
    const bytes = fromBase64(v);
    if (!bytes || !checkMedia(ref, bytes) || total + bytes.length > MAX_BOARD_MEDIA_BYTES) continue;
    total += bytes.length;
    out.set(id, bytes);
  }
  return out;
}

export function safeFileName(name: string, fallback = "board"): string {
  const n = name.trim().replace(/[^\p{L}\p{N} _.-]+/gu, "").slice(0, 80).trim();
  return n || fallback;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

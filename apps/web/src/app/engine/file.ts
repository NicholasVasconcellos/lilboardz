/** Native .openboard files: { schemaVersion, name, records }. */
import { MAX_RECORDS, MAX_TOTAL_POINTS, MAX_TOTAL_SVG_BYTES, SCHEMA_VERSION, parseRecord, type AnyRecord } from "@open-board/schema";

export const FILE_EXT = ".openboard";
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export function serializeBoard(name: string, records: Iterable<AnyRecord>): string {
  return JSON.stringify({ schemaVersion: SCHEMA_VERSION, name, records: [...records] });
}

export interface ParsedBoard {
  name: string;
  records: AnyRecord[];
  skipped: number;
  /** Valid records left out because the file is over MAX_RECORDS / MAX_TOTAL_POINTS / MAX_TOTAL_SVG_BYTES. */
  overLimit: number;
}

export function parseBoardFile(text: string): ParsedBoard {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a valid board file.");
  }
  if (!data || typeof data !== "object") throw new Error("This file isn't a valid board file.");
  const d = data as { schemaVersion?: unknown; name?: unknown; records?: unknown };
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
  return { name, records, skipped, overLimit };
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

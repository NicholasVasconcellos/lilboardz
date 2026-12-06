/** Own JSON clipboard: records travel in text/html, readable text in text/plain. */
import { SCHEMA_VERSION, embedOpenUrl, isShape, parseEmbedUrl, parseRecord, type AnyRecord, type EmbedRef } from "@open-board/schema";

export const CLIPBOARD_TYPE = "open-board/clipboard";
const MAX_RECORDS = 50_000;

/** Activity results never travel on the clipboard: a pasted card starts as a draft. */
const dropResults = (r: AnyRecord): AnyRecord => {
  if (!("results" in r)) return r;
  const { results: _drop, ...rest } = r as AnyRecord & { results?: unknown };
  return rest as AnyRecord;
};

export function serializeClipboard(records: readonly AnyRecord[]): string {
  return JSON.stringify({ type: CLIPBOARD_TYPE, schemaVersion: SCHEMA_VERSION, records: records.map(dropResults) });
}

/** Validate a parsed clipboard payload; invalid records are dropped. */
export function parseClipboardPayload(value: unknown): AnyRecord[] | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { type?: unknown; schemaVersion?: unknown; records?: unknown };
  if (v.type !== CLIPBOARD_TYPE || !Array.isArray(v.records)) return null;
  if (typeof v.schemaVersion !== "number" || v.schemaVersion > SCHEMA_VERSION) return null;
  const out: AnyRecord[] = [];
  for (const r of v.records.slice(0, MAX_RECORDS)) {
    const rec = parseRecord(r);
    if (rec) out.push(dropResults(rec));
  }
  return out;
}

export function plainTextOf(records: readonly AnyRecord[]): string {
  const lines: string[] = [];
  for (const r of records) {
    if (!isShape(r)) continue;
    if (r.type === "embed") {
      // Pasting into another app gives the page link.
      try {
        lines.push(embedOpenUrl(r.props.source));
      } catch {
        /* invalid source: nothing to add */
      }
      continue;
    }
    const p = r.props as { text?: unknown; name?: unknown };
    if (typeof p.text === "string" && p.text.trim()) lines.push(p.text);
    else if (typeof p.name === "string" && p.name.trim()) lines.push(p.name);
  }
  return lines.join("\n");
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function writeClipboardEvent(dt: DataTransfer, records: readonly AnyRecord[]) {
  const json = serializeClipboard(records);
  const plain = plainTextOf(records);
  dt.setData("text/html", `<div data-open-board="${encodeURIComponent(json)}">${escapeHtml(plain)}</div>`);
  dt.setData("text/plain", plain || " ");
}

export type ClipboardContent = { kind: "records"; records: AnyRecord[] } | { kind: "text"; text: string };

export function parseClipboardData(html: string, plain: string): ClipboardContent | null {
  const m = /data-open-board="([^"]*)"/.exec(html);
  if (m) {
    try {
      const recs = parseClipboardPayload(JSON.parse(decodeURIComponent(m[1]!)));
      if (recs && recs.length) return { kind: "records", records: recs };
    } catch {
      /* fall through to plain text */
    }
  }
  const t = plain.trim();
  if (t.startsWith(`{"type":"${CLIPBOARD_TYPE}"`)) {
    try {
      const recs = parseClipboardPayload(JSON.parse(t));
      if (recs && recs.length) return { kind: "records", records: recs };
    } catch {
      /* ignore */
    }
  }
  if (t) return { kind: "text", text: plain };
  return null;
}

export function readClipboardEvent(dt: DataTransfer): ClipboardContent | null {
  return parseClipboardData(dt.getData("text/html") || "", dt.getData("text/plain") || "");
}

/** A lone URL, or <iframe> embed code, -> embed. null for anything else (paste then makes stickies as before). */
export function embedRefFromText(text: string): EmbedRef | null {
  if (typeof text !== "string") return null;
  let t = text.trim();
  if (/^<iframe[\s>]/i.test(t)) {
    if (t.length > 4096) return null;
    // Read the src attribute as text: the markup is never parsed as HTML or put on the page.
    const tag = /^<iframe\b[^>]*>/i.exec(t)?.[0] ?? "";
    const m = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
    const src = (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").replace(/&amp;/gi, "&").trim();
    t = src.startsWith("//") ? `https:${src}` : src;
  }
  if (!t || /\s/.test(t)) return null;
  return parseEmbedUrl(t);
}

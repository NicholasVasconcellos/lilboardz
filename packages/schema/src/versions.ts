/**
 * Version history, saved inside the board doc (shared with everyone who has the link).
 *
 * Y.Doc layout (next to the records map, outside the undo scope):
 *   doc.getMap(VERSIONS_MAP) -> "h:<id>"  VersionHeader (small JSON, replaced as a whole)
 *                               "d:<id>"  Uint8Array: deflated JSON VersionPayload
 *                               "e:<key>" { by: Author, at }: someone edited since the last version
 * Header and payload are written in one transaction; a rename rewrites only the header.
 *
 * Everything read from the doc is untrusted: headers go through zod, payloads through a
 * bounded inflate and `collectRecords`. Pruning is deterministic, so peers pruning
 * separately delete the same keys.
 * Import from "@open-board/schema/versions" (keeps yjs and fflate out of the main entry).
 */
import * as Y from "yjs";
import { z } from "zod";
import { Inflate, deflateSync } from "fflate";
import { randomId } from "./ids";
import { Author, cleanText } from "./collab";
import { MAX_BOARD_NAME, parseBoardIcon, parseBoardName, type BoardIcon } from "./meta";
import { ThemeId, THEME_META_KEY } from "./theme";
import { MAX_RECORDS, META_MAP, ROOT_MAP, SCHEMA_VERSION, collectRecords, type AnyRecord } from "./index";

z.config({ jitless: true });

export const VERSIONS_MAP = "versions";
export const VERSION_FORMAT = 1;
export const MAX_VERSION_NAME = 80;
/** Compressed payload of one version. */
export const MAX_VERSION_BYTES = 1024 * 1024;
/** Inflated payload of one version (zip-bomb guard). */
export const MAX_VERSION_RAW_BYTES = 16 * 1024 * 1024;
/** Compressed payloads of all versions together. */
export const MAX_VERSIONS_TOTAL_BYTES = 6 * 1024 * 1024;
export const MAX_NAMED_VERSIONS = 40;
export const MAX_UNNAMED_VERSIONS = 30;
/** Headers `listVersions` returns at most. */
export const MAX_VERSIONS_LISTED = 100;
/**
 * Limits on entries this client can't read (newer-format versions, keys with other prefixes).
 * Twice what a newer format may use, so an older app never trims a newer app's valid versions.
 * Contract for newer formats: at most MAX_NAMED_VERSIONS + MAX_UNNAMED_VERSIONS versions, at most
 * 3 keys per version (`<prefix>:<id>`), each key + value at most MAX_VERSION_BYTES, all together
 * at most MAX_VERSIONS_TOTAL_BYTES. Raise these here before a newer format needs more.
 */
export const MAX_FOREIGN_VERSION_ENTRIES = 4 * (MAX_NAMED_VERSIONS + MAX_UNNAMED_VERSIONS);
/** UTF-8 bytes (key, plus payload bytes or JSON) of all foreign entries together. */
export const MAX_FOREIGN_VERSION_BYTES = 2 * MAX_VERSIONS_TOTAL_BYTES;
/** UTF-8 bytes of one foreign key + value. */
export const MAX_FOREIGN_VALUE_BYTES = 2 * MAX_VERSION_BYTES;
export const MAX_VERSION_EDITORS = 10;
/** Versions dated further ahead than this are ignored (not listed, not counted). */
export const VERSION_SKEW_MS = 5 * 60_000;
/**
 * Versions dated further ahead than this are pruned. Much wider than VERSION_SKEW_MS so a peer
 * whose clock runs slow doesn't delete everyone's newest versions.
 */
export const VERSION_PRUNE_FUTURE_MS = 24 * 60 * 60_000;
export const AUTO_VERSION_INTERVAL_MS = 30 * 60_000;
export const AUTO_VERSION_HIDDEN_MIN_MS = 5 * 60_000;

const INFLATE_SLICE = 8 * 1024;

const VersionId = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);
const time = z.number().int().min(0).max(1e14);
export const VersionKind = z.enum(["auto", "manual", "before-restore", "restore"]);
export type VersionKind = z.infer<typeof VersionKind>;

export const VersionHeader = z.object({
  v: z.literal(VERSION_FORMAT),
  id: VersionId,
  at: time,
  by: Author,
  kind: VersionKind,
  /** Set = named: kept up to MAX_NAMED_VERSIONS, whatever the kind. */
  name: z.string().min(1).max(MAX_VERSION_NAME).optional(),
  /** People who edited since the previous version (as claimed by their peers). */
  editors: z.array(Author).max(MAX_VERSION_EDITORS).optional(),
  /** For kind "restore": the version restored. */
  from: z.object({ id: VersionId, at: time, name: z.string().max(MAX_VERSION_NAME).optional() }).optional(),
  counts: z.object({ records: z.number().int().min(0).max(MAX_RECORDS) }),
  /** Must equal the byteLength of `d:<id>`. */
  bytes: z.number().int().min(1).max(MAX_VERSION_BYTES),
  rawBytes: z.number().int().min(1).max(MAX_VERSION_RAW_BYTES),
  /** Content hash, for dedupe only. */
  hash: z.string().regex(/^[0-9a-f]{16}$/),
});
export type VersionHeader = z.infer<typeof VersionHeader>;

export const VersionPayload = z.object({
  schemaVersion: z.number().int().min(1),
  meta: z.object({
    name: z.string().max(MAX_BOARD_NAME).optional(),
    icon: z.string().max(32).optional(),
    theme: z.string().max(64).optional(),
  }),
  records: z.array(z.unknown()),
});

const EditorMark = z.object({ by: Author, at: time });

export interface VersionMeta {
  name: string;
  icon: BoardIcon | "";
  theme?: string;
}
export interface VersionContent {
  meta: VersionMeta;
  records: AnyRecord[];
}
export interface ReadVersion extends VersionContent {
  header: VersionHeader;
  /** Invalid records, repeated ids and bindings to missing shapes. */
  skipped: number;
  /** Valid records left out for the board caps. */
  overLimit: number;
}

export type VersionErrorCode = "not_found" | "corrupt" | "too_big" | "newer";
export class VersionError extends Error {
  constructor(readonly code: VersionErrorCode, message: string = code) {
    super(message);
    this.name = "VersionError";
  }
}

export type SaveResult =
  | { ok: true; header: VersionHeader }
  | { ok: false; reason: "empty" | "duplicate" | "too_big" | "too_many_named" | "full" };
export type RenameResult = { ok: true; header: VersionHeader } | { ok: false; reason: "not_found" | "too_many_named" };

const H = "h:";
const D = "d:";
const E = "e:";

const versionsOf = (doc: Y.Doc) => doc.getMap<unknown>(VERSIONS_MAP);

/** Newest first; ties by id so every peer sorts the same. */
const newestFirst = (a: { at: number; id: string }, b: { at: number; id: string }) => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function isNewerFormat(raw: unknown): boolean {
  const v = raw && typeof raw === "object" ? (raw as { v?: unknown }).v : undefined;
  return typeof v === "number" && v > VERSION_FORMAT;
}

/** UTF-8 byte length of a string (lone surrogates counted as 3). */
function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * UTF-8 size of a key and a value this client can't read: bytes, or a plain JSON object (JSON);
 * null for anything else (primitives, arrays, shared types) or over MAX_FOREIGN_VALUE_BYTES.
 */
function foreignSize(k: string, v: unknown): number | null {
  let n = utf8Bytes(k);
  if (v instanceof Uint8Array) n += v.byteLength;
  else if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    try {
      n += utf8Bytes(JSON.stringify(v));
    } catch {
      return null;
    }
  } else return null;
  return n <= MAX_FOREIGN_VALUE_BYTES ? n : null;
}

/** `at` of a foreign object value, -1 when missing (sorts oldest). */
function foreignAt(v: unknown): number {
  const at = v && typeof v === "object" && !(v instanceof Uint8Array) ? (v as { at?: unknown }).at : undefined;
  return typeof at === "number" && Number.isFinite(at) ? at : -1;
}

/** A usable header at `h:<id>`, or null (missing, invalid, future-dated, payload missing or wrong size). */
function readHeader(map: Y.Map<unknown>, id: string, now: number): VersionHeader | null {
  const r = VersionHeader.safeParse(map.get(H + id));
  if (!r.success || r.data.id !== id || r.data.at > now + VERSION_SKEW_MS) return null;
  const d = map.get(D + id);
  return d instanceof Uint8Array && d.byteLength === r.data.bytes ? r.data : null;
}

/** Every usable header, newest first. */
function allHeaders(map: Y.Map<unknown>, now: number): VersionHeader[] {
  const out: VersionHeader[] = [];
  for (const k of map.keys()) {
    if (!k.startsWith(H)) continue;
    const h = readHeader(map, k.slice(H.length), now);
    if (h) out.push(h);
  }
  return out.sort(newestFirst);
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/** Two FNV-1a 32-bit passes with different offset bases: 16 hex chars. Dedupe only, not secure. */
function hashBytes(b: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i]!, 0x01000193);
    h2 = Math.imul(h2 ^ b[i]!, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

/** Copy with object keys sorted, so equal content always encodes (and hashes) the same. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) out[k] = canonical((v as Record<string, unknown>)[k]);
  return out;
}

/** Equal as JSON, ignoring object key order (Yjs and decoded payloads order keys differently). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function encodeContent(c: VersionContent): { data: Uint8Array; rawBytes: number; hash: string; records: number } {
  const records = [...c.records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const meta: Record<string, string> = {};
  if (c.meta.name) meta.name = c.meta.name;
  if (c.meta.icon) meta.icon = c.meta.icon;
  if (c.meta.theme) meta.theme = c.meta.theme;
  const raw = new TextEncoder().encode(JSON.stringify(canonical({ schemaVersion: SCHEMA_VERSION, meta, records })));
  return { data: deflateSync(raw), rawBytes: raw.byteLength, hash: hashBytes(raw), records: records.length };
}

/** Inflate in slices, giving up once the output passes MAX_VERSION_RAW_BYTES. */
function boundedInflate(data: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const inf = new Inflate((chunk) => {
    total += chunk.length;
    if (total > MAX_VERSION_RAW_BYTES) throw new VersionError("too_big", "version is too big to open");
    chunks.push(chunk);
  });
  try {
    if (!data.length) inf.push(data, true);
    for (let i = 0; i < data.length; i += INFLATE_SLICE) {
      inf.push(data.subarray(i, i + INFLATE_SLICE), i + INFLATE_SLICE >= data.length);
    }
  } catch (e) {
    if (e instanceof VersionError) throw e;
    throw new VersionError("corrupt", "version data is damaged");
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function readMeta(m: { name?: unknown; icon?: unknown; theme?: unknown }): VersionMeta {
  const meta: VersionMeta = { name: parseBoardName(m.name), icon: parseBoardIcon(m.icon) };
  if (ThemeId.safeParse(m.theme).success) meta.theme = m.theme as string;
  return meta;
}

/** Bounded inflate, then the same checks and caps as a file import. Throws VersionError. */
export function decodeContent(data: Uint8Array): VersionContent & { skipped: number; overLimit: number } {
  const raw = boundedInflate(data);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    throw new VersionError("corrupt", "version data is damaged");
  }
  const p = VersionPayload.safeParse(json);
  if (!p.success) throw new VersionError("corrupt", "version data is damaged");
  if (p.data.schemaVersion > SCHEMA_VERSION) throw new VersionError("newer", "version was saved by a newer app");
  const got = collectRecords(p.data.records);
  const shapes = new Set<string>();
  for (const r of got.records) if (!("fromId" in r)) shapes.add(r.id);
  const records = got.records.filter((r) => !("fromId" in r) || (shapes.has(r.fromId) && shapes.has(r.toId)));
  return { meta: readMeta(p.data.meta), records, skipped: got.skipped + got.records.length - records.length, overLimit: got.overLimit };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * Usable headers, newest first, at most MAX_VERSIONS_LISTED. Never inflates.
 * Headers of a newer format are skipped.
 */
export function listVersions(doc: Y.Doc, opts: { now?: number; namedOnly?: boolean } = {}): VersionHeader[] {
  const now = opts.now ?? Date.now();
  const map = versionsOf(doc);
  const keys: Array<{ id: string; at: number }> = [];
  for (const [k, v] of map) {
    if (!k.startsWith(H)) continue;
    const at = v && typeof v === "object" ? (v as { at?: unknown }).at : undefined;
    keys.push({ id: k.slice(H.length), at: typeof at === "number" && Number.isFinite(at) ? at : -1 });
  }
  keys.sort(newestFirst);
  const out: VersionHeader[] = [];
  for (const k of keys) {
    if (out.length >= MAX_VERSIONS_LISTED) break;
    const h = readHeader(map, k.id, now);
    if (h && (!opts.namedOnly || h.name)) out.push(h);
  }
  return out;
}

/** One version's header and content. Throws VersionError. */
export function readVersion(doc: Y.Doc, id: string, now = Date.now()): ReadVersion {
  const map = versionsOf(doc);
  const raw = map.get(H + id);
  if (raw === undefined) throw new VersionError("not_found", "version not found");
  if (isNewerFormat(raw)) throw new VersionError("newer", "version was saved by a newer app");
  const header = readHeader(map, id, now);
  if (!header) throw new VersionError("corrupt", "version data is damaged");
  return { header, ...decodeContent(map.get(D + id) as Uint8Array) };
}

/** The board's current records (capped like the store) and meta. */
export function docContent(doc: Y.Doc): VersionContent {
  const raw: unknown[] = [];
  for (const [id, ymap] of doc.getMap<unknown>(ROOT_MAP)) {
    if (!(ymap instanceof Y.Map)) continue;
    // Older MCP writes left out `id`; the map key is the id then.
    const r = { id, ...ymap.toJSON() } as { id?: unknown };
    if (r.id === id) raw.push(r);
  }
  const m = doc.getMap<unknown>(META_MAP);
  return { meta: readMeta({ name: m.get("name"), icon: m.get("icon"), theme: m.get(THEME_META_KEY) }), records: collectRecords(raw).records };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/**
 * Save a version: header + payload + editor list, then prune, in one transaction.
 * `at` is kept after the newest version's, so the list stays in save order.
 */
export function createVersion(
  doc: Y.Doc,
  input: {
    by: Author;
    kind: VersionKind;
    content: VersionContent;
    name?: string;
    from?: { id: string; at: number; name?: string };
    now?: number;
  },
  origin?: unknown,
): SaveResult {
  const now = input.now ?? Date.now();
  const map = versionsOf(doc);
  if (input.kind === "auto" && !input.content.records.length) return { ok: false, reason: "empty" };
  const enc = encodeContent(input.content);
  const list = allHeaders(map, now);
  const newest = list[0];
  if ((input.kind === "auto" || input.kind === "before-restore") && newest?.hash === enc.hash) return { ok: false, reason: "duplicate" };
  if (enc.data.byteLength > MAX_VERSION_BYTES || enc.rawBytes > MAX_VERSION_RAW_BYTES || enc.records > MAX_RECORDS) return { ok: false, reason: "too_big" };
  const name = cleanText(input.name, MAX_VERSION_NAME) || undefined;
  const named = list.filter((h) => h.name);
  if (name && named.length >= MAX_NAMED_VERSIONS) return { ok: false, reason: "too_many_named" };
  const namedBytes = named.slice(0, MAX_NAMED_VERSIONS).reduce((n, h) => n + h.bytes, 0);
  if (namedBytes + enc.data.byteLength > MAX_VERSIONS_TOTAL_BYTES) return { ok: false, reason: "full" };

  const marks: Array<{ key: string; by: Author }> = [];
  for (const [k, v] of map) {
    if (!k.startsWith(E)) continue;
    const m = EditorMark.safeParse(v);
    if (m.success && m.data.by.key === k.slice(E.length)) marks.push({ key: k, by: m.data.by });
  }
  marks.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const editors = marks.slice(0, MAX_VERSION_EDITORS).map((m) => m.by);

  const header = VersionHeader.parse({
    v: VERSION_FORMAT,
    id: randomId(),
    at: Math.min(Math.max(now, newest ? newest.at + 1 : now), now + VERSION_SKEW_MS),
    by: input.by,
    kind: input.kind,
    name,
    editors: editors.length ? editors : undefined,
    from: input.from && { id: input.from.id, at: input.from.at, name: cleanText(input.from.name, MAX_VERSION_NAME) || undefined },
    counts: { records: enc.records },
    bytes: enc.data.byteLength,
    rawBytes: enc.rawBytes,
    hash: enc.hash,
  });
  doc.transact(() => {
    map.set(H + header.id, header);
    map.set(D + header.id, enc.data);
    for (const k of [...map.keys()]) if (k.startsWith(E)) map.delete(k);
    pruneVersions(doc, origin, now);
  }, origin);
  return { ok: true, header };
}

/** Set or (with "") remove a version's name. Rewrites only `h:<id>`. */
export function renameVersion(doc: Y.Doc, id: string, name: string, origin?: unknown, now = Date.now()): RenameResult {
  const map = versionsOf(doc);
  const h = readHeader(map, id, now);
  if (!h) return { ok: false, reason: "not_found" };
  const clean = cleanText(name, MAX_VERSION_NAME);
  if (clean && !h.name && allHeaders(map, now).filter((x) => x.name).length >= MAX_NAMED_VERSIONS) return { ok: false, reason: "too_many_named" };
  const next: VersionHeader = { ...h };
  if (clean) next.name = clean;
  else delete next.name;
  doc.transact(() => map.set(H + id, next), origin);
  return { ok: true, header: next };
}

/** Note that `by` edited since the last version (no-op when already noted). */
export function markEditor(doc: Y.Doc, by: Author, origin?: unknown, now = Date.now()): void {
  const author = Author.parse(by);
  const map = versionsOf(doc);
  const k = E + author.key;
  if (EditorMark.safeParse(map.get(k)).success) return;
  doc.transact(() => map.set(k, { by: author, at: now }), origin);
}

/**
 * Delete garbage and versions over the limits; returns the ids deleted. Deterministic, so
 * peers pruning separately converge:
 *   1. format-1 garbage: invalid headers, dated over VERSION_PRUNE_FUTURE_MS ahead, orphan headers/payloads,
 *      size mismatches (dated less far ahead: kept but not counted, as clocks differ);
 *   2. adjacent unnamed autosaves with the same hash: the newer goes;
 *   3. the newest MAX_NAMED_VERSIONS named are protected; of the rest, the newest MAX_UNNAMED_VERSIONS stay;
 *   4. while over MAX_VERSIONS_TOTAL_BYTES: oldest unprotected, then oldest protected;
 *   5. foreign entries are kept for newer apps, but bounded. One unit is a newer-format version (every
 *      `<prefix>:<id>` key of an `h:<id>` header of a newer format, dated by the header) or one key
 *      with another prefix. Junk units go: a value not bytes or a plain object, over
 *      MAX_FOREIGN_VALUE_BYTES, or dated over VERSION_PRUNE_FUTURE_MS ahead. The rest are kept
 *      up to MAX_FOREIGN_VERSION_ENTRIES keys and MAX_FOREIGN_VERSION_BYTES: dated up to
 *      VERSION_SKEW_MS ahead first, then further ahead (so a fast clock can't evict others);
 *      each newest first (by `at`, then key). Those caps are loose enough to never trim a newer
 *      format that keeps the contract at MAX_FOREIGN_VERSION_ENTRIES.
 * Returns version ids (format 1 and newer); dropped keys with other prefixes are not listed.
 */
export function pruneVersions(doc: Y.Doc, origin?: unknown, now = Date.now()): string[] {
  const map = versionsOf(doc);
  const drop = new Set<string>();
  const keep = new Set<string>();
  const valid: VersionHeader[] = [];
  for (const [k, v] of map) {
    if (!k.startsWith(H)) continue;
    const id = k.slice(H.length);
    if (isNewerFormat(v)) {
      keep.add(id);
      continue;
    }
    // Parse without the date check; then sort by how far ahead the date is.
    const h = readHeader(map, id, Infinity);
    if (!h || h.at > now + VERSION_PRUNE_FUTURE_MS) drop.add(id);
    else {
      keep.add(id);
      // Slightly future-dated (a peer's clock may be ahead, or ours behind): keep, don't count.
      if (h.at <= now + VERSION_SKEW_MS) valid.push(h);
    }
  }
  for (const k of map.keys()) if (k.startsWith(D) && !keep.has(k.slice(D.length))) drop.add(k.slice(D.length));

  valid.sort(newestFirst);
  const isAuto = (h: VersionHeader) => !h.name && h.kind === "auto";
  let list = valid.filter((h, i) => {
    const older = valid[i + 1];
    if (older && isAuto(h) && isAuto(older) && h.hash === older.hash) {
      drop.add(h.id);
      return false;
    }
    return true;
  });
  const prot = new Set(list.filter((h) => h.name).slice(0, MAX_NAMED_VERSIONS).map((h) => h.id));
  let unprotected = 0;
  list = list.filter((h) => {
    if (prot.has(h.id) || ++unprotected <= MAX_UNNAMED_VERSIONS) return true;
    drop.add(h.id);
    return false;
  });
  let total = list.reduce((n, h) => n + h.bytes, 0);
  const order = [...list.filter((h) => !prot.has(h.id)).reverse(), ...list.filter((h) => prot.has(h.id)).reverse()];
  for (const h of order) {
    if (total <= MAX_VERSIONS_TOTAL_BYTES) break;
    total -= h.bytes;
    drop.add(h.id);
  }

  // 5. Foreign entries, grouped into units (see above). `id` is the sort tie-break.
  const newer = new Map<string, { at: number; keys: string[] }>();
  for (const [k, v] of map) if (k.startsWith(H) && isNewerFormat(v)) newer.set(k.slice(H.length), { at: foreignAt(v), keys: [] });
  const standalone: string[] = [];
  for (const k of map.keys()) {
    if (k.startsWith(E)) continue;
    const c = k.indexOf(":");
    const unit = c > 0 ? newer.get(k.slice(c + 1)) : undefined;
    if (unit) unit.keys.push(k);
    else if (!k.startsWith(H) && !k.startsWith(D)) standalone.push(k);
  }
  type Foreign = { id: string; version: boolean; at: number; keys: string[] };
  const foreign: Foreign[] = [
    ...[...newer].map(([id, u]) => ({ id: H + id, version: true, at: u.at, keys: u.keys })),
    ...standalone.map((k) => ({ id: k, version: false, at: foreignAt(map.get(k)), keys: [k] })),
  ];
  const ahead = (f: Foreign) => (f.at > now + VERSION_SKEW_MS ? 1 : 0);
  foreign.sort((a, b) => ahead(a) - ahead(b) || newestFirst(a, b));
  let foreignCount = 0;
  let foreignBytes = 0;
  const dropKeys: string[] = [];
  for (const f of foreign) {
    let size: number | null = 0;
    for (const k of f.keys) {
      const n = foreignSize(k, map.get(k));
      if (n === null) {
        size = null;
        break;
      }
      size += n;
    }
    const ok = size !== null && f.at <= now + VERSION_PRUNE_FUTURE_MS
      && foreignCount + f.keys.length <= MAX_FOREIGN_VERSION_ENTRIES && foreignBytes + size <= MAX_FOREIGN_VERSION_BYTES;
    if (ok) {
      foreignCount += f.keys.length;
      foreignBytes += size!;
    } else {
      if (f.version) drop.add(f.id.slice(H.length));
      dropKeys.push(...f.keys);
    }
  }

  if (drop.size || dropKeys.length) {
    doc.transact(() => {
      for (const id of drop) {
        map.delete(H + id);
        map.delete(D + id);
      }
      for (const k of dropKeys) map.delete(k);
    }, origin);
  }
  return [...drop].sort();
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

export interface RestorePlan {
  puts: AnyRecord[];
  deletes: string[];
  /** Target meta when name, icon or theme differ; null otherwise. */
  meta: VersionMeta | null;
  added: number;
  updated: number;
  removed: number;
}

/** What it takes to turn `current` into `target`. Empty when they match. */
export function restorePlan(current: Iterable<AnyRecord>, currentMeta: VersionMeta, target: VersionContent): RestorePlan {
  const cur = new Map<string, AnyRecord>();
  for (const r of current) cur.set(r.id, r);
  const ids = new Set(target.records.map((r) => r.id));
  const deletes = [...cur.keys()].filter((id) => !ids.has(id));
  const puts: AnyRecord[] = [];
  let added = 0;
  for (const r of target.records) {
    const c = cur.get(r.id);
    if (!c) added++;
    if (!c || !sameJson(c, r)) puts.push(r);
  }
  const t = target.meta;
  const sameMeta = t.name === currentMeta.name && t.icon === currentMeta.icon && (t.theme ?? "") === (currentMeta.theme ?? "");
  return { puts, deletes, meta: sameMeta ? null : { ...t }, added, updated: puts.length - added, removed: deletes.length };
}

/** Apply a plan with raw Yjs writes (only changed fields are written). Run it inside the caller's transaction. */
export function applyRestore(doc: Y.Doc, plan: RestorePlan): void {
  const records = doc.getMap<unknown>(ROOT_MAP);
  doc.transact(() => {
    for (const id of plan.deletes) records.delete(id);
    for (const rec of plan.puts) {
      const existing = records.get(rec.id);
      const fields = rec as Record<string, unknown>;
      if (existing instanceof Y.Map) {
        for (const [k, v] of Object.entries(fields)) {
          const old = existing.get(k);
          if (sameJson(old, v)) continue;
          existing.set(k, v);
        }
        for (const k of [...existing.keys()]) if (!(k in fields)) existing.delete(k);
      } else {
        const ymap = new Y.Map<unknown>();
        for (const [k, v] of Object.entries(fields)) ymap.set(k, v);
        records.set(rec.id, ymap);
      }
    }
    if (plan.meta) {
      const m = doc.getMap<unknown>(META_MAP);
      m.set("name", plan.meta.name);
      if (plan.meta.icon) m.set("icon", plan.meta.icon);
      else m.delete("icon");
      if (plan.meta.theme) m.set(THEME_META_KEY, plan.meta.theme);
      else m.delete(THEME_META_KEY);
    }
  });
}

/** A fresh doc holding `c` (for read-only views of a version). */
export function contentToDoc(c: VersionContent): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getMap<unknown>(META_MAP).set("schemaVersion", SCHEMA_VERSION);
    applyRestore(doc, { puts: c.records, deletes: [], meta: c.meta, added: c.records.length, updated: 0, removed: 0 });
  });
  return doc;
}

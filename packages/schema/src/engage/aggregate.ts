/**
 * Generic response reader (00, 5.2): drops malformed, oversized, stale-revision and
 * over-cap entries deterministically (sorted by key) before a kind's `aggregate`.
 */
import type * as Y from "yjs";
import { KEY, cleanText } from "../text";
import {
  MAX_EXTRA_ENTRIES,
  MAX_ITEMS_PER_PARTICIPANT,
  MAX_PARTICIPANT_NAME,
  MAX_RESPONDENTS,
  MAX_RESPONSE_BYTES,
  MAX_RESPONSE_KEYS_READ,
  MOD_SEGMENT,
} from "./constants";
import type { ActivityKind, ExtraEntry, ResponseEntry } from "./registry";
import { ResponseEnvelope, type AnyDef } from "./types";

export interface Collected {
  responses: ResponseEntry[];
  respondents: number;
  /** Entries under reserved key segments (`mod|...`, kind `reservedKeys`), sorted by key. */
  extra: ExtraEntry[];
  /** True when more participants answered than MAX_RESPONDENTS. */
  capped: boolean;
}

function measure(v: unknown): number {
  try {
    return (JSON.stringify(v) ?? "").length;
  } catch {
    return Infinity;
  }
}

/*
 * Per-value caches. A Y.Map returns the same stored object for a key until that key is written
 * again (a write makes a new Yjs item holding a new object), so a WeakMap on the value is a cache
 * per Y item: repeat reads (host bridge every second, throttled phone reads) skip the stringify
 * and the zod parse. Stored values are never mutated in place.
 */
const lengths = new WeakMap<object, number>();
const envelopes = new WeakMap<object, ResponseEnvelope | null>();

function jsonLength(v: unknown): number {
  if (typeof v !== "object" || v === null) return measure(v);
  let n = lengths.get(v);
  if (n === undefined) lengths.set(v, (n = measure(v)));
  return n;
}

/** `ResponseEnvelope.safeParse` result (or null), cached per stored value. Never throws. */
export function parseEnvelope(v: unknown): ResponseEnvelope | null {
  if (typeof v !== "object" || v === null) return null;
  let e = envelopes.get(v);
  if (e === undefined) {
    const r = ResponseEnvelope.safeParse(v);
    e = r.success ? (r.data as ResponseEnvelope) : null;
    envelopes.set(v, e);
  }
  return e;
}

/** Code-unit order (same on every client; no locale). */
export const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Read one activity's responses from the responses map. Never throws on bad data. */
export function collectResponses(
  responses: Y.Map<unknown>,
  activityId: string,
  kind: ActivityKind,
  def: AnyDef,
  revision: number,
): Collected {
  const prefix = activityId + "|";
  // Only this activity's keys count toward the cap, sorted first, so every client reads the same set
  // (Y.Map iteration order differs between clients; other activities' keys must not crowd these out).
  const keys: string[] = [];
  for (const k of responses.keys()) if (k.startsWith(prefix)) keys.push(k);
  keys.sort(byCodeUnit);
  if (keys.length > MAX_RESPONSE_KEYS_READ) keys.length = MAX_RESPONSE_KEYS_READ;
  const reserved = new Set<string>([MOD_SEGMENT, ...(kind.reservedKeys ?? [])]);
  const seen = new Map<string, number>();
  const out: ResponseEntry[] = [];
  const extra: ExtraEntry[] = [];
  let capped = false;
  const limit =
    kind.keys === "multi"
      ? Math.max(0, Math.min(Math.floor(kind.maxItems?.(def) ?? MAX_ITEMS_PER_PARTICIPANT), MAX_ITEMS_PER_PARTICIPANT))
      : 1;
  for (const k of keys) {
    const rest = k.slice(prefix.length);
    const parts = rest.split("|");
    const v = responses.get(k);
    if (reserved.has(parts[0]!)) {
      if (extra.length < MAX_EXTRA_ENTRIES && parts.every((p) => KEY.test(p)) && jsonLength(v) <= MAX_RESPONSE_BYTES) {
        extra.push({ key: rest, value: v });
      }
      continue;
    }
    if (kind.keys === "single" && parts.length !== 1) continue;
    if (kind.keys === "multi" && (parts.length !== 2 || !KEY.test(parts[1]!))) continue;
    const p = parts[0]!;
    if (!KEY.test(p)) continue;
    if (jsonLength(v) > MAX_RESPONSE_BYTES) continue;
    const env = parseEnvelope(v);
    if (!env) continue;
    if (env.rev !== revision) continue;
    const data = kind.response.safeParse(env.data);
    if (!data.success) continue;
    if (kind.check) {
      try {
        if (kind.check(def, data.data) !== true) continue;
      } catch {
        continue;
      }
    }
    if (!seen.has(p)) {
      if (seen.size >= MAX_RESPONDENTS) {
        capped = true;
        continue;
      }
      seen.set(p, 0);
    }
    if (seen.get(p)! >= limit) continue;
    seen.set(p, seen.get(p)! + 1);
    const name = def.anonymous ? undefined : cleanText(env.name, MAX_PARTICIPANT_NAME) || undefined;
    const color = def.anonymous ? undefined : env.color;
    const e: ResponseEntry["env"] = { rev: env.rev, at: env.at, data: data.data };
    if (name) e.name = name;
    if (color) e.color = color;
    out.push({ key: rest, env: e });
  }
  return { responses: out, respondents: seen.size, extra, capped };
}

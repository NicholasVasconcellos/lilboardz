/**
 * Activity kind registry, shared by the web app, the join page and the MCP server.
 * Pure; no yjs. Production kinds register in `kinds.ts`.
 */
import type { z } from "zod";
import type { ColorName } from "../colors";
import { KIND_RE, MAX_DEF_BYTES } from "./constants";
import type { EngageDoc } from "./doc";
import type { StampSeal } from "./stampAuth";
import type { AnyDef, PublishedActivity, ResponseEnvelope, StoredDef } from "./types";

export interface ExportRow {
  text: string;
  color?: ColorName;
  value?: number;
}

/** One validated response entry. `key` is the part after `${activityId}|`. */
export interface ResponseEntry<R = unknown> {
  key: string;
  env: ResponseEnvelope<R>;
}

/** Raw value under a reserved key segment (`mod|...`, kind `reservedKeys`). Kinds validate it. */
export interface ExtraEntry {
  key: string;
  value: unknown;
}

/** Context passed to `aggregate` (00, 5.2 + plan 08). */
export interface AggregateCtx {
  revision: number;
  state: "open" | "closed";
  closedAt: number | null;
  revealed: boolean;
  /** EngageSession.id, or null outside a session. */
  sessionId: string | null;
  /** Entries under reserved key segments, sorted by key. */
  extra: ExtraEntry[];
  /** True when the caller wants the full (not open-phase) result. */
  full?: boolean;
  /** PublishedActivity.openedAt (host clock), when known. */
  openedAt?: number;
  /** Results are hidden from the audience (kinds may withhold text from the board snapshot). */
  hidden?: boolean;
  /**
   * Bridges only: checks stamp signatures (participants can't make valid ones). Absent on phones,
   * which read stamps for display only.
   */
  seal?: StampSeal;
}

/** Positioned export (00, 5.4; plan 07). Coordinates relative to the new frame's top left. */
export interface ExportPlan {
  frame: { w: number; h: number; name: string };
  shapes: Array<
    | { type: "sticky"; x: number; y: number; props: { w: number; h: number; text: string; color: ColorName; size: "s" | "m" } }
    | { type: "text"; x: number; y: number; props: { w: number; text: string; color: ColorName; size: "s" | "m"; align: "start" | "middle" | "end" } }
    | {
        type: "arrow";
        x: number;
        y: number;
        props: { start: { x: number; y: number }; end: { x: number; y: number }; dash: "solid" | "dashed"; color: ColorName; arrowheadEnd: "none" | "arrow" };
      }
  >;
}

/** A kind-specific facilitator op (00, 5.4). Writes go to `${activityId}|mod|...` keys through `ctx`. */
export interface KindActionCtx<D> {
  def: D;
  activityId: string;
  /** Write (or with undefined, delete) a facilitator key `${activityId}|mod|${suffix}`. */
  setMod(suffix: string, value: unknown): void;
  getMod(suffix: string): unknown;
  /** Current-revision participant entries (validated, capped, as `aggregate` gets them). */
  entries?(): ResponseEntry[];
  now: number;
  /** Published revision (facilitator entries carry it like responses). */
  revision: number;
  /** When the activity was stopped (null while open); readers ignore entries stamped well after it. */
  closedAt: number | null;
  /** Current validated responses and extra entries of this activity (as `aggregate` gets them). */
  collect(): { responses: ResponseEntry[]; extra: ExtraEntry[] };
  /** Bridges (web host, MCP): signs facilitator entries; kinds may then trust only signed ones. */
  seal?: StampSeal;
}
export interface KindAction<D = any, P extends { op: string } = { op: string }> {
  /** Payload schema, including the `op` literal(s). */
  schema: z.ZodType<P>;
  apply(ctx: KindActionCtx<D>, payload: P): void;
}

/** Input of a `stamp` step: validated responses plus raw reserved-key entries (existing stamps). */
export interface StampInput {
  responses: ResponseEntry[];
  extra: ExtraEntry[];
}
/**
 * Bridge-only step (plan 08): returns writes under the activity's prefix (keys relative to
 * `${activityId}|`, first segment one of the kind's `reservedKeys`). The bridge writes only
 * keys that are absent, or that hold a value the kind marked `replace` (invalid: junk, stale,
 * unsigned); a valid stamp is final. `arrival(participantKey)` is ms on this bridge's monotonic
 * clock between seeing the activity open and seeing that answer, or null when it did not see
 * the open live. `sweep` is the one-time pass at close. `seal` signs stamps (bridges pass it).
 */
export type StampFn<D> = (
  def: D,
  pub: PublishedActivity,
  input: StampInput,
  arrival: (key: string) => number | null,
  now: number,
  sweep: boolean,
  seal?: StampSeal,
) => Array<{ key: string; value: ResponseEnvelope; replace?: boolean }>;

export interface ActivityKind<D extends AnyDef = any, R = any, S = any> {
  /** KIND_RE; equals the literal in def.kind. */
  kind: string;
  /** "Multiple choice" (UI and MCP descriptions). */
  label: string;
  /** Card and Engage panel label for one def ("250 points"); default `label`. */
  cardLabel?(def: D): string;
  /** CommonDef.extend({ kind: z.literal(...), ... }). */
  def: z.ZodType<D>;
  response: z.ZodType<R>;
  results: z.ZodType<S>;
  /** "single": key `${activityId}|${participantKey}`. "multi": `...|${participantKey}|${itemId}`. */
  keys: "single" | "multi";
  /** multi only: items one participant may have (<= MAX_ITEMS_PER_PARTICIPANT). */
  maxItems?(def: D): number;
  /** May a participant replace their answer while the activity is open? */
  canChange: boolean;
  /** Def fields that may be edited while open (republished at once). Any other edit needs Stop + Reset. */
  liveFields: readonly string[];
  /**
   * A change to one def field while the activity is open or has answers (`lockedChanges`): true
   * allows it, false locks it, undefined leaves it to `liveFields`. For partial edits, such as
   * option text with the same option count.
   */
  liveChange?(field: string, prev: D, next: D, ctx: DefLockCtx): boolean | undefined;
  defaults(): D;
  aggregate(def: D, responses: ResponseEntry<R>[], ctx: AggregateCtx): S; // pure
  exportRows(def: D, results: S): ExportRow[]; // pure
  /** Default card size in page px (else ACTIVITY_DEFAULT_W x ACTIVITY_DEFAULT_H). */
  size?: { w: number; h: number };
  /** Card height a stored def needs (grows with its item count); new cards start at least this tall. */
  minHeight?(def: D): number;
  /** Small valid examples; used by the MCP tool description and by the contract tests. */
  examples: { def: D; responses: R[] };

  // ---- optional hooks (00, 5.4). 01 declares and calls them; the plan that needs one implements it. ----
  /** Redact before publishing (quiz answers, pin correct area). Published until `revealed`. */
  toPublic?(def: D): D;
  /** The def published once revealed (default: the full def). For fields that stay private (pin `source`). */
  toPublicRevealed?(def: D): D;
  /**
   * Board def fields a Reset puts back (pin: hide the correct area again, since its reveal lives
   * in the board def). Returns a patch, or null for no change. Used by `defAfterReset`.
   */
  onReset?(def: D): Partial<D> | null;
  /** Kind-specific facilitator ops. MCP: `activity` action `kind_op`. */
  kindAction?: KindAction<D, any>;
  /**
   * Kind-specific facilitator op that edits the board def (pure; returns the new def, throws on
   * caps). Undoable, works in draft too, republished live (plan 04: word cloud hide/merge).
   * MCP: `activity` action `kind_op` tries this first when the payload matches `schema`.
   */
  defAction?: { schema: z.ZodType<{ op: string }>; apply(def: D, payload: any): D };
  /** Positioned export; falls back to `exportRows`. */
  exportPlan?(def: D, results: S): ExportPlan;
  /** CSV rows, first row is the header; falls back to `exportRows`. */
  csvRows?(def: D, results: S): string[][];
  /** MCP input (plain texts); `fromInput` makes a def with stable generated ids. */
  input?: z.ZodType<any>;
  fromInput?(input: any): D;
  /** MCP answer in a friendlier shape (e.g. ratings by position); returns the stored response or throws. */
  responseInput?(def: D, input: unknown): R;
  /** Def-aware response check (budget, option count). True or an error message. */
  check?(def: D, data: R): true | string;
  /**
   * Stricter check for a new answer only (join form, MCP, `EngageDoc.respond`); not applied when
   * reading, so answers given before a def edit still count (ranking: removed items, partial off).
   */
  checkSubmit?(def: D, data: R): true | string;
  /** Bridge arrival stamps (quiz). */
  stamp?: StampFn<D>;
  /** Close by itself this long after it opened (time limit + grace), or null. Bridges enforce it. */
  closeAfterMs?(def: D): number | null;
  /** Reveal (kinds with `toPublic`) at the moment the bridge closes it. */
  revealOnClose?(def: D): boolean;
  /** MCP only: fill fields a participant device measures (quiz elapsed time) before validation. */
  fillResponse?(def: D, data: unknown, ctx: { openedAt: number; now: number }): unknown;
  /** Why this def can't start yet ("Mark a correct answer"), or null. Defs that parse but aren't ready. */
  ready?(def: D): string | null;
  /** Facilitator controls this kind does not support (UI hides them, MCP refuses them). */
  noControls?: ReadonlyArray<"reset" | "hide" | "reopen">;
  /** Results computed from other activities on the board (leaderboard); used instead of aggregate. */
  derive?(def: D, ctx: AggregateCtx, peers: Array<{ def: AnyDef; results: unknown }>): S;
  /** Stays open in the background while foreground activities run (Q&A). */
  background?(def: D): boolean;
  /** First key segments this kind writes besides participant keys (for example "stamp", "up"). */
  reservedKeys?: readonly string[];
  /**
   * Closed snapshots are recomputed instead of frozen (moderation and Hide/Show after Stop).
   * The kind's aggregate must drop late answers itself (using ctx.closedAt).
   */
  refreshClosed?: boolean;
  /**
   * Participant ops beyond one plain answer (add with generated id, remove, like). Used by MCP
   * respond_activity instead of `respond` / `retract` (with or without itemId, so the kind's
   * guards always apply). Returns extra output fields; throws with a message.
   */
  respondOp?(
    engage: EngageDoc,
    activityId: string,
    participantKey: string,
    input: unknown,
    who: { name?: string; color?: string },
    now: number,
    itemId?: string,
  ): Record<string, unknown>;
  /**
   * Extra check of the board snapshot's `data` (record schema): false makes `parseRecord`
   * reject the activity record, e.g. a peer's snapshot over the kind's size cap.
   */
  snapshotOk?(data: unknown): boolean;
  /**
   * Uncapped results straight from the engage doc (every item, moderation flags), for export,
   * CSV, review and MCP when a live session is at hand. Null when not published.
   */
  fullResults?(engage: EngageDoc, activityId: string, boardDef?: unknown): S | null;
}

/** What `lockedChanges` needs to know about an activity. */
export interface DefLockCtx {
  open: boolean;
  /** Respondents of the current revision. */
  respondents: number;
}

const registry = new Map<string, ActivityKind>();

/** Register a kind. Returns unregister. Throws on a duplicate or a bad kind name. */
export function registerKind(k: ActivityKind): () => void {
  if (!KIND_RE.test(k.kind)) throw new Error(`bad kind name: ${k.kind}`);
  if (registry.has(k.kind)) throw new Error(`kind already registered: ${k.kind}`);
  registry.set(k.kind, k);
  return () => {
    if (registry.get(k.kind) === k) registry.delete(k.kind);
  };
}

/**
 * Tests only: remove every registered kind (production kinds included) and return a function
 * that puts exactly that set back. Lets a test check "no kinds" behavior.
 */
export function suspendKinds(): () => void {
  const saved = [...registry.values()];
  registry.clear();
  return () => {
    registry.clear();
    for (const k of saved) registry.set(k.kind, k);
  };
}

export function getKind(kind: unknown): ActivityKind | undefined {
  return typeof kind === "string" ? registry.get(kind) : undefined;
}

/** Card label for a parsed def: the kind's `cardLabel`, else its `label`. */
export function kindLabel(kind: ActivityKind, def: AnyDef): string {
  return kind.cardLabel?.(def) || kind.label;
}

/** Registration order. */
export function listKinds(): ActivityKind[] {
  return [...registry.values()];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

function jsonLength(v: unknown): number {
  try {
    return (JSON.stringify(v) ?? "").length;
  } catch {
    return Infinity;
  }
}

/** A def this client understands, parsed (defaults applied), or null. */
export function parseDef(v: unknown): AnyDef | null {
  if (!isPlainObject(v) || jsonLength(v) > MAX_DEF_BYTES) return null;
  const k = getKind(v.kind);
  if (!k) return null;
  const r = k.def.safeParse(v);
  return r.success ? (r.data as AnyDef) : null;
}

/** Loose check used by the record schema: known kind and valid, or unknown kind within MAX_DEF_BYTES. */
export function isStorableDef(v: unknown): v is StoredDef {
  if (!isPlainObject(v) || typeof v.kind !== "string" || !KIND_RE.test(v.kind)) return false;
  if (jsonLength(v) > MAX_DEF_BYTES) return false;
  const k = getKind(v.kind);
  return k ? k.def.safeParse(v).success : true;
}

/** Record-schema check of a stored snapshot's data against the kind's `snapshotOk` (true when none). */
export function isStorableResults(def: unknown, data: unknown): boolean {
  if (data === null || data === undefined || !isPlainObject(def) || typeof def.kind !== "string") return true;
  const k = getKind(def.kind);
  return !k?.snapshotOk || k.snapshotOk(data);
}

/** Snapshot data for a def: parsed by the kind, or null. */
export function parseResults(def: unknown, data: unknown): unknown | null {
  if (data === null || data === undefined || !isPlainObject(def)) return null;
  const k = getKind(def.kind);
  if (!k) return null;
  const r = k.results.safeParse(data);
  return r.success ? r.data : null;
}

/** The def to publish for a board def: redacted by `toPublic` until revealed (then by `toPublicRevealed`, if any). */
export function publicDef(def: AnyDef, revealed: boolean): AnyDef {
  const k = getKind(def.kind);
  if (!k?.toPublic) return def;
  if (!revealed) return k.toPublic(def) as AnyDef;
  return k.toPublicRevealed ? (k.toPublicRevealed(def) as AnyDef) : def;
}

/** The board def after a Reset (kind `onReset`), or null when Reset leaves it as is. */
export function defAfterReset(raw: unknown): StoredDef | null {
  const d = parseDef(raw);
  const patch = d && getKind(d.kind)?.onReset?.(d);
  if (!patch) return null;
  const next = { ...(raw as StoredDef), ...patch } as StoredDef;
  return JSON.stringify(next) === JSON.stringify(raw) ? null : next;
}

/** Whether an activity runs in the background (00, 5.5). */
export function isBackground(def: unknown): boolean {
  const d = parseDef(def);
  const k = d && getKind(d.kind);
  return !!(k && d && k.background?.(d));
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Def fields an edit from `prev` to `next` may not change now (the `liveFields` rule: any other
 * edit needs Stop + Reset). Nothing is locked while the activity is stopped without answers.
 * `anonymous` is locked once answers exist, except a switch to anonymous (bridges then strip
 * the stored names). Empty when either def doesn't parse (an unknown kind can't be judged).
 * Used by the bridges (`syncDefs`) and the MCP def-write path.
 */
export function lockedChanges(prev: unknown, next: unknown, ctx: DefLockCtx): string[] {
  if (!ctx.open && ctx.respondents === 0) return [];
  const a = parseDef(prev);
  const b = parseDef(next);
  if (!a || !b) return [];
  if (a.kind !== b.kind) return ["kind"];
  const kind = getKind(a.kind)!;
  const out: string[] = [];
  for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (sameJson(a[f], b[f])) continue;
    if (f === "anonymous") {
      if (ctx.respondents > 0 && b.anonymous === false) out.push(f);
      continue;
    }
    if (!(kind.liveChange?.(f, a, b, ctx) ?? kind.liveFields.includes(f))) out.push(f);
  }
  return out;
}

/**
 * `next` with the fields `lockedChanges` refuses put back to `prev` (bridges: hold structural
 * edits a peer or an old client made while answers exist). All of `prev` when the mix doesn't parse.
 * Compared with redaction (`toPublic`), so a reveal publishing secret fields is not held.
 */
export function holdLocked(prev: StoredDef, next: StoredDef, ctx: DefLockCtx): StoredDef {
  const red = (d: StoredDef) => {
    const p = parseDef(d);
    return p ? publicDef(p, false) : d;
  };
  const locked = lockedChanges(red(prev), red(next), ctx);
  if (!locked.length) return next;
  if (locked.includes("kind")) return prev;
  const out: Record<string, unknown> = { ...next };
  for (const f of locked) {
    if (Object.prototype.hasOwnProperty.call(prev, f)) out[f] = prev[f];
    else delete out[f];
  }
  return parseDef(out) ? (out as StoredDef) : prev;
}

/**
 * Engage doc access (00, 3.2). Same style as CollabDoc: cheap to construct,
 * every read validated, writes in one transaction with `origin`.
 *
 *   doc.getMap("engage")      "session" -> EngageSession
 *   doc.getMap("activities")  <shapeId> -> PublishedActivity
 *   doc.getMap("responses")   <shapeId>|<participantKey>[|<itemId>] -> ResponseEnvelope
 *                             <shapeId>|mod|... -> facilitator state (kinds)
 *   doc.getArray("reactions") Reaction (capped)
 */
import * as Y from "yjs";
import { z } from "zod";
import { MAX_REACTIONS, REACTIONS_ARRAY, Reaction } from "../collab";
import { isShapeIdRef } from "../comments";
import { randomId } from "../ids";
import { Author, KEY, cleanText } from "../text";
import { collectResponses, byCodeUnit, type Collected } from "./aggregate";
import {
  ACTIVITIES_MAP,
  ENGAGE_MAP,
  MAX_ACTIVITIES,
  MAX_ACTIVITY_KEYS_READ,
  MAX_ITEMS_PER_PARTICIPANT,
  MAX_PARTICIPANT_NAME,
  MAX_RESPONSE_BYTES,
  MAX_RESPONSE_KEYS_READ,
  MAX_RESULTS_BYTES,
  MAX_REVISION,
  MAX_SESSION_TITLE,
  MOD_SEGMENT,
  RESPONSES_MAP,
} from "./constants";
import { getKind, isBackground, isStorableDef, parseDef, publicDef, type AggregateCtx, type ActivityKind } from "./registry";
import type { StampAuth } from "./stampAuth";
import {
  EngageSession,
  PublishedActivity,
  ResponseEnvelope,
  type ActivitySnapshot,
  type AnyDef,
  type StoredDef,
} from "./types";

z.config({ jitless: true });

const parse = <T>(s: z.ZodType<T>, v: unknown): T | null => {
  const r = s.safeParse(v);
  return r.success ? r.data : null;
};

const jsonEq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface SnapshotOpts {
  /** The board's (full) def. Kinds with `toPublic` aggregate from it, not from the redacted published def. */
  def?: unknown;
  /** Other activities on the board, for kinds with `derive` (leaderboard). */
  peers?: Array<{ def: AnyDef; results: unknown }>;
  full?: boolean;
  /**
   * Bridges: the host's reveal decision (kept on the board, see `boardRevealed`). Default: the
   * engage doc's `revealed`, which participants can rewrite (phones use it for display only).
   */
  revealed?: boolean;
  /** Bridges: the open time this bridge trusts (participants can rewrite `openedAt`). */
  openedAt?: number;
  /** Bridges: checks stamp signatures. */
  auth?: StampAuth;
}

type ActivityList = Array<{ id: string; pub: PublishedActivity }>;
/**
 * activities() result per activities map, shared by every EngageDoc on the same doc. Dropped
 * on `beforeObserverCalls` of any transaction that changed the map (so before any observer,
 * whatever order observers were added in), and by EngageDoc.tx for reads inside a tx.
 */
const activitiesCache = new WeakMap<Y.Map<unknown>, ActivityList>();
const watchedDocs = new WeakSet<Y.Doc>();

export class EngageDoc {
  readonly session_: Y.Map<unknown>;
  readonly activitiesMap: Y.Map<unknown>;
  readonly responses: Y.Map<unknown>;
  readonly reactions: Y.Array<unknown>;

  constructor(readonly doc: Y.Doc, readonly origin: unknown = null) {
    this.session_ = doc.getMap(ENGAGE_MAP);
    this.activitiesMap = doc.getMap(ACTIVITIES_MAP);
    this.responses = doc.getMap(RESPONSES_MAP);
    this.reactions = doc.getArray(REACTIONS_ARRAY);
    if (!watchedDocs.has(doc)) {
      watchedDocs.add(doc);
      const map = this.activitiesMap;
      doc.on("beforeObserverCalls", (tr: Y.Transaction) => {
        if (tr.changed.has(map as unknown as Y.AbstractType<Y.YEvent<any>>)) activitiesCache.delete(map);
      });
    }
  }

  private tx(fn: () => void) {
    this.doc.transact(() => {
      fn();
      activitiesCache.delete(this.activitiesMap);
    }, this.origin);
  }

  /** Calls `l` on any change to the session, activities or responses (not reactions). */
  subscribe(l: () => void): () => void {
    const on = () => l();
    this.session_.observe(on);
    this.activitiesMap.observe(on);
    this.responses.observe(on);
    return () => {
      this.session_.unobserve(on);
      this.activitiesMap.unobserve(on);
      this.responses.unobserve(on);
    };
  }

  /** Calls `l` with each valid reaction added after subscribing. */
  onReaction(l: (r: Reaction) => void): () => void {
    const on = (e: Y.YArrayEvent<unknown>) => {
      for (const d of e.changes.delta) {
        if (!Array.isArray(d.insert)) continue;
        for (const v of d.insert) {
          const r = parse(Reaction, v);
          if (r) l(r);
        }
      }
    };
    this.reactions.observe(on);
    return () => this.reactions.unobserve(on);
  }

  // ---- session ----
  session(): EngageSession | null {
    return parse(EngageSession, this.session_.get("session"));
  }
  startSession(id: string, title: string, by: Author, now = Date.now()): EngageSession {
    const s = EngageSession.parse({
      id,
      title: cleanText(title, MAX_SESSION_TITLE),
      by,
      startedAt: now,
      endedAt: null,
      current: null,
      reactions: true,
    });
    this.tx(() => this.session_.set("session", s));
    return s;
  }
  /** Closes open activities, current = null, endedAt = now. */
  endSession(now = Date.now()) {
    const s = this.session();
    this.tx(() => {
      for (const { id, pub } of this.activities()) {
        if (pub.state === "open") this.activitiesMap.set(id, { ...pub, state: "closed", closedAt: now });
      }
      if (s) this.session_.set("session", { ...s, current: null, endedAt: s.endedAt ?? now });
    });
  }
  setReactions(on: boolean) {
    const s = this.session();
    if (!s || s.reactions === on) return;
    this.tx(() => this.session_.set("session", { ...s, reactions: on }));
  }
  /** Set the foreground activity on devices (null = waiting). */
  setCurrent(id: string | null) {
    const s = this.session();
    if (!s || s.current === id) return;
    if (id !== null && !isShapeIdRef(id)) throw new Error("bad activity id");
    this.tx(() => this.session_.set("session", { ...s, current: id }));
  }

  // ---- activities ----
  /** The published activity, or null (missing, malformed, or def not storable). */
  activity(id: string): PublishedActivity | null {
    if (!isShapeIdRef(id)) return null;
    const p = parse(PublishedActivity, this.activitiesMap.get(id));
    return p && isStorableDef(p.def) ? p : null;
  }
  /**
   * Sorted by id, first MAX_ACTIVITIES valid entries among the first MAX_ACTIVITY_KEYS_READ ids
   * (invalid entries count, so a flood of junk can't make every read validate everything).
   * Cached until the activities map changes.
   */
  activities(): ActivityList {
    const map = this.activitiesMap;
    let out = activitiesCache.get(map);
    if (!out) {
      const ids = [...map.keys()].filter(isShapeIdRef).sort(byCodeUnit).slice(0, MAX_ACTIVITY_KEYS_READ);
      out = [];
      for (const id of ids) {
        const pub = this.activity(id);
        if (pub) out.push({ id, pub });
        if (out.length >= MAX_ACTIVITIES) break;
      }
      activitiesCache.set(map, out);
    }
    return out.map((a) => ({ ...a }));
  }
  /**
   * Start or reopen. Closes every other open foreground activity and sets current, in one
   * transaction. `def` is the def to publish (already redacted for kinds with `toPublic`).
   */
  open(id: string, def: StoredDef, now = Date.now()): PublishedActivity {
    if (!isShapeIdRef(id)) throw new Error("bad activity id");
    if (!isStorableDef(def)) throw new Error("invalid activity definition");
    const s = this.session();
    if (!s || s.endedAt !== null) throw new Error("no live session");
    const old = this.activity(id);
    const parsed = parseDef(def);
    const background = isBackground(def);
    // Reopening starts a new open phase: openedAt is the time of this open (timed kinds count from it).
    const pub: PublishedActivity = old
      ? { ...old, def, state: "open", openedAt: old.state === "open" ? old.openedAt : now, closedAt: null }
      : {
          def,
          state: "open",
          openedAt: now,
          closedAt: null,
          hideResults: parsed?.hideResults ?? false,
          revision: 0,
          revealed: false,
        };
    PublishedActivity.parse(pub);
    const kindOf = (d: unknown) => (d as { kind?: unknown } | null)?.kind;
    this.tx(() => {
      // A foreground start closes other foreground activities; a background start closes the
      // other open activity of its own kind (one open Q&A per session, 00 5.5).
      for (const o of this.activities()) {
        if (o.id === id || o.pub.state !== "open") continue;
        const bg = isBackground(o.pub.def);
        if (background ? bg && kindOf(o.pub.def) === def.kind : !bg) {
          this.activitiesMap.set(o.id, { ...o.pub, state: "closed", closedAt: now });
        }
      }
      this.activitiesMap.set(id, pub);
      if (!background) this.session_.set("session", { ...s, current: id });
    });
    return pub;
  }
  /** Replace the published def (and the revealed flag, when given); no-op when equal. */
  republish(id: string, def: StoredDef, revealed?: boolean) {
    const pub = this.activity(id);
    if (!pub || !isStorableDef(def)) return;
    const rv = revealed ?? pub.revealed;
    if (jsonEq(pub.def, def) && pub.revealed === rv) return;
    this.tx(() => this.activitiesMap.set(id, { ...pub, def, revealed: rv }));
  }
  close(id: string, now = Date.now()) {
    const pub = this.activity(id);
    if (!pub || pub.state === "closed") return;
    this.tx(() => this.activitiesMap.set(id, { ...pub, state: "closed", closedAt: now }));
  }
  setHidden(id: string, hidden: boolean) {
    const pub = this.activity(id);
    if (!pub || pub.hideResults === hidden) return;
    this.tx(() => this.activitiesMap.set(id, { ...pub, hideResults: hidden }));
  }
  /** Kinds with `toPublic`: publish the board def as revealed (full, or `toPublicRevealed`) or redacted again. */
  setRevealed(id: string, revealed: boolean, boardDef: StoredDef) {
    const pub = this.activity(id);
    if (!pub) return;
    if (!isStorableDef(boardDef)) throw new Error("invalid activity definition");
    const parsed = parseDef(boardDef);
    const def = parsed ? (publicDef(parsed, revealed) as StoredDef) : boardDef;
    if (pub.revealed === revealed && jsonEq(pub.def, def)) return;
    this.tx(() => this.activitiesMap.set(id, { ...pub, revealed, def }));
  }
  /**
   * Only when closed: revision + 1, deletes this activity's response keys, state stays closed.
   * Hidden results go back to the def's hideResults (the next Start is a fresh run).
   */
  reset(id: string) {
    const pub = this.activity(id);
    if (!pub) return;
    if (pub.state === "open") throw new Error("stop the activity first");
    // Not revealed any more: a kind with `toPublic` goes back to its redacted def.
    const pd = parseDef(pub.def);
    const def = pd ? publicDef(pd, false) : pub.def;
    const hideResults = pd ? (pd.hideResults ?? false) : pub.hideResults;
    this.tx(() => {
      this.deleteKeys(id);
      this.activitiesMap.set(id, { ...pub, def, hideResults, revision: Math.min(MAX_REVISION, pub.revision + 1), revealed: false });
    });
  }
  /** Card deleted from the board. */
  remove(id: string) {
    const s = this.session();
    this.tx(() => {
      this.activitiesMap.delete(id);
      this.deleteKeys(id);
      if (s && s.current === id) this.session_.set("session", { ...s, current: null });
    });
  }
  /** The def went anonymous while answers exist: drop names and colours stored with this activity's answers. */
  stripNames(id: string) {
    const prefix = id + "|";
    const writes: Array<[string, unknown]> = [];
    for (const [k, v] of this.responses.entries()) {
      if (!k.startsWith(prefix) || !v || typeof v !== "object" || Array.isArray(v)) continue;
      if (!("name" in v) && !("color" in v)) continue;
      const { name: _n, color: _c, ...rest } = v as Record<string, unknown>;
      writes.push([k, rest]);
    }
    if (writes.length) this.tx(() => { for (const [k, v] of writes) this.responses.set(k, v); });
  }
  private deleteKeys(id: string) {
    const prefix = id + "|";
    for (const k of [...this.responses.keys()]) if (k.startsWith(prefix)) this.responses.delete(k);
  }

  // ---- facilitator state (kindAction) ----
  getMod(id: string, suffix: string): unknown {
    return this.responses.get(`${id}|${MOD_SEGMENT}|${suffix}`);
  }
  setMod(id: string, suffix: string, value: unknown) {
    if (!suffix.split("|").every((p) => KEY.test(p))) throw new Error("bad key");
    const k = `${id}|${MOD_SEGMENT}|${suffix}`;
    if (value !== undefined && (JSON.stringify(value) ?? "").length > MAX_RESPONSE_BYTES) throw new Error("value too large");
    this.tx(() => (value === undefined ? this.responses.delete(k) : this.responses.set(k, value)));
  }
  /**
   * Run a kind's facilitator op (00, 5.4). Throws on a bad payload or a kind without ops.
   * Bridges pass `auth`: the kind signs what it writes (Q&A moderation).
   */
  kindAction(id: string, payload: unknown, def?: unknown, now = Date.now(), auth?: StampAuth) {
    const pub = this.activity(id);
    if (!pub) throw new Error("activity is not published");
    const d = parseDef(def ?? pub.def);
    const kind = d && getKind(d.kind);
    if (!d || !kind?.kindAction) throw new Error("this activity has no extra actions");
    const p = kind.kindAction.schema.parse(payload);
    const s = this.session();
    // Fail closed: with auth but no session, ops would trust and write unsigned mod entries.
    if (auth && !s) throw new Error("no live session");
    const seal = auth && s ? auth.seal(s.id, id) : undefined;
    this.tx(() =>
      kind.kindAction!.apply(
        {
          def: d,
          activityId: id,
          now,
          revision: pub.revision,
          closedAt: pub.closedAt,
          setMod: (s, v) => this.setMod(id, s, v),
          getMod: (s) => this.getMod(id, s),
          collect: () => collectResponses(this.responses, id, kind, d, pub.revision),
          entries: () => this.collect(id, { def: d })?.responses ?? [],
          ...(seal ? { seal } : {}),
        },
        p,
      ),
    );
  }

  // ---- bridge stamps (plan 08) ----
  /**
   * Write a kind's stamp entries for one activity. Keys are relative to `${id}|`; the first
   * segment must be one of the kind's `reservedKeys` (never `mod`), every segment KEY. Keys
   * that already exist are left alone (first stamp is final) unless the kind marked the write
   * `replace` (the value there is not a valid stamp). Returns the number written.
   */
  writeStamps(id: string, kind: ActivityKind, writes: Array<{ key: string; value: unknown; replace?: boolean }>): number {
    const reserved = new Set(kind.reservedKeys ?? []);
    const ok = writes.filter(({ key, value, replace }) => {
      const parts = key.split("|");
      if (!reserved.has(parts[0]!) || parts[0] === MOD_SEGMENT || !parts.every((p) => KEY.test(p))) return false;
      if ((JSON.stringify(value) ?? "").length > MAX_RESPONSE_BYTES) return false;
      return replace === true || !this.responses.has(`${id}|${key}`);
    });
    if (!ok.length) return 0;
    this.tx(() => {
      for (const { key, value } of ok) this.responses.set(`${id}|${key}`, value);
    });
    return ok.length;
  }

  // ---- responses ----
  /** Write one participant's answer. Throws: no open activity, bad key, bad data, too large. */
  respond(
    id: string,
    participantKey: string,
    data: unknown,
    who?: { name?: string; color?: string },
    opts?: { itemId?: string; now?: number },
  ) {
    const pub = this.activity(id);
    if (!pub || pub.state !== "open") throw new Error("activity is not open");
    const def = parseDef(pub.def);
    const kind = def && getKind(def.kind);
    if (!def || !kind) throw new Error("unknown activity kind");
    if (!KEY.test(participantKey) || participantKey === MOD_SEGMENT || kind.reservedKeys?.includes(participantKey)) {
      throw new Error("bad participant key");
    }
    const value = kind.response.parse(data);
    if (kind.check) {
      const c = kind.check(def, value);
      if (c !== true) throw new Error(c);
    }
    if (kind.checkSubmit) {
      const c = kind.checkSubmit(def, value);
      if (c !== true) throw new Error(c);
    }
    let key = `${id}|${participantKey}`;
    if (kind.keys === "multi") {
      const itemId = opts?.itemId;
      if (!itemId || !KEY.test(itemId)) throw new Error("bad item id");
      key += `|${itemId}`;
      const limit = Math.min(kind.maxItems?.(def) ?? MAX_ITEMS_PER_PARTICIPANT, MAX_ITEMS_PER_PARTICIPANT);
      const mine = this.myResponses(id, participantKey).filter((e) => e.key !== `${participantKey}|${itemId}`);
      if (mine.length >= limit) throw new Error(`only ${limit} answers per person`);
    } else if (opts?.itemId !== undefined) {
      throw new Error("this activity takes one answer per person");
    }
    if (!kind.canChange && this.myResponses(id, participantKey).some((e) => e.key === key.slice(id.length + 1))) {
      throw new Error("answers to this activity cannot be changed");
    }
    const env: ResponseEnvelope = { rev: pub.revision, at: opts?.now ?? Date.now(), data: value };
    if (!def.anonymous) {
      const name = cleanText(who?.name, MAX_PARTICIPANT_NAME);
      if (name) env.name = name;
      if (who?.color && /^#[0-9a-f]{6}$/i.test(who.color)) env.color = who.color;
    }
    if ((JSON.stringify(env) ?? "").length > MAX_RESPONSE_BYTES) throw new Error("answer too large");
    this.tx(() => this.responses.set(key, env));
  }
  retract(id: string, participantKey: string, itemId?: string) {
    if (!KEY.test(participantKey)) return;
    const key = itemId === undefined ? `${id}|${participantKey}` : `${id}|${participantKey}|${itemId}`;
    if (this.responses.has(key)) this.tx(() => this.responses.delete(key));
  }
  /** This participant's entries for the current revision (validated envelopes, raw data). */
  myResponses(id: string, participantKey: string): Array<{ key: string; env: ResponseEnvelope }> {
    const pub = this.activity(id);
    if (!pub || !KEY.test(participantKey)) return [];
    const single = `${id}|${participantKey}`;
    const out: Array<{ key: string; env: ResponseEnvelope }> = [];
    const check = (k: string) => {
      const env = parse(ResponseEnvelope, this.responses.get(k));
      if (env && env.rev === pub.revision) out.push({ key: k.slice(id.length + 1), env: env as ResponseEnvelope });
    };
    if (this.responses.has(single)) check(single);
    const prefix = single + "|";
    const keys: string[] = [];
    let scanned = 0;
    for (const k of this.responses.keys()) {
      if (++scanned > MAX_RESPONSE_KEYS_READ) break;
      if (k.startsWith(prefix)) keys.push(k);
    }
    keys.sort(byCodeUnit).slice(0, MAX_ITEMS_PER_PARTICIPANT * 2).forEach(check);
    return out;
  }
  /** Validated, capped entries for aggregation; null when not published. */
  collect(id: string, opts?: { def?: unknown }): Collected | null {
    const pub = this.activity(id);
    if (!pub) return null;
    const r = this.resolve(pub, opts?.def);
    if (!r) return { responses: [], respondents: 0, extra: [], capped: false };
    return collectResponses(this.responses, id, r.kind, r.def, pub.revision);
  }
  private resolve(pub: PublishedActivity, boardDef?: unknown): { kind: ActivityKind; def: AnyDef } | null {
    const pd = parseDef(pub.def);
    if (!pd) return null;
    const bd = boardDef === undefined ? null : parseDef(boardDef);
    const def = bd && bd.kind === pd.kind ? bd : pd;
    const kind = getKind(def.kind);
    return kind ? { kind, def } : null;
  }
  /** Snapshot for the board; null when there is no session or the activity is not published. */
  snapshot(id: string, opts?: SnapshotOpts): ActivitySnapshot | null {
    const s = this.session();
    const pub = this.activity(id);
    if (!s || !pub) return null;
    const r = this.resolve(pub, opts?.def);
    const c = r ? collectResponses(this.responses, id, r.kind, r.def, pub.revision) : null;
    let data: unknown = null;
    if (r && c) {
      const ctx: AggregateCtx = {
        revision: pub.revision,
        state: pub.state,
        closedAt: pub.closedAt,
        revealed: opts?.revealed ?? pub.revealed,
        sessionId: s.id,
        extra: c.extra,
        full: opts?.full,
        openedAt: opts?.openedAt ?? pub.openedAt,
        hidden: pub.hideResults,
      };
      if (opts?.auth) ctx.seal = opts.auth.seal(s.id, id);
      try {
        const raw = r.kind.derive ? r.kind.derive(r.def, ctx, opts?.peers ?? []) : r.kind.aggregate(r.def, c.responses, ctx);
        data = r.kind.results.parse(raw);
        if ((JSON.stringify(data) ?? "").length > MAX_RESULTS_BYTES) data = null; // kind broke its cap: fail closed
      } catch {
        data = null;
      }
    }
    const snap: ActivitySnapshot = {
      session: s.id,
      rev: pub.revision,
      state: pub.state,
      hidden: pub.hideResults,
      respondents: c?.respondents ?? 0,
      data,
    };
    if (r?.kind.toPublic) snap.revealed = opts?.revealed ?? pub.revealed;
    return snap;
  }

  // ---- reactions ----
  react(emoji: string, by: Author, now = Date.now()): Reaction {
    const r = Reaction.parse({ id: randomId(), by, emoji, at: now });
    this.tx(() => {
      this.reactions.push([r]);
      const over = this.reactions.length - MAX_REACTIONS;
      if (over > 0) this.reactions.delete(0, over);
    });
    return r;
  }
}

/**
 * Peers for `derive` on a device that has only the engage doc (join page): published activities
 * and their aggregates. Lives here, not in bridge.ts, so the join entry doesn't pull in the
 * board schema.
 */
export function engagePeers(engage: EngageDoc, exceptId: string): NonNullable<SnapshotOpts["peers"]> {
  const out: NonNullable<SnapshotOpts["peers"]> = [];
  for (const { id, pub } of engage.activities()) {
    if (id === exceptId) continue;
    const d = parseDef(pub.def);
    if (!d || getKind(d.kind)?.derive) continue;
    out.push({ def: d, results: engage.snapshot(id)?.data ?? null });
  }
  return out;
}

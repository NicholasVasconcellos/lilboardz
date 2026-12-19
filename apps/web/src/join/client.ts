/**
 * Participant side of an engage session (plan 01, 5.6): the join page and the
 * board's "Answer here" panel.
 *
 * One Y.Doc per engage id, persisted in IndexedDB ("engage-<engageId>") and synced
 * over y-webrtc with the room options from `engageRoomOptions` (never the id as the
 * room name). Awareness carries `{ r: "p", k }` and nothing else.
 *
 * Everything shown is derived from the doc and local storage, so a reload returns to
 * the same screen. Writing an answer goes straight into the local doc (which persists);
 * Yjs delivers it when a peer is reachable. That is the offline queue.
 */
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { WebrtcProvider } from "y-webrtc";
import { chunkingWrtc } from "@open-board/schema/chunk";
import { IndexeddbPersistence } from "y-indexeddb";
import { ENGAGE_MEDIA_MAP } from "@open-board/schema/engage/media";
import { EngageAwareness, type ActivitySnapshot, type AnyDef, type EngageSession, type ResponseEnvelope } from "@open-board/schema/engage/types";
import { EngageDoc, engagePeers } from "@open-board/schema/engage/doc";
import { getKind, isBackground, parseDef } from "@open-board/schema/engage/registry";
import { randomId } from "@open-board/schema/ids";
import { engageRoomOptions } from "../sync/room";
import type { EngageMediaSource } from "../engage/kinds/types";
import { ensureJoinKind } from "../engage/kinds/lazyJoin";
import { PRESENCE_COLORS } from "../sync/presence";
import { joinLocally, localEngageDoc } from "../engage/localDocs";
import {
  cleanName,
  cleanupOld,
  engageDbName,
  loadName,
  loadOfflineSent,
  participantKey,
  safeStorage,
  saveName,
  saveOfflineSent,
  type KeyStorage,
} from "./identity";

/** Show "Still looking for the session" after this long without session data. */
export const SLOW_MS = 8_000;
/** Then "Can't reach this session". */
export const UNREACHABLE_MS = 20_000;
/** Offline banner after this long without peers. */
export const NO_PEERS_MS = 5_000;
/** Host away / watchdog. */
export const HOST_TIMEOUT_MS = 20_000;
export const WATCHDOG_MAX_MS = 5 * 60_000;
export const WATCHDOG_JITTER_MS = 10_000;
export const RESULTS_THROTTLE_MS = 1_000;
export const REACTION_LIMIT = 6;
export const REACTION_WINDOW_MS = 3_000;
/** Name and color on every audience reaction; the host shows only the emoji. */
export const ANONYMOUS_REACTOR = { name: "Guest", color: "#8a8f98" } as const;
const TICK_MS = 1_000;
const MAX_AWARENESS_READ = 500;

export type Phase = "connecting" | "unreachable" | "waiting" | "activity" | "closed" | "ended";

export interface CurrentActivity {
  id: string;
  /** Parsed def, or null when this client doesn't know the kind. */
  def: AnyDef | null;
  kind: string;
  state: "open" | "closed";
  hidden: boolean;
  revision: number;
  canChange: boolean;
  multi: boolean;
  /** PublishedActivity.openedAt (host clock). */
  openedAt: number;
  /** The kind's schema and UI are still being fetched (first use); `def` is null until then. */
  loading: boolean;
  /** Kinds with hidden answers: the host revealed them. */
  revealed: boolean;
  /** This open phase was already running in the first session state this page saw (joined mid-question). */
  late: boolean;
}

export interface ParticipantView {
  phase: Phase;
  /** Connecting for more than 8 s. */
  slow: boolean;
  session: EngageSession | null;
  current: CurrentActivity | null;
  mine: Array<{ key: string; env: ResponseEnvelope }>;
  /** Own copy's snapshot of the current activity; null when hidden. Recomputed at most once a second. */
  results: ActivitySnapshot | null;
  name: string | null;
  needsName: boolean;
  online: boolean;
  hostSeen: boolean;
  pendingOffline: boolean;
  /** Current activity closed while an answer written offline was waiting. */
  closedOffline: boolean;
  /** Increments each time the host resets an activity this client was following. */
  restarts: number;
  /** Published background activities (Q&A) of a known kind, other than `current`; open ones first. Closed ones stay readable while they hold answers. */
  background: Array<{ id: string; kind: string; title: string; open: boolean }>;
}

/** What the client needs from a y-webrtc provider (tests pass a fake). */
export interface ProviderLike {
  connect(): void;
  disconnect(): void;
  destroy(): void;
  on(ev: "peers", f: (e: { webrtcPeers: string[]; bcPeers: string[] }) => void): void;
  signalingConns?: Array<{ connected?: boolean }>;
}

export interface ProviderInit {
  password: string;
  signaling: string[];
  awareness: Awareness;
  maxConns: number;
}

export interface ParticipantClientOptions {
  /** Attach y-webrtc (default true). */
  connect?: boolean;
  /** Persist in IndexedDB and clean up old sessions (default true). */
  persist?: boolean;
  signalingEnv?: string;
  /** Use this doc (tests, or a doc already open in this tab). Not destroyed by the client. */
  doc?: Y.Doc;
  storage?: KeyStorage | null;
  /** Initial name. When given, name changes stay in memory (participant panel). */
  name?: string | null;
  createProvider?: (roomName: string, doc: Y.Doc, init: ProviderInit) => ProviderLike;
  /** 0 <= x < 1. Jitter and maxConns spread. */
  random?: () => number;
}

const defaultProvider = (roomName: string, doc: Y.Doc, init: ProviderInit): ProviderLike => {
  const { password, signaling, awareness, maxConns } = init;
  return new WebrtcProvider(roomName, doc, { password, signaling, awareness, maxConns, peerOpts: { wrtc: chunkingWrtc() } }) as unknown as ProviderLike;
};

/** A presence color from the participant key (stable per key). */
export function colorForKey(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return PRESENCE_COLORS[h % PRESENCE_COLORS.length]!;
}

/** One "late" decision per activity, revision and open. */
const lateTag = (id: string, pub: { revision: number; openedAt: number }) => `${id}|${pub.revision}|${pub.openedAt}`;
const navOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

export class ParticipantClient {
  readonly doc: Y.Doc;
  readonly engage: EngageDoc;
  /** Engage doc media (pin pictures), read only. */
  readonly media: EngageMediaSource;
  readonly awareness: Awareness;
  readonly key: string;
  readonly color: string;
  provider: ProviderLike | null = null;
  persistence: IndexeddbPersistence | null = null;

  private view: ParticipantView;
  private viewKey = "";
  private listeners = new Set<() => void>();
  private destroyed = false;
  private ownsDoc: boolean;
  /** Provider wanted: peers and host presence can be observed. */
  private connectMode: boolean;
  private storage: KeyStorage | null;
  private persistName: boolean;
  private name: string | null;
  private random: () => number;

  private startedAt = Date.now();
  private peers = 0;
  private noPeersSince = Date.now();
  private pending = false;
  private offlineSent = new Set<string>();
  private revisions = new Map<string, number>();
  private restarts = 0;
  private reactionsSent: number[] = [];
  /** A session state (waiting or an activity) was seen: later opens are seen live. */
  private observed = false;
  private late = new Map<string, boolean>();

  // host watchdog
  private lastHostAt = Date.now();
  private signalingUpSince: number | null = null;
  private lastReconnectAt = 0;
  private backoff = 0;
  private jitter = 0;
  /** Reconnects made by the watchdog (for tests and diagnostics). */
  watchdogReconnects = 0;

  // results throttle
  private results: ActivitySnapshot | null = null;
  private resultsKey = "";
  private resultsAt = 0;
  private resultsTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private tickTimer: ReturnType<typeof setInterval> | 0 = 0;
  private unsubDoc: () => void;

  // coalesced view updates
  /** A doc or awareness change is waiting for the next frame (getView and flush build it sooner). */
  private dirty = false;
  private scheduled = false;
  /** Time-based view fields as of the last build: the 1 s tick rebuilds only when they change. */
  private timeKey = "";
  /** Closed background activity id -> whether it holds answers, for its `revision|closedAt`. */
  private answered = new Map<string, { tag: string; has: boolean }>();
  /** Kinds being fetched (lazyJoin); the view rebuilds when one arrives. */
  private loadingKinds = new Set<string>();

  /** Start loading `kind` on first sight; true while it is loading. */
  private needKind(kind: unknown): boolean {
    if (typeof kind !== "string") return false;
    if (this.loadingKinds.has(kind)) return true;
    const p = ensureJoinKind(kind);
    if (!p) return false;
    this.loadingKinds.add(kind);
    // A failed fetch leaves the kind unknown ("needs a newer version, reload").
    const done = () => {
      this.loadingKinds.delete(kind);
      // Notify even when the view's JSON is unchanged: the board registers every schema up front,
      // so only the UI arrived (ActivityHost, background screens read joinKinds, not the view).
      this.viewKey = "";
      this.update();
    };
    p.then(done, done);
    return true;
  }

  constructor(readonly engageId: string, private opts: ParticipantClientOptions = {}) {
    this.storage = opts.storage === undefined ? safeStorage() : opts.storage;
    const shared = opts.doc ?? localEngageDoc(engageId);
    this.ownsDoc = !shared;
    this.doc = shared ?? new Y.Doc();
    // A doc already open in this tab is synced by its owner: no second provider or persistence.
    const inTab = !opts.doc && !!shared;
    this.connectMode = opts.connect !== false && !inTab;
    this.random = opts.random ?? Math.random;
    this.engage = new EngageDoc(this.doc, this);
    const mediaMap = this.doc.getMap<unknown>(ENGAGE_MEDIA_MAP);
    this.media = {
      get: (id) => mediaMap.get(id),
      subscribe: (l) => {
        const on = () => l();
        mediaMap.observe(on);
        return () => mediaMap.unobserve(on);
      },
    };
    this.key = participantKey(engageId, this.storage);
    this.offlineSent = loadOfflineSent(engageId, this.storage);
    this.color = colorForKey(this.key);
    this.persistName = opts.name === undefined;
    this.name = opts.name === undefined ? loadName(this.storage) : cleanName(opts.name) || null;
    this.jitter = this.random() * WATCHDOG_JITTER_MS;

    this.awareness = new Awareness(this.doc);
    this.awareness.setLocalState({ r: "p", k: this.key });
    this.awareness.on("change", this.onAwareness);

    const unsubEngage = this.engage.subscribe(this.schedule);
    this.engage.responses.observe(this.onResponses);
    this.engage.session_.observe(this.noteLate);
    this.engage.activitiesMap.observe(this.noteLate);
    // Answering on the host tab's doc: this awareness isn't broadcast, so count us there (#91).
    const offLocal = inTab ? joinLocally(engageId, this.key) : () => {};
    this.unsubDoc = () => {
      unsubEngage();
      this.engage.responses.unobserve(this.onResponses);
      this.engage.session_.unobserve(this.noteLate);
      this.engage.activitiesMap.unobserve(this.noteLate);
      offLocal();
    };
    this.doc.on("update", this.onUpdate);
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
      window.addEventListener("offline", this.update);
      document.addEventListener("visibilitychange", this.onVisible);
    }
    this.tickTimer = setInterval(this.tick, TICK_MS);
    this.view = this.build();
    this.viewKey = JSON.stringify(this.view);
    if (opts.persist !== false && !inTab) {
      cleanupOld(engageId, { storage: this.storage });
    }
    void this.start(opts.persist !== false && !inTab);
  }

  private async start(persist: boolean) {
    try {
      if (persist && typeof indexedDB !== "undefined") {
        this.persistence = new IndexeddbPersistence(engageDbName(this.engageId), this.doc);
        await this.persistence.whenSynced;
      }
      if (this.destroyed || !this.connectMode) return;
      const { roomName, password, signaling, maxConns } = await engageRoomOptions(this.engageId, this.opts.signalingEnv);
      if (this.destroyed) return;
      const conns = maxConns.participant + Math.floor(this.random() * 4);
      const make = this.opts.createProvider ?? defaultProvider;
      this.provider = make(roomName, this.doc, { password, signaling, awareness: this.awareness, maxConns: conns });
      this.provider.on("peers", this.onPeers);
    } catch {
      // Storage blocked or the room is taken in this tab: keep working on the local doc.
      this.provider = null;
    }
    this.update();
  }

  // ---------------- view ----------------

  /** The current view; builds it now when a change is still waiting for its frame. */
  getView = (): ParticipantView => {
    if (this.dirty) this.rebuild();
    return this.view;
  };

  /** Apply a waiting doc or awareness change now and notify (tests; the frame does it otherwise). */
  flush = () => {
    if (this.destroyed) return;
    if (this.dirty) this.rebuild();
    this.notify();
  };

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  /** Whether a write reaches a peer now (no grace period, unlike `view.online`). */
  connected(): boolean {
    if (!navOnline()) return false;
    return this.connectMode ? this.peers > 0 : true;
  }

  private signalingUp(): boolean {
    return (this.provider?.signalingConns ?? []).some((c) => c?.connected === true);
  }

  private hostPresent(): boolean {
    let n = 0;
    for (const [id, state] of this.awareness.getStates()) {
      if (id === this.awareness.clientID) continue;
      if (++n > MAX_AWARENESS_READ) break;
      const a = EngageAwareness.safeParse(state);
      if (a.success && a.data.r === "h") return true;
    }
    return false;
  }

  /** The view fields that change with time alone (no event): checked by the tick. */
  private timeFields(now: number) {
    const navOk = navOnline();
    const online = !this.connectMode ? navOk : navOk && (this.peers > 0 || now - this.noPeersSince < NO_PEERS_MS);
    const hostSeen = !this.connectMode || now - this.lastHostAt < HOST_TIMEOUT_MS;
    const slow = now - this.startedAt >= SLOW_MS;
    const unreachable = now - this.startedAt >= UNREACHABLE_MS;
    return { online, hostSeen, slow, unreachable, key: `${online}|${hostSeen}|${slow}|${unreachable}` };
  }

  /** Whether a closed activity holds answers; cached per revision and close, dropped when its responses change. */
  private hasAnswers(id: string, pub: { revision: number; closedAt: number | null }): boolean {
    const tag = `${pub.revision}|${pub.closedAt}`;
    const hit = this.answered.get(id);
    if (hit && hit.tag === tag) return hit.has;
    const has = (this.engage.collect(id)?.respondents ?? 0) > 0;
    if (this.answered.size > 500) this.answered.clear();
    this.answered.set(id, { tag, has });
    return has;
  }

  /**
   * Decide "late" for the current activity the first time its state is seen. Runs per transaction
   * on session and activity changes (not per frame): a session start and an open that land in
   * the same frame are two transactions, so the open is seen live, not as a late join.
   */
  private noteLate = () => {
    const session = this.engage.session();
    if (!session || session.endedAt !== null) return;
    const pub = session.current ? this.engage.activity(session.current) : null;
    if (session.current && pub) {
      const tag = lateTag(session.current, pub);
      if (!this.late.has(tag)) {
        if (this.late.size > 200) this.late.clear();
        this.late.set(tag, pub.state === "open" && !this.observed);
      }
    }
    this.observed = true;
  };

  private onResponses = (e: Y.YMapEvent<unknown>) => {
    if (!this.answered.size) return;
    for (const k of e.keysChanged) {
      const i = k.indexOf("|");
      this.answered.delete(i < 0 ? k : k.slice(0, i));
    }
  };

  private build(): ParticipantView {
    const now = Date.now();
    const ed = this.engage;
    const t = this.timeFields(now);
    this.timeKey = t.key;
    const session = ed.session();
    let phase: Phase;
    let current: CurrentActivity | null = null;
    if (!session) {
      phase = t.unreachable ? "unreachable" : "connecting";
    } else if (session.endedAt !== null) {
      phase = "ended";
    } else {
      const pub = session.current ? ed.activity(session.current) : null;
      if (!session.current || !pub) {
        phase = "waiting";
      } else {
        const raw = pub.def as { kind?: unknown };
        const loading = this.needKind(raw?.kind);
        const def = parseDef(pub.def);
        const kind = getKind(def?.kind);
        current = {
          id: session.current,
          def,
          kind: typeof raw?.kind === "string" ? raw.kind : "",
          // The schema may already be registered (board, vite dev) while the UI is still loading.
          loading,
          state: pub.state,
          hidden: pub.hideResults,
          revision: pub.revision,
          canChange: kind?.canChange ?? false,
          multi: kind?.keys === "multi",
          openedAt: pub.openedAt,
          revealed: pub.revealed,
          late: false,
        };
        this.noteLate();
        current.late = this.late.get(lateTag(current.id, pub)) ?? false;
        phase = pub.state === "open" ? "activity" : "closed";
      }
      this.observed = true;
    }
    if (current) {
      const prev = this.revisions.get(current.id);
      if (prev !== undefined && current.revision > prev) this.restarts++;
      this.revisions.set(current.id, current.revision);
    }
    const background: ParticipantView["background"] = [];
    if (session && session.endedAt === null) {
      for (const { id, pub } of ed.activities()) {
        if (id === current?.id) continue;
        // Background kinds (Q&A) and peers a derived kind reads (leaderboard) need their schema.
        this.needKind((pub.def as { kind?: unknown } | null)?.kind);
        if (!isBackground(pub.def)) continue;
        const d = parseDef(pub.def);
        // A closed one with nothing in it (stopped empty, or reset) has nothing to read: leave it out.
        if (pub.state !== "open" && !this.hasAnswers(id, pub)) continue;
        if (d) background.push({ id, kind: d.kind, title: d.title, open: pub.state === "open" });
      }
      // Open ones first (stable by id otherwise).
      background.sort((a, b) => Number(b.open) - Number(a.open));
    }
    const mine = current ? ed.myResponses(current.id, this.key) : [];
    return {
      phase,
      slow: !session && t.slow,
      session,
      current,
      mine,
      results: this.resultsFor(current),
      name: this.name,
      needsName: !!current?.def && !current.def.anonymous && !this.name,
      online: t.online,
      hostSeen: t.hostSeen,
      pendingOffline: this.pending,
      closedOffline: !!current && current.state === "closed" && this.offlineSent.has(current.id) && mine.length > 0,
      restarts: this.restarts,
      background,
    };
  }

  /** Throttled to one recompute per second; immediate when the activity, revision, state or hidden flag change. */
  private resultsFor(cur: CurrentActivity | null): ActivitySnapshot | null {
    if (!cur || cur.hidden || !cur.def) {
      this.results = null;
      this.resultsKey = "";
      return null;
    }
    const key = `${cur.id}|${cur.revision}|${cur.state}|${cur.revealed}`;
    const now = Date.now();
    if (key !== this.resultsKey || now - this.resultsAt >= RESULTS_THROTTLE_MS) {
      clearTimeout(this.resultsTimer);
      this.resultsTimer = 0;
      this.resultsKey = key;
      this.resultsAt = now;
      // Kinds whose results come from other activities (leaderboard) read them from this doc.
      const derived = !!getKind(cur.kind)?.derive;
      this.results = this.engage.snapshot(cur.id, derived ? { peers: engagePeers(this.engage, cur.id) } : undefined);
    } else if (!this.resultsTimer) {
      this.resultsTimer = setTimeout(() => {
        this.resultsTimer = 0;
        this.resultsAt = 0;
        this.update();
      }, RESULTS_THROTTLE_MS - (now - this.resultsAt));
    }
    return this.results;
  }

  /** The view changed and listeners were not told yet. */
  private changed = false;
  /** Build the view now; sets `changed` when it differs. */
  private rebuild() {
    this.dirty = false;
    if (this.awarenessDirty) {
      this.awarenessDirty = false;
      if (this.hostPresent()) this.hostSeenNow();
    }
    const next = this.build();
    const key = JSON.stringify(next);
    if (key === this.viewKey) return;
    this.viewKey = key;
    this.view = next;
    this.changed = true;
  }

  /** Rebuild now and notify when the view changed. */
  private update = () => {
    if (this.destroyed) return;
    this.rebuild();
    this.notify();
  };

  private notify() {
    if (!this.changed) return;
    this.changed = false;
    for (const l of [...this.listeners]) l();
  }

  /**
   * Doc and awareness changes: a burst of remote updates (one per peer message) builds
   * the view once per frame instead of once per update.
   */
  private schedule = () => {
    if (this.destroyed) return;
    this.dirty = true;
    if (this.scheduled) return;
    this.scheduled = true;
    const run = () => {
      this.scheduled = false;
      this.flush();
    };
    const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
    if (visible && typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else setTimeout(run, 0);
  };

  // ---------------- events ----------------

  private onUpdate = (_u: Uint8Array, origin: unknown) => {
    if (origin === this || !this.offlineSent.size || !this.connected()) return;
    // A remote update after reconnecting shows the activity still open: our answer made it.
    const before = this.offlineSent.size;
    for (const id of [...this.offlineSent]) {
      if (this.engage.activity(id)?.state === "open") this.offlineSent.delete(id);
    }
    if (this.offlineSent.size !== before) saveOfflineSent(this.engageId, this.offlineSent, this.storage);
  };

  private onPeers = (e: { webrtcPeers: string[]; bcPeers: string[] }) => {
    const n = (e.webrtcPeers?.length ?? 0) + (e.bcPeers?.length ?? 0);
    if (n === 0 && this.peers > 0) this.noPeersSince = Date.now();
    this.peers = n;
    if (n > 0) this.pending = false;
    this.update();
  };

  private onAwareness = () => {
    this.awarenessDirty = true;
    this.schedule();
  };
  /** Awareness changed since the host scan last ran (the scan reads up to 500 states). */
  private awarenessDirty = false;

  private hostSeenNow() {
    this.lastHostAt = Date.now();
    if (this.backoff !== 0) {
      this.backoff = 0;
      this.jitter = this.random() * WATCHDOG_JITTER_MS;
    }
  }

  private onOnline = () => {
    if (!this.connectMode) this.pending = false;
    this.reconnectIfAlone();
    this.update();
  };

  private onVisible = () => {
    if (document.visibilityState === "visible") {
      this.reconnectIfAlone();
      this.flush();
    }
  };

  private reconnectIfAlone() {
    if (this.provider && this.peers === 0) this.reconnect();
  }

  private reconnect() {
    if (!this.provider) return;
    this.provider.disconnect();
    this.provider.connect();
  }

  /** Current watchdog wait: 20, 40, 80 s ... up to 5 minutes, plus up to 10 s jitter. */
  private watchdogDelay(): number {
    return Math.min(HOST_TIMEOUT_MS * 2 ** this.backoff, WATCHDOG_MAX_MS) + this.jitter;
  }

  private tick = () => {
    if (this.destroyed) return;
    const now = Date.now();
    if (this.provider) {
      if (this.hostPresent()) this.hostSeenNow();
      this.awarenessDirty = false;
      if (this.signalingUp()) {
        if (this.signalingUpSince === null) this.signalingUpSince = now;
        const from = Math.max(this.lastHostAt, this.signalingUpSince, this.lastReconnectAt);
        if (now - from >= this.watchdogDelay()) {
          this.watchdogReconnects++;
          this.lastReconnectAt = now;
          this.backoff = Math.min(this.backoff + 1, 10);
          this.jitter = this.random() * WATCHDOG_JITTER_MS;
          this.reconnect();
        }
      } else {
        this.signalingUpSince = null;
      }
    }
    // Rebuild only when a time-based field (slow, unreachable, online, host seen) flips.
    if (this.dirty || this.timeFields(now).key !== this.timeKey) this.update();
  };

  // ---------------- actions ----------------

  setName(name: string | null) {
    const n = name === null ? null : cleanName(name) || null;
    this.name = n;
    if (this.persistName) saveName(n, this.storage);
    this.update();
  }

  /** Write this client's answer to the current activity. Throws when it can't (closed, invalid). */
  send(data: unknown, itemId?: string) {
    const cur = this.getView().current;
    if (!cur) throw new Error("no activity");
    this.engage.respond(cur.id, this.key, data, { name: this.name ?? undefined, color: this.color }, { itemId });
    if (!this.connected()) {
      this.pending = true;
      this.offlineSent.add(cur.id);
      saveOfflineSent(this.engageId, this.offlineSent, this.storage);
    }
    this.update();
  }

  retract(itemId?: string) {
    const cur = this.getView().current;
    if (!cur) return;
    this.engage.retract(cur.id, this.key, itemId);
    this.update();
  }

  /** Send a reaction; at most 6 per 3 seconds from this device. */
  react(emoji: string): boolean {
    const s = this.engage.session();
    if (!s || s.endedAt !== null || !s.reactions) return false;
    const now = Date.now();
    this.reactionsSent = this.reactionsSent.filter((t) => now - t < REACTION_WINDOW_MS);
    if (this.reactionsSent.length >= REACTION_LIMIT) return false;
    try {
      // Never the participant key, name or color: reactions must not link back to answers
      // (anonymous activities use the same key). A fresh key per reaction, fixed name and color.
      this.engage.react(emoji, { key: randomId(), ...ANONYMOUS_REACTOR }, now);
    } catch {
      return false;
    }
    this.reactionsSent.push(now);
    return true;
  }

  /** "Try again": back to Connecting and re-announce to the room. */
  retry() {
    this.startedAt = Date.now();
    this.noPeersSince = Math.max(this.noPeersSince, this.startedAt);
    this.reconnect();
    this.update();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.tickTimer);
    clearTimeout(this.resultsTimer);
    this.unsubDoc();
    this.doc.off("update", this.onUpdate);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
      window.removeEventListener("offline", this.update);
      document.removeEventListener("visibilitychange", this.onVisible);
    }
    this.provider?.destroy();
    this.provider = null;
    this.awareness.off("change", this.onAwareness);
    this.awareness.setLocalState(null);
    this.awareness.destroy();
    void this.persistence?.destroy();
    this.persistence = null;
    if (this.ownsDoc) this.doc.destroy();
    this.listeners.clear();
  }
}

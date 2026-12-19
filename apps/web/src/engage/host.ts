/**
 * EngageHost: one per board tab (plan 01, 5.3). Idle until the tab hosts: then it keeps
 * the engage doc (IndexedDB + y-webrtc) and runs the bridge between the board doc and
 * the engage doc (5.4). Pure bridge rules live in @open-board/schema/engage (bridge.ts);
 * timers (throttle, close settle, size watch) live here.
 */
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { localParticipants, shareEngageDoc, subscribeLocalParticipants } from "./localDocs";
import { WebrtcProvider } from "y-webrtc";
import { chunkingWrtc } from "@open-board/schema/chunk";
import { Awareness } from "y-protocols/awareness";
import { randomId, type ShapeOf, type ShapeRecord } from "@open-board/schema";
import {
  BRIDGE_INTERVAL_MS, BRIDGE_ORIGIN, CLOSE_SETTLE_MS, EngageDoc, MAX_ENGAGE_DOC_BYTES, MAX_RESPONDENTS, cardState, closeActivity, closeAll, defAfterReset, enforceOneOpen, fullResultsOf, getKind,
  boardMedia, cleanupBoardMedia, engageMedia, mustResetFirst, nextSnapshot, openActivity, parseDef, peersOf, publishedFor, stampActivity, stampAuth, startBlocker, syncDefs, syncMedia, type ActivitySnapshot, type BoardView,
  type BridgeOpts, type EngageLink, type Reaction, type StampAuth, type StoredDef,
} from "@open-board/schema/engage";
import { kindLabel } from "@open-board/schema/engage";
import type { Editor } from "../app/engine/editor";
import type { StoreChange } from "../app/store";
import type { BoardSession } from "../sync/session";
import type { LiveSync } from "../sync/live";
import { createEngageId, engageRoomOptions } from "../sync/room";
import type { EngageActivityView, EngageHostApi, EngageView } from "./hostTypes";
import { countParticipants } from "./awareness";
import { exportCsv, exportStickies } from "./export";
import { joinUrl } from "./qr";
import { cleanupSeen, deleteEngageDb, engageDbName, noteSeen, readAutostart, writeAutostart } from "./storage";
import { watchPendingCaptures } from "./kinds/pin/pending";

export interface EngageHostOptions {
  /** Attach y-webrtc (default true). Tests pass false. */
  connect?: boolean;
  signalingEnv?: string;
  /** Persist the engage doc in IndexedDB (default: when indexedDB exists). */
  persist?: boolean;
  /** Size watch threshold (default MAX_ENGAGE_DOC_BYTES). Tests lower it. */
  maxDocBytes?: number;
}

/** Engage doc writes from this tab. */
export const ENGAGE_HOST_ORIGIN = Symbol("open-board-engage-host");
export const SIZE_WATCH_MS = 30_000;
export const PARTICIPANTS_MS = 1000;
/** How long a host control waits for the linked session to sync into a fresh engage doc. */
export const SESSION_WAIT_MS = 10_000;
/** Reactions shown per second at most (the rest are dropped). */
export const MAX_REACTIONS_PER_SEC = 10;
/** Card countdown repaint while a timed activity is open. */
export const TICK_MS = 1000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const mono = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Monotonic clock for one open phase of a stamped or timed activity (plan 08, 5.1). */
interface OpenClock {
  /**
   * Revision of the open phase. Not `openedAt`: participants can rewrite it, and a new value
   * must not restart this tab's clock (a stop drops the clock, so a reopen starts a new one).
   */
  tag: string;
  /** `openedAt` when this tab first saw the phase (later rewrites are ignored). */
  openedAt: number;
  /** mono() when this tab saw it open, or null when it was already open (cold bridge). */
  seenAt: number | null;
  /** mono() when this tab first saw this phase. */
  firstAt: number;
  arrivals: Map<string, number>;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export const SESSION_WAITING = "Connecting to the session…";
export const SESSION_UNREACHABLE = "Couldn't reach the session.";
const capitalize = (m: string) => m.charAt(0).toUpperCase() + m.slice(1);

export const CAP_NOTICE = `This activity reached ${MAX_RESPONDENTS} participants. More answers are not counted.`;

interface Conn {
  engageId: string;
  doc: Y.Doc;
  engage: EngageDoc;
  awareness: Awareness;
  persistence: IndexeddbPersistence | null;
  provider: WebrtcProvider | null;
  ready: Promise<void>;
  isReady: boolean;
  offs: Array<() => void>;
}

const jsonEq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class EngageHost implements EngageHostApi {
  private conn: Conn | null = null;
  private link: EngageLink | null = null;
  private hosting = false;
  /** Engage id this tab is starting (its link is not in the board yet). */
  private starting: string | null = null;
  private listeners = new Set<() => void>();
  private reactionListeners = new Set<(r: Reaction) => void>();
  private view: EngageView;
  private dirty = true;
  private offs: Array<() => void> = [];
  private destroyed = false;
  private participants = 0;
  private overloaded = false;
  private notice: string | null = null;
  private noticed = new Set<string>();
  private autostart = readAutostart();
  private hostPresentCache = false;

  // bridge timers
  private lastRun = new Map<string, number>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private settle = new Map<string, ReturnType<typeof setTimeout>>();
  private prevState = new Map<string, "open" | "closed">();
  private sizeTimer: ReturnType<typeof setInterval> | undefined;
  private countTimer: ReturnType<typeof setTimeout> | undefined;
  private countDirty = false;
  private reactionTimes: number[] = [];
  private clocks = new Map<string, OpenClock>();
  /** Signs and checks quiz stamps (key from the board id, which participants never get). */
  private readonly auth: StampAuth;
  private tickTimer: ReturnType<typeof setInterval> | undefined;

  // presentation hook
  private slideFrame: string | null = null;
  private hookStarted: string | null = null;

  constructor(
    readonly editor: Editor,
    readonly session: BoardSession,
    readonly live: LiveSync | null,
    private opts: EngageHostOptions = {},
  ) {
    this.auth = stampAuth(editor.store.id);
    this.view = this.compute();
    this.offs.push(session.collab.subscribe(this.onCollab));
    this.offs.push(editor.store.subscribe(this.onStore));
    this.offs.push(session.subscribe(this.onSession));
    if (live) this.offs.push(live.subscribePresence(this.onPresence));
    cleanupSeen({ keep: session.collab.engage()?.engageId ?? null });
    this.onCollab();
    void editor.store.whenLoaded.then(() => {
      if (this.destroyed) return;
      // Junk media entries, and pin pictures no card has referenced for a day.
      cleanupBoardMedia(editor.store.doc);
      this.offs.push(watchPendingCaptures(editor));
      this.onCollab();
    });
  }

  /** The engage doc this tab hosts (null when idle). For tests and the participant panel. */
  get engage(): EngageDoc | null {
    return this.conn?.engage ?? null;
  }

  // ---------------------------------------------------------------------
  // View
  // ---------------------------------------------------------------------

  getView = (): EngageView => {
    if (this.dirty) {
      this.dirty = false;
      this.view = this.compute();
    }
    return this.view;
  };
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private changed() {
    if (this.destroyed) return;
    this.dirty = true;
    const link = this.link;
    this.editor.setEngageCard({
      liveSessionId: link?.sessionId ?? null,
      joinUrl: link ? joinUrl(link.engageId) : null,
      participants: this.hosting && this.conn ? this.participants : null,
    });
    for (const l of this.listeners) l();
  }

  private hostPresent(): boolean {
    if (this.hosting) return true;
    return !!this.live?.getPeers().some((p) => p.hosting === true);
  }

  private activityCards(): Array<ShapeOf<"activity">> {
    const ids = this.editor.store.shapes().filter((s) => s.type === "activity").map((s) => s.id);
    return this.editor.sortByZ(ids).map((id) => this.editor.store.getShape(id) as ShapeOf<"activity">);
  }

  private compute(): EngageView {
    const link = this.link;
    const live = link?.sessionId ?? null;
    const activities: EngageActivityView[] = this.activityCards().map((s) => {
      const raw = s.props.def as Record<string, unknown>;
      const kind = getKind(raw.kind);
      const def = kind ? parseDef(raw) : null;
      const results = s.results ?? null;
      const parent = this.editor.store.getShape(s.parentId);
      return {
        id: s.id,
        kind: typeof raw.kind === "string" ? raw.kind : "",
        label: kind && def ? kindLabel(kind, def) : "Update needed",
        title: typeof raw.title === "string" ? raw.title : "",
        state: cardState(results, live),
        hidden: results?.hidden ?? false,
        respondents: results?.respondents ?? 0,
        oldSession: !!results && results.session !== live,
        known: !!(kind && def),
        presenterCanAnswer: def?.presenterCanAnswer === true,
        parentFrame: parent?.type === "frame" ? parent.id : null,
        results,
        notReady: (kind && def && kind.ready?.(def)) || null,
      };
    });
    this.hostPresentCache = this.hostPresent();
    return {
      link,
      hosting: this.hosting,
      hostPresent: this.hostPresentCache,
      session: this.hosting ? (this.conn?.engage.session() ?? null) : null,
      participants: this.hosting && this.conn ? this.participants : null,
      joinUrl: link ? joinUrl(link.engageId) : null,
      activities,
      overloaded: this.overloaded,
      autostart: this.autostart,
      notice: this.notice,
    };
  }

  // ---------------------------------------------------------------------
  // Link and engage doc lifecycle
  // ---------------------------------------------------------------------

  private onCollab = () => {
    if (this.destroyed) return;
    const link = this.session.collab.engage();
    const prev = this.link;
    this.link = link;
    const id = link?.engageId ?? null;
    if (this.conn && this.conn.engageId !== id && this.conn.engageId !== this.starting) {
      // Link replaced (another host won) or cleared (session ended elsewhere).
      this.closeConn();
      if (!link) this.setHosting(false);
      else if (this.hosting) void this.open(link.engageId);
    }
    // Resume after reload: the link was started by this user.
    if (link && !this.hosting && !this.starting && link.by.key === this.session.key && prev?.engageId !== link.engageId) {
      this.setHosting(true);
      void this.open(link.engageId);
    }
    if (!jsonEq(prev, link)) this.changed();
  };

  private setHosting(on: boolean) {
    this.hosting = on;
    this.live?.setHosting(on);
    if (on && this.sizeTimer === undefined) this.sizeTimer = setInterval(this.checkSize, SIZE_WATCH_MS);
    if (!on && this.sizeTimer !== undefined) {
      clearInterval(this.sizeTimer);
      this.sizeTimer = undefined;
    }
  }

  /** Open (or reuse) the engage doc for an id. Resolves once local persistence loaded. */
  private open(engageId: string): Promise<void> {
    if (this.conn?.engageId === engageId) return this.conn.ready;
    this.closeConn();
    const doc = new Y.Doc();
    const engage = new EngageDoc(doc, ENGAGE_HOST_ORIGIN);
    const awareness = new Awareness(doc);
    awareness.setLocalState({ r: "h", k: this.session.key });
    const persist = this.opts.persist ?? typeof indexedDB !== "undefined";
    const persistence = persist ? new IndexeddbPersistence(engageDbName(engageId), doc) : null;
    for (const id of noteSeen(engageId)) deleteEngageDb(engageDbName(id));
    const conn: Conn = {
      engageId, doc, engage, awareness, persistence, provider: null, isReady: false, offs: [],
      ready: Promise.resolve(),
    };
    this.conn = conn;
    // "Answer here" in this tab reuses this doc (one provider per room per tab).
    conn.offs.push(shareEngageDoc(engageId, doc));
    conn.offs.push(subscribeLocalParticipants(engageId, () => this.onAwareness(conn)));
    {
      // One call per transaction. Only session or activity changes need the full pass
      // (one open, media, clocks for every activity); answers just feed their own bridge.
      const onTx = (tr: Y.Transaction) => {
        const ch = tr.changed as Map<unknown, Set<string | null>>;
        if (ch.has(engage.session_) || ch.has(engage.activitiesMap)) this.onEngage(conn);
        else if (ch.has(engage.responses)) this.onResponses(conn, ch.get(engage.responses)!);
      };
      doc.on("afterTransaction", onTx);
      conn.offs.push(() => doc.off("afterTransaction", onTx));
    }
    {
      // Pin pictures: bytes may arrive after the def (board peers), or a participant may tamper.
      const onMedia = () => {
        if (this.active(conn)) this.syncMedia(conn);
      };
      const bm = boardMedia(this.editor.store.doc), em = engageMedia(doc);
      bm.observe(onMedia);
      em.observe(onMedia);
      conn.offs.push(() => (bm.unobserve(onMedia), em.unobserve(onMedia)));
    }
    conn.offs.push(engage.onReaction((r) => this.gotReaction(conn, r)));
    const onAw = () => this.onAwareness(conn);
    awareness.on("change", onAw);
    conn.offs.push(() => awareness.off("change", onAw));
    conn.ready = (async () => {
      if (persistence) await persistence.whenSynced;
      if (this.conn !== conn) return;
      conn.isReady = true;
      if (this.opts.connect !== false) {
        const o = await engageRoomOptions(engageId, this.opts.signalingEnv);
        if (this.conn !== conn) return;
        conn.provider = new WebrtcProvider(o.roomName, doc, {
          password: o.password, signaling: o.signaling, awareness, maxConns: o.maxConns.host,
          peerOpts: { wrtc: chunkingWrtc() },
        });
      }
      this.initStates(conn);
      this.onEngage(conn);
      this.changed();
    })();
    return conn.ready;
  }

  private closeConn() {
    const c = this.conn;
    if (!c) return;
    this.conn = null;
    for (const t of this.timers.values()) clearTimeout(t);
    for (const t of this.settle.values()) clearTimeout(t);
    this.timers.clear();
    this.settle.clear();
    this.pending.clear();
    for (const id of [...this.clocks.keys()]) this.dropClock(id);
    this.lastRun.clear();
    this.prevState.clear();
    clearTimeout(this.countTimer);
    this.countTimer = undefined;
    this.participants = 0;
    this.overloaded = false;
    for (const o of c.offs) o();
    c.provider?.destroy();
    c.awareness.setLocalState(null);
    c.awareness.destroy();
    // The doc stays in IndexedDB (cleanup after 7 days, 4.7).
    void c.persistence?.destroy();
    c.doc.destroy();
  }

  /** The engage doc, after this tab became a host for the current link. */
  private async ensureHost(): Promise<EngageDoc | null> {
    const link = this.link;
    if (!link) return null;
    if (!this.hosting) this.setHosting(true);
    await this.open(link.engageId);
    const c = this.conn;
    if (c?.engageId === link.engageId) await this.waitForSession(c, link.sessionId);
    this.changed();
    return this.conn?.engageId === link.engageId ? this.conn.engage : null;
  }

  /**
   * A tab that takes over (or presses a host control) may not have the session yet: its engage
   * doc is empty until a peer syncs it. Wait for the linked session (at most SESSION_WAIT_MS) so the
   * control acts on it instead of on an empty doc.
   */
  private waitForSession(c: Conn, sessionId: string): Promise<void> {
    const has = () => this.conn !== c || c.engage.session()?.id === sessionId;
    if (has()) return Promise.resolve();
    this.editor.toast(SESSION_WAITING);
    return new Promise((resolve) => {
      let off = () => {};
      let finished = false;
      const t = setTimeout(() => done(), SESSION_WAIT_MS);
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(t);
        off();
        resolve();
      };
      off = c.engage.subscribe(() => {
        if (has()) done();
      });
      c.offs.push(done);
    });
  }

  /**
   * Run `fn` on the engage doc now when it holds the linked session, else once this tab hosts
   * and the session synced. Errors thrown later (no caller left to catch them) become a toast.
   */
  private withEngage(fn: (e: EngageDoc) => void) {
    const c = this.conn;
    const link = this.link;
    if (c && c.isReady && this.hosting && link && c.engageId === link.engageId && c.engage.session()?.id === link.sessionId) {
      fn(c.engage);
      return;
    }
    void this.ensureHost()
      .then((e) => {
        if (!e || this.destroyed) return;
        // The wait timed out: acting on an empty engage doc would do nothing, silently.
        if (e.session()?.id !== this.link?.sessionId) {
          this.editor.toast(SESSION_UNREACHABLE);
          return;
        }
        fn(e);
      })
      .catch((err: unknown) => {
        if (!this.destroyed) this.editor.toast(err instanceof Error && err.message ? capitalize(err.message) : "That didn't work.");
      });
  }

  // ---------------------------------------------------------------------
  // Session
  // ---------------------------------------------------------------------

  async startSession(title = ""): Promise<void> {
    const engageId = createEngageId();
    const sessionId = randomId();
    this.starting = engageId;
    try {
      this.setHosting(true);
      await this.open(engageId);
      const conn = this.conn;
      if (!conn || conn.engageId !== engageId || this.destroyed) return;
      const me = this.session.me();
      const s = conn.engage.startSession(sessionId, title, me);
      this.session.collab.setEngage({ engageId, sessionId, by: me, startedAt: s.startedAt });
    } finally {
      this.starting = null;
    }
    this.onCollab();
    this.changed();
  }

  async takeOver(): Promise<void> {
    await this.ensureHost();
  }

  endSession() {
    const link = this.link;
    const c = this.conn;
    if (link && !(c && c.isReady && c.engageId === link.engageId && c.engage.session()?.id === link.sessionId)) {
      // Not hosting this session (yet): join it first so the engage doc records the end and
      // participants see "ended" (5.4 rule 10), instead of only clearing the board link.
      void this.ensureHost().then(() => {
        if (this.session.collab.engage()?.engageId === link.engageId) this.finishEnd();
      });
      return;
    }
    this.finishEnd();
  }

  private finishEnd() {
    const c = this.conn;
    if (c && c.engageId === this.link?.engageId) {
      const open = c.engage.activities().filter((a) => a.pub.state === "open").map((a) => a.id);
      // Stop through closeActivity first (stamp sweep, auto reveal), then end.
      closeAll(c.engage, this.boardView(), this.bridgeOpts(c.engage));
      // Stopped a moment ago and still settling: closeConn would drop that final write.
      const settling = [...this.settle.keys()].filter((id) => !open.includes(id));
      c.engage.endSession();
      // Final snapshots without the settle delay.
      for (const id of [...open, ...settling]) this.writeSnapshot(c, id, true);
    }
    this.session.collab.clearEngage();
    this.closeConn();
    this.setHosting(false);
    this.slideFrame = null;
    this.hookStarted = null;
    this.onCollab();
    this.changed();
  }

  // ---------------------------------------------------------------------
  // Card controls
  // ---------------------------------------------------------------------

  private card(id: string): ShapeOf<"activity"> | null {
    const s = this.editor.store.getShape(id);
    return s?.type === "activity" ? s : null;
  }

  async start(shapeId: string): Promise<void> {
    const card = this.card(shapeId);
    const def = card && parseDef(card.props.def);
    if (!card || !def || !def.title.trim() || getKind(def.kind)?.ready?.(def)) return;
    if (startBlocker(this.editor.store.doc, card.props.def)) {
      this.editor.toast("Add a picture first.");
      return;
    }
    if (!this.link) await this.startSession();
    const e = await this.ensureHost();
    const c = this.conn;
    if (!e || !c) return;
    const s = e.session();
    if (!s || s.endedAt !== null) return;
    const now = this.card(shapeId);
    if (!now) return;
    // Results from an earlier session are cleared (the UI confirmed first).
    if (now.results && now.results.session !== s.id) this.editor.store.setResults(shapeId, null);
    if (mustResetFirst(e, shapeId, !!now.results && now.results.session === s.id)) return;
    // Opening means answering: always the redacted def. Activities this stops go through closeActivity.
    openActivity(e, this.boardView(), shapeId, publishedFor(now.props.def as StoredDef, false), this.bridgeOpts(e));
    this.onEngage(c);
  }

  stop(shapeId: string) {
    const def = this.card(shapeId)?.props.def;
    this.withEngage((e) => this.closeOne(e, shapeId, def));
  }

  /** Bridge options for passes that may stop activities: stamp key, arrival clocks, reveal on the board. */
  private bridgeOpts(e: EngageDoc): BridgeOpts {
    return { auth: this.auth, arrival: (id) => this.arrivalFn(id), onReveal: (id) => this.recordReveal(e, id) };
  }

  /** Stop one activity: stamp sweep, close, auto reveal recorded on the board. */
  private closeOne(e: EngageDoc, id: string, def: unknown) {
    closeActivity(e, id, def, { arrival: this.arrivalFn(id), auth: this.auth, onReveal: () => this.recordReveal(e, id) });
  }

  /**
   * The reveal decision lives on the board snapshot (`boardRevealed`): participants can rewrite
   * the engage doc's flag, so the bridge publishes the answers only when the board says so.
   */
  private recordReveal(e: EngageDoc, id: string) {
    const card = this.card(id);
    if (!card) return;
    const snap = e.snapshot(id, {
      def: card.props.def,
      peers: peersOf(this.boardView(), id),
      revealed: true,
      auth: this.auth,
      openedAt: this.clocks.get(id)?.openedAt,
    });
    if (snap) this.editor.store.setResults(id, snap);
  }

  /** Results on the card from a session that is not the live one (the engage doc has nothing to change). */
  private oldResults(shapeId: string): ActivitySnapshot | null {
    const r = this.card(shapeId)?.results ?? null;
    return r && r.session !== this.link?.sessionId ? r : null;
  }

  setHidden(shapeId: string, hidden: boolean) {
    const old = this.oldResults(shapeId);
    if (old) {
      // Closed card from an earlier session: the board snapshot is the record.
      if (old.hidden !== hidden) this.editor.store.setResults(shapeId, { ...old, hidden });
      return;
    }
    this.withEngage((e) => e.setHidden(shapeId, hidden));
  }

  reset(shapeId: string) {
    if (this.oldResults(shapeId)) {
      this.clearTimers(shapeId);
      this.editor.store.setResults(shapeId, null);
      this.noticed.delete(shapeId);
      this.resetDef(shapeId);
      return;
    }
    this.withEngage((e) => {
      const pub = e.activity(shapeId);
      if (pub?.state === "open") return; // only when stopped
      // Board first: the card goes back to Draft and the bridge leaves it there.
      this.clearTimers(shapeId);
      this.editor.store.setResults(shapeId, null);
      this.noticed.delete(shapeId);
      this.resetDef(shapeId);
      if (pub) e.reset(shapeId);
    });
  }

  /** Board def fields a Reset puts back (pin: the correct area is hidden again). */
  private resetDef(shapeId: string) {
    const next = defAfterReset(this.card(shapeId)?.props.def);
    if (next) this.editor.store.update(shapeId, { props: { def: next } });
  }

  reveal(shapeId: string) {
    const card = this.card(shapeId);
    if (!card) return;
    const def = card.props.def as StoredDef;
    if (def.kind === "pin") {
      // Pin: the board def is the source of truth; the bridge republishes with the areas.
      this.editor.store.update(shapeId, { props: { def: { ...def, revealCorrect: true } } });
      return;
    }
    // Only a stopped activity: revealing while open would publish the answer to players still answering.
    this.withEngage((e) => {
      if (e.activity(shapeId)?.state !== "closed") return;
      this.recordReveal(e, shapeId);
      e.setRevealed(shapeId, true, card.props.def as StoredDef);
    });
  }

  kindOp(shapeId: string, payload: unknown) {
    const card = this.card(shapeId);
    if (!card) return;
    this.withEngage((e) => e.kindAction(shapeId, payload, card.props.def, Date.now(), this.auth));
  }

  liveAuth(): StampAuth {
    return this.auth;
  }

  liveDoc(): EngageDoc | null {
    const c = this.conn;
    return c && c.isReady && this.hosting && c.engageId === this.link?.engageId ? c.engage : null;
  }

  exportStickies(shapeId: string) {
    return exportStickies(this.editor, shapeId, this.liveResults(shapeId) ?? undefined);
  }

  csv(shapeId: string) {
    return exportCsv(this.editor, shapeId, this.liveResults(shapeId) ?? undefined);
  }

  liveResults(shapeId: string): unknown | null {
    const c = this.conn;
    const card = this.card(shapeId);
    if (!c || !card || !this.active(c) || !c.engage.activity(shapeId)) return null;
    return fullResultsOf(c.engage, shapeId, card.props.def);
  }

  subscribeLive(l: () => void) {
    this.liveListeners.add(l);
    return () => {
      this.liveListeners.delete(l);
    };
  }
  private liveListeners = new Set<() => void>();

  setReactions(on: boolean) {
    this.withEngage((e) => e.setReactions(on));
  }

  setAutostart(on: boolean) {
    this.autostart = on;
    writeAutostart(on);
    this.changed();
  }

  onReaction(l: (r: Reaction) => void) {
    this.reactionListeners.add(l);
    return () => {
      this.reactionListeners.delete(l);
    };
  }

  // ---------------------------------------------------------------------
  // Bridge (5.4)
  // ---------------------------------------------------------------------

  private boardView(): BoardView {
    const store = this.editor.store;
    return {
      activity: (id) => {
        const s = store.getShape(id);
        return s?.type === "activity" ? { def: s.props.def as StoredDef, results: s.results ?? null } : undefined;
      },
      activityIds: () => store.shapes().filter((s) => s.type === "activity").map((s) => s.id).sort(),
    };
  }

  private active(c: Conn): boolean {
    return this.hosting && this.conn === c && c.isReady && c.engageId === this.link?.engageId;
  }

  /** Remember states without treating them as transitions (a host that loads later). */
  private initStates(c: Conn) {
    for (const { id, pub } of c.engage.activities()) if (!this.prevState.has(id)) this.prevState.set(id, pub.state);
  }

  /** Only responses changed (answers, votes, facilitator state): stamp and bridge the activities they belong to. */
  private onResponses(c: Conn, keys: Set<string | null>) {
    if (this.conn === c) for (const l of [...this.liveListeners]) l();
    if (!this.active(c)) {
      if (this.conn === c) this.changed();
      return;
    }
    const ids = new Set<string>();
    for (const k of keys) {
      const i = k ? k.indexOf("|") : -1;
      if (i > 0) ids.add(k!.slice(0, i));
    }
    for (const id of ids) {
      const pub = c.engage.activity(id);
      if (!pub) continue;
      // State transitions come with an activities change (onEngage); keep prevState as it is.
      this.runClock(c, id, pub, this.prevState.get(id));
      if (!this.settle.has(id)) this.schedule(c, id);
    }
  }

  /** Any change to the engage doc's session or activities (and the first pass after load). */
  private onEngage(c: Conn) {
    if (this.conn === c) for (const l of [...this.liveListeners]) l();
    if (!this.active(c)) {
      if (this.conn === c) this.changed();
      return;
    }
    enforceOneOpen(c.engage, this.boardView(), this.bridgeOpts(c.engage));
    this.syncMedia(c);
    const acts = c.engage.activities();
    this.dropGone(new Set(acts.map((a) => a.id)));
    for (const { id, pub } of acts) {
      const prev = this.prevState.get(id);
      this.prevState.set(id, pub.state);
      this.runClock(c, id, pub, prev);
      if (prev === "open" && pub.state === "closed") {
        // Rule 5: settle, write one final snapshot, then stop recomputing.
        this.clearTimers(id);
        this.settle.set(id, setTimeout(() => {
          this.settle.delete(id);
          if (this.active(c)) this.writeSnapshot(c, id, true);
        }, CLOSE_SETTLE_MS));
        continue;
      }
      if (this.settle.has(id)) continue;
      this.schedule(c, id);
    }
    const sess = JSON.stringify(c.engage.session());
    if (sess !== this.lastSession) {
      this.lastSession = sess;
      this.changed();
    }
  }
  private lastSession = "";

  /** Activities no longer published (card deleted, removed by syncDefs): drop their timers and state. */
  private dropGone(live: Set<string>) {
    for (const id of new Set([...this.prevState.keys(), ...this.clocks.keys(), ...this.timers.keys(), ...this.settle.keys(), ...this.lastRun.keys()])) {
      if (live.has(id)) continue;
      this.clearTimers(id);
      this.dropClock(id);
      this.prevState.delete(id);
      this.lastRun.delete(id);
    }
  }

  /**
   * Stamped and timed kinds (plan 08): track the open phase on this tab's monotonic clock,
   * stamp new answers at once, and close (sweep + auto reveal) when the time runs out.
   */
  private runClock(c: Conn, id: string, pub: { state: "open" | "closed"; revision: number; openedAt: number; def: unknown }, prev: "open" | "closed" | undefined) {
    const def = this.card(id)?.props.def;
    const d = parseDef(def ?? pub.def);
    const kind = d && getKind(d.kind);
    if (!d || !kind || (!kind.stamp && !kind.closeAfterMs)) return;
    const old = this.clocks.get(id);
    if (pub.state !== "open") {
      if (old) this.dropClock(id);
      return;
    }
    const tag = String(pub.revision);
    let clock = old;
    if (!clock || clock.tag !== tag) {
      if (old) this.dropClock(id);
      const now = mono();
      // Saw the open happen (it was closed or unknown a moment ago): arrivals are measured from now.
      clock = { tag, openedAt: pub.openedAt, seenAt: prev === "open" ? null : now, firstAt: now, arrivals: new Map(), timer: undefined };
      this.clocks.set(id, clock);
      const ms = kind.closeAfterMs?.(d) ?? null;
      if (ms !== null) {
        const wait = (clock.seenAt ?? clock.firstAt) + ms - now;
        clock.timer = setTimeout(() => {
          if (!this.active(c) || this.clocks.get(id)?.tag !== tag) return;
          this.closeOne(c.engage, id, this.card(id)?.props.def);
        }, Math.min(MAX_TIMEOUT_MS, Math.max(0, wait)));
      }
    }
    if (kind.stamp) stampActivity(c.engage, id, def, { arrival: this.arrivalFn(id), auth: this.auth });
  }

  /** Arrival (ms since this tab saw the open) per participant key; recorded on first sight. */
  private arrivalFn(id: string): (key: string) => number | null {
    return (key) => {
      const clock = this.clocks.get(id);
      if (!clock || clock.seenAt === null) return null;
      let at = clock.arrivals.get(key);
      if (at === undefined) {
        at = mono() - clock.seenAt;
        clock.arrivals.set(key, at);
      }
      return at;
    };
  }

  private dropClock(id: string) {
    const clock = this.clocks.get(id);
    if (clock?.timer) clearTimeout(clock.timer);
    this.clocks.delete(id);
  }

  /** Repaint once a second while a card shows a countdown (any tab, hosting or not). */
  private syncTick() {
    const live = this.link?.sessionId ?? null;
    const counting = this.editor.store.shapes().some((s) => {
      if (s.type !== "activity") return false;
      const r = s.results;
      const data = r?.data as { endsAt?: unknown } | null | undefined;
      return !!r && r.state === "open" && r.session === live && typeof data?.endsAt === "number";
    });
    if (counting && this.tickTimer === undefined) this.tickTimer = setInterval(() => this.editor.requestRender(), TICK_MS);
    if (!counting && this.tickTimer !== undefined) {
      clearInterval(this.tickTimer);
      this.tickTimer = undefined;
    }
  }

  /** The pin picture on devices follows the current pin activity (plan 11, 7). */
  private syncMedia(c: Conn) {
    syncMedia(this.editor.store.doc, c.engage, (id) => this.card(id)?.props.def);
  }

  /** Throttle with leading and trailing edge per activity. */
  private schedule(c: Conn, id: string) {
    if (this.timers.has(id)) {
      this.pending.add(id);
      return;
    }
    const wait = BRIDGE_INTERVAL_MS - (Date.now() - (this.lastRun.get(id) ?? -Infinity));
    if (wait <= 0) {
      this.lastRun.set(id, Date.now());
      this.writeSnapshot(c, id, false);
      this.arm(c, id, BRIDGE_INTERVAL_MS);
    } else {
      this.pending.add(id);
      this.arm(c, id, wait);
    }
  }
  /** Trailing edge: whatever changed inside the interval is written once at its end. */
  private arm(c: Conn, id: string, ms: number) {
    this.timers.set(id, setTimeout(() => {
      this.timers.delete(id);
      if (this.pending.delete(id) && this.active(c)) this.schedule(c, id);
    }, ms));
  }
  private pending = new Set<string>();

  private clearTimers(id: string) {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    this.pending.delete(id);
    const s = this.settle.get(id);
    if (s) clearTimeout(s);
    this.settle.delete(id);
  }

  /** Compute and store one activity's snapshot (rule 4). `final` = close or end. */
  private writeSnapshot(c: Conn, id: string, final: boolean) {
    const store = this.editor.store;
    const card = store.getShape(id);
    if (card?.type !== "activity") return;
    const cur = card.results ?? null;
    const pub = c.engage.activity(id);
    if (!pub) return;
    // A closed activity with no board snapshot was reset (or never ran here): stays a draft.
    if (!final && pub.state === "closed" && cur === null) return;
    const view = this.boardView();
    const next = nextSnapshot(cur, c.engage, id, {
      def: card.props.def,
      peers: peersOf(view, id),
      auth: this.auth,
      openedAt: this.clocks.get(id)?.openedAt,
    });
    if (next === undefined) return;
    store.setResults(id, next);
    if (next && next.respondents >= MAX_RESPONDENTS && !this.noticed.has(id)) {
      this.noticed.add(id);
      this.notice = CAP_NOTICE;
      this.editor.toast(CAP_NOTICE);
      this.changed();
    }
  }

  private onStore = (ch: StoreChange) => {
    if (this.destroyed) return;
    const touches = (id: string) => {
      const now = this.editor.store.getShape(id);
      const prev = ch.prev.get(id) as ShapeRecord | undefined;
      return now?.type === "activity" || prev?.type === "activity";
    };
    let hit = false;
    for (const set of [ch.added, ch.updated, ch.removed]) for (const id of set) if (!hit && touches(id)) hit = true;
    if (!hit) return;
    const c = this.conn;
    if (c && this.active(c) && ch.origin !== BRIDGE_ORIGIN) {
      // Rules 2 and 9: republish edited defs, remove published activities whose card is gone.
      syncDefs(this.boardView(), c.engage, this.bridgeOpts(c.engage));
      this.syncMedia(c);
      this.repairOrphans(c);
    }
    if (c && this.active(c)) {
      // Kinds whose results come from other cards (leaderboard) follow every card's results.
      for (const { id, pub } of c.engage.activities()) {
        if (pub.state !== "open" || this.settle.has(id)) continue;
        const d = parseDef(this.card(id)?.props.def);
        if (d && getKind(d.kind)?.derive) this.schedule(c, id);
      }
    }
    this.syncTick();
    this.changed();
  };

  /**
   * A card that came back (undo of a delete) may still say "open" for the live session
   * while it is no longer published: mark its snapshot closed (3.2, rule 9).
   */
  private repairOrphans(c: Conn) {
    const s = c.engage.session();
    if (!s) return;
    for (const card of this.activityCards()) {
      const r = card.results;
      if (!r || r.state !== "open" || r.session !== s.id) continue;
      const pub = c.engage.activity(card.id);
      if (!pub || pub.state === "closed") this.editor.store.setResults(card.id, { ...r, state: "closed" } as ActivitySnapshot);
    }
  }

  private checkSize = () => {
    const c = this.conn;
    if (!c) return;
    const over = Y.encodeStateAsUpdate(c.doc).byteLength > (this.opts.maxDocBytes ?? MAX_ENGAGE_DOC_BYTES);
    if (over !== this.overloaded) {
      this.overloaded = over;
      this.changed();
    }
  };

  // ---------------------------------------------------------------------
  // Participants and reactions (5.7)
  // ---------------------------------------------------------------------

  private onAwareness(c: Conn) {
    if (this.conn !== c) return;
    this.countDirty = true;
    if (this.countTimer !== undefined) return;
    const run = () => {
      this.countTimer = undefined;
      if (this.conn !== c || !this.countDirty) return;
      this.countDirty = false;
      const n = countParticipants(c.awareness.getStates(), localParticipants(c.engageId));
      if (n !== this.participants) {
        this.participants = n;
        this.changed();
      }
      // At most one view update per second.
      this.countTimer = setTimeout(run, PARTICIPANTS_MS);
    };
    run();
  }

  private gotReaction(c: Conn, r: Reaction) {
    if (!this.active(c)) return;
    if (c.engage.session()?.reactions === false) return;
    const now = Date.now();
    this.reactionTimes = this.reactionTimes.filter((t) => now - t < 1000);
    if (this.reactionTimes.length >= MAX_REACTIONS_PER_SEC) return;
    this.reactionTimes.push(now);
    for (const l of this.reactionListeners) l(r);
  }

  /** Board peers' presence changed: someone may have started or stopped hosting. */
  private onPresence = () => {
    if (this.hostPresent() !== this.hostPresentCache) this.changed();
  };

  // ---------------------------------------------------------------------
  // Presentation hook (5.8)
  // ---------------------------------------------------------------------

  private onSession = () => {
    if (this.destroyed) return;
    const v = this.session.getView();
    const frame = v.presenting ? (v.presentation?.frameId ?? null) : null;
    if (frame === this.slideFrame) return;
    const left = this.slideFrame;
    this.slideFrame = frame;
    if (!v.presenting) {
      // The presentation ended: leaving the slide stops what the hook started there.
      const id = this.hookStarted;
      this.hookStarted = null;
      const c = this.conn;
      if (id && c && this.active(c) && c.engage.activity(id)?.state === "open") this.closeOne(c.engage, id, this.card(id)?.props.def);
      return;
    }
    if (!this.autostart || !this.hosting || !this.link) return;
    const c = this.conn;
    if (!c || !this.active(c)) return;
    const e = c.engage;
    if (left !== null && this.hookStarted) {
      const id = this.hookStarted;
      this.hookStarted = null;
      if (e.activity(id)?.state === "open") this.closeOne(e, id, this.card(id)?.props.def);
    }
    const first = frame === null ? undefined : this.activityCards()
      .filter((s) => s.parentId === frame)
      .sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1))[0];
    if (!first) {
      e.setCurrent(null);
      return;
    }
    const sid = e.session()?.id ?? null;
    const st = cardState(first.results ?? null, sid);
    if (!first.results) {
      this.hookStarted = first.id;
      void this.start(first.id);
    } else if (first.results.session === sid && st === "closed") {
      e.setCurrent(first.id);
    }
    // Open already, or results from an earlier session: nothing (Start asks to clear).
  };

  destroy() {
    if (this.destroyed) return;
    this.closeConn();
    if (this.hosting) this.live?.setHosting(false);
    this.hosting = false;
    if (this.sizeTimer !== undefined) clearInterval(this.sizeTimer);
    if (this.tickTimer !== undefined) clearInterval(this.tickTimer);
    this.destroyed = true;
    for (const o of this.offs) o();
    this.offs = [];
    this.listeners.clear();
    this.reactionListeners.clear();
    this.liveListeners.clear();
    this.editor.setEngageCard({ liveSessionId: null, joinUrl: null, participants: null });
  }
}

/**
 * Live collaboration for one board: y-webrtc on top of the local-first store,
 * plus presence (awareness). Created per board, destroyed on board switch.
 *
 * The provider attaches only after IndexedDB has loaded, so the local copy is
 * merged first and peers get one sync instead of a stream of partial states.
 */
import { WebrtcProvider } from "y-webrtc";
import { chunkingWrtc } from "@open-board/schema/chunk";
import { Awareness } from "y-protocols/awareness";
import type { BoardStore } from "../app/store";
import { loadUser, MAX_SELECTION, readPeers, saveUser, type Peer, type PeerUser, type PresenceState } from "./presence";
import { roomOptions } from "./room";

export type LiveState = "connecting" | "online" | "offline";

/** What the UI shows about a peer. Cursors, selections and viewports stay out (see LiveSync.getPeers). */
export interface PeerInfo {
  clientId: number;
  user: PeerUser;
  following: number | null;
}

/**
 * Status for React. It changes only when the connection, the people here or
 * follow state change, never with cursor moves, so it doesn't re-render at 30 Hz.
 */
export interface LiveStatus {
  state: LiveState;
  /** Other people (and agents) on the board right now. */
  peers: PeerInfo[];
  me: PeerUser;
  /** Client id of the peer being followed. */
  following: number | null;
}

/** ~30 updates a second for cursors. */
const CURSOR_MS = 33;
const VIEWPORT_MS = 120;
const STATUS_POLL_MS = 2000;
/** Show "connecting" this long before calling it offline. */
const CONNECT_GRACE_MS = 6000;

export interface LiveSyncOptions {
  signalingEnv?: string;
  user?: PeerUser;
  /** Attach y-webrtc (default true). Tests pass false. */
  connect?: boolean;
}

export class LiveSync {
  readonly awareness: Awareness;
  provider: WebrtcProvider | null = null;
  private status: LiveStatus;
  private listeners = new Set<() => void>();
  private presenceListeners = new Set<() => void>();
  private statusKey = "";
  private destroyed = false;
  private startedAt = Date.now();
  private pollTimer = 0;
  private cursorTimer = 0;
  private pendingCursor: PresenceState["cursor"] | undefined;
  private viewportTimer = 0;
  private pendingViewport: PresenceState["viewport"] | undefined;
  private lastCursorAt = 0;
  private lastViewportAt = 0;

  constructor(readonly store: BoardStore, readonly boardId: string, private opts: LiveSyncOptions = {}) {
    this.awareness = new Awareness(store.doc);
    const me = opts.user ?? loadUser();
    const state: PresenceState = { user: me, cursor: null, selection: [], viewport: null, following: null };
    this.awareness.setLocalState(state);
    this.status = { state: "connecting", peers: [], me, following: null };
    this.awareness.on("change", this.onAwareness);
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.refresh);
      window.addEventListener("offline", this.refresh);
    }
    this.pollTimer = window.setInterval(this.refresh, STATUS_POLL_MS);
    if (opts.connect !== false) void this.start();
  }

  private async start() {
    await this.store.whenLoaded;
    if (this.destroyed) return;
    const { roomName, password, signaling } = await roomOptions(this.boardId, this.opts.signalingEnv);
    if (this.destroyed) return;
    this.provider = new WebrtcProvider(roomName, this.store.doc, {
      password,
      signaling,
      awareness: this.awareness,
      // Big messages (versions, first sync of a big board) go in chunks: Chrome caps one at 256 KiB.
      peerOpts: { wrtc: chunkingWrtc() },
    });
    this.provider.on("peers", this.refresh);
    this.refresh();
  }

  getStatus = (): LiveStatus => this.status;
  /** Validated remote presence (cursors, selections, viewports): read on demand, for the canvas. */
  getPeers = (): Peer[] => readPeers(this.awareness);
  /** Called on every awareness change (up to ~30 Hz per peer). For the canvas, not for React. */
  subscribePresence = (l: () => void) => {
    this.presenceListeners.add(l);
    return () => {
      this.presenceListeners.delete(l);
    };
  };
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private signalingUp(): boolean {
    const conns = (this.provider?.signalingConns ?? []) as Array<{ connected?: boolean }>;
    return conns.some((c) => c.connected === true);
  }

  private onAwareness = () => {
    this.refresh();
    if (!this.destroyed) for (const l of this.presenceListeners) l();
  };

  private notify() {
    for (const l of this.listeners) l();
  }

  private refresh = () => {
    if (this.destroyed) return;
    const all = readPeers(this.awareness);
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    let state: LiveState;
    if (all.length || (online && this.signalingUp())) state = "online";
    else if (online && Date.now() - this.startedAt < CONNECT_GRACE_MS) state = "connecting";
    else state = "offline";
    let following = this.status.following;
    const target = following === null ? undefined : all.find((p) => p.clientId === following);
    // Gone, or following us back: two people following each other would chase
    // each other's viewport. Refused in follow(); this catches a simultaneous click.
    if (following !== null && (!target || target.following === this.awareness.clientID)) {
      following = null;
      this.status = { ...this.status, following };
      this.setField("following", null);
    }
    const peers: PeerInfo[] = all.map((p) => ({ clientId: p.clientId, user: p.user, following: p.following }));
    const key = JSON.stringify([state, following, peers.map((p) => [p.clientId, p.user.name, p.user.color, !!p.user.isAgent, p.following])]);
    if (key === this.statusKey) return;
    this.statusKey = key;
    this.status = { state, peers, me: this.status.me, following };
    this.notify();
  };

  private setField<K extends keyof PresenceState>(key: K, value: PresenceState[K]) {
    if (this.destroyed) return;
    this.awareness.setLocalStateField(key, value);
  }

  setUser(user: PeerUser) {
    saveUser(user);
    this.status = { ...this.status, me: user };
    this.setField("user", user);
    this.notify();
  }

  /** Cursor in page coordinates, sent at most ~30 times a second. */
  setCursor(p: PresenceState["cursor"]) {
    this.pendingCursor = p;
    if (this.cursorTimer) return;
    const wait = Math.max(0, CURSOR_MS - (Date.now() - this.lastCursorAt));
    this.cursorTimer = window.setTimeout(() => {
      this.cursorTimer = 0;
      this.lastCursorAt = Date.now();
      if (this.pendingCursor !== undefined) this.setField("cursor", this.pendingCursor);
      this.pendingCursor = undefined;
    }, wait);
  }

  /** Engage host presence: board peers see "The host is away." when nobody sets it. */
  setHosting(on: boolean) {
    const cur = (this.awareness.getLocalState() as PresenceState | null)?.hosting === true;
    if (cur === on) return;
    this.setField("hosting", on ? true : undefined);
  }

  setSelection(ids: string[]) {
    const next = ids.slice(0, MAX_SELECTION);
    const cur = (this.awareness.getLocalState() as PresenceState | null)?.selection ?? [];
    if (cur.length === next.length && cur.every((id, i) => id === next[i])) return;
    this.setField("selection", next);
  }

  /** Our viewport, for people following us. Not sent while we follow someone (see follow()). */
  setViewport(v: PresenceState["viewport"]) {
    if (this.status.following !== null) return;
    this.pendingViewport = v;
    if (this.viewportTimer) return;
    const wait = Math.max(0, VIEWPORT_MS - (Date.now() - this.lastViewportAt));
    this.viewportTimer = window.setTimeout(() => {
      this.viewportTimer = 0;
      this.lastViewportAt = Date.now();
      if (this.pendingViewport !== undefined) this.setField("viewport", this.pendingViewport);
      this.pendingViewport = undefined;
    }, wait);
  }

  /**
   * Follow a peer's viewport (null stops). Refused for someone who follows us.
   * While we follow, we don't publish our viewport: it is theirs, and echoing
   * it back makes chains of followers drift and zoom.
   */
  follow(clientId: number | null): boolean {
    if (this.status.following === clientId) return true;
    if (clientId !== null) {
      const p = readPeers(this.awareness).find((x) => x.clientId === clientId);
      if (!p || p.following === this.awareness.clientID) return false;
    }
    this.status = { ...this.status, following: clientId };
    this.setField("following", clientId);
    this.statusKey = "";
    this.refresh();
    return true;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.pollTimer);
    clearTimeout(this.cursorTimer);
    clearTimeout(this.viewportTimer);
    this.awareness.off("change", this.onAwareness);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.refresh);
      window.removeEventListener("offline", this.refresh);
    }
    this.provider?.destroy();
    this.provider = null;
    // Tell peers we left (the provider sends this too when it was connected).
    this.awareness.setLocalState(null);
    this.awareness.destroy();
    this.listeners.clear();
    this.presenceListeners.clear();
  }
}

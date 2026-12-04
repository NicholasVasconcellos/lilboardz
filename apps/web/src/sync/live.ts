/**
 * Live collaboration for one board: y-webrtc on top of the local-first store,
 * plus presence (awareness). Created per board, destroyed on board switch.
 *
 * The provider attaches only after IndexedDB has loaded, so the local copy is
 * merged first and peers get one sync instead of a stream of partial states.
 */
import { WebrtcProvider } from "y-webrtc";
import { Awareness } from "y-protocols/awareness";
import type { BoardStore } from "../app/store";
import { loadUser, readPeers, saveUser, type Peer, type PeerUser, type PresenceState } from "./presence";
import { roomOptions } from "./room";

export type LiveState = "connecting" | "online" | "offline";

export interface LiveStatus {
  state: LiveState;
  /** Other people (and agents) on the board right now. */
  peers: Peer[];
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
    const state: PresenceState = { user: me, cursor: null, selection: [], viewport: null };
    this.awareness.setLocalState(state);
    this.status = { state: "connecting", peers: [], me, following: null };
    this.awareness.on("change", this.refresh);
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
    this.provider = new WebrtcProvider(roomName, this.store.doc, { password, signaling, awareness: this.awareness });
    this.provider.on("peers", this.refresh);
    this.refresh();
  }

  getStatus = (): LiveStatus => this.status;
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

  private refresh = () => {
    if (this.destroyed) return;
    const peers = readPeers(this.awareness);
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    let state: LiveState;
    if (peers.length || (online && this.signalingUp())) state = "online";
    else if (online && Date.now() - this.startedAt < CONNECT_GRACE_MS) state = "connecting";
    else state = "offline";
    let following = this.status.following;
    if (following !== null && !peers.some((p) => p.clientId === following)) following = null;
    const next: LiveStatus = { state, peers, me: this.status.me, following };
    if (JSON.stringify(next) === JSON.stringify(this.status)) return;
    this.status = next;
    for (const l of this.listeners) l();
  };

  private setField<K extends keyof PresenceState>(key: K, value: PresenceState[K]) {
    if (this.destroyed) return;
    this.awareness.setLocalStateField(key, value);
  }

  setUser(user: PeerUser) {
    saveUser(user);
    this.status = { ...this.status, me: user };
    this.setField("user", user);
    for (const l of this.listeners) l();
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

  setSelection(ids: string[]) {
    const cur = (this.awareness.getLocalState() as PresenceState | null)?.selection ?? [];
    if (cur.length === ids.length && cur.every((id, i) => id === ids[i])) return;
    this.setField("selection", ids.slice(0, 1000));
  }

  setViewport(v: PresenceState["viewport"]) {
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

  follow(clientId: number | null) {
    if (this.status.following === clientId) return;
    this.status = { ...this.status, following: clientId };
    for (const l of this.listeners) l();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearInterval(this.pollTimer);
    clearTimeout(this.cursorTimer);
    clearTimeout(this.viewportTimer);
    this.awareness.off("change", this.refresh);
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
  }
}

/**
 * Local "link" mode for the hosted MVP, which has no sync server: boards sync peer to peer
 * (y-webrtc), and the board id in the link is the capability. This backend joins the board's
 * room as one more peer, so the AI's edits appear live for everyone who has the board open.
 *
 * Trust model: same as the app. Anyone holding a board link can edit that board.
 * Run it locally (stdio) for one user. Don't expose it as a shared remote server.
 */
import * as Y from 'yjs';
import { createRequire } from 'node:module';
import type { BoardBackend, BoardHandle, BoardInfo, EngageHandle, OpenEngageOptions } from './backend.js';
import type { Principal, Role } from '../auth/principal.js';
import { BoardError } from '../errors.js';
import * as S from '@open-board/schema';
import { EngageDoc } from '@open-board/schema/engage';
import { chunkingWrtc } from '@open-board/schema/chunk';

const require = createRequire(import.meta.url);

export interface WebrtcBackendOptions {
  /** Board links or ids the user configured; shown by list_boards. */
  boards?: Array<{ id: string; name?: string }>;
  /** Overrides the signaling servers from roomOptions. */
  signaling?: string[];
  /** Room name, password and signaling for a board. Must match the web app; defaults to the app's own roomOptions. */
  roomOptions?: (boardId: string) => Promise<RoomOptions>;
  /**
   * Allow boards that weren't configured up front (e.g. a link pasted into chat).
   * Off by default: text on one board could otherwise steer the model into copying data to another board.
   */
  allowAnyBoard?: boolean;
  /** How long to wait for a peer to send the board before giving up. */
  peerWaitMs?: number;
  idleMs?: number;
  /** Name and color shown to collaborators for the AI's presence. */
  displayName?: string;
  /** Engage (audience) room for an engage id. Must match the web app; defaults to the app's own engageRoomOptions. */
  engageRoomOptions?: (engageId: string) => Promise<S.EngageRoomOptions>;
  /** How long a session this agent started stays connected while it is live (default 4 hours). */
  engageKeepMs?: number;
}

/** Accept a board id or a full /app/#<id> link. */
export function boardIdFromLink(s: string): string | null {
  const t = s.trim();
  const id = t.includes('#') ? t.slice(t.lastIndexOf('#') + 1) : t;
  return S.isValidBoardId(id) ? id : null;
}

export type RoomOptions = S.RoomOptions;
export const DEFAULT_SIGNALING = S.DEFAULT_SIGNALING;
/** wss:// only, same rule as the web app. */
export const parseSignalingUrls = S.parseSignalingUrls;
/** The app's own room derivation: hashed room name, board id as the encryption password. */
export const defaultRoomOptions = (boardId: string): Promise<RoomOptions> => S.roomOptions(boardId);

interface Provider {
  destroy(): void;
  on(ev: 'synced', fn: (e: { synced: boolean }) => void): void;
  awareness: { setLocalStateField(k: string, v: unknown): void; setLocalState(v: unknown): void; getStates(): Map<number, unknown> };
  roomName: string;
  maxConns: number;
}
interface Entry { doc: Y.Doc; provider?: Provider; refs: number; timer?: NodeJS.Timeout; ready: Promise<void>; keepUntil?: number; /** Announced as a host in awareness. */ hosting?: boolean }

/** Awareness states read when counting participants (plan 01, 5.7). */
const MAX_AWARENESS_READ = 500;
const ENGAGE_KEEP_MS = 4 * 60 * 60_000;

/** The native WebRTC module is an optional dependency, only needed in link mode. */
function loadWrtc(): unknown {
  // Chunked data channels: big messages (versions, first sync) don't fit in one WebRTC message.
  try { return chunkingWrtc(require('@roamhq/wrtc')); } catch {
    throw new BoardError('unavailable', 'link mode needs the optional package @roamhq/wrtc. Run: npm install @roamhq/wrtc');
  }
}

export class WebrtcBackend implements BoardBackend {
  private open_ = new Map<string, Entry>();
  private engage_ = new Map<string, Entry>();
  private known = new Map<string, string>();
  constructor(private readonly o: WebrtcBackendOptions = {}) {
    for (const b of o.boards ?? []) {
      const id = boardIdFromLink(b.id);
      if (id) this.known.set(id, b.name ?? id.slice(0, 6));
    }
  }

  async listBoards(): Promise<BoardInfo[]> {
    return [...this.known].map(([id, name]) => ({ id, name, role: 'editor' as Role }));
  }

  async roleOf(_p: Principal, boardId: string): Promise<Role | null> {
    if (boardIdFromLink(boardId) !== boardId) return null;
    return this.o.allowAnyBoard || this.known.has(boardId) ? 'editor' : null;
  }

  async open(_p: Principal, boardId: string): Promise<BoardHandle> {
    let e = this.open_.get(boardId);
    if (!e) {
      // Register synchronously, before any await, so concurrent opens share one provider.
      const entry: Entry = { doc: new Y.Doc(), refs: 0, ready: Promise.resolve() };
      entry.ready = this.connect(boardId, entry);
      e = entry;
      this.open_.set(boardId, entry);
      this.known.set(boardId, this.known.get(boardId) ?? boardId.slice(0, 6));
      entry.ready.catch(() => { if (this.open_.get(boardId) === entry) this.drop(boardId); });
    }
    await e.ready;
    if (e.timer) { clearTimeout(e.timer); e.timer = undefined; }
    e.refs++;
    const entry = e;
    return {
      doc: e.doc,
      release: () => {
        entry.refs--;
        // Stay connected a while so our edits finish reaching peers.
        if (entry.refs <= 0) entry.timer = setTimeout(() => this.drop(boardId), this.o.idleMs ?? 10 * 60_000);
      },
    };
  }

  /**
   * Join an audience session's engage room as a host. create: a session this agent is starting, so
   * no peer needs to be there; it stays connected while the session is live, up to engageKeepMs,
   * because the agent may hold the only copy. Otherwise wait for a peer like boards do.
   */
  async openEngage(_p: Principal, engageId: string, opts: OpenEngageOptions): Promise<EngageHandle> {
    if (!S.isValidBoardId(engageId)) throw new BoardError('not_found', 'engage session not found');
    let e = this.engage_.get(engageId);
    if (!e) {
      const entry: Entry = { doc: new Y.Doc(), refs: 0, ready: Promise.resolve() };
      entry.ready = this.connectEngage(engageId, entry, opts);
      e = entry;
      this.engage_.set(engageId, entry);
      entry.ready.catch(() => { if (this.engage_.get(engageId) === entry) this.dropEngage(engageId); });
    }
    await e.ready;
    if (opts.host && opts.key && !e.hosting && e.provider) { e.provider.awareness.setLocalState({ r: 'h', k: opts.key }); e.hosting = true; }
    if (opts.create) e.keepUntil ??= Date.now() + (this.o.engageKeepMs ?? ENGAGE_KEEP_MS);
    if (e.timer) { clearTimeout(e.timer); e.timer = undefined; }
    e.refs++;
    const entry = e;
    return {
      doc: e.doc,
      participants: () => (entry.provider ? countParticipants(entry.provider, entry.doc.clientID) : null),
      hostPresent: () => !!entry.provider && hostPresent(entry.provider, entry.doc.clientID),
      release: () => {
        entry.refs--;
        if (entry.refs > 0) return;
        const s = new EngageDoc(entry.doc).session();
        const live = !!s && s.endedAt === null;
        const left = (entry.keepUntil ?? 0) - Date.now();
        const delay = live && left > 0 ? left : this.o.idleMs ?? 10 * 60_000;
        entry.timer = setTimeout(() => this.dropEngage(engageId), delay);
        entry.timer.unref?.();
      },
    };
  }

  /** Room name and connection cap of an open engage room (for tests and diagnostics). */
  engageConnection(engageId: string): { roomName: string; maxConns: number; hosting: boolean } | undefined {
    const e = this.engage_.get(engageId), p = e?.provider;
    return p ? { roomName: p.roomName, maxConns: p.maxConns, hosting: !!e.hosting } : undefined;
  }

  private async connectEngage(engageId: string, entry: Entry, opts: OpenEngageOptions): Promise<void> {
    const { WebrtcProvider } = await import('y-webrtc');
    const wrtc = loadWrtc();
    const room = await (this.o.engageRoomOptions ?? ((id: string) => S.engageRoomOptions(id)))(engageId);
    if (this.engage_.get(engageId) !== entry) throw new BoardError('unavailable', 'session connection closed');
    const provider = new WebrtcProvider(room.roomName, entry.doc, {
      signaling: this.o.signaling?.length ? this.o.signaling : room.signaling,
      password: room.password,
      peerOpts: { wrtc },
      maxConns: room.maxConns.agent,
    } as never) as unknown as Provider;
    entry.provider = provider;
    if (opts.host && opts.key) { provider.awareness.setLocalState({ r: 'h', k: opts.key }); entry.hosting = true; }
    if (opts.create) return;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new BoardError('unavailable', 'no one is connected to this board\'s audience session right now. Open the board in your browser, then try again.')), this.o.peerWaitMs ?? 8000);
      provider.on('synced', (ev: { synced: boolean }) => { if (ev.synced) { clearTimeout(t); resolve(); } });
    });
  }

  private dropEngage(id: string) {
    const e = this.engage_.get(id);
    if (!e) return;
    if (e.timer) clearTimeout(e.timer);
    e.provider?.destroy(); e.doc.destroy();
    this.engage_.delete(id);
  }

  private async connect(boardId: string, entry: Entry): Promise<void> {
    // ESM import on purpose: require() would load yjs's CJS build, a second Yjs instance.
    const { WebrtcProvider } = await import('y-webrtc');
    const wrtc = loadWrtc();
    const room = await (this.o.roomOptions ?? defaultRoomOptions)(boardId);
    if (this.open_.get(boardId) !== entry) throw new BoardError('unavailable', 'board connection closed');
    const provider = new WebrtcProvider(room.roomName, entry.doc, {
      signaling: this.o.signaling?.length ? this.o.signaling : room.signaling,
      password: room.password,
      peerOpts: { wrtc },
      maxConns: 20,
    } as never) as unknown as Provider;
    entry.provider = provider;
    provider.awareness.setLocalStateField('user', { name: this.o.displayName ?? 'AI assistant', color: '#7c3aed', isAgent: true });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new BoardError('unavailable', 'no one has this board open right now. Open the board in your browser, then try again.')), this.o.peerWaitMs ?? 8000);
      // Ready when a peer finished the initial sync. Works for empty boards too (no doc update needed).
      provider.on('synced', (ev: { synced: boolean }) => { if (ev.synced) { clearTimeout(t); resolve(); } });
    });
  }

  private drop(id: string) {
    const e = this.open_.get(id);
    if (!e) return;
    if (e.timer) clearTimeout(e.timer);
    e.provider?.destroy(); e.doc.destroy();
    this.open_.delete(id);
  }
  async close() {
    for (const id of [...this.open_.keys()]) this.drop(id);
    for (const id of [...this.engage_.keys()]) this.dropEngage(id);
  }
}

/** Some other client says it hosts (a web host tab, or another agent). */
function hostPresent(p: Provider, self: number): boolean {
  let n = 0;
  for (const [client, st] of p.awareness.getStates()) {
    if (n++ >= MAX_AWARENESS_READ) break;
    if (client !== self && S.EngageAwareness.safeParse(st).data?.r === 'h') return true;
  }
  return false;
}

/** Distinct participant keys among valid awareness states with r: "p" (not ourselves). */
function countParticipants(p: Provider, self: number): number {
  const keys = new Set<string>();
  let n = 0;
  for (const [client, st] of p.awareness.getStates()) {
    if (n++ >= MAX_AWARENESS_READ) break;
    if (client === self) continue;
    const a = S.EngageAwareness.safeParse(st);
    if (a.success && a.data.r === 'p') keys.add(a.data.k);
  }
  return keys.size;
}

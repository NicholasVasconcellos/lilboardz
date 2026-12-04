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
import type { BoardBackend, BoardHandle, BoardInfo } from './backend.js';
import type { Principal, Role } from '../auth/principal.js';
import { BoardError } from '../errors.js';
import * as S from '@open-board/schema';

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

interface Provider { destroy(): void; on(ev: 'synced', fn: (e: { synced: boolean }) => void): void; awareness: { setLocalStateField(k: string, v: unknown): void } }
interface Entry { doc: Y.Doc; provider?: Provider; refs: number; timer?: NodeJS.Timeout; ready: Promise<void> }

/** The native WebRTC module is an optional dependency, only needed in link mode. */
function loadWrtc(): unknown {
  try { return require('@roamhq/wrtc'); } catch {
    throw new BoardError('unavailable', 'link mode needs the optional package @roamhq/wrtc. Run: npm install @roamhq/wrtc');
  }
}

export class WebrtcBackend implements BoardBackend {
  private open_ = new Map<string, Entry>();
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
  async close() { for (const id of [...this.open_.keys()]) this.drop(id); }
}

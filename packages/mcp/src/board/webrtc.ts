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

const require = createRequire(import.meta.url);

export interface WebrtcBackendOptions {
  /** Board links or ids the user configured; shown by list_boards. */
  boards?: Array<{ id: string; name?: string }>;
  signaling?: string[];
  /** Room name = roomPrefix + board id. Must match the web app. */
  roomPrefix?: string;
  /** Optional y-webrtc password (end-to-end encryption between peers). Must match the web app. */
  password?: (boardId: string) => string | null;
  /** How long to wait for a peer to send the board before giving up. */
  peerWaitMs?: number;
  idleMs?: number;
  /** Name and color shown to collaborators for the AI's presence. */
  displayName?: string;
}

/** Board ids are 22 random characters (createBoardId). Accept an id or a full /app/#<id> link. */
export function boardIdFromLink(s: string): string | null {
  const m = /(?:#|^)([A-Za-z0-9]{16,64})$/.exec(s.trim());
  return m ? m[1]! : null;
}

interface Entry { doc: Y.Doc; provider: { destroy(): void; awareness: { setLocalStateField(k: string, v: unknown): void } }; refs: number; timer?: NodeJS.Timeout; ready: Promise<void> }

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
    return boardIdFromLink(boardId) === boardId ? 'editor' : null;
  }

  async open(_p: Principal, boardId: string): Promise<BoardHandle> {
    let e = this.open_.get(boardId);
    if (!e) {
      // Loaded lazily: the native WebRTC module is only needed in link mode.
      // ESM import on purpose: require() would load yjs's CJS build, a second Yjs instance.
      const { WebrtcProvider } = await import('y-webrtc');
      const wrtc = require('@roamhq/wrtc');
      const doc = new Y.Doc();
      const provider = new WebrtcProvider((this.o.roomPrefix ?? '') + boardId, doc, {
        signaling: this.o.signaling ?? ['wss://y-webrtc-eu.fly.dev'],
        password: this.o.password?.(boardId) ?? null,
        peerOpts: { wrtc },
        maxConns: 20,
      } as never);
      provider.awareness.setLocalStateField('user', { name: this.o.displayName ?? 'AI assistant', color: '#7c3aed', isAgent: true });
      const ready = new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new BoardError('unavailable', 'no one has this board open right now. Open the board in your browser, then try again.')), this.o.peerWaitMs ?? 8000);
        const done = () => { clearTimeout(t); resolve(); };
        // Ready once a peer has sent us the board's contents.
        doc.once('update', () => setTimeout(done, 300));
      });
      e = { doc, provider, refs: 0, ready };
      this.open_.set(boardId, e);
      this.known.set(boardId, this.known.get(boardId) ?? boardId.slice(0, 6));
      try { await ready; } catch (err) { this.drop(boardId); throw err; }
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

  private drop(id: string) {
    const e = this.open_.get(id);
    if (!e) return;
    if (e.timer) clearTimeout(e.timer);
    e.provider.destroy(); e.doc.destroy();
    this.open_.delete(id);
  }
  async close() { for (const id of [...this.open_.keys()]) this.drop(id); }
}

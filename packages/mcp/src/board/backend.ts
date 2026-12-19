/**
 * Where boards come from. Two backends:
 *  - MemoryBackend: in-process docs for tests and local demos.
 *  - HocuspocusBackend: connects to the Lil Boardz sync server as the calling user.
 */
import * as Y from 'yjs';
import type { Principal, Role } from '../auth/principal.js';
import { BoardError } from '../errors.js';

export interface BoardInfo { id: string; name: string; role: Role; updatedAt?: string }

export interface BoardHandle { doc: Y.Doc; release(): void }

/** An open engage (audience session) doc. */
export interface EngageHandle {
  doc: Y.Doc;
  /** Participants connected right now (awareness, plan 01 5.7), or null when the backend cannot count. */
  participants(): number | null;
  /** Another client in the room announces itself as a host ({ r: "h" }). Missing: the backend cannot tell. */
  hostPresent?(): boolean;
  release(): void;
}
export interface OpenEngageOptions {
  /** true: a new session this agent starts (don't wait for peers; keep it up). false: join an existing one. */
  create: boolean;
  /** The agent's participant key, announced as a host in awareness ({ r: "h", k }) when `host` is set. */
  key?: string;
  /** Announce the agent as a host (write calls only: a read must not hide "host away" from participants). */
  host?: boolean;
}

export interface BoardBackend {
  /** Boards this user can open. */
  listBoards(p: Principal): Promise<BoardInfo[]>;
  /** The user's role on a board, or null when they have no access. Must come from the app's DB, not the token. */
  roleOf(p: Principal, boardId: string): Promise<Role | null>;
  open(p: Principal, boardId: string): Promise<BoardHandle>;
  /**
   * Open the engage doc of a live session by its engage id. The id is read from the board doc by the
   * service, never taken from tool input. Missing: this backend cannot host audience sessions.
   */
  openEngage?(p: Principal, engageId: string, opts: OpenEngageOptions): Promise<EngageHandle>;
  close?(): Promise<void>;
}

export class MemoryBackend implements BoardBackend {
  readonly docs = new Map<string, { doc: Y.Doc; name: string; acl: Map<string, Role> }>();
  /** Engage docs by engage id (in-process stand-in for the engage rooms). */
  readonly engageDocs = new Map<string, Y.Doc>();

  addBoard(id: string, name: string, acl: Record<string, Role>, doc = new Y.Doc()) {
    this.docs.set(id, { doc, name, acl: new Map(Object.entries(acl)) });
    return doc;
  }
  async listBoards(p: Principal) {
    const out: BoardInfo[] = [];
    for (const [id, b] of this.docs) {
      const role = b.acl.get(p.userId) ?? b.acl.get('*');
      if (role) out.push({ id, name: b.name, role });
    }
    return out;
  }
  async roleOf(p: Principal, boardId: string) {
    const b = this.docs.get(boardId);
    return b ? (b.acl.get(p.userId) ?? b.acl.get('*') ?? null) : null;
  }
  async open(_p: Principal, boardId: string) {
    const b = this.docs.get(boardId);
    if (!b) throw new BoardError('not_found', 'board not found');
    return { doc: b.doc, release() {} };
  }
  async openEngage(_p: Principal, engageId: string, opts: OpenEngageOptions): Promise<EngageHandle> {
    let doc = this.engageDocs.get(engageId);
    if (!doc) {
      if (!opts.create) throw new BoardError('not_found', 'engage session not found');
      doc = new Y.Doc();
      this.engageDocs.set(engageId, doc);
    }
    return { doc, participants: () => null, release() {} };
  }
}

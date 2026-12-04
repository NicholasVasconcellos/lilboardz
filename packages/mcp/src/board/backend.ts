/**
 * Where boards come from. Two backends:
 *  - MemoryBackend: in-process docs for tests and local demos.
 *  - HocuspocusBackend: connects to the Open Board sync server as the calling user.
 */
import * as Y from 'yjs';
import type { Principal, Role } from '../auth/principal.js';
import { BoardError } from '../errors.js';

export interface BoardInfo { id: string; name: string; role: Role; updatedAt?: string }

export interface BoardHandle { doc: Y.Doc; release(): void }

export interface BoardBackend {
  /** Boards this user can open. */
  listBoards(p: Principal): Promise<BoardInfo[]>;
  /** The user's role on a board, or null when they have no access. Must come from the app's DB, not the token. */
  roleOf(p: Principal, boardId: string): Promise<Role | null>;
  open(p: Principal, boardId: string): Promise<BoardHandle>;
  close?(): Promise<void>;
}

export class MemoryBackend implements BoardBackend {
  readonly docs = new Map<string, { doc: Y.Doc; name: string; acl: Map<string, Role> }>();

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
}

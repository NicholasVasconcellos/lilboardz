/**
 * BoardService: the security choke point. Every tool call goes through `read` or `write`, which:
 *  1. check the token's scopes and optional board allow-list,
 *  2. look up the user's live role from the app (never trust the token or the model for it),
 *  3. rate-limit per user,
 *  4. for writes, run against a staged copy of the doc and commit one atomic update,
 *  5. write an audit event.
 */
import * as Y from 'yjs';
import { createHash } from 'node:crypto';
import { CollabDoc, type Author } from '@open-board/schema/collab';
import { BoardApi, DEFAULT_LIMITS, type Limits } from './board/api.js';
import { BoardStore } from './board/store.js';
import type { BoardBackend } from './board/backend.js';
import { ROLE_RANK, SCOPES, type Principal } from './auth/principal.js';
import { BoardError } from './errors.js';
import { RateLimiter } from './ratelimit.js';
import { stderrAudit, type AuditSink } from './audit.js';
import { ScriptPool, type PoolOptions } from './codemode/pool.js';
import { DEFAULT_SANDBOX_LIMITS, zodMessage, type SandboxLimits } from './codemode/sandbox.js';
import type { ScriptJobResult } from './codemode/worker.js';
import { MAX_DOC_BYTES } from './schema.js';
import { SnapshotStore } from './snapshots.js';

export const BOARD_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface ServiceOptions {
  backend: BoardBackend;
  limits?: Partial<Limits>;
  /** Tool calls per minute per user. */
  callsPerMinute?: number;
  /** Scripts per minute per user. */
  scriptsPerMinute?: number;
  audit?: AuditSink;
  sandbox?: Partial<SandboxLimits>;
  pool?: PoolOptions;
  /** Max shapes MCP may change per board per minute, across all users (stops mass overwrites). */
  changesPerBoardPerMinute?: number;
  /** Directory for persisted undo snapshots (optional). */
  undoDir?: string;
  /** Name collaborators see on the AI's chat messages, reactions, timers and votes. */
  agentName?: string;
}

/** Color of the AI's presence, chat and reactions (matches the link-mode awareness color). */
export const AGENT_COLOR = '#7c3aed';

interface UndoEntry { manager: Y.UndoManager; origin: object; doc: Y.Doc }

export class BoardService {
  readonly backend: BoardBackend;
  readonly limits: Limits;
  private readonly calls: RateLimiter;
  private readonly scripts: RateLimiter;
  private readonly audit: AuditSink;
  private readonly undo = new Map<string, UndoEntry>();
  readonly sandbox: SandboxLimits;
  private readonly pool: ScriptPool;
  private readonly boardBudget: RateLimiter;
  private readonly snapshots: SnapshotStore;
  readonly agentName: string;

  constructor(o: ServiceOptions) {
    this.backend = o.backend;
    this.limits = { ...DEFAULT_LIMITS, ...o.limits };
    const cpm = o.callsPerMinute ?? 120, spm = o.scriptsPerMinute ?? 20;
    this.calls = new RateLimiter(cpm, cpm / 60);
    this.scripts = new RateLimiter(spm, spm / 60);
    this.audit = o.audit ?? stderrAudit;
    this.sandbox = { ...DEFAULT_SANDBOX_LIMITS, ...o.sandbox };
    this.pool = new ScriptPool(o.pool);
    const cpb = o.changesPerBoardPerMinute ?? 5000;
    this.boardBudget = new RateLimiter(cpb, cpb / 60);
    this.snapshots = new SnapshotStore(o.undoDir);
    this.agentName = o.agentName?.trim().slice(0, 64) || 'AI assistant';
  }

  /** How this principal's AI shows up in chat, votes and reactions. The key is stable per user and client, and reveals neither. */
  agentAuthor(p: Principal): Author {
    const h = createHash('sha256').update(`${p.userId}\u0000${p.clientId}`).digest('hex').slice(0, 16);
    return { key: `agent-${h}`, name: this.agentName, color: AGENT_COLOR, isAgent: true };
  }

  /** While private mode is on, the tag shapes this principal's AI creates carry (same rule as people's shapes). */
  privateTag(p: Principal, doc: Y.Doc): { session: string; key: string } | undefined {
    const mode = new CollabDoc(doc, null).privateMode();
    return mode ? { session: mode.id, key: this.agentAuthor(p).key } : undefined;
  }

  async close() { await this.pool.close(); await this.backend.close?.(); }

  log(p: Principal, tool: string, board: string | undefined, ok: boolean, extra: Partial<Parameters<AuditSink>[0]> = {}) {
    this.audit({ ts: new Date().toISOString(), user: p.userId, client: p.clientId, board, tool, ok, ...extra });
  }

  rate(p: Principal, kind: 'call' | 'script' = 'call') {
    if (!this.calls.take(p.userId)) throw new BoardError('rate_limited', 'too many requests; wait a minute and retry');
    if (kind === 'script' && !this.scripts.take(p.userId)) throw new BoardError('rate_limited', 'too many scripts; wait a minute and retry');
  }

  requireScope(p: Principal, scope: string) {
    if (!p.scopes.has(scope)) throw new BoardError('forbidden', `token lacks the ${scope} scope; reconnect and grant it`);
  }

  private async authorize(p: Principal, boardId: string, need: 'read' | 'write') {
    if (!BOARD_ID_RE.test(boardId)) throw new BoardError('invalid_input', 'bad board id');
    if (p.expiresAt && p.expiresAt * 1000 < Date.now()) throw new BoardError('forbidden', 'token expired');
    this.requireScope(p, need === 'read' ? SCOPES.read : SCOPES.write);
    // Same error for "no such board" and "not yours", so ids can't be probed.
    if (p.boards && !p.boards.has(boardId)) throw new BoardError('not_found', 'board not found');
    const role = await this.backend.roleOf(p, boardId);
    if (!role) throw new BoardError('not_found', 'board not found');
    if (need === 'write' && ROLE_RANK[role] < ROLE_RANK.editor) throw new BoardError('forbidden', `you are a ${role} on this board; editing needs editor access`);
    return role;
  }

  async read<T>(p: Principal, boardId: string, fn: (api: BoardApi) => T): Promise<T> {
    this.rate(p);
    await this.authorize(p, boardId, 'read');
    const h = await this.backend.open(p, boardId);
    try {
      return fn(new BoardApi(new BoardStore(h.doc), true, this.limits));
    } finally { h.release(); }
  }

  /**
   * Session state (timer, presentation, voting, chat, reactions). Runs `fn` directly on the live doc:
   * these live outside the records map, so they skip the staged records diff, the change budget and undo.
   * `api` is a read-only view of the board's shapes (to resolve frames and vote targets).
   * Plain errors from CollabDoc are board-side validation errors and map to invalid_input.
   */
  async session<T>(p: Principal, boardId: string, need: 'read' | 'write', fn: (c: CollabDoc, api: BoardApi, me: Author) => T): Promise<T> {
    this.rate(p);
    await this.authorize(p, boardId, need);
    const h = await this.backend.open(p, boardId);
    try {
      const c = new CollabDoc(h.doc, need === 'write' ? { source: 'mcp-collab', userId: p.userId } : null);
      try {
        return fn(c, new BoardApi(new BoardStore(h.doc), true, this.limits), this.agentAuthor(p));
      } catch (e) {
        if (e instanceof BoardError || zodMessage(e) || !(e instanceof Error)) throw e;
        throw new BoardError('invalid_input', e.message);
      }
    } finally { h.release(); }
  }

  /**
   * Run `fn` against a staged copy. If it throws, nothing is written.
   * If `commit` is false (dry run), the changes are computed and discarded.
   */
  async write<T>(p: Principal, boardId: string, fn: (api: BoardApi) => T | Promise<T>, opts: { commit?: boolean; kind?: 'call' | 'script' } = {}) {
    this.rate(p, opts.kind);
    await this.authorize(p, boardId, 'write');
    const h = await this.backend.open(p, boardId);
    try {
      const state = Y.encodeStateAsUpdate(h.doc);
      if (state.byteLength > MAX_DOC_BYTES) throw new BoardError('limit_exceeded', 'board is too large to edit through MCP');
      const stage = new Y.Doc({ gc: false });
      Y.applyUpdate(stage, state);
      const store = new BoardStore(stage, 'mcp-stage');
      store.privateTag = this.privateTag(p, h.doc);
      const api = new BoardApi(store, false, this.limits);
      const result = await fn(api);
      if (api.poisoned) throw new BoardError('limit_exceeded', 'a limit was hit during this call; nothing was saved');
      if (api.deletes > 0) this.requireScope(p, SCOPES.delete);
      const commit = opts.commit ?? true;
      if (commit && api.changed.size > 0) {
        const diff = Y.encodeStateAsUpdate(stage, Y.encodeStateVector(h.doc));
        // h.doc may have received remote edits while fn awaited; the diff still applies cleanly (CRDT merge).
        this.commit(p, boardId, h.doc, diff, api.changed);
      }
      stage.destroy();
      return { result, api, committed: commit && api.changed.size > 0 };
    } finally { h.release(); }
  }

  /**
   * Code mode: run a script in a worker against a snapshot of the board, then commit its
   * changes as one update (unless dryRun or the script failed).
   */
  async script(p: Principal, boardId: string, code: string, dryRun = false): Promise<ScriptJobResult & { saved: boolean }> {
    this.requireScope(p, SCOPES.script);
    this.rate(p, 'script');
    await this.authorize(p, boardId, 'write');
    const h = await this.backend.open(p, boardId);
    try {
      const state = Y.encodeStateAsUpdate(h.doc);
      if (state.byteLength > MAX_DOC_BYTES) throw new BoardError('limit_exceeded', 'board is too large for scripts');
      const r = await this.pool.run(p.userId, { state, code, sandbox: this.sandbox, limits: this.limits, privateTag: this.privateTag(p, h.doc) });
      if (!r.ok || dryRun || !r.diff) return { ...r, diff: undefined, saved: false };
      if (r.deletes > 0) this.requireScope(p, SCOPES.delete);
      this.commit(p, boardId, h.doc, r.diff, r.changedIds ?? []);
      return { ...r, diff: undefined, changedIds: undefined, saved: true };
    } finally { h.release(); }
  }

  /** Undo the last change this user made through MCP on this board (per server process). */
  async undoLast(p: Principal, boardId: string): Promise<boolean> {
    this.rate(p);
    // Undo can remove shapes (it reverts creations), so it needs the delete scope too.
    this.requireScope(p, SCOPES.delete);
    await this.authorize(p, boardId, 'write');
    const h = await this.backend.open(p, boardId);
    try {
      const u = this.undo.get(undoKey(p, boardId));
      const key = undoKey(p, boardId);
      if (u && u.doc === h.doc && u.manager.undoStack.length > 0) {
        u.manager.undo();
        this.snapshots.pop(key);
        return true;
      }
      // Undo history was lost (restart or reconnect): fall back to the saved before-image.
      const snap = this.snapshots.pop(key);
      if (!snap) return false;
      SnapshotStore.restore(h.doc, snap, { source: 'mcp-undo', userId: p.userId });
      return true;
    } finally { h.release(); }
  }

  /** Apply a staged diff: budget check, before-image for undo, then one tagged update. */
  private commit(p: Principal, boardId: string, doc: Y.Doc, diff: Uint8Array, changed: Iterable<string>) {
    const ids = [...changed];
    if (!this.boardBudget.take(boardId, ids.length)) {
      throw new BoardError('rate_limited', 'too many changes to this board in the last minute; wait and retry, or split the work');
    }
    this.snapshots.push(undoKey(p, boardId), SnapshotStore.capture(doc, ids));
    const u = this.undoFor(p, boardId, doc);
    Y.applyUpdate(doc, diff, u.origin);
  }

  private undoFor(p: Principal, boardId: string, doc: Y.Doc): UndoEntry {
    const key = undoKey(p, boardId);
    let u = this.undo.get(key);
    if (!u || u.doc !== doc) {
      u?.manager.destroy();
      const origin = { source: 'mcp', userId: p.userId, clientId: p.clientId };
      const manager = new Y.UndoManager(doc.getMap('records'), { trackedOrigins: new Set([origin]), captureTimeout: 0 });
      u = { manager, origin, doc };
      this.undo.set(key, u);
      if (this.undo.size > 5000) { const first = this.undo.keys().next().value; if (first) { this.undo.get(first)?.manager.destroy(); this.undo.delete(first); } }
    }
    return u;
  }
}
const undoKey = (p: Principal, boardId: string) => `${p.userId}\u0000${boardId}`;

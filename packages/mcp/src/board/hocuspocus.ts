/**
 * Production backend. Talks to the Lil Boardz app:
 *  - REST (APP_URL/api/internal/mcp/...) for board lists and roles, authenticated with a service secret.
 *  - Hocuspocus (SYNC_URL) for the live Y.Doc, using a short-lived internal token minted per user and board,
 *    so the sync server re-checks the user's role itself (defense in depth) and attributes edits.
 * The user's OAuth access token is never forwarded (MCP spec forbids token passthrough).
 */
import * as Y from 'yjs';
import { SignJWT } from 'jose';
import { hkdfSync, randomUUID } from 'node:crypto';
import { HocuspocusProvider } from '@hocuspocus/provider';
import type { BoardBackend, BoardHandle, BoardInfo, EngageHandle } from './backend.js';
import type { Principal, Role } from '../auth/principal.js';
import { BoardError } from '../errors.js';

export interface HocuspocusBackendOptions {
  appUrl: string;
  syncUrl: string;
  /** Shared secret for app <-> MCP service calls and internal sync tokens (>= 32 bytes). */
  serviceSecret: string;
  /** Close idle board connections after this many ms. */
  idleMs?: number;
  /** Max open board connections held by this process. */
  maxOpen?: number;
  fetchImpl?: typeof fetch;
}

interface Entry { provider: HocuspocusProvider; doc: Y.Doc; refs: number; timer?: NodeJS.Timeout; ready: Promise<void>; settled: boolean }

export class HocuspocusBackend implements BoardBackend {
  private readonly open_ = new Map<string, Entry>();
  /** Separate keys per audience, derived from one secret, so a token for one service is useless at the other. */
  private readonly appKey: Uint8Array;
  private readonly syncKey: Uint8Array;
  private readonly fetch: typeof fetch;
  constructor(private readonly o: HocuspocusBackendOptions) {
    if (o.serviceSecret.length < 32) throw new Error('serviceSecret must be at least 32 characters');
    this.appKey = deriveKey(o.serviceSecret, 'openboard-mcp->app');
    this.syncKey = deriveKey(o.serviceSecret, 'openboard-mcp->sync');
    this.fetch = o.fetchImpl ?? fetch;
  }

  private async api<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(path, this.o.appUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await this.fetch(url, {
      headers: { authorization: `Bearer ${await this.serviceToken()}` },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (res.status === 404) throw new BoardError('not_found', 'board not found');
    if (!res.ok) throw new BoardError('unavailable', `app API returned ${res.status}`);
    return (await res.json()) as T;
  }

  private serviceToken() {
    return new SignJWT({ scope: 'mcp:service' })
      .setProtectedHeader({ alg: 'HS256', typ: 'openboard-service+jwt' })
      .setIssuer('openboard-mcp').setAudience('openboard-app').setJti(randomUUID())
      .setSubject('mcp-service').setIssuedAt().setExpirationTime('1m')
      .sign(this.appKey);
  }

  /** Internal sync token: one user, one board, 5 minutes, marked as acting through MCP. */
  private syncToken(p: Principal, boardId: string) {
    return new SignJWT({ board: boardId, act: { sub: 'openboard-mcp', client_id: p.clientId } })
      .setProtectedHeader({ alg: 'HS256', typ: 'openboard-sync+jwt' })
      .setIssuer('openboard-mcp').setAudience('openboard-sync').setJti(randomUUID())
      .setSubject(p.userId).setIssuedAt().setExpirationTime('5m')
      .sign(this.syncKey);
  }

  private revoked = new Map<string, { v: boolean; at: number }>();
  /** Ask the app whether a token id was revoked. Cached 60 s. Fails closed if the app can't answer. */
  async isRevoked(jti: string): Promise<boolean> {
    const hit = this.revoked.get(jti);
    if (hit && Date.now() - hit.at < 60_000) return hit.v;
    let v = true;
    try { v = (await this.api<{ revoked: boolean }>('/api/internal/mcp/revoked', { jti })).revoked !== false; } catch { v = true; }
    this.revoked.set(jti, { v, at: Date.now() });
    if (this.revoked.size > 10_000) this.revoked.clear();
    return v;
  }

  async listBoards(p: Principal) {
    const r = await this.api<{ boards: BoardInfo[] }>('/api/internal/mcp/boards', { user: p.userId });
    return r.boards;
  }

  async roleOf(p: Principal, boardId: string) {
    const r = await this.api<{ role: Role | null }>('/api/internal/mcp/role', { user: p.userId, board: boardId });
    return r.role;
  }

  /** Audience sessions run peer to peer only for now. */
  async openEngage(): Promise<EngageHandle> {
    throw new BoardError('unavailable', 'engage sessions need link mode for now');
  }

  async open(p: Principal, boardId: string): Promise<BoardHandle> {
    const key = `${p.userId}\u0000${boardId}`;
    let e = this.open_.get(key);
    if (!e) {
      if (this.open_.size >= (this.o.maxOpen ?? 200)) this.evictIdle();
      if (this.open_.size >= (this.o.maxOpen ?? 200)) throw new BoardError('unavailable', 'server busy, try again shortly');
      const doc = new Y.Doc();
      let onSynced!: () => void, onDenied!: () => void;
      const ready = new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new BoardError('unavailable', 'sync server timeout')), 10_000);
        onSynced = () => { clearTimeout(t); resolve(); };
        onDenied = () => { clearTimeout(t); reject(new BoardError('forbidden', 'sync server refused access')); };
      });
      const provider = new HocuspocusProvider({
        url: this.o.syncUrl, name: boardId, document: doc,
        // re-minted on every (re)connect so short expiry is safe
        token: () => this.syncToken(p, boardId),
        onSynced: () => onSynced(),
        onAuthenticationFailed: () => onDenied(),
      });
      const entry: Entry = { provider, doc, refs: 0, ready, settled: false };
      e = entry;
      this.open_.set(key, entry);
      try { await ready; entry.settled = true; } catch (err) { if (this.open_.get(key) === entry) this.drop(key); throw err; }
    }
    await e.ready;
    if (e.timer) { clearTimeout(e.timer); e.timer = undefined; }
    e.refs++;
    const entry = e;
    return {
      doc: e.doc,
      release: () => {
        entry.refs--;
        if (entry.refs <= 0) entry.timer = setTimeout(() => this.drop(key), this.o.idleMs ?? 60_000);
      },
    };
  }

  private evictIdle() {
    for (const [k, e] of this.open_) if (e.refs <= 0 && e.settled) this.drop(k);
  }
  private drop(key: string) {
    const e = this.open_.get(key);
    if (!e) return;
    if (e.timer) clearTimeout(e.timer);
    e.provider.destroy();
    e.doc.destroy();
    this.open_.delete(key);
  }
  async close() { for (const k of [...this.open_.keys()]) this.drop(k); }
}

/** HKDF-SHA256 subkey for one purpose. Verifiers on the app side derive the same key with the same label. */
export function deriveKey(secret: string, label: string): Uint8Array {
  return new Uint8Array(hkdfSync('sha256', secret, 'openboard-mcp-v1', label, 32));
}

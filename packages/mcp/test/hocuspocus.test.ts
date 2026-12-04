import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as Y from 'yjs';
import { jwtVerify, SignJWT } from 'jose';
import { Server } from '@hocuspocus/server';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { HocuspocusBackend, deriveKey } from '../src/board/hocuspocus.js';
import { BoardService } from '../src/session.js';
import { BoardStore } from '../src/board/store.js';
import { principal } from './helpers.js';

const SECRET = 'service-secret-service-secret-12345678';
const key = deriveKey(SECRET, 'openboard-mcp->sync');
let hp: Server;
let svc: BoardService;
const seen: Array<{ sub?: string; board?: unknown; act?: unknown }> = [];

beforeAll(async () => {
  hp = new Server({
    port: 0, quiet: true,
    // What the app's sync server must do with MCP connections: verify the internal token and re-check the role.
    async onAuthenticate({ token, documentName }) {
      const { payload } = await jwtVerify(token, key, { issuer: 'openboard-mcp', audience: 'openboard-sync', typ: 'openboard-sync+jwt', algorithms: ['HS256'] });
      if (payload.board !== documentName) throw new Error('wrong board');
      seen.push({ sub: payload.sub, board: payload.board, act: payload.act });
      return { user: payload.sub };
    },
  });
  await hp.listen();
  // Fake app API: alice edits b1, nobody else has access.
  const fakeFetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    if (u.pathname === '/api/internal/mcp/role') {
      return Response.json({ role: u.searchParams.get('user') === 'alice' && u.searchParams.get('board') === 'b1' ? 'editor' : null });
    }
    if (u.pathname === '/api/internal/mcp/boards') return Response.json({ boards: [{ id: 'b1', name: 'B1', role: 'editor' }] });
    return new Response('nope', { status: 404 });
  }) as typeof fetch;
  svc = new BoardService({
    backend: new HocuspocusBackend({ appUrl: 'http://app.internal', syncUrl: hp.webSocketURL, serviceSecret: SECRET, fetchImpl: fakeFetch, idleMs: 200 }),
    audit: () => {},
  });
});
afterAll(async () => { await svc.close(); await hp.destroy(); });

describe('HocuspocusBackend (live sync)', () => {
  it('edits reach other collaborators in real time, attributed to the user', async () => {
    const watcherDoc = new Y.Doc();
    const watcherToken = await new SignJWT({ board: 'b1' }).setProtectedHeader({ alg: 'HS256', typ: 'openboard-sync+jwt' }).setIssuer('openboard-mcp').setAudience('openboard-sync').setSubject('watcher').setExpirationTime('1m').sign(key);
    const watcher = new HocuspocusProvider({ url: hp.webSocketURL, name: 'b1', document: watcherDoc, token: watcherToken });
    await new Promise<void>((r) => watcher.on('synced', () => r()));

    await svc.write(principal('alice'), 'b1', (api) => api.stickies(['live!']));
    await new Promise((r) => setTimeout(r, 300));
    const shapes = new BoardStore(watcherDoc).shapes();
    expect(shapes.map((s) => (s.props as { text: string }).text)).toEqual(['live!']);
    expect(seen.find((s) => s.sub === 'alice')).toMatchObject({ board: 'b1', act: { sub: 'openboard-mcp' } });

    const r = await svc.script(principal('alice'), 'b1', `return board.find({}).total`);
    expect(r.result).toBe(1);
    watcher.destroy();
  });

  it('role comes from the app, not the token', async () => {
    await expect(svc.read(principal('mallory'), 'b1', (a) => a.summary())).rejects.toThrow('board not found');
  });
});

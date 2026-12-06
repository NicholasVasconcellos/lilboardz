import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebrtcBackend, boardIdFromLink, defaultRoomOptions, parseSignalingUrls, DEFAULT_SIGNALING } from '../src/board/webrtc.js';
import { BoardService } from '../src/session.js';
import { principal } from './helpers.js';
import { ENGAGE_AGENT_MAX_CONNS, engageRoomOptions } from '@open-board/schema';
import { EngageDoc } from '@open-board/schema/engage';

const require = createRequire(import.meta.url);
const PORT = 4400 + Math.floor(Math.random() * 400);
const SIGNAL = `ws://127.0.0.1:${PORT}`;
const BOARD = 'AbCdEfGhIjKlMnOpQrStUv';
const EMPTY = 'EmPtYbOaRdEmPtYbOaRd12';
let sig: ChildProcess;
const peers: ChildProcess[] = [];
const peerTexts: Record<string, string[]> = {};
let svc: BoardService;

/** Poll instead of sleeping, so slow CI machines don't flake. */
async function until(cond: () => boolean | Promise<boolean>, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('condition not met in time');
}

async function startPeer(board: string, mode = '') {
  const room = (await defaultRoomOptions(board)).roomName;
  const p = spawn(process.execPath, [fileURLToPath(new URL('./fixtures/peer.mjs', import.meta.url)), SIGNAL, board, room, mode], { stdio: ['ignore', 'pipe', 'ignore'] });
  p.stdout!.on('data', (d: Buffer) => { const lines = d.toString().trim().split('\n'); peerTexts[board] = JSON.parse(lines[lines.length - 1]!); });
  peers.push(p);
  await until(() => peerTexts[board] !== undefined);
}

beforeAll(async () => {
  // y-webrtc's own signaling server, found wherever npm hoisted the package.
  const server = join(dirname(require.resolve('y-webrtc')), '..', 'bin', 'server.js');
  sig = spawn(process.execPath, [server], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${PORT}`)).ok; } catch { return false; } });
  await startPeer(BOARD);
  await startPeer(EMPTY, 'empty');
  svc = new BoardService({ backend: new WebrtcBackend({ boards: [{ id: `https://x.github.io/open-board/app/#${BOARD}` }, { id: EMPTY }], signaling: [SIGNAL], peerWaitMs: 20_000, idleMs: 1000 }), audit: () => {} });
});
afterAll(async () => { await svc?.close(); for (const p of peers) p.kill(); sig?.kill(); });

describe('link mode (peer-to-peer, hosted MVP)', () => {
  it('uses the app room derivation from @open-board/schema: hashed name, board id as password', async () => {
    const o = await defaultRoomOptions(BOARD);
    expect(o.roomName).toMatch(/^ob1-[0-9a-f]{64}$/);
    expect(o.roomName).not.toContain(BOARD);
    expect(o.password).toBe(BOARD);
  });

  it('parses board links', () => {
    expect(boardIdFromLink(`https://x.github.io/open-board/app/#${BOARD}`)).toBe(BOARD);
    expect(boardIdFromLink(BOARD)).toBe(BOARD);
    expect(boardIdFromLink('https://evil/#short')).toBeNull();
  });

  it('joins the room, reads the board, and its edits reach the browser', async () => {
    const p = principal('local');
    const found = await svc.read(p, BOARD, (api) => api.find({ text: 'browser' }));
    expect(found.total).toBe(1);
    await svc.write(p, BOARD, (api) => api.stickies(['from the AI']));
    await until(() => peerTexts[BOARD]!.includes('from the AI'));
    expect(peerTexts[BOARD]).toContain('from the AI');
  }, 30_000);

  it('opens an empty board (ready on peer sync, not on a doc change) and shares one connection across concurrent calls', async () => {
    const p = principal('local');
    const [a, b] = await Promise.all([
      svc.read(p, EMPTY, (api) => api.summary().shapeCount),
      svc.read(p, EMPTY, (api) => api.summary().shapeCount),
    ]);
    expect([a, b]).toEqual([0, 0]);
    await svc.write(p, EMPTY, (api) => api.stickies(['first']));
    await until(() => peerTexts[EMPTY]!.includes('first'));
  }, 30_000);

  it('rejects malformed board ids', async () => {
    await expect(svc.read(principal('local'), 'short', (api) => api.summary())).rejects.toThrow('board not found');
  });

  it('only joins boards the user configured, unless allowAnyBoard (cross-board injection guard)', async () => {
    const other = 'ZzZzZzZzZzZzZzZzZzZzZz';
    await expect(svc.read(principal('local'), other, (api) => api.summary())).rejects.toThrow('board not found');
    const open = new WebrtcBackend({ allowAnyBoard: true });
    expect(await open.roleOf(principal('local'), other)).toBe('editor');
  });

  it('accepts only wss signaling URLs from config', () => {
    expect(parseSignalingUrls('ws://evil.example,javascript:x')).toEqual(DEFAULT_SIGNALING);
    expect(parseSignalingUrls('wss://a.example')).toEqual(['wss://a.example']);
  });

  it('openEngage joins the engage room (obe1- prefix, agent max conns); create resolves without a peer', async () => {
    const backend = new WebrtcBackend({ signaling: [SIGNAL], peerWaitMs: 20_000, idleMs: 1000 });
    const id = 'EnGaGeIdEnGaGeIdEnGaGe';
    try {
      const t0 = Date.now();
      const h = await backend.openEngage(principal('local'), id, { create: true, key: 'agent-0123456789abcdef' });
      expect(Date.now() - t0).toBeLessThan(5000);
      const conn = backend.engageConnection(id)!;
      expect(conn.roomName).toMatch(/^obe1-[0-9a-f]{64}$/);
      expect(conn.roomName).toBe((await engageRoomOptions(id)).roomName);
      expect(conn.roomName).not.toBe((await defaultRoomOptions(id)).roomName);
      expect(conn.maxConns).toBe(ENGAGE_AGENT_MAX_CONNS);
      expect(h.participants()).toBe(0);
      // Not announced as a host until a write call (or a session start) opens it with host: true.
      expect(conn.hosting).toBe(false);
      expect(h.hostPresent!()).toBe(false);
      (await backend.openEngage(principal('local'), id, { create: false, key: 'agent-0123456789abcdef', host: true })).release();
      expect(backend.engageConnection(id)!.hosting).toBe(true);
      new EngageDoc(h.doc).startSession('sess1', 'S', { key: 'agent-0123456789abcdef', name: 'AI', color: '#7c3aed' });
      h.release();
      // A live session it started stays connected past the idle timeout.
      await new Promise((r) => setTimeout(r, 1500));
      expect(backend.engageConnection(id)).toBeDefined();
    } finally { await backend.close(); }
    expect(backend.engageConnection(id)).toBeUndefined();
  }, 30_000);
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { WebrtcBackend, boardIdFromLink, defaultRoomOptions, parseSignalingUrls, DEFAULT_SIGNALING } from '../src/board/webrtc.js';
import { BoardService } from '../src/session.js';
import { principal } from './helpers.js';

const require = createRequire(import.meta.url);
const PORT = 4400 + Math.floor(Math.random() * 400);
const SIGNAL = `ws://127.0.0.1:${PORT}`;
const BOARD = 'AbCdEfGhIjKlMnOpQrStUv';
let sig: ChildProcess;
let peer: ChildProcess;
let peerTexts: string[] = [];
let svc: BoardService;

beforeAll(async () => {
  sig = spawn(process.execPath, [new URL('../../../node_modules/y-webrtc/bin/server.js', import.meta.url).pathname], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  // A "browser" peer in another process that already has the board open with one sticky.
  peer = spawn(process.execPath, [new URL('./fixtures/peer.mjs', import.meta.url).pathname, SIGNAL, BOARD, (await defaultRoomOptions(BOARD)).roomName], { stdio: ['ignore', 'pipe', 'ignore'] });
  peer.stdout!.on('data', (d: Buffer) => { const lines = d.toString().trim().split('\n'); peerTexts = JSON.parse(lines[lines.length - 1]!); });
  await new Promise((r) => setTimeout(r, 500));
  svc = new BoardService({ backend: new WebrtcBackend({ boards: [{ id: `https://x.github.io/open-board/app/#${BOARD}` }], signaling: [SIGNAL], peerWaitMs: 15_000, idleMs: 1000 }), audit: () => {} });
});
afterAll(async () => { await svc?.close(); peer?.kill(); sig?.kill(); });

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
    await new Promise((r) => setTimeout(r, 1500));
    expect(peerTexts).toContain('from the AI');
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
});

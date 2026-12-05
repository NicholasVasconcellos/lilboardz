import { describe, it, expect } from 'vitest';
import { setup, principal } from './helpers.js';
import { BoardStore } from '../src/board/store.js';
import { SCOPES } from '../src/auth/principal.js';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('BoardService security', () => {
  it('viewer can read but not write; unknown and foreign boards look identical', async () => {
    const { svc } = setup();
    const bob = principal('bob');
    await expect(svc.read(bob, 'b1', (api) => api.summary())).resolves.toMatchObject({ shapeCount: 0 });
    await expect(svc.write(bob, 'b1', (api) => api.create({ type: 'sticky' }))).rejects.toThrow(/viewer/);
    await expect(svc.read(bob, 'b2', (api) => api.summary())).rejects.toThrow('board not found');
    await expect(svc.read(bob, 'nope', (api) => api.summary())).rejects.toThrow('board not found');
    await expect(svc.read(bob, '../etc', (api) => api.summary())).rejects.toThrow(/bad board id/);
  });

  it('token board allow-list narrows access', async () => {
    const { svc } = setup();
    const a = principal('alice', undefined, ['b2']);
    await expect(svc.read(a, 'b1', (api) => api.summary())).rejects.toThrow('board not found');
    await expect(svc.read(a, 'b2', (api) => api.summary())).resolves.toBeTruthy();
  });

  it('scopes: read-only token cannot write; delete needs board:delete', async () => {
    const { svc, doc } = setup();
    await expect(svc.write(principal('alice', [SCOPES.read]), 'b1', (api) => api.create({ type: 'sticky' }))).rejects.toThrow(/board:write/);
    const w = principal('alice', [SCOPES.read, SCOPES.write]);
    const { result } = await svc.write(w, 'b1', (api) => api.create({ type: 'sticky' }));
    await expect(svc.write(w, 'b1', (api) => api.remove(result))).rejects.toThrow(/board:delete/);
    expect(new BoardStore(doc).shapes()).toHaveLength(1);
  });

  it('writes are atomic: a failure leaves the board untouched', async () => {
    const { svc, doc } = setup();
    await expect(svc.write(principal(), 'b1', (api) => {
      api.create({ type: 'sticky' });
      api.create({ type: 'sticky', props: { color: 'neon' } });
    })).rejects.toThrow();
    expect(new BoardStore(doc).shapes()).toHaveLength(0);
  });

  it('dry run computes but does not save', async () => {
    const { svc, doc } = setup();
    const r = await svc.write(principal(), 'b1', (api) => api.stickies(['a', 'b']), { commit: false });
    expect(r.committed).toBe(false);
    expect(r.api.changed.size).toBe(2);
    expect(new BoardStore(doc).shapes()).toHaveLength(0);
  });

  it('undo reverts only this user\'s MCP change', async () => {
    const { svc, doc } = setup();
    const alice = principal('alice');
    await svc.write(alice, 'b1', (api) => api.stickies(['a', 'b']));
    new BoardStore(doc, 'someone-else').create({ type: 'text' });
    await svc.write(alice, 'b1', (api) => api.stickies(['c']));
    expect(await svc.undoLast(alice, 'b1')).toBe(true);
    expect(new BoardStore(doc).shapes().map((s) => s.type).sort()).toEqual(['sticky', 'sticky', 'text']);
    expect(await svc.undoLast(alice, 'b1')).toBe(true);
    expect(new BoardStore(doc).shapes().map((s) => s.type)).toEqual(['text']);
    expect(await svc.undoLast(alice, 'b1')).toBe(false);
    expect(await svc.undoLast(principal('carol'), 'b1')).toBe(false);
    await expect(svc.undoLast(principal('alice', [SCOPES.read, SCOPES.write]), 'b1')).rejects.toThrow(/board:delete/);
  });

  it('per-board change budget stops mass overwrites', async () => {
    const backend = new MemoryBackend();
    backend.addBoard('b1', 'B', { alice: 'owner' });
    const svc = new BoardService({ backend, audit: () => {}, changesPerBoardPerMinute: 100 });
    await svc.write(principal(), 'b1', (api) => api.stickies(Array(80).fill('x')));
    await expect(svc.write(principal(), 'b1', (api) => api.stickies(Array(30).fill('y')))).rejects.toThrow(/too many changes/);
    await svc.close();
  });

  it('undo still works after a restart, from persisted before-images', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ob-undo-'));
    const backend = new MemoryBackend();
    const doc = backend.addBoard('b1', 'B', { alice: 'owner' });
    const first = new BoardService({ backend, audit: () => {}, undoDir: dir });
    const { result } = await first.write(principal(), 'b1', (api) => api.stickies(['keep']));
    await first.write(principal(), 'b1', (api) => { api.update({ id: result[0]!, props: { text: 'overwritten' } }); api.stickies(['new']); });
    await first.close();
    const second = new BoardService({ backend, audit: () => {}, undoDir: dir }); // fresh process: no UndoManager
    expect(await second.undoLast(principal(), 'b1')).toBe(true);
    expect(new BoardStore(doc).shapes().map((s) => (s.props as { text: string }).text)).toEqual(['keep']);
    await second.close();
  });

  it('undo after a restart restores board name, icon and theme', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ob-undo-meta-'));
    const backend = new MemoryBackend();
    const doc = backend.addBoard('b1', 'B', { alice: 'owner' });
    doc.getMap('meta').set('name', 'Old');
    const first = new BoardService({ backend, audit: () => {}, undoDir: dir });
    await first.write(principal(), 'b1', (api) => api.setTheme('dark'));
    await first.write(principal(), 'b1', (api) => api.setInfo({ name: 'New', icon: 'target' }));
    await first.renameBoard(principal(), 'b1', 'Newer');
    await first.close();
    const second = new BoardService({ backend, audit: () => {}, undoDir: dir }); // no UndoManager
    const meta = doc.getMap('meta');
    expect(await second.undoLast(principal(), 'b1')).toBe(true);
    expect(meta.get('name')).toBe('New');
    expect(await second.undoLast(principal(), 'b1')).toBe(true);
    expect(meta.get('name')).toBe('Old');
    expect(meta.get('icon')).toBeUndefined();
    expect(meta.get('theme')).toBe('dark');
    expect(await second.undoLast(principal(), 'b1')).toBe(true);
    expect(meta.get('theme')).toBeUndefined();
    await second.close();
  });

  it('rename_board is undoable and counts against the board change budget', async () => {
    const backend = new MemoryBackend();
    const doc = backend.addBoard('b1', 'B', { alice: 'owner' });
    const svc = new BoardService({ backend, audit: () => {}, changesPerBoardPerMinute: 1 });
    await svc.renameBoard(principal(), 'b1', 'Plan\u202e B\u0007');
    expect(doc.getMap('meta').get('name')).toBe('Plan B');
    await expect(svc.renameBoard(principal(), 'b1', 'Again')).rejects.toThrow(/too many changes/);
    expect(await svc.undoLast(principal(), 'b1')).toBe(true);
    expect(doc.getMap('meta').get('name')).toBeUndefined();
    await svc.close();
  });

  it('rate limits per user', async () => {
    const { svc } = setup({ callsPerMinute: 3 });
    const a = principal();
    for (let i = 0; i < 3; i++) await svc.read(a, 'b1', (api) => api.summary());
    await expect(svc.read(a, 'b1', (api) => api.summary())).rejects.toThrow(/too many/);
    await expect(svc.read(principal('bob'), 'b1', (api) => api.summary())).resolves.toBeTruthy();
  });

  it('expired principal is refused', async () => {
    const { svc } = setup();
    const p = { ...principal(), expiresAt: 1 };
    await expect(svc.read(p, 'b1', (api) => api.summary())).rejects.toThrow(/expired/);
  });
});

describe('board info through the service', () => {
  it('rename commits, and undo_last_change reverts it', async () => {
    const { svc, doc } = setup();
    const p = principal();
    await svc.write(p, 'b1', (api) => api.setInfo({ name: 'Plan', icon: 'target' }));
    expect(doc.getMap('meta').get('name')).toBe('Plan');
    expect(await svc.undoLast(p, 'b1')).toBe(true);
    expect(doc.getMap('meta').get('name')).toBeUndefined();
    expect(doc.getMap('meta').get('icon')).toBeUndefined();
  });

  it('scripts can read and set board info', async () => {
    const { svc, doc } = setup();
    const r = await svc.script(principal(), 'b1', `board.setInfo({name:'From script', icon:'bulb'}); return board.summary().name`);
    expect(r.result).toBe('From script');
    expect(doc.getMap('meta').get('icon')).toBe('bulb');
  });
});

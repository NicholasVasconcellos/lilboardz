import { describe, it, expect } from 'vitest';
import { setup, principal } from './helpers.js';
import { BoardStore } from '../src/board/store.js';
import { SCOPES } from '../src/auth/principal.js';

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

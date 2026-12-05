import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { COMMENTS_MAP } from '@open-board/schema';
import { setup, principal } from './helpers.js';
import { SCOPES } from '../src/auth/principal.js';
import { BoardApi } from '../src/board/api.js';
import { BoardStore } from '../src/board/store.js';
import { runJob } from '../src/codemode/worker.js';
import { DEFAULT_SANDBOX_LIMITS } from '../src/codemode/sandbox.js';
import { DEFAULT_LIMITS } from '../src/board/api.js';

describe('comments over MCP', () => {
  it('adds, replies, resolves, lists and deletes', async () => {
    const { svc } = setup();
    const a = principal();
    const { result: [sid] } = await svc.write(a, 'b1', (api) => api.create({ type: 'sticky', x: 0, y: 0 }));
    const { result: tid } = await svc.write(a, 'b1', (api) => api.comment({ text: ' Looks good @Nick ', shapeId: sid! }));
    await svc.write(principal('carol'), 'b1', (api) => api.reply(tid, 'thanks'));
    let list = await svc.read(a, 'b1', (api) => api.comments());
    expect(list.total).toBe(1);
    expect(list.threads[0]).toMatchObject({ id: tid, shapeId: sid, x: 200, y: 0, resolved: false, author: svc.agentAuthor(a).name });
    // Comments carry the same identity as the agent's chat messages and votes.
    const raw = await svc.read(a, 'b1', (api) => api.commentStore.thread(tid).author);
    const me = svc.agentAuthor(a);
    expect(raw).toEqual({ id: me.key, name: me.name, color: me.color });
    expect(list.threads[0]!.comments.map((c) => c.text)).toEqual(['Looks good @Nick', 'thanks']);

    await svc.write(a, 'b1', (api) => api.resolveComment(tid));
    expect((await svc.read(a, 'b1', (api) => api.comments())).total).toBe(0);
    expect((await svc.read(a, 'b1', (api) => api.comments({ status: 'resolved' }))).total).toBe(1);

    const { result: gone } = await svc.write(a, 'b1', (api) => api.deleteComment(tid));
    expect(gone).toHaveLength(3);
    list = await svc.read(a, 'b1', (api) => api.comments({ status: 'all' }));
    expect(list.total).toBe(0);
  });

  it('point comments need x and y; text must not be empty; viewers cannot comment', async () => {
    const { svc } = setup();
    await expect(svc.write(principal(), 'b1', (api) => api.comment({ text: 'hi' }))).rejects.toThrow(/x and y/);
    await expect(svc.write(principal(), 'b1', (api) => api.comment({ text: '  ', x: 0, y: 0 }))).rejects.toThrow(/empty/);
    await expect(svc.write(principal('bob'), 'b1', (api) => api.comment({ text: 'hi', x: 0, y: 0 }))).rejects.toThrow(/viewer/);
  });

  it('deleting a comment needs board:delete', async () => {
    const { svc } = setup();
    const w = principal('alice', [SCOPES.read, SCOPES.write]);
    const { result: tid } = await svc.write(w, 'b1', (api) => api.comment({ text: 'x', x: 1, y: 2 }));
    await expect(svc.write(w, 'b1', (api) => api.deleteComment(tid))).rejects.toThrow(/board:delete/);
  });

  it('undo_last_change reverts a comment', async () => {
    const { svc } = setup();
    const a = principal();
    await svc.write(a, 'b1', (api) => api.comment({ text: 'x', x: 1, y: 2 }));
    expect(await svc.undoLast(a, 'b1')).toBe(true);
    expect((await svc.read(a, 'b1', (api) => api.comments({ status: 'all' }))).total).toBe(0);
  });

  it('skips malformed comment values from peers', () => {
    const doc = new Y.Doc();
    doc.getMap(COMMENTS_MAP).set('thread:abcdefgh', { id: 'thread:abcdefgh', nope: true });
    expect(new BoardApi(new BoardStore(doc), true).comments({ status: 'all' }).total).toBe(0);
  });

  it('authors move their own threads; others cannot', async () => {
    const { svc } = setup();
    const a = principal();
    const { result: [sid] } = await svc.write(a, 'b1', (api) => api.create({ type: 'sticky', x: 0, y: 0 }));
    const { result: tid } = await svc.write(a, 'b1', (api) => api.comment({ text: 'x', shapeId: sid! }));
    // Onto a board point: the shape anchor goes away.
    await svc.write(a, 'b1', (api) => api.moveComment(tid, { x: 300, y: 400 }));
    let t = (await svc.read(a, 'b1', (api) => api.comments())).threads[0]!;
    expect(t).toMatchObject({ id: tid, x: 300, y: 400 });
    expect(t.shapeId).toBeUndefined();
    // Back onto the shape: top-right corner.
    await svc.write(a, 'b1', (api) => api.moveComment(tid, { shapeId: sid! }));
    const raw = await svc.read(a, 'b1', (api) => api.commentStore.thread(tid));
    expect(raw.anchor).toEqual({ id: sid, nx: 1, ny: 0 });
    expect(raw).toMatchObject({ x: 200, y: 0 });
    t = (await svc.read(a, 'b1', (api) => api.comments())).threads[0]!;
    expect(t.shapeId).toBe(sid);

    // Another principal (with write access) can't move it.
    await expect(svc.write(principal('carol'), 'b1', (api) => api.moveComment(tid, { x: 1, y: 1 }))).rejects.toThrow(/only the author/);
    // Missing target, unknown thread, viewer.
    await expect(svc.write(a, 'b1', (api) => api.moveComment(tid, {}))).rejects.toThrow(/x and y/);
    await expect(svc.write(a, 'b1', (api) => api.moveComment('thread:nopenope', { x: 1, y: 1 }))).rejects.toThrow(/not found/);
    await expect(svc.write(principal('bob'), 'b1', (api) => api.moveComment(tid, { x: 1, y: 1 }))).rejects.toThrow(/viewer/);
    expect((await svc.read(a, 'b1', (api) => api.commentStore.thread(tid))).anchor).toEqual({ id: sid, nx: 1, ny: 0 });
  });

  it('scripts can move their own comments', async () => {
    const doc = new Y.Doc();
    const r = await runJob({
      id: 1, state: Y.encodeStateAsUpdate(doc), sandbox: DEFAULT_SANDBOX_LIMITS, limits: DEFAULT_LIMITS,
      code: "const t = board.comment({text:'hi', x:5, y:6}); board.moveComment(t, {x:50, y:60}); const th = board.comments().threads[0]; return [th.x, th.y];",
    });
    expect(r.ok).toBe(true);
    expect(r.result).toEqual([50, 60]);
  });

  it('scripts can comment', async () => {
    const doc = new Y.Doc();
    const r = await runJob({
      id: 1, state: Y.encodeStateAsUpdate(doc), sandbox: DEFAULT_SANDBOX_LIMITS, limits: DEFAULT_LIMITS,
      code: "const t = board.comment({text:'hi', x:5, y:6}); board.reply(t, 'yo'); return board.comments().threads[0].comments.length;",
    });
    expect(r.ok).toBe(true);
    expect(r.result).toBe(2);
  });
});

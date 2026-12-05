import { describe, it, expect, afterAll } from 'vitest';
import * as Y from 'yjs';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { setup, principal } from './helpers.js';

const fresh = () => new BoardApi(new BoardStore(new Y.Doc()), false);
const three = (api: BoardApi) => api.create([
  { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
  { type: 'sticky', x: 150, y: 40, props: { w: 100, h: 100 } },
  { type: 'sticky', x: 500, y: 80, props: { w: 100, h: 100 } },
]);

describe('organize (right-click menu parity)', () => {
  it('groups and ungroups via meta.groupId', () => {
    const api = fresh();
    const [a, b, c] = three(api);
    const g = api.group([a!, b!]);
    expect(api.find({ ids: [a!] }).shapes[0]!.groupId).toBe(g);
    expect(api.groupMembers([a!]).sort()).toEqual([a!, b!].sort());
    expect(api.groupMembers([c!])).toEqual([c!]);
    api.ungroup([a!, b!]);
    expect(api.groupMembers([a!])).toEqual([a!]);
    expect(() => api.group([a!])).toThrow(/at least 2/);
  });

  it('locks and unlocks, idempotently', () => {
    const api = fresh();
    const [a] = three(api);
    api.lock([a!]);
    expect(api.lock([a!])).toEqual([]);
    expect(() => api.update({ id: a!, x: 5 })).toThrow(/locked/);
    api.lock([a!], false);
    expect(api.get(a!).isLocked).toBe(false);
  });

  it('aligns and distributes', () => {
    const api = fresh();
    const ids = three(api);
    api.align(ids, 'top');
    expect(ids.map((id) => api.get(id).y)).toEqual([0, 0, 0]);
    api.distribute(ids, 'x');
    expect(ids.map((id) => api.get(id).x)).toEqual([0, 250, 500]);
    expect(() => api.distribute(ids.slice(0, 2), 'x')).toThrow(/at least 3/);
  });

  it('wraps shapes in a frame', () => {
    const api = fresh();
    const ids = three(api);
    const f = api.frame(ids, { name: 'Ideas', padding: 10 });
    expect(api.get(f)).toMatchObject({ type: 'frame', x: -10, y: -10, props: { name: 'Ideas', w: 620, h: 200 } });
    expect(api.find({ parentId: f }).total).toBe(3);
  });

  it('is reachable from scripts', async () => {
    const ctx = setup();
    try {
      const r = await ctx.svc.script(principal(), 'b1', `
        const ids = board.stickies(['a','b','c']);
        const g = board.group(ids.slice(0, 2));
        board.align(ids, 'left');
        const f = board.frame(ids, { name: 'F' });
        return { members: board.groupMembers([ids[0]]).length, g: typeof g, kids: board.find({ parentId: f }).total };
      `);
      expect(r.ok).toBe(true);
      expect(r.result).toEqual({ members: 2, g: 'string', kids: 3 });
    } finally {
      ctx.svc.close();
    }
  });
});

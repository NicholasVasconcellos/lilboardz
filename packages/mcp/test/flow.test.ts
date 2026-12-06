import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { placeNext } from '@open-board/schema';
import { BoardStore, bounds } from '../src/board/store.js';
import { BoardApi, MAX_FLOW_STEPS } from '../src/board/api.js';
import { buildServer } from '../src/tools.js';
import { CollabDoc } from '@open-board/schema/collab';
import { setup, principal } from './helpers.js';

const fresh = () => { const doc = new Y.Doc(); return { doc, api: new BoardApi(new BoardStore(doc), false) }; };
const store = (api: BoardApi) => (api as unknown as { store: BoardStore }).store;
/** [from, to] of an arrow. */
const ends = (api: BoardApi, arrow: string) => {
  const bs = store(api).bindings().filter((b) => b.fromId === arrow);
  return [bs.find((b) => b.terminal === 'start')!.toId, bs.find((b) => b.terminal === 'end')!.toId];
};
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('next() modes and flow()', () => {
  it("next() with mode 'fork' fans three shapes out without overlap, all bound from the same shape", () => {
    const { api } = fresh();
    const [a] = api.create({ type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } });
    const kids = [0, 1, 2].map(() => api.next(a!, 'right', { mode: 'fork' }));
    const boxes = kids.map((k) => bounds(api.get(k.id)));
    expect(boxes.map((b) => [b.x, b.y])).toEqual([[180, 0], [180, 100], [180, 200]]);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(overlap(boxes[i]!, boxes[j]!)).toBe(false);
    for (const k of kids) expect(ends(api, k.arrow)).toEqual([a, k.id]);
  });

  it('next() matches placeNext for chain and fork', () => {
    const { api } = fresh();
    const [a] = api.create([{ type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } }, { type: 'sticky', x: 180, y: 0 }]);
    for (const mode of ['chain', 'fork'] as const) {
      const src = bounds(api.get(a!));
      const occ = store(api).shapes().filter((s) => s.id !== a && s.type !== 'arrow' && s.type !== 'frame').map(bounds);
      const want = placeNext(src, 'bottom', occ, { mode });
      const got = bounds(api.get(api.next(a!, 'bottom', { mode }).id));
      expect(got).toEqual(want);
    }
  });

  it('next() rejects an unknown mode', () => {
    const { api } = fresh();
    const [a] = api.create({ type: 'geo' });
    expect(() => api.next(a!, 'right', { mode: 'spiral' as never })).toThrow(/mode/);
  });

  it('next() parents the new shape to the frame under its centre', () => {
    const { api } = fresh();
    const [f] = api.create({ type: 'frame', x: -50, y: -50, props: { w: 400, h: 200, name: 'F' } });
    const [a] = api.create({ type: 'geo', x: 0, y: 0, parentId: f, props: { w: 100, h: 60 } });
    expect(api.get(api.next(a!, 'right').id).parentId).toBe(f); // x 180..280: inside
    expect(api.get(api.next(a!, 'bottom').id).parentId).toBe('page:main'); // y 140..200: centre outside
  });

  it("next() skips a frame private mode hides from this agent (#148)", () => {
    for (const [agent, want] of [['agent-x', 'page:main'], ['person-1', 'frame']] as const) {
      const { doc, api } = fresh();
      const mode = new CollabDoc(doc).startPrivateMode({ key: 'person-1', name: 'P', color: '#123456' });
      const st = store(api);
      st.privateTag = { session: mode.id, key: 'person-1' };
      const [f] = api.create({ type: 'frame', x: -50, y: -50, props: { w: 400, h: 200, name: 'T' } });
      st.privateTag = { session: mode.id, key: agent };
      const [a] = api.create({ type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } });
      expect(api.get(api.next(a!, 'right').id).parentId).toBe(want === 'frame' ? f : want);
    }
  });

  it('flow() builds a chain, a branch and a jump back in one call', () => {
    const { api } = fresh();
    const [s] = api.create({ type: 'sticky', x: 0, y: 0 });
    const { nodes, arrows } = api.flow(s!, [
      { dir: 'right', text: 'A' },           // 0: s -> A
      { dir: 'right', text: 'B' },           // 1: A -> B
      { dir: 'bottom', text: 'C', branch: true }, // 2: B -> C (fork at B)
      { dir: 'bottom', text: 'D' },          // 3: B -> D (stacked beside C)
      { dir: 'top', text: 'E', from: 0 },    // 4: A -> E (fork cleared)
      { dir: 'top', text: 'F' },             // 5: E -> F (chain again)
    ]);
    expect(nodes).toHaveLength(6);
    expect(arrows.map((x) => ends(api, x))).toEqual([
      [s, nodes[0]], [nodes[0], nodes[1]], [nodes[1], nodes[2]], [nodes[1], nodes[3]], [nodes[0], nodes[4]], [nodes[4], nodes[5]],
    ]);
    expect(nodes.map((n) => (api.get(n).props as { text: string }).text)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(overlap(bounds(api.get(nodes[2]!)), bounds(api.get(nodes[3]!)))).toBe(false);
    expect(api.flow(s!, [{ dir: 'left' }, { dir: 'left', from: 'start' }]).nodes).toHaveLength(2);
  });

  it('flow() rejects empty steps, too many steps, a bad dir, and a from that is not an earlier step', () => {
    const { api } = fresh();
    const [s] = api.create({ type: 'geo' });
    expect(() => api.flow(s!, [])).toThrow(/1 to 200/);
    expect(() => api.flow(s!, Array.from({ length: MAX_FLOW_STEPS + 1 }, () => ({ dir: 'right' as const })))).toThrow(/1 to 200/);
    expect(() => api.flow(s!, [{ dir: 'up' as never }])).toThrow(/dir/);
    expect(() => api.flow(s!, [{ dir: 'right', from: 0 }])).toThrow(/earlier step/);
    expect(() => api.flow(s!, [{ dir: 'right' }, { dir: 'right', from: 1 }])).toThrow(/earlier step/);
    expect(() => api.flow(s!, [{ dir: 'right', from: -1 }])).toThrow(/earlier step/);
  });

  it('flow() failing partway names the steps already made and attaches their ids', () => {
    const { api } = fresh();
    const [s] = api.create({ type: 'geo', x: 0, y: 0 });
    const before = store(api).shapes().length;
    let err: unknown;
    try {
      api.flow(s!, [{ dir: 'right' }, { dir: 'right' }, { dir: 'right', from: 5 }]);
    } catch (e) {
      err = e;
    }
    const partial = (err as { partial?: { nodes: string[]; arrows: string[] } }).partial!;
    expect(partial.nodes).toHaveLength(2);
    expect(partial.arrows).toHaveLength(2);
    expect((err as Error).message).toMatch(/earlier step/);
    expect((err as Error).message).toContain(`steps 0-1 were made first; last node ${partial.nodes[1]}`);
    // Called directly, the earlier steps stay on the board.
    expect(store(api).shapes().length).toBe(before + 4);
    for (const id of [...partial.nodes, ...partial.arrows]) expect(api.get(id).id).toBe(id);
    // A first step that fails made nothing: plain error, no partial.
    try {
      api.flow(s!, [{ dir: 'right', from: 0 }]);
    } catch (e) {
      expect((e as { partial?: unknown }).partial).toBeUndefined();
    }
  });
});

describe('build_flow tool', () => {
  const open: Client[] = [];
  afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close())); });

  it('writes once, and undo_last_change removes the whole run', async () => {
    const { svc, doc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    open.push(c);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: { boardId: 'b1', ...args } });
      const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
      return { error: r.isError ? text : undefined, data: r.isError ? undefined : (JSON.parse(text) as any) };
    };
    const [a] = (await call('create_shapes', { shapes: [{ type: 'sticky', x: 0, y: 0 }] })).data.ids;
    const r = await call('build_flow', { fromId: a, steps: [{ dir: 'right', text: 'x' }, { dir: 'bottom', branch: true }, { dir: 'bottom' }] });
    expect(r.error).toBeUndefined();
    expect(r.data.nodes).toHaveLength(3);
    expect(new BoardStore(doc).shapes()).toHaveLength(7);
    expect((await call('add_next_shape', { fromId: a, dir: 'left', mode: 'fork' })).error).toBeUndefined();
    expect((await call('undo_last_change', {})).data).toEqual({ undone: true });
    expect((await call('undo_last_change', {})).data).toEqual({ undone: true });
    expect(new BoardStore(doc).shapes()).toHaveLength(1);
    expect((await call('build_flow', { fromId: a, steps: [] })).error).toBeTruthy();
  });
});

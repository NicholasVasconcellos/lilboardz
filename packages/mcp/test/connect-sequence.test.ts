import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { MAX_SHAPES_PER_BOARD } from '../src/schema.js';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { buildServer } from '../src/tools.js';
import { setup, principal } from './helpers.js';

const fresh = () => { const doc = new Y.Doc(); const store = new BoardStore(doc); return { doc, store, api: new BoardApi(store, false) }; };
const ends = (store: BoardStore, arrow: string) =>
  Object.fromEntries(store.bindings().filter((b) => b.fromId === arrow).map((b) => [b.terminal, { id: b.toId, at: b.normalizedAnchor }]));
const row = (api: BoardApi) => api.create([
  { type: 'geo', x: 600, y: 0 }, { type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 },
]) as [string, string, string];

describe('connectSequence', () => {
  it('chains ids in the given order', () => {
    const { api, store } = fresh();
    const [c, a, b] = row(api);
    const r = api.connectSequence([a, b, c]);
    expect(r.arrows).toHaveLength(2);
    expect(r.skipped).toEqual([]);
    expect(ends(store, r.arrows[0]!)).toEqual({ start: { id: a, at: { x: 1, y: 0.5 } }, end: { id: b, at: { x: 0, y: 0.5 } } });
    expect(ends(store, r.arrows[1]!)).toMatchObject({ start: { id: b }, end: { id: c } });
  });

  it('order:auto uses reading order', () => {
    const { api, store } = fresh();
    const [c, a, b] = row(api);
    const r = api.connectSequence([c, a, b], { order: 'auto' });
    expect(ends(store, r.arrows[0]!)).toMatchObject({ start: { id: a }, end: { id: b } });
    expect(ends(store, r.arrows[1]!)).toMatchObject({ start: { id: b }, end: { id: c } });
  });

  it('skips pairs already connected either way and reports them', () => {
    const { api } = fresh();
    const [c, a, b] = row(api);
    const old = api.connect(b, a);
    const r = api.connectSequence([a, b, c]);
    expect(r.skipped).toEqual([{ from: a, to: b, existing: old }]);
    expect(r.arrows).toHaveLength(1);
    expect(api.connectSequence([a, b, c])).toEqual({ arrows: [], skipped: [{ from: a, to: b, existing: old }, { from: b, to: c, existing: r.arrows[0] }] });
  });

  it('skipExisting:false adds a second connector', () => {
    const { api } = fresh();
    const [, a, b] = row(api);
    api.connect(a, b);
    expect(api.connectSequence([a, b], { skipExisting: false }).arrows).toHaveLength(1);
    expect(api.connections(a)).toHaveLength(2);
  });

  it('rejects fewer than 2 ids, unknown ids, more than 100, arrows, draw shapes and bad order', () => {
    const { api } = fresh();
    const [c, a, b] = row(api);
    expect(() => api.connectSequence([a])).toThrow(/at least 2/);
    expect(() => api.connectSequence([a, a])).toThrow(/at least 2/);
    expect(() => api.connectSequence([a, 'shape:nope'])).toThrow(/not found/);
    const many = api.create(Array.from({ length: 101 }, (_, i) => ({ type: 'geo' as const, x: i * 200, y: 0 })));
    expect(() => api.connectSequence(many)).toThrow(/at most 100/);
    const arrow = api.connect(a, b);
    expect(() => api.connectSequence([c, arrow])).toThrow(/is a arrow/);
    const [pen] = api.create({ type: 'draw', x: 0, y: 0, props: { points: [[0, 0, 0.5], [10, 10, 0.5]] } });
    expect(() => api.connectSequence([c, pen!])).toThrow(/is a draw/);
    expect(() => api.connectSequence([a, c], { order: 'random' as never })).toThrow(/order must be/);
  });

  it('is all-or-nothing at the record limit', () => {
    const { api, store } = fresh();
    const [c, a, b] = row(api);
    const records = (store as unknown as { records: Y.Map<unknown> }).records;
    const real = records.size;
    Object.defineProperty(records, 'size', { configurable: true, get: () => MAX_SHAPES_PER_BOARD - 5 });
    expect(() => api.connectSequence([a, b, c])).toThrow(/limited to/);
    Object.defineProperty(records, 'size', { configurable: true, get: () => real });
    expect(store.bindings()).toHaveLength(0);
    expect(api.connections()).toHaveLength(0);
  });
});

describe('connect skipExisting', () => {
  it('returns the existing id without writing', () => {
    const { api, store } = fresh();
    const [, a, b] = row(api);
    const id = api.connect(a, b);
    expect(api.connect(b, a, {}, {}, { skipExisting: true })).toBe(id);
    expect(store.bindings()).toHaveLength(2);
    expect(api.connect(b, a)).not.toBe(id);
  });
});

describe('connect_sequence tool', () => {
  const open: Client[] = [];
  afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close())); });

  it('round-trips over the MCP client, and connect_shapes reports existing', async () => {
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
    const ids = (await call('create_shapes', { shapes: [{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 0, y: 300 }, { type: 'geo', x: 0, y: 600 }] })).data.ids;
    const r = (await call('connect_sequence', { ids: [ids[2], ids[0], ids[1]], order: 'auto', props: { dash: 'dashed' } })).data;
    expect(r.arrows).toHaveLength(2);
    expect(r.skipped).toEqual([]);
    expect((new BoardStore(doc).get(r.arrows[0])!.props as { dash: string }).dash).toBe('dashed');
    expect((await call('connect_shapes', { fromId: ids[1], toId: ids[0], skipExisting: true })).data).toEqual({ id: r.arrows[0], existing: true });
    expect((await call('connect_sequence', { ids: [ids[0]] })).error).toBeDefined();
    // Shape ids are 1-300 chars on every tool that takes them.
    expect((await call('connect_sequence', { ids: [ids[0], ''] })).error).toMatch(/ids/);
    expect((await call('connect_sequence', { ids: [ids[0], 'x'.repeat(301)] })).error).toBeDefined();
    expect((await call('connect_sequence', { ids: Array.from({ length: 101 }, () => ids[0]) })).error).toBeDefined();
    expect((await call('find_shapes', { excludeIds: [''] })).error).toBeDefined();
    expect((await call('build_flow', { fromId: '', steps: [{ dir: 'right' }] })).error).toBeDefined();
    expect((await call('add_shape_at_arrow_end', { arrowId: 'x'.repeat(301) })).error).toBeDefined();
    expect((await call('run_board_command', { command: '#grid 2', parentId: '' })).error).toBeDefined();
    expect((await call('get_flow', { maxSteps: 2001 })).error).toBeDefined();
  });

  it('board.connectSequence is callable from code mode', async () => {
    const { svc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    open.push(c);
    const r = await c.callTool({ name: 'run_board_script', arguments: { boardId: 'b1', code: `
      const [a, b, d] = board.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }, { type: 'geo', x: 600, y: 0 }]);
      const r = board.connectSequence([a, b, d]);
      const again = board.connect(b, a, {}, {}, { skipExisting: true });
      return { n: r.arrows.length, same: again === r.arrows[0] };
    ` } });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse((r.content as Array<{ text: string }>)[0]!.text).result).toEqual({ n: 2, same: true });
  });
});

import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { buildServer } from '../src/tools.js';
import { setup, principal } from './helpers.js';

const fresh = () => { const doc = new Y.Doc(); return { doc, api: new BoardApi(new BoardStore(doc), false) }; };
const binding = (api: BoardApi, arrow: string, terminal: 'start' | 'end') =>
  (api as unknown as { store: BoardStore }).store.bindings().find((b) => b.fromId === arrow && b.terminal === terminal)!;

describe('connection points', () => {
  it('connect() fixes each end at the facing side midpoint by default', () => {
    const { api } = fresh();
    const [a, b, c] = api.create([
      { type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } },
      { type: 'geo', x: 300, y: 20, props: { w: 100, h: 60 } },
      { type: 'geo', x: 10, y: 400, props: { w: 100, h: 60 } },
    ]);
    const h = api.connect(a!, b!);
    expect(binding(api, h, 'start')).toMatchObject({ toId: a, normalizedAnchor: { x: 1, y: 0.5 }, isPrecise: true });
    expect(binding(api, h, 'end')).toMatchObject({ toId: b, normalizedAnchor: { x: 0, y: 0.5 }, isPrecise: true });
    const v = api.connect(a!, c!);
    expect(binding(api, v, 'start').normalizedAnchor).toEqual({ x: 0.5, y: 1 });
    expect(binding(api, v, 'end').normalizedAnchor).toEqual({ x: 0.5, y: 0 });
  });

  it('honours explicit sides and {x,y} anchors, and rejects bad ones', () => {
    const { api } = fresh();
    const [a, b] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }]);
    const id = api.connect(a!, b!, {}, { from: 'top', to: { x: 0.25, y: 1 } });
    expect(api.connections(a)).toEqual([{ id, from: a, fromAnchor: { x: 0.5, y: 0 }, to: b, toAnchor: { x: 0.25, y: 1 } }]);
    expect(() => api.connect(a!, b!, {}, { from: 'middle' as never })).toThrow(/side must be/);
    expect(() => api.connect(a!, b!, {}, { to: { x: 1.5, y: 0 } })).toThrow(/0 to 1/);
    expect(() => api.connect(a!, b!, {}, { to: { x: Number.NaN, y: 0 } })).toThrow(/0 to 1/);
  });

  it('next() joins facing sides', () => {
    const { api } = fresh();
    const [a] = api.create({ type: 'geo', x: 0, y: 0 });
    const { arrow } = api.next(a!, 'top');
    expect(binding(api, arrow, 'start').normalizedAnchor).toEqual({ x: 0.5, y: 0 });
    expect(binding(api, arrow, 'end').normalizedAnchor).toEqual({ x: 0.5, y: 1 });
  });

  it('setConnectionAnchor slides one end, keeping the binding', () => {
    const { api } = fresh();
    const [a, b] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }]);
    const id = api.connect(a!, b!);
    const before = binding(api, id, 'end');
    expect(api.setConnectionAnchor(id, 'end', { x: 0, y: 0.2 })).toEqual({ x: 0, y: 0.2 });
    expect(binding(api, id, 'end')).toMatchObject({ id: before.id, normalizedAnchor: { x: 0, y: 0.2 }, isPrecise: true });
    expect(api.setConnectionAnchor(id, 'end', 'bottom')).toEqual({ x: 0.5, y: 1 });
    expect(api.setConnectionAnchor(id, 'start', 'auto')).toEqual({ x: 1, y: 0.5 });
    expect(() => api.setConnectionAnchor(a!, 'end', 'top')).toThrow(/not an arrow/);
    expect(() => api.setConnectionAnchor(id, 'middle' as never, 'top')).toThrow(/terminal/);
    api.update({ id, isLocked: true });
    expect(() => api.setConnectionAnchor(id, 'end', 'top')).toThrow(/locked/);
  });

  it('setConnectionAnchor converts a legacy end, and fails on an unbound end', () => {
    const { api, doc } = fresh();
    const [a, b] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }]);
    const id = api.connect(a!, b!);
    const end = binding(api, id, 'end');
    const m = doc.getMap('records').get(end.id) as Y.Map<unknown>;
    doc.transact(() => { m.set('normalizedAnchor', { x: 0.5, y: 0.5 }); m.set('isPrecise', false); });
    expect(api.connections(a)[0]!.toAnchor).toBe('auto');
    api.setConnectionAnchor(id, 'end', 'left');
    expect(api.connections(a)[0]!.toAnchor).toEqual({ x: 0, y: 0.5 });
    const [free] = api.create({ type: 'arrow', props: { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } } });
    expect(() => api.setConnectionAnchor(free!, 'start', 'top')).toThrow(/not connected/);
  });
});

describe('connection tools', () => {
  const open: Client[] = [];
  afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close())); });

  it('connect_shapes takes fromSide/toSide; set_connection_anchor moves an end', async () => {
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
    const [a, b] = (await call('create_shapes', { shapes: [{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }] })).data.ids;
    const id = (await call('connect_shapes', { fromId: a, toId: b, fromSide: 'bottom', toSide: { x: 0, y: 0.3 } })).data.id;
    const store = new BoardStore(doc);
    const ends = () => Object.fromEntries(store.bindings().filter((x) => x.fromId === id).map((x) => [x.terminal, x.normalizedAnchor]));
    expect(ends()).toEqual({ start: { x: 0.5, y: 1 }, end: { x: 0, y: 0.3 } });
    expect((await call('set_connection_anchor', { arrowId: id, terminal: 'start', anchor: 'right' })).data).toEqual({ anchor: { x: 1, y: 0.5 } });
    expect(ends().start).toEqual({ x: 1, y: 0.5 });
    expect((await call('connect_shapes', { fromId: a, toId: b, fromSide: 'middle' })).error).toBeDefined();
    const shape = (await call('get_shape', { id: a })).data;
    expect(shape.connections.some((x: { fromAnchor?: unknown }) => x.fromAnchor !== undefined)).toBe(true);
  });

  it('board scripts can set ends and slide them', async () => {
    const { svc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    open.push(c);
    const r = await c.callTool({ name: 'run_board_script', arguments: { boardId: 'b1', code: `
      const [a, b] = board.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 0, y: 300 }]);
      const id = board.connect(a, b, {}, { from: 'left', to: 'auto' });
      board.setConnectionAnchor(id, 'start', { x: 0, y: 0.25 });
      return board.connections(a);
    ` } });
    const text = (r.content as Array<{ text: string }>)[0]!.text;
    expect(r.isError).toBeFalsy();
    const [conn] = JSON.parse(text).result;
    expect(conn).toMatchObject({ fromAnchor: { x: 0, y: 0.25 }, toAnchor: { x: 0.5, y: 0 } });
  });
});

describe('reset aspect ratio', () => {
  it('resetAspect() restores natural ratios and skips locked or ratio-free shapes', () => {
    const { api } = fresh();
    const [c, t, l] = api.create([
      { type: 'geo', x: 0, y: 0, props: { geo: 'ellipse', w: 300, h: 100 } },
      { type: 'text', x: 0, y: 300, props: { text: 'hi' } },
      { type: 'sticky', x: 500, y: 0, isLocked: true, props: { w: 200, h: 80 } } as never,
    ]);
    expect(api.resetAspect([c!, t!, l!])).toEqual([c]);
    expect(api.get(c!)).toMatchObject({ x: 0, y: -100, props: { w: 300, h: 300 } });
    expect(api.get(l!).props).toMatchObject({ w: 200, h: 80 });
    expect(api.resetAspect(c!)).toEqual([]);
  });

  it('reset_aspect_ratio tool rounds a stretched circle', async () => {
    const { svc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: { boardId: 'b1', ...args } });
      return JSON.parse((r.content as Array<{ text: string }>)[0]!.text) as any;
    };
    const [id] = (await call('create_shapes', { shapes: [{ type: 'geo', x: 0, y: 0, props: { geo: 'ellipse', w: 100, h: 40 } }] })).ids;
    expect(await call('reset_aspect_ratio', { ids: [id] })).toEqual({ updated: [id] });
    expect((await call('get_shape', { id })).shape.props).toMatchObject({ w: 100, h: 100 });
    await c.close();
  });
});

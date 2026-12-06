import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { buildServer } from '../src/tools.js';
import { setup, principal } from './helpers.js';
import { arrowEndBox, PLACE_GAP } from '@open-board/schema';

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

describe('connector segments', () => {
  const setupZ = () => {
    const { api } = fresh();
    const [a, b] = api.create([{ type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } }, { type: 'geo', x: 300, y: -200, props: { w: 100, h: 60 } }]);
    const id = api.connect(a!, b!, { kind: 'elbow' }, { from: 'right', to: 'left' });
    return { api, a: a!, b: b!, id };
  };

  it('connectorRoute gives the drawn points; moveConnectorSegment shifts one segment', () => {
    const { api, a, id } = setupZ();
    const r = api.connectorRoute(id);
    expect(r).toEqual([{ x: 100, y: 30 }, { x: 200, y: 30 }, { x: 200, y: -170 }, { x: 300, y: -170 }]);
    const moved = api.moveConnectorSegment(id, 1, 250);
    expect(moved).toEqual([{ x: 100, y: 30 }, { x: 250, y: 30 }, { x: 250, y: -170 }, { x: 300, y: -170 }]);
    // The lane stays put when a bound shape moves.
    api.update({ id: a, y: 40 });
    expect(api.connectorRoute(id)[1]).toEqual({ x: 250, y: 70 });
    // Clearing the route goes back to automatic.
    api.update({ id, props: { route: null } });
    expect(api.connectorRoute(id)[1]!.x).toBe(200);
  });

  it('first/last segments get a jog; bad input and locked arrows are refused', () => {
    const { api, id } = setupZ();
    const r = api.moveConnectorSegment(id, 0, 90);
    expect(r).toHaveLength(6);
    expect(r[1]).toEqual({ x: 116, y: 30 });
    expect(r[2]).toEqual({ x: 116, y: 90 });
    expect(() => api.moveConnectorSegment(id, 99, 0)).toThrow(/segment must be/);
    expect(() => api.moveConnectorSegment(id, 1, Number.NaN)).toThrow(/finite/);
    const [s] = api.create({ type: 'sticky' });
    expect(() => api.moveConnectorSegment(s!, 0, 0)).toThrow(/elbow/);
    api.update({ id, isLocked: true });
    expect(() => api.moveConnectorSegment(id, 1, 0)).toThrow(/locked/);
  });

  it('flip mirrors an edited route; rotate clears it', () => {
    const { api, a, b, id } = setupZ();
    api.moveConnectorSegment(id, 1, 250);
    api.flip([a, b, id], 'horizontal'); // pivot x = 200
    expect(api.connectorRoute(id)[1]!.x).toBeCloseTo(150);
    api.rotate([a, b, id], 90);
    expect((api.get(id).props as { route?: unknown }).route).toBeUndefined();
  });

  it('tools: move_connector_segment, and get_shape returns the route', async () => {
    const { svc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: { boardId: 'b1', ...args } });
      const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
      return { error: r.isError ? text : undefined, data: r.isError ? undefined : (JSON.parse(text) as any) };
    };
    const [a, b] = (await call('create_shapes', { shapes: [{ type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } }, { type: 'geo', x: 300, y: -200, props: { w: 100, h: 60 } }] })).data.ids;
    const id = (await call('connect_shapes', { fromId: a, toId: b, props: { kind: 'elbow' }, fromSide: 'right', toSide: 'left' })).data.id;
    expect((await call('get_shape', { id })).data.route).toHaveLength(4);
    const moved = (await call('move_connector_segment', { arrowId: id, segment: 1, to: 240 })).data.route;
    expect(moved[1]).toEqual({ x: 240, y: 30 });
    const script = await c.callTool({ name: 'run_board_script', arguments: { boardId: 'b1', code: `board.moveConnectorSegment('${id}', 1, 260); return board.connectorRoute('${id}')[1];` } });
    expect(JSON.parse((script.content as Array<{ text: string }>)[0]!.text).result).toEqual({ x: 260, y: 30 });
    await c.close();
  });
});

describe('addShapeAtArrowEnd', () => {
  const store = (api: BoardApi) => (api as unknown as { store: BoardStore }).store;
  const looseArrow = (api: BoardApi, end = { x: 200, y: 0 }, props: Record<string, unknown> = {}) =>
    api.create({ type: 'arrow', x: 0, y: 0, props: { start: { x: 0, y: 0 }, end, ...props } })[0]!;

  it('puts a default geo on the tip of a loose arrow and binds it', () => {
    const { api } = fresh();
    const a = looseArrow(api);
    const r = api.addShapeAtArrowEnd(a);
    expect(r.terminal).toBe('end');
    const s = api.get(r.id) as { type: string; x: number; y: number; props: { w: number; h: number; text: string } };
    expect(s.type).toBe('geo');
    expect(s.x).toBe(200);
    expect(s.y + s.props.h / 2).toBe(0);
    expect(s.props.text).toBe('');
    expect(binding(api, a, 'end')).toMatchObject({ toId: r.id, normalizedAnchor: { x: 0, y: 0.5 }, isPrecise: true });
  });

  it('copies the shape at the other end', () => {
    const { api } = fresh();
    const [src] = api.create({ type: 'sticky', x: -400, y: -100, props: { color: 'green', text: 'hello' } });
    const [dst] = api.create({ type: 'geo', x: 400, y: -30 });
    api.connect(src!, dst!);
    const a = looseArrow(api, { x: 0, y: 300 });
    store(api).bindTerminal(a, 'start', src!, { x: 0.5, y: 1 });
    const r = api.addShapeAtArrowEnd(a);
    const s = api.get(r.id) as { type: string; props: Record<string, unknown> };
    expect(s.type).toBe('sticky');
    expect(s.props).toMatchObject({ color: 'green', text: '' });
  });

  it("loose arrow: the theme's default node (sticky theme, shape theme), geo when the theme names none", () => {
    const { api } = fresh();
    api.setTheme('amorphous');
    const st = api.addShapeAtArrowEnd(looseArrow(api));
    expect(api.get(st.id).type).toBe('sticky');
    expect(api.get(st.id).type).toBe(api.defaultNode().type);
    // An explicit type still wins.
    expect(api.get(api.addShapeAtArrowEnd(looseArrow(api, { x: 0, y: 400 }), { type: 'geo' }).id).type).toBe('geo');
    api.setTheme('3d');
    const g = api.addShapeAtArrowEnd(looseArrow(api, { x: 0, y: -400 }));
    expect(api.get(g.id)).toMatchObject({ type: 'geo', props: { geo: 'rounded' } });
    api.setTheme('classic');
    const c = api.addShapeAtArrowEnd(looseArrow(api, { x: -400, y: 0 }));
    expect(api.get(c.id)).toMatchObject({ type: 'geo', props: { geo: 'rectangle' } });
  });

  it('honours terminal, type, geo, text and props', () => {
    const { api } = fresh();
    const a = looseArrow(api);
    const r = api.addShapeAtArrowEnd(a, { terminal: 'start', type: 'geo', geo: 'diamond', text: 'Go?', props: { color: 'blue' } });
    expect(r.terminal).toBe('start');
    const s = api.get(r.id) as { x: number; props: Record<string, unknown> };
    expect(s.props).toMatchObject({ geo: 'diamond', text: 'Go?', color: 'blue' });
    expect(s.x + (s.props.w as number)).toBe(0);
    expect(binding(api, a, 'start').normalizedAnchor).toEqual({ x: 1, y: 0.5 });
    const st = api.addShapeAtArrowEnd(a, { type: 'sticky' });
    expect(api.get(st.id).type).toBe('sticky');
  });

  it('a geo kind without a type skips copying the other end', () => {
    const { api } = fresh();
    const [src] = api.create({ type: 'sticky', x: -300, y: -100 });
    const a = looseArrow(api);
    store(api).bindTerminal(a, 'start', src!, { x: 1, y: 0.5 });
    const r = api.addShapeAtArrowEnd(a, { geo: 'diamond' });
    expect(api.get(r.id)).toMatchObject({ type: 'geo', props: { geo: 'diamond' } });
  });

  it('defaults to the start when only the start is loose', () => {
    const { api } = fresh();
    const a = looseArrow(api);
    const [g] = api.create({ type: 'geo', x: 200, y: -30, props: { w: 100, h: 60 } });
    store(api).bindTerminal(a, 'end', g!, { x: 0, y: 0.5 });
    const r = api.addShapeAtArrowEnd(a);
    expect(r.terminal).toBe('start');
    // Copies the geo at the end.
    expect(api.get(r.id).props).toMatchObject({ w: 100, h: 60 });
  });

  it('a hand-edited elbow route: the side follows the drawn last segment (like the app)', () => {
    const got: unknown[] = [];
    for (const axis of ['x', 'y'] as const) {
      const { api } = fresh();
      const a = looseArrow(api, { x: 200, y: 200 }, { kind: 'elbow', route: { axis, lanes: [100] } });
      const route = api.connectorRoute(a);
      const vertical = Math.abs(route[route.length - 2]!.x - 200) < 1e-6;
      api.addShapeAtArrowEnd(a);
      const anchor = binding(api, a, 'end').normalizedAnchor;
      expect(anchor).toEqual(vertical ? { x: 0.5, y: 0 } : { x: 0, y: 0.5 });
      got.push(anchor);
    }
    expect(got[0]).not.toEqual(got[1]);
  });

  it('skips occupied spots and moves the stored end to the shape', () => {
    const { api } = fresh();
    const a = looseArrow(api);
    api.create({ type: 'geo', x: 210, y: -20, props: { w: 40, h: 40 } });
    const r = api.addShapeAtArrowEnd(a);
    const s = api.get(r.id) as { x: number; y: number; props: { w: number; h: number } };
    expect(s.x).toBe(200 + s.props.w + PLACE_GAP);
    expect((api.get(a).props as { end: unknown }).end).toEqual({ x: s.x, y: 0 });
  });

  it('box equals arrowEndBox for the same inputs (parity with the app)', () => {
    const { api } = fresh();
    const a = looseArrow(api, { x: 0, y: -200 });
    const [blk] = api.create({ type: 'geo', x: -10, y: -230, props: { w: 20, h: 20 } });
    const r = api.addShapeAtArrowEnd(a, { props: { w: 120, h: 80 } });
    const s = api.get(r.id);
    const b = api.get(blk!);
    const want = arrowEndBox({ x: 0, y: -200 }, 'top', { w: 120, h: 80 }, [{ x: b.x, y: b.y, w: 20, h: 20 }]);
    expect({ x: s.x, y: s.y }).toEqual({ x: want.x, y: want.y });
  });

  it('places into the frame under the new shape', () => {
    const { api } = fresh();
    const [f] = api.create({ type: 'frame', x: 0, y: -500, props: { w: 1000, h: 1000 } });
    const a = looseArrow(api);
    const r = api.addShapeAtArrowEnd(a);
    expect(api.get(r.id).parentId).toBe(f);
  });

  it('errors: both ends bound, locked arrow, not an arrow, bound terminal', () => {
    const { api } = fresh();
    const [x, y] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 400, y: 0 }]);
    const both = api.connect(x!, y!);
    expect(() => api.addShapeAtArrowEnd(both)).toThrow(/both ends/);
    expect(() => api.addShapeAtArrowEnd(x!)).toThrow(/not an arrow/);
    const a = looseArrow(api);
    expect(() => api.addShapeAtArrowEnd(a, { terminal: 'middle' as never })).toThrow(/terminal must be/);
    expect(() => api.addShapeAtArrowEnd(a, { type: 'text' as never })).toThrow(/type must be/);
    api.addShapeAtArrowEnd(a, { terminal: 'end' });
    expect(() => api.addShapeAtArrowEnd(a, { terminal: 'end' })).toThrow(/already connected/);
    api.update({ id: a, isLocked: true });
    expect(() => api.addShapeAtArrowEnd(a)).toThrow(/locked/);
  });

  it('an end bound to a deleted shape counts as connected, with a clear error', () => {
    const { api, doc } = fresh();
    const a = looseArrow(api);
    const [g] = api.create({ type: 'geo', x: 200, y: -30 });
    store(api).bindTerminal(a, 'end', g!, { x: 0, y: 0.5 });
    // A peer removed the shape but its binding is still there.
    doc.getMap('records').delete(g!);
    store(api).invalidate();
    expect(binding(api, a, 'end').toId).toBe(g);
    const count = store(api).shapes().length;
    expect(() => api.addShapeAtArrowEnd(a, { terminal: 'end' })).toThrow(`the end of ${a} is already connected (bound to ${g}, which no longer exists)`);
    expect(store(api).shapes().length).toBe(count);
    // No terminal given: the free start is used.
    expect(api.addShapeAtArrowEnd(a).terminal).toBe('start');
  });

  it('tool add_shape_at_arrow_end returns { id, terminal }', async () => {
    const { svc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: { boardId: 'b1', ...args } });
      const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
      return { error: r.isError ? text : undefined, data: r.isError ? undefined : (JSON.parse(text) as any) };
    };
    const [arrow] = (await call('create_shapes', { shapes: [{ type: 'arrow', x: 0, y: 0, props: { start: { x: 0, y: 0 }, end: { x: 300, y: 0 } } }] })).data.ids;
    const r = await call('add_shape_at_arrow_end', { arrowId: arrow, text: 'next' });
    expect(r.error).toBeUndefined();
    expect(r.data).toMatchObject({ terminal: 'end' });
    expect(typeof r.data.id).toBe('string');
    const bad = await call('add_shape_at_arrow_end', { arrowId: arrow, terminal: 'end' });
    expect(bad.error).toMatch(/already connected/);
    await c.close();
  });
});

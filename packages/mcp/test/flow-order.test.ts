import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { BoardStore } from '../src/board/store.js';
import { BoardApi, FLOW_MAX_CHARS, FLOW_MAX_START } from '../src/board/api.js';
import { buildServer } from '../src/tools.js';
import { SCOPES } from '../src/auth/principal.js';
import { setup, principal } from './helpers.js';

const fresh = (doc = new Y.Doc()) => ({ doc, api: new BoardApi(new BoardStore(doc), false) });

/** A -> B, A -> C, B -> D, C -> D, D -> A (loop back); E -> loose end. */
function board(api: BoardApi) {
  const [a, b, c, d, e, lone] = api.create([
    { type: 'geo', x: 0, y: 0, props: { text: 'Start' } },
    { type: 'geo', x: 300, y: -100, props: { text: 'Up' } },
    { type: 'geo', x: 300, y: 100, props: { text: 'Down' } },
    { type: 'geo', x: 600, y: 0, props: { text: 'Merge' } },
    { type: 'geo', x: 0, y: 500 },
    { type: 'geo', x: 900, y: 900 },
  ]) as [string, string, string, string, string, string];
  const ab = api.connect(a, b, { text: 'yes' });
  const ac = api.connect(a, c);
  const bd = api.connect(b, d);
  const cd = api.connect(c, d);
  const da = api.connect(d, a);
  return { a, b, c, d, e, lone, ab, ac, bd, cd, da };
}

describe('BoardApi.flowSteps', () => {
  it('fork + merge + cycle: expected steps, loopBacks and counts', () => {
    const { api } = fresh();
    const { a, b, c, d, ab, ac, bd, cd, da } = board(api);
    const f = api.flowSteps(a);
    expect(f.start).toEqual([a]);
    expect(f.steps.map((s) => s.nodes.map((n) => n.id))).toEqual([[a], [b, c], [d], []]);
    expect(f.steps[0]!.nodes[0]).toEqual({ id: a, type: 'geo', text: 'Start' });
    expect(f.steps[1]!.arrows).toEqual([{ id: ab, from: a, to: b, label: 'yes' }, { id: ac, from: a, to: c }]);
    expect(f.steps[2]!.arrows.map((h) => h.id).sort()).toEqual([bd, cd].sort());
    expect(f.steps[3]!.loopBacks).toEqual([{ id: da, from: d, to: a }]);
    expect(f.reached).toBe(4);
    expect(f.unreached).toBe(0);
    expect(f.truncated).toBe(false);
  });

  it('no startIds starts at the sources', () => {
    const { api } = fresh();
    const [x, y, z] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }, { type: 'geo', x: 0, y: 300 }]) as [string, string, string];
    api.connect(x, y);
    api.connect(z, y);
    const f = api.flowSteps();
    expect(f.start.sort()).toEqual([x, z].sort());
    expect(f.steps[1]!.nodes.map((n) => n.id)).toEqual([y]);
  });

  it('follows a reversed arrow against its drawn direction', () => {
    const { api } = fresh();
    const [x, y] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }]) as [string, string];
    const arrow = api.connect(x, y, { arrowheadStart: 'arrow', arrowheadEnd: 'none' });
    expect(api.flowSteps().start).toEqual([y]);
    expect(api.flowSteps(y).steps[1]!.arrows).toEqual([{ id: arrow, from: y, to: x }]);
    expect(api.flowSteps(x).steps).toHaveLength(1);
  });

  it('a two-way arrow with one loose end is skipped (no dead end, no step)', () => {
    const { api } = fresh();
    const [x, y, z] = api.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }, { type: 'geo', x: 0, y: 300 }]) as [string, string, string];
    api.connect(x, y, { arrowheadStart: 'none', arrowheadEnd: 'none' });
    const oneWay = api.connect(x, z);
    api.remove([y, z]);
    const f = api.flowSteps(x);
    expect(f.steps).toHaveLength(2);
    expect(f.steps[1]!.deadEnds.map((h) => h.id)).toEqual([oneWay]);
  });

  it('rejects an unknown id and an arrow id with not_found', () => {
    const { api } = fresh();
    const { ab } = board(api);
    expect(() => api.flowSteps('shape:nope00000')).toThrow(/not a shape/);
    expect(() => api.flowSteps([ab])).toThrow(/not a shape/);
  });

  it('maxSteps truncates and sets truncated', () => {
    const { api } = fresh();
    const { a } = board(api);
    const f = api.flowSteps(a, { maxSteps: 2 });
    expect(f.steps).toHaveLength(2);
    expect(f.truncated).toBe(true);
  });

  it('rejects a non-finite or non-number maxSteps with invalid_input', () => {
    const { api } = fresh();
    const { a } = board(api);
    for (const bad of [NaN, Infinity, '5', null, {}] as unknown[]) {
      expect(() => api.flowSteps(a, { maxSteps: bad as number }), String(bad)).toThrow(/maxSteps/);
    }
    expect(api.flowSteps(a, { maxSteps: 2.7 }).steps).toHaveLength(2);
  });

  it('stays under the result size budget and caps the start list', () => {
    const { api } = fresh();
    const text = 'x'.repeat(500);
    const hub = api.create([{ type: 'geo', x: 0, y: -400 }])[0]!;
    const many = FLOW_MAX_START + 50;
    const srcs = api.create(Array.from({ length: many }, (_, i) => ({ type: 'geo' as const, x: (i % 30) * 200, y: Math.floor(i / 30) * 200, props: { text } })));
    for (const id of srcs) api.connect(id, hub, { text });
    const f = api.flowSteps();
    expect(JSON.stringify(f).length).toBeLessThanOrEqual(FLOW_MAX_CHARS);
    expect(f.start.length).toBeLessThanOrEqual(FLOW_MAX_START);
    expect(f.start.length).toBeGreaterThan(0);
    expect(f.steps[0]!.nodes.length).toBeGreaterThan(0);
    expect(f.truncated).toBe(true);
    // reached counts only the shapes listed; the cut ones are still not "unreached".
    const listed = new Set(f.steps.flatMap((st) => st.nodes.map((n) => n.id)));
    expect(listed.size).toBeLessThan(many);
    expect(f.reached).toBe(listed.size);
    expect(f.unreached).toBe(0);
  });

  it('unreached counts connected shapes the walk never got to', () => {
    const { api } = fresh();
    const { b } = board(api);
    // From B: B -> D -> A -> C (C reached via A); everything reached.
    expect(api.flowSteps(b).unreached).toBe(0);
    const [p, q] = api.create([{ type: 'geo', x: 2000, y: 0 }, { type: 'geo', x: 2300, y: 0 }]) as [string, string];
    api.connect(p, q);
    expect(api.flowSteps(b).unreached).toBe(2);
  });
});

describe('find connectedTo', () => {
  it('direction and depth', () => {
    const { api } = fresh();
    const { a, b, c, d } = board(api);
    const ids = (q: Parameters<BoardApi['find']>[0]) => api.find(q).shapes.map((s) => s.id).sort();
    expect(ids({ connectedTo: { id: a, direction: 'out' } })).toEqual([b, c].sort());
    expect(ids({ connectedTo: { id: a, direction: 'in' } })).toEqual([d]);
    expect(ids({ connectedTo: { id: a } })).toEqual([b, c, d].sort());
    expect(ids({ connectedTo: { id: b, direction: 'out', depth: 3 } })).toEqual([a, c, d].sort());
    expect(ids({ connectedTo: { id: b, direction: 'out', depth: 10 } })).toEqual([a, c, d].sort()); // cycle-safe
    expect(() => api.find({ connectedTo: { id: 'shape:nope00000' } })).toThrow(/not found/);
    expect(() => api.find({ connectedTo: { id: a, direction: 'sideways' as never } })).toThrow(/direction/);
  });
});

describe('get_flow tool', () => {
  const open: Client[] = [];
  afterEach(async () => { for (const c of open.splice(0)) await c.close(); });
  async function client(user: string, scopes?: string[]) {
    const { svc } = setup();
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal(user, scopes)).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    open.push(c);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: { boardId: 'b1', ...args } });
      const text = (r.content as Array<{ text: string }>)[0]!.text;
      return { isError: !!r.isError, data: r.isError ? text : JSON.parse(text) };
    };
    return { svc, call };
  }

  it('returns the same data through the server and is readable with a read-only scope', async () => {
    const { svc, call } = await client('alice');
    const made = await call('run_board_script', { code: `
      const [a, b, c] = board.create([{ type: 'geo', x: 0, y: 0 }, { type: 'geo', x: 300, y: 0 }, { type: 'geo', x: 600, y: 0 }]);
      board.connect(a, b); board.connect(b, c);
      return { a, b, c, fromScript: board.flowSteps(a) };
    ` });
    expect(made.isError).toBe(false);
    const { a, b, c, fromScript } = made.data.result;
    const viaTool = await call('get_flow', { startIds: [a] });
    expect(viaTool.isError).toBe(false);
    expect(viaTool.data).toEqual(fromScript);
    expect(viaTool.data.steps.map((s: { nodes: Array<{ id: string }> }) => s.nodes.map((n) => n.id))).toEqual([[a], [b], [c]]);

    // Viewer with only the read scope, same service.
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('bob', [SCOPES.read])).connect(t2);
    const bob = new Client({ name: 'bob', version: '1' });
    await bob.connect(t1);
    open.push(bob);
    const r = await bob.callTool({ name: 'get_flow', arguments: { boardId: 'b1' } });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse((r.content as Array<{ text: string }>)[0]!.text).start).toEqual([a]);
  });

  it('a big flow comes back as whole JSON with truncated, never a cut preview', async () => {
    const { call } = await client('alice');
    const made = await call('run_board_script', { code: `
      const text = 'y'.repeat(400);
      const ids = board.create(Array.from({ length: 120 }, (_, i) => ({ type: 'geo', x: i * 200, y: 0, props: { text } })));
      for (let i = 1; i < ids.length; i++) board.connect(ids[i - 1], ids[i], { text });
      return { first: ids[0] };
    ` });
    expect(made.isError).toBe(false);
    const r = await call('get_flow', { startIds: [made.data.result.first], maxSteps: 2000 });
    expect(r.isError).toBe(false);
    expect(r.data.preview).toBeUndefined();
    expect(Array.isArray(r.data.steps)).toBe(true);
    expect(r.data.steps.length).toBeGreaterThan(1);
    expect(r.data.truncated).toBe(true);
  });

  it('reports an unknown start id as an error', async () => {
    const { call } = await client('alice');
    const r = await call('get_flow', { startIds: ['shape:nope00000'] });
    expect(r.isError).toBe(true);
  });
});

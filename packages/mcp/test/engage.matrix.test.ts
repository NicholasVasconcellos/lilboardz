import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { matrixKind, MatrixDef } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(matrixKind, {
  badResponses: [
    null,
    { places: [] },
    { places: [['dark01', 101, 1]] },
    { places: [['dark01', 1.5, 1]] },
    { places: [['dark01', 1, 1], ['dark01', 2, 2]] },
    { places: [['nope01', 1, 1]] },
  ],
  expectResults: (r) => {
    expect(r.kind).toBe('matrix');
    expect(r.items).toHaveLength(3);
  },
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function start() {
  const env = setup();
  const alice = await connectClient(env.svc, principal('alice'), clients);
  return { ...env, alice };
}

describe('MCP matrix', () => {
  it('create with a preset, string items and { text, color } items; default card size', async () => {
    const { alice, doc } = await start();
    const r = await alice('create_activity', { def: { kind: 'matrix', title: 'Which ideas first?', items: ['Dark mode', { text: 'Offline', color: 'red' }], preset: 'risk' } });
    expect(r.error).toBeUndefined();
    const id = r.data.activity.id;
    const res = await alice('get_activity_results', { id });
    const def = res.data.def as MatrixDef;
    expect(MatrixDef.safeParse(def).success).toBe(true);
    expect(def).toMatchObject({ preset: 'risk', x: { name: 'Likelihood' }, quadrants: { tr: 'Act now' } });
    expect(def.items.map((i) => [i.text, i.color])).toEqual([['Dark mode', 'blue'], ['Offline', 'red']]);
    const s = new BoardStore(doc).get(id)!;
    expect((s.props as { w: number; h: number })).toMatchObject({ w: 520, h: 600 });
  });

  it('custom axes and quadrant labels', async () => {
    const { alice } = await start();
    const r = await alice('create_activity', { def: {
      kind: 'matrix', title: 'Vendors', items: ['A', 'B'], preset: 'custom',
      xAxis: { name: 'Price', low: 'Cheap', high: 'Expensive' }, yAxis: { name: 'Fit' }, quadrants: { topLeft: 'Pick these' },
    } });
    expect(r.error).toBeUndefined();
    const def = (await alice('get_activity_results', { id: r.data.activity.id })).data.def;
    expect(def).toMatchObject({ preset: 'custom', x: { name: 'Price', low: 'Cheap', high: 'Expensive' }, y: { name: 'Fit' }, quadrants: { tl: 'Pick these', tr: '' } });
  });

  it('refuses custom without axis names, 0 items and 11 items', async () => {
    const { alice } = await start();
    expect((await alice('create_activity', { def: { kind: 'matrix', title: 'Q', items: ['a'], preset: 'custom' } })).error).toMatch(/invalid_input|xAxis/);
    expect((await alice('create_activity', { def: { kind: 'matrix', title: 'Q', items: [] } })).error).toBeTruthy();
    expect((await alice('create_activity', { def: { kind: 'matrix', title: 'Q', items: Array.from({ length: 11 }, (_, i) => `i${i}`) } })).error).toBeTruthy();
  });

  it('a full stored def is accepted as is (ids kept)', async () => {
    const { alice } = await start();
    const r = await alice('create_activity', { def: matrixKind.examples.def });
    expect(r.error).toBeUndefined();
    const def = (await alice('get_activity_results', { id: r.data.activity.id })).data.def;
    expect(def.items.map((i: { id: string }) => i.id)).toEqual(['dark01', 'offl01', 'tmpl01']);
  });

  it('start, respond (replaces own answer), results with averages, hide keeps numbers, reset clears', async () => {
    const { alice } = await start();
    const id = (await alice('create_activity', { def: matrixKind.examples.def })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { places: [['dark01', 20, 90], ['tmpl01', 75, 60]] } });
    const again = await alice('respond_activity', { id, response: { places: [['dark01', 30, 80]] } });
    expect(again.data).toEqual({ accepted: true, respondents: 1 });
    const res = await alice('get_activity_results', { id });
    expect(res.data.results.items[0]).toMatchObject({ id: 'dark01', n: 1, x: 30, y: 80 });
    expect(res.data.results.items[2]).toMatchObject({ n: 0, x: null });
    expect(res.data.rows[0].text).toBe('Dark mode: Quick wins (Effort 30, Impact 80, 1 answer)');
    await alice('activity', { id, action: 'hide_results' });
    const hidden = await alice('get_activity_results', { id });
    expect(hidden.data.activity.hidden).toBe(true);
    expect(hidden.data.results.items[0].x).toBe(30);
    await alice('activity', { id, action: 'stop' });
    const reset = await alice('activity', { id, action: 'reset' });
    expect(reset.data.activity).toMatchObject({ state: 'draft', respondents: 0 });
  });

  it('export_stickies: a 2x2 frame with stickies at the averages', async () => {
    const { alice, doc } = await start();
    const id = (await alice('create_activity', { def: matrixKind.examples.def, x: 0, y: 0 })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { places: [['dark01', 0, 100], ['offl01', 50, 50]] } });
    await alice('activity', { id, action: 'stop' });
    const ex = await alice('activity', { id, action: 'export_stickies' });
    expect(ex.error).toBeUndefined();
    const store = new BoardStore(doc);
    const frame = store.get(ex.data.exported.frameId)!;
    expect(frame.props).toMatchObject({ w: 1200, h: 1400 });
    const kids = store.children(frame.id);
    const stickies = kids.filter((k) => k.type === 'sticky');
    const at = (text: string) => stickies.find((s) => (s.props as { text: string }).text === text)!;
    // Dark mode at top left of the plot (x 140, y 100 relative to the frame).
    expect([at('Dark mode').x - frame.x, at('Dark mode').y - frame.y]).toEqual([140, 100]);
    expect([at('Offline export').x - frame.x + 70, at('Offline export').y - frame.y + 70]).toEqual([620, 580]);
    // Templates had no answers: in the "Not placed" row.
    expect(at('Templates').y - frame.y).toBe(1150);
    expect(kids.filter((k) => k.type === 'arrow')).toHaveLength(4);
  });

  it('scripts create a matrix from plain input and read its results', async () => {
    const { alice } = await start();
    const r = await alice('run_board_script', { code: `const id = board.createActivity({ kind: 'matrix', title: 'Q', items: ['One', 'Two'], preset: 'alignment' }); return board.activityResults(id).def` });
    expect(r.error).toBeUndefined();
    const def = JSON.stringify(r.data);
    expect(def).toContain('Agreement');
    expect(def).toContain('Two');
  });
});

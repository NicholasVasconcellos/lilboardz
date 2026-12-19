/** Per-kind MCP views (#121, #125, #131, #134): get_activity_results fields, respond hints, matrix by index. */
import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { matrixKind } from '@open-board/schema/engage';
import { setup, principal } from './helpers.js';
import { connectClient } from './engage-harness.js';

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function start() {
  const env = setup();
  const alice = await connectClient(env.svc, principal('alice'), clients);
  const carol = await connectClient(env.svc, principal('carol'), clients);
  return { ...env, alice, carol };
}

describe('MCP kind views', () => {
  it('respond_activity describes the positional scale form and the matrix index form', async () => {
    await start();
    const { tools } = await clients[0]!.listTools();
    const d = tools.find((t) => t.name === 'respond_activity')!.description!;
    expect(d).toContain('{"ratings":[4,null]}');
    expect(d).toContain('{"places":[{"item":0,"x":70,"y":85}]}');
    // Examples keep the stored shape.
    expect(d).toContain('{"ratings":{"s1":4,"s2":5}}');
  });

  it('word cloud: top-level words [{word, count}], hidden and merges', async () => {
    const { alice, carol } = await start();
    const id = (await alice('create_activity', { def: { kind: 'wordcloud', title: 'One word?', maxPerPerson: 3 } })).data.activity.id;
    const draft = (await alice('get_activity_results', { id })).data;
    expect(draft).toMatchObject({ words: [], hidden: [], merges: [] });
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { words: ['Focus', 'calm', 'xyz'] } });
    await carol('respond_activity', { id, response: { words: ['focus', 'tired'] } });
    await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['xyz'] } });
    await alice('activity', { id, action: 'kind_op', payload: { op: 'merge', from: ['tired'], into: 'calm' } });
    const r = (await alice('get_activity_results', { id })).data;
    expect(r.words).toEqual([{ word: 'calm', count: 2 }, { word: 'Focus', count: 2 }]);
    expect(r.hidden).toEqual(['xyz']);
    expect(r.merges).toEqual([{ from: 'tired', into: 'calm' }]);
  });

  it('ranking: ranking[] with averagePosition, points, positions; definition order with no voters', async () => {
    const { alice, carol } = await start();
    const id = (await alice('create_activity', { def: { kind: 'ranking', title: 'Q', items: ['A', 'B', 'C'] } })).data.activity.id;
    const before = (await alice('get_activity_results', { id })).data;
    expect(before.voters).toBe(0);
    expect(before.ranking.map((r: any) => [r.text, r.rank, r.averagePosition, r.points])).toEqual([['A', null, null, null], ['B', null, null, null], ['C', null, null, null]]);
    const [A, B, C] = before.def.items.map((i: { id: string }) => i.id);
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { order: [A, B, C] } });
    await carol('respond_activity', { id, response: { order: [B, A, C] } });
    const r = (await alice('get_activity_results', { id })).data;
    expect(r.voters).toBe(2);
    expect(r.method).toMatch(/Borda/);
    expect(r.ranking).toEqual([
      { rank: 1, tied: true, id: A, text: 'A', averagePosition: 1.5, points: 5, rankedBy: 2, firstPlace: 1, positions: [1, 1, 0] },
      { rank: 1, tied: true, id: B, text: 'B', averagePosition: 1.5, points: 5, rankedBy: 2, firstPlace: 1, positions: [1, 1, 0] },
      { rank: 3, tied: false, id: C, text: 'C', averagePosition: 3, points: 2, rankedBy: 2, firstPlace: 0, positions: [0, 0, 2] },
    ]);
  });

  it('matrix: respond by item index; items with quadrant and quadrantLabel; yourAnswer', async () => {
    const { alice } = await start();
    const id = (await alice('create_activity', { def: matrixKind.examples.def })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    expect((await alice('get_activity_results', { id })).data.yourAnswer).toBeNull();
    const ok = await alice('respond_activity', { id, response: { places: [{ item: 0, x: 30, y: 80 }, { item: 2, x: 75, y: 20 }] } });
    expect(ok.error).toBeUndefined();
    for (const bad of [{ places: [{ item: 3, x: 1, y: 1 }] }, { places: [{ item: 0, x: 1, y: 1 }, { item: 0, x: 2, y: 2 }] }, { places: [{ item: 0, x: 101, y: 1 }] }]) {
      expect((await alice('respond_activity', { id, response: bad })).error, JSON.stringify(bad)).toMatch(/invalid_input/);
    }
    const r = (await alice('get_activity_results', { id })).data;
    const q = matrixKind.examples.def.quadrants;
    expect(r.items[0]).toEqual({ index: 0, id: 'dark01', text: 'Dark mode', answers: 1, x: 30, y: 80, spreadX: 0, spreadY: 0, quadrant: 'topLeft', quadrantLabel: q.tl });
    expect(r.items[1]).toMatchObject({ index: 1, answers: 0, x: null, quadrant: null, quadrantLabel: null });
    expect(r.items[2]).toMatchObject({ index: 2, quadrant: 'bottomRight', quadrantLabel: q.br });
    expect(r.yourAnswer).toEqual([{ item: 0, x: 30, y: 80 }, { item: 2, x: 75, y: 20 }]);
    // The stored form still works.
    expect((await alice('respond_activity', { id, response: { places: [['offl01', 50, 50]] } })).error).toBeUndefined();
  });
});

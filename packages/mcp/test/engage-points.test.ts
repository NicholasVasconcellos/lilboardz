/** MCP parity for the `points` kind (plan 10, section 6 and 8). */
import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, pointsKind } from '@open-board/schema/engage';
import { BoardApi } from '../src/board/api.js';
import { BoardStore } from '../src/board/store.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(pointsKind, {
  badResponses: [
    { points: {} },
    { points: { speed: 120 } },
    { points: { nope: 10 } },
    { points: { speed: -1 } },
    { points: { speed: 1.5 } },
    'x',
    null,
  ],
  expectResults: (results, rows) => {
    expect(results.respondents).toBe(5);
    expect(rows[0]!.text).toMatch(/^Where should we spend Q3\?: 5 responses, 100 points each$/);
    expect(rows.length).toBe(4);
  },
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function ctx() {
  const base = setup();
  const alice = await connectClient(base.svc, principal('alice'), clients);
  const carol = await connectClient(base.svc, principal('carol'), clients);
  const engageDoc = () => new EngageDoc(base.backend.engageDocs.get(new CollabDoc(base.doc).engage()!.engageId)!, 'phones');
  return { ...base, alice, carol, engageDoc };
}

describe('points over MCP', () => {
  it('create with plain item texts: defaults and generated ids', async () => {
    const { alice } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'points', title: 'Where should we spend Q3?', items: ['Speed', 'Onboarding', { text: 'Mobile', color: 'red' }] } });
    expect(r.error).toBeUndefined();
    const res = await alice('get_activity_results', { id: r.data.activity.id });
    expect(res.data.def).toMatchObject({ kind: 'points', total: 100, step: 10, mustSpendAll: false, anonymous: true });
    expect(res.data.def.items.map((i: any) => i.text)).toEqual(['Speed', 'Onboarding', 'Mobile']);
    expect(res.data.def.items[2].color).toBe('red');
    for (const i of res.data.def.items) expect(i.id).toMatch(/^[A-Za-z0-9]{8}$/);
  });

  it('refuses 1 item, 11 items, duplicate names, total 5 and step 7', async () => {
    const { alice } = await ctx();
    const bad = [
      { items: ['a'] },
      { items: Array.from({ length: 11 }, (_, i) => `i${i}`) },
      { items: ['Same', 'same'] },
      { items: ['a', 'b'], total: 5 },
      { items: ['a', 'b'], step: 7 },
    ];
    for (const b of bad) {
      const r = await alice('create_activity', { def: { kind: 'points', title: 'Q', ...b } });
      expect(r.error, JSON.stringify(b)).toBeDefined();
    }
  });

  it('respond: budget errors, change of mind, ranking, stop, reset, export, named answers', async () => {
    const { alice, carol, engageDoc } = await ctx();
    const id = (await alice('create_activity', { def: { kind: 'points', title: 'Q', items: ['Speed', 'Onboarding', 'Mobile'], mustSpendAll: true, anonymous: false } })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const def = (await alice('get_activity_results', { id })).data.def;
    const [speed, onboard, mobile] = def.items.map((i: any) => i.id);
    const respond = (who: typeof alice, points: Record<string, number>) => who('respond_activity', { id, response: { points } });

    expect((await respond(alice, {})).error).toMatch(/invalid_input.*place at least 1 point/);
    expect((await respond(alice, { [speed]: 120 })).error).toMatch(/over the budget of 100 points \(got 120\)/);
    expect((await respond(alice, { [speed]: 70 })).error).toMatch(/needs all 100 points placed \(got 70\)/);
    expect((await respond(alice, { x1: 10 })).error).toMatch(/unknown item "x1"; items are/);

    expect((await respond(alice, { [speed]: 100 })).data).toEqual({ accepted: true, respondents: 1 });
    expect((await respond(alice, { [onboard]: 60, [speed]: 40 })).data).toEqual({ accepted: true, respondents: 1 });
    engageDoc().respond(id, 'phone1', { points: { [onboard]: 100 } }, { name: 'Phone' });
    expect((await respond(carol, { [mobile]: 50, [speed]: 50 })).data.respondents).toBe(3);

    const res = await alice('get_activity_results', { id, includeResponses: true });
    expect(res.data.results).toMatchObject({ respondents: 3, total: 100, unspentAvg: 0 });
    expect(res.data.rows.slice(1).map((r: any) => r.text)).toEqual([
      '1. Onboarding: 53.3 avg (160 points, 2 people)',
      '2. Speed: 30 avg (90 points, 2 people)',
      '3. Mobile: 16.7 avg (50 points, 1 person)',
    ]);
    expect(res.data.responses.map((r: any) => r.name).sort()).toEqual(['AI assistant', 'AI assistant', 'Phone']);
    expect(res.data.note).toMatch(/user content/);

    await alice('activity', { id, action: 'stop' });
    expect((await respond(carol, { [mobile]: 100 })).error).toMatch(/not open/);
    const ex = await alice('activity', { id, action: 'export_stickies' });
    expect(ex.data.exported.stickies).toBe(4);
    const reset = await alice('activity', { id, action: 'reset' });
    expect(reset.data.activity).toMatchObject({ state: 'draft', respondents: 0 });
    expect((await alice('get_activity_results', { id })).data.results).toBeNull();
  });

  it('anonymous answers carry no names', async () => {
    const { alice } = await ctx();
    const id = (await alice('create_activity', { def: { kind: 'points', title: 'Q', items: ['A', 'B'] } })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const a = (await alice('get_activity_results', { id })).data.def.items[0].id;
    await alice('respond_activity', { id, response: { points: { [a]: 10 } } });
    const res = await alice('get_activity_results', { id, includeResponses: true });
    expect(res.data.responses).toBeUndefined();
    expect(res.data.responsesNote).toMatch(/anonymous/);
  });

  it('scripts: create a points activity and read it', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const r = await runScript(`
      const id = board.createActivity({ kind: 'points', title: 'Split', items: ['A', 'B', 'C'], total: 50 });
      return board.activityResults(id);
    `, hostMethods(api));
    expect(r.ok).toBe(true);
    expect((r.result as any)).toMatchObject({ activity: { kind: 'points', state: 'draft' }, def: { kind: 'points', total: 50, step: 10 }, results: null });
  });
});

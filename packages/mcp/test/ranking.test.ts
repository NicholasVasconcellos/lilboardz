import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, rankingKind } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

runKindContract(rankingKind, {
  badResponses: [{ order: ['srch01', 'nope99', 'dark03'] }, { order: ['srch01'] }, { order: ['srch01', 'srch01', 'dark03'] }, { order: [] }, null],
  expectResults: (results, rows) => {
    expect(results.voters).toBe(5);
    expect(rows[0]!.text).toMatch(/^1\. /);
  },
});

async function ctx() {
  const base = setup();
  const alice = await connectClient(base.svc, principal('alice'), clients);
  const carol = await connectClient(base.svc, principal('carol'), clients);
  const bob = await connectClient(base.svc, principal('bob'), clients);
  const engage = () => new EngageDoc(base.backend.engageDocs.get(new CollabDoc(base.doc).engage()!.engageId)!, 'phones');
  return { ...base, alice, carol, bob, engage };
}

describe('ranking over MCP', () => {
  it('describes the kind in the tool list', async () => {
    const { svc } = setup();
    const call = await connectClient(svc, principal(), clients);
    void call;
    const { tools } = await clients[0]!.listTools();
    const by = (n: string) => tools.find((t) => t.name === n)!;
    expect(by('create_activity').description).toContain('ranking (Ranking)');
    expect(by('respond_activity').description).toContain('ranking: {"order"');
    expect(BOARD_API_DTS).toContain("kind:'ranking'");
  });

  it('create from texts: ids out; bad inputs refused', async () => {
    const { alice } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'ranking', title: 'Build first?', items: ['Search', 'Offline mode', 'Dark theme'] } });
    expect(r.error).toBeUndefined();
    const def = (await alice('get_activity_results', { id: r.data.activity.id })).data.def;
    expect(def).toMatchObject({ kind: 'ranking', allowPartial: false, shuffle: true, anonymous: true });
    expect(def.items.map((i: { text: string }) => i.text)).toEqual(['Search', 'Offline mode', 'Dark theme']);
    for (const i of def.items) expect(i.id).toMatch(/^[A-Za-z0-9]{6}$/);
    for (const items of [['one'], Array.from({ length: 11 }, (_, i) => `i${i}`), ['Same', ' same'], ['\u0007', 'b']]) {
      expect((await alice('create_activity', { def: { kind: 'ranking', title: 'x', items } })).error, JSON.stringify(items)).toMatch(/invalid/i);
    }
  });

  it('card height fits the items (96 + 44 per item); a given h is kept', async () => {
    const { alice, doc } = await ctx();
    const items = (n: number) => Array.from({ length: n }, (_, i) => `Item ${i + 1}`);
    const h = async (n: number, extra: object = {}) => {
      const r = await alice('create_activity', { def: { kind: 'ranking', title: 'Q', items: items(n) }, ...extra });
      return doc.getMap<any>('records').get(r.data.activity.id).toJSON().props.h;
    };
    expect(await h(2)).toBe(360);
    expect(await h(10)).toBe(536);
    expect(await h(10, { h: 300 })).toBe(300);
  });

  it('worked example, errors, partial, replace, anonymity, reset and export', async () => {
    const { alice, carol, bob, engage, doc } = await ctx();
    const created = await alice('create_activity', { def: { kind: 'ranking', title: 'Q', items: ['A', 'B', 'C'], anonymous: false } });
    const id = created.data.activity.id as string;
    const def = (await alice('get_activity_results', { id })).data.def;
    const [A, B, C] = def.items.map((i: { id: string }) => i.id);
    // not open yet
    expect((await alice('respond_activity', { id, response: { order: [A, B, C] } })).error).toMatch(/not open/);
    await alice('activity', { id, action: 'start' });
    // errors list the valid ids
    const unknown = await alice('respond_activity', { id, response: { order: [A, 'zzz999', C] } });
    expect(unknown.error).toMatch(/unknown item id zzz999/);
    expect(unknown.error).toContain(`${A} (A)`);
    expect((await alice('respond_activity', { id, response: { order: [A] } })).error).toMatch(/rank all 3/);
    expect((await alice('respond_activity', { id, response: { order: [A, A, B] } })).error).toMatch(/invalid_input/);
    // worked example: [A,B,C], [B,A,C], [B] (partial, written by a phone)
    expect((await alice('respond_activity', { id, response: { order: [C, B, A] } })).data.respondents).toBe(1);
    expect((await alice('respond_activity', { id, response: { order: [A, B, C] } })).data.respondents).toBe(1); // replaced
    await carol('respond_activity', { id, response: { order: [B, A, C] } });
    engage().respond(id, 'phone1', { order: [B, A, C] }, { name: 'Phone' });
    engage().responses.set(`${id}|phone1`, { rev: 0, at: 1, name: 'Phone', data: { order: [B] } }); // older partial ballot
    const res = (await alice('get_activity_results', { id, includeResponses: true })).data;
    expect(res.results.voters).toBe(3);
    expect(res.results.rows.map((r: { id: string; rank: number }) => [r.id, r.rank])).toEqual([[B, 1], [A, 2], [C, 3]]);
    expect(res.rows.map((r: { text: string }) => r.text)).toEqual(['1. B (avg 1.3)', '2. A (avg 1.8)', '3. C (avg 2.8)']);
    expect(res.responses).toHaveLength(3);
    expect(res.note).toMatch(/user content/);
    // viewers can't answer
    expect((await bob('respond_activity', { id, response: { order: [A, B, C] } })).error).toBeTruthy();
    // stop, export in consensus order, reset
    await alice('activity', { id, action: 'stop' });
    const ex = (await alice('activity', { id, action: 'export_stickies' })).data.exported;
    const store = new BoardStore(doc);
    const texts = store.children(ex.frameId).map((s) => (s.props as { text?: string }).text).filter(Boolean);
    expect(texts).toEqual(expect.arrayContaining(['1. B (avg 1.3)', '2. A (avg 1.8)', '3. C (avg 2.8)']));
    expect((await alice('activity', { id, action: 'reset' })).data.activity).toMatchObject({ respondents: 0, state: 'draft' });
    expect((await alice('get_activity_results', { id })).data.results).toBeNull();
  });

  it('partial allowed; anonymous hides raw responses; zero voters keeps definition order', async () => {
    const { alice } = await ctx();
    const id = (await alice('create_activity', { def: { kind: 'ranking', title: 'Q', items: ['A', 'B', 'C'], allowPartial: true } })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const zero = (await alice('get_activity_results', { id })).data;
    expect(zero.rows.map((r: { text: string }) => r.text)).toEqual(['A', 'B', 'C']);
    const [, B] = zero.def.items.map((i: { id: string }) => i.id);
    expect((await alice('respond_activity', { id, response: { order: [B] } })).data.accepted).toBe(true);
    const res = (await alice('get_activity_results', { id, includeResponses: true })).data;
    expect(res.results.voters).toBe(1);
    expect(res.responses).toBeUndefined();
    expect(res.responsesNote).toMatch(/anonymous/);
  });

  it('BoardApi script: createActivity with plain texts, then activityResults', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const r = await runScript(`
      const id = board.createActivity({ kind: 'ranking', title: 'Pick order', items: ['x', 'y'] });
      return board.activityResults(id);
    `, hostMethods(api));
    expect(r.ok).toBe(true);
    const out = r.result as any;
    expect(out.def.items.map((i: { text: string }) => i.text)).toEqual(['x', 'y']);
    expect(out.activity).toMatchObject({ kind: 'ranking', state: 'draft' });
  });
});

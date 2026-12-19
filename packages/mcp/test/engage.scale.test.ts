import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, ScaleDef, scaleKind } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(scaleKind, {
  // 0, 1 go through respond_activity (positions); 2 to 4 are written straight to the engage doc (stored shape).
  responses: [{ ratings: [4, 5] }, { ratings: [2, null] }, { ratings: { s2: 3 } }, { ratings: { s1: 1, s2: 1 } }, { ratings: { s1: 5 } }],
  badResponses: [{ ratings: [6] }, { ratings: [null, null] }, { ratings: [1, 2, 3] }, { ratings: { zz: 1 } }, 'four', null],
  expectResults: (results, rows) => {
    expect(results.kind).toBe('scale');
    expect(rows).toHaveLength(2);
  },
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function ctx() {
  const base = setup();
  const alice = await connectClient(base.svc, principal('alice'), clients);
  const carol = await connectClient(base.svc, principal('carol'), clients);
  const bob = await connectClient(base.svc, principal('bob'), clients);
  const engageDoc = () => new EngageDoc(base.backend.engageDocs.get(new CollabDoc(base.doc).engage()!.engageId)!, 'phones');
  const record = (id: string) => base.doc.getMap<any>('records').get(id)?.toJSON();
  return { ...base, alice, carol, bob, engageDoc, record };
}

const workshop = { kind: 'scale', title: 'How was the workshop?', statements: ['Pace was right', 'I learned something'], preset: 'agree' };

describe('scale MCP', () => {
  it('create with a preset; explicit steps override it', async () => {
    const { alice, record } = await ctx();
    const a = await alice('create_activity', { def: workshop });
    expect(a.error).toBeUndefined();
    const def = record(a.data.activity.id).props.def;
    expect(ScaleDef.safeParse(def).success).toBe(true);
    expect(def).toMatchObject({ steps: 5, style: 'numbers', minLabel: 'Strongly disagree', maxLabel: 'Strongly agree' });
    expect(def.statements.map((s: any) => s.text)).toEqual(['Pace was right', 'I learned something']);
    const b = await alice('create_activity', { def: { ...workshop, preset: 'ten', steps: 7 } });
    expect(record(b.data.activity.id).props.def).toMatchObject({ steps: 7, minLabel: 'Low', maxLabel: 'High' });
  });

  it('rejects bad defs', async () => {
    const { alice } = await ctx();
    for (const def of [
      { ...workshop, statements: Array(7).fill('x') },
      { ...workshop, steps: 11 },
      { ...workshop, preset: 'faces', steps: 8 },
      { ...workshop, title: '\u0007\u0008' },
    ]) {
      expect((await alice('create_activity', { def })).error, JSON.stringify(def)).toMatch(/invalid_input|faces|title|statements|steps|Too|too/i);
    }
  });

  it('start, answer, results with counts, average, median, skipped; names only when not anonymous', async () => {
    const { alice, carol, engageDoc } = await ctx();
    const id = (await alice('create_activity', { def: { ...workshop, anonymous: false } })).data.activity.id;
    expect((await alice('respond_activity', { id, response: { ratings: [4, null] } })).error).toMatch(/not open/);
    await alice('activity', { id, action: 'start' });
    expect((await alice('respond_activity', { id, response: { ratings: [4, null] } })).data).toEqual({ accepted: true, respondents: 1 });
    // replacing keeps respondents
    expect((await alice('respond_activity', { id, response: { ratings: [4, 5] } })).data).toEqual({ accepted: true, respondents: 1 });
    await carol('respond_activity', { id, response: { ratings: [3, 4] } });
    const e = engageDoc();
    const ids = (e.activity(id)!.def as any).statements.map((s: any) => s.id);
    e.respond(id, 'phone0', { ratings: { [ids[0]]: 2 } }, { name: 'Ann' });
    e.respond(id, 'phone1', { ratings: { [ids[0]]: 5, [ids[1]]: 5 } }, { name: 'Ben' });
    const r = (await alice('get_activity_results', { id, includeResponses: true })).data;
    expect(r.results.respondents).toBe(4);
    expect(r.results.statements[0]).toEqual({ id: ids[0], counts: [0, 1, 1, 1, 1], n: 4, skipped: 0, avg: 3.5, median: 3.5 });
    expect(r.results.statements[1]).toEqual({ id: ids[1], counts: [0, 0, 0, 1, 2], n: 3, skipped: 1, avg: 4.67, median: 5 });
    expect(r.rows[0].text).toBe('Pace was right: avg 3.5 of 5 (4 answers)');
    expect(r.responses.map((x: any) => x.name).sort()).toContain('Ann');

    for (const [bad, msg] of [
      [{ ratings: [1, 2, 3] }, /more entries/],
      [{ ratings: [9] }, /1 to 5/],
      [{ ratings: [null, null] }, /at least one/],
    ] as const) {
      expect((await alice('respond_activity', { id, response: bad })).error).toMatch(msg);
    }
  });

  it('anonymous: no responses; reset zeroes; export one sticky per statement', async () => {
    const { alice, doc } = await ctx();
    const id = (await alice('create_activity', { def: workshop })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { ratings: [5, 1] } });
    const r = (await alice('get_activity_results', { id, includeResponses: true })).data;
    expect(r.responses).toBeUndefined();
    expect(r.responsesNote).toMatch(/anonymous/);
    await alice('activity', { id, action: 'stop' });
    const ex = (await alice('activity', { id, action: 'export_stickies' })).data.exported;
    const store = new BoardStore(doc);
    const texts = store.children(ex.frameId).map((s) => (s.props as { text?: string }).text).sort();
    expect(texts).toEqual(['I learned something: avg 1 of 5 (1 answer)', 'Pace was right: avg 5 of 5 (1 answer)']);
    await alice('activity', { id, action: 'reset' });
    await alice('activity', { id, action: 'start' });
    const after = (await alice('get_activity_results', { id })).data;
    expect(after.activity.respondents).toBe(0);
    expect(after.results.statements[0]).toMatchObject({ n: 0, avg: null });
  });

  it('a viewer can read results but not create or answer', async () => {
    const { alice, bob } = await ctx();
    const id = (await alice('create_activity', { def: workshop })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    expect((await bob('create_activity', { def: workshop })).error).toMatch(/forbidden/);
    expect((await bob('respond_activity', { id, response: { ratings: [3] } })).error).toMatch(/forbidden/);
    expect((await bob('get_activity_results', { id })).error).toBeUndefined();
  });

  it('tool description names the kind', async () => {
    const { svc } = setup();
    await connectClient(svc, principal(), clients);
    const { tools } = await clients[clients.length - 1]!.listTools();
    expect(tools.find((t) => t.name === 'create_activity')!.description).toContain('scale (Scales)');
  });

  it('card height fits the statements; a given h is kept', async () => {
    const { alice, record } = await ctx();
    const h = async (def: object, extra: object = {}) => record((await alice('create_activity', { def, ...extra })).data.activity.id).props.h;
    const six = { ...workshop, statements: ['A', 'B', 'C', 'D', 'E', 'F'] };
    expect(await h(workshop)).toBe(360);
    expect(await h({ ...workshop, statements: ['A', 'B', 'C', 'D', 'E'] })).toBe(512);
    expect(await h(six)).toBe(584);
    // Empty texts are dropped before sizing.
    expect(await h({ ...six, statements: ['A', 'B', '', '', '', ''] })).toBe(360);
    expect(await h(six, { h: 300 })).toBe(300);
  });
});

describe('scale in scripts', () => {
  it('typings name the kind; a script creates a scale card from plain input', async () => {
    const { BOARD_API_DTS } = await import('../src/codemode/typings.js');
    expect(BOARD_API_DTS).toContain("kind:'scale'");
    const { svc, doc } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const r = await alice('run_board_script', { code: "return board.createActivity({ kind: 'scale', title: 'Rate', statements: ['A', 'B'], preset: 'stars' })" });
    expect(r.error).toBeUndefined();
    const id = r.data.result as string;
    const def = doc.getMap<any>('records').get(id).toJSON().props.def;
    expect(def).toMatchObject({ kind: 'scale', style: 'stars', steps: 5 });
    expect(def.statements).toHaveLength(2);
  });
});

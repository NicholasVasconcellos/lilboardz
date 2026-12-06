import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, openKind, openSend } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(openKind, {
  def: { kind: 'open', title: 'What slowed us down?', maxPerPerson: 3 },
  // Text goes through cleanAnswer ("a\nb" is accepted as "a b"); these stay invalid.
  badResponses: [null, { text: '' }, { text: '\u0007' }, { pick: 1 }, { text: 'x', extra: 1 }],
  // The harness gives every participant the same item id; duplicate ids count once.
  expectResults: (r) => expect(r.total).toBe(1),
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function ctx() {
  const base = setup();
  const alice = await connectClient(base.svc, principal('alice'), clients);
  const carol = await connectClient(base.svc, principal('carol'), clients);
  const collab = new CollabDoc(base.doc);
  const phones = () => new EngageDoc(base.backend.engageDocs.get(collab.engage()!.engageId)!, 'phones');
  const card = async (def: Record<string, unknown> = {}) => {
    const r = await alice('create_activity', { def: { kind: 'open', title: 'What slowed us down?', ...def }, x: 0, y: 0 });
    expect(r.error).toBeUndefined();
    const id = r.data.activity.id as string;
    expect((await alice('activity', { id, action: 'start' })).error).toBeUndefined();
    return id;
  };
  return { ...base, alice, carol, phones, card };
}

describe('open-ended via MCP', () => {
  it('create fills defaults; bad defs are refused', async () => {
    const { alice } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'open', title: 'Q?' } });
    expect(r.data.activity).toMatchObject({ kind: 'open', state: 'draft' });
    const got = await alice('get_activity_results', { id: r.data.activity.id });
    expect(got.data.def).toMatchObject({ maxPerPerson: 3, layout: 'grid', sort: 'newest', likes: false, color: 'yellow', anonymous: true });
    expect((await alice('create_activity', { def: { kind: 'open', title: 'Q', maxPerPerson: 11 } })).error).toMatch(/maxPerPerson|invalid_input/);
    expect((await alice('create_activity', { def: { kind: 'open', title: '' } })).error).toMatch(/title|invalid_input/);
  });

  it('respond text: answerId and remaining; limit, duplicate and empty fail; control chars cleaned', async () => {
    const { alice, card } = await ctx();
    const id = await card({ maxPerPerson: 2 });
    const a = await alice('respond_activity', { id, response: { kind: 'open', text: 'Too many\u0007 meetings' } });
    expect(a.data).toMatchObject({ accepted: true, text: 'Too many meetings', yourAnswers: 1, remaining: 1 });
    expect(a.data.answerId).toMatch(/^[A-Za-z0-9]{16}$/);
    expect((await alice('respond_activity', { id, response: { text: 'too many MEETINGS' } })).error).toMatch(/invalid_input.*already/);
    expect((await alice('respond_activity', { id, response: { text: '\u0007' } })).error).toMatch(/invalid_input/);
    await alice('respond_activity', { id, response: { text: 'Flaky tests' } });
    expect((await alice('respond_activity', { id, response: { text: 'third' } })).error).toMatch(/invalid_input.*only 2/);
  });

  it('respond with itemId keeps the guards: limit, duplicate, reused id; retract of a hidden answer fails', async () => {
    const { alice, card } = await ctx();
    const id = await card({ maxPerPerson: 2 });
    expect((await alice('respond_activity', { id, response: { text: 'one' }, itemId: 'itemAAA1' })).data).toMatchObject({ answerId: 'itemAAA1', remaining: 1 });
    expect((await alice('respond_activity', { id, response: { text: 'ONE' }, itemId: 'itemAAA2' })).error).toMatch(/invalid_input.*already/);
    expect((await alice('respond_activity', { id, response: { text: 'other' }, itemId: 'itemAAA1' })).error).toMatch(/invalid_input.*bad answer id/);
    await alice('respond_activity', { id, response: { text: 'two' }, itemId: 'itemAAA2' });
    expect((await alice('respond_activity', { id, response: { text: 'three' }, itemId: 'itemAAA3' })).error).toMatch(/invalid_input.*only 2/);
    await alice('activity', { id, action: 'kind_op', payload: { op: 'hide_answer', answerId: 'itemAAA1' } });
    expect((await alice('respond_activity', { id, retract: true, itemId: 'itemAAA1' })).error).toMatch(/invalid_input.*hidden/);
    expect((await alice('respond_activity', { id, retract: true, itemId: 'itemAAA2' })).data).toMatchObject({ yourAnswers: 1 });
    expect((await alice('respond_activity', { id, retract: true })).error).toMatch(/invalid_input.*itemId is required/);
  });

  it('live results and rows agree while answers are hidden from the audience', async () => {
    const { alice, card, phones } = await ctx();
    const id = await card();
    openSend(phones(), id, 'p1', 'visible to facilitator');
    await alice('activity', { id, action: 'hide_results' });
    const r = await alice('get_activity_results', { id });
    expect(r.data.results.answers.map((a: any) => a.text)).toEqual(['visible to facilitator']);
    expect(r.data.rows).toEqual([{ text: 'visible to facilitator' }]);
  });

  it('remove own works, another person\'s fails; like counts, own and likes-off fail', async () => {
    const { alice, carol, card } = await ctx();
    const id = await card({ likes: true });
    const mine = (await alice('respond_activity', { id, response: { text: 'mine' } })).data.answerId;
    expect((await carol('respond_activity', { id, response: { remove: mine } })).error).toMatch(/not yours/);
    expect((await alice('respond_activity', { id, response: { like: mine } })).error).toMatch(/own/);
    expect((await carol('respond_activity', { id, response: { like: mine } })).data).toMatchObject({ on: true, yourLikes: 1 });
    const res = await alice('get_activity_results', { id });
    expect(res.data.results.answers[0]).toMatchObject({ text: 'mine', likes: 1, yours: true });
    expect((await alice('respond_activity', { id, response: { remove: mine } })).data).toMatchObject({ yourAnswers: 0 });
    const off = await card();
    const x = (await alice('respond_activity', { id: off, response: { text: 'x' } })).data.answerId;
    expect((await carol('respond_activity', { id: off, response: { like: x } })).error).toMatch(/likes are off/);
  });

  it('results: newest first, untrusted note, no participant keys; names only when not anonymous', async () => {
    const { alice, card, phones } = await ctx();
    const id = await card({ anonymous: false });
    const e = phones();
    openSend(e, id, 'phoneA', 'older', { name: 'Ana' }, { now: 1000 });
    openSend(e, id, 'phoneB', 'newer', { name: 'Bo' }, { now: 2000 });
    const r = await alice('get_activity_results', { id });
    expect(r.data.results.answers.map((a: any) => [a.text, a.name])).toEqual([['newer', 'Bo'], ['older', 'Ana']]);
    expect(r.data.note).toMatch(/user content/);
    expect(JSON.stringify(r.data)).not.toContain('phoneA');
    const anon = await card();
    openSend(e, anon, 'phoneA', 'x', { name: 'Ana' });
    expect(JSON.stringify((await alice('get_activity_results', { id: anon })).data.results)).not.toContain('Ana');
  });

  it('kind_op hide_answer / show_answer; wrong kind fails', async () => {
    const { alice, card, phones, doc } = await ctx();
    const id = await card();
    const e = phones();
    const spam = openSend(e, id, 'p1', 'buy cheap watches').answerId;
    openSend(e, id, 'p2', 'Flaky tests');
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'hide_answer', answerId: spam } })).error).toBeUndefined();
    let r = await alice('get_activity_results', { id });
    expect(r.data.results).toMatchObject({ total: 1, hidden: 1 });
    expect(r.data.results.answers.find((a: any) => a.id === spam)).toMatchObject({ hidden: true });
    expect(JSON.stringify(doc.getMap<any>('records').get(id).toJSON().results)).not.toContain('watches');
    await alice('activity', { id, action: 'kind_op', payload: { op: 'show_answer', answerId: spam } });
    r = await alice('get_activity_results', { id });
    expect(r.data.results).toMatchObject({ total: 2, hidden: 0 });
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'pin' } })).error).toMatch(/invalid_input/);
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'hide_answer', answerId: 'nosuchanswer0000' } })).error).toMatch(/invalid_input.*no such answer/);
  });

  it('hide results: board snapshot has no answer text; stop then export makes one sticky per visible answer', async () => {
    const { alice, card, phones, doc } = await ctx();
    const id = await card();
    const e = phones();
    const ids = ['one', 'two', 'three'].map((t, i) => openSend(e, id, `p${i}`, t).answerId);
    await alice('activity', { id, action: 'hide_results' });
    await alice('get_activity_results', { id });
    const rec = () => doc.getMap<any>('records').get(id).toJSON();
    expect(JSON.stringify(rec().results)).not.toContain('three');
    await alice('activity', { id, action: 'show_results' });
    await alice('activity', { id, action: 'stop' });
    await alice('activity', { id, action: 'kind_op', payload: { op: 'hide_answer', answerId: ids[0] } });
    const ex = await alice('activity', { id, action: 'export_stickies' });
    expect(ex.data.exported.stickies).toBe(2);
    const store = new BoardStore(doc);
    const texts = store.children(ex.data.exported.frameId).map((s) => (s.props as { text: string }).text).sort();
    expect(texts).toEqual(['three', 'two']);
    const reset = await alice('activity', { id, action: 'reset' });
    expect(reset.data.activity).toMatchObject({ state: 'draft', respondents: 0 });
  });

  it('without a session, results come from the board snapshot', async () => {
    const { alice, card, phones } = await ctx();
    const id = await card();
    openSend(phones(), id, 'p1', 'kept');
    await alice('activity', { id, action: 'stop' });
    await alice('get_activity_results', { id });
    await alice('engage_session', { action: 'end' });
    const r = await alice('get_activity_results', { id });
    expect(r.data.results.answers.map((a: any) => a.text)).toEqual(['kept']);
    expect(r.data.rows).toEqual([{ text: 'kept' }]);
  });

  it('script typings describe the open def and results; scripts can create the card', async () => {
    expect(BOARD_API_DTS).toContain("kind:'open'");
    expect(BOARD_API_DTS).toContain('type OpenResults');
    const { alice } = await ctx();
    const r = await alice('run_board_script', { code: "return board.activity(board.createActivity({kind:'open',title:'Ideas?',likes:true}))" });
    expect(r.error).toBeUndefined();
    expect(JSON.stringify(r.data)).toContain('"kind":"open"');
  });
});

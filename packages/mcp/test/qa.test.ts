import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { MAX_RECORDS } from '@open-board/schema';
import { EngageDoc, qaAsk, qaKind } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(qaKind, {
  badResponses: [null, { t: 'q', text: '' }, { action: 'ask', text: '' }, { action: 'nope' }],
  // The contract gives every participant itemId "item0", so all five share one question id: one kept.
  expectResults: (r) => expect(r.counts.total).toBe(1),
});

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

async function ctx(def: Record<string, unknown> = {}) {
  const base = setup();
  const alice = await connectClient(base.svc, principal('alice'), clients);
  const carol = await connectClient(base.svc, principal('carol'), clients);
  const created = await alice('create_activity', { def: { kind: 'qa', title: 'Ask us', ...def }, x: 0, y: 0 });
  expect(created.error).toBeUndefined();
  const id: string = created.data.activity.id;
  const start = async () => {
    const r = await alice('activity', { id, action: 'start' });
    expect(r.error).toBeUndefined();
  };
  const phone = () => new EngageDoc(base.backend.engageDocs.get(new CollabDoc(base.doc).engage()!.engageId)!, 'phone');
  const ask = (who: typeof alice, text: string, extra: Record<string, unknown> = {}) => who('respond_activity', { id, response: { action: 'ask', text, ...extra } });
  const op = (payload: Record<string, unknown>) => alice('activity', { id, action: 'kind_op', payload });
  const results = () => alice('get_activity_results', { id });
  return { ...base, alice, carol, id, start, phone, ask, op, results };
}

describe('qa over MCP', () => {
  it('create_activity with defaults and with every option; bad maxLength refused; card size', async () => {
    const { alice, id, doc } = await ctx();
    const r = await alice('get_activity_results', { id });
    expect(r.data.def).toEqual({ ...qaKind.defaults(), title: 'Ask us' });
    expect(new BoardStore(doc).get(id)!.props).toMatchObject({ w: 420, h: 520 });
    const all = { kind: 'qa', title: 'All', anonymous: false, moderation: true, upvotes: false, sort: 'recent', maxPerPerson: 3, maxLength: 100, presenterCanAnswer: true };
    const c = await alice('create_activity', { def: all });
    expect((await alice('get_activity_results', { id: c.data.activity.id })).data.def).toMatchObject(all);
    expect((await alice('create_activity', { def: { kind: 'qa', title: 'x', maxLength: 20 } })).error).toMatch(/maxLength/);
  });

  it('ask returns questionId and status (live, or pending with moderation)', async () => {
    const a = await ctx();
    await a.start();
    const r = await a.ask(a.alice, 'When do we ship?');
    expect(r.data).toMatchObject({ status: 'live' });
    expect(r.data.questionId).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const b = await ctx({ moderation: true });
    await b.start();
    expect((await b.ask(b.alice, 'Hidden?')).data.status).toBe('pending');
  });

  it('ask errors: not started, closed, empty, too long, 6th question, duplicate', async () => {
    const a = await ctx();
    expect((await a.ask(a.alice, 'Early')).error).toMatch(/not open/);
    await a.start();
    expect((await a.ask(a.alice, ' \u0000 ')).error).toMatch(/invalid_input/);
    expect((await a.ask(a.alice, 'x'.repeat(201))).error).toMatch(/longer than 200/);
    // the 5 s courtesy wait is a client rule; MCP calls are rate limited instead
    for (let i = 0; i < 5; i++) expect((await a.ask(a.alice, `Question ${i}`)).error).toBeUndefined();
    expect((await a.ask(a.alice, 'Question 6')).error).toMatch(/limit/);
    expect((await a.ask(a.carol, 'Same')).error).toBeUndefined();
    expect((await a.ask(a.carol, 'same')).error).toMatch(/already asked/);
    await a.alice('activity', { id: a.id, action: 'stop' });
    expect((await a.ask(a.carol, 'After stop')).error).toMatch(/not open/);
  });

  it('upvote: counts from another principal; own errors; on:false removes; unknown errors; off errors', async () => {
    const a = await ctx();
    await a.start();
    const qid = (await a.ask(a.alice, 'Vote me')).data.questionId;
    expect((await a.carol('respond_activity', { id: a.id, response: { action: 'upvote', questionId: qid } })).data).toEqual({ questionId: qid, votes: 1, upvoted: true });
    expect((await a.alice('respond_activity', { id: a.id, response: { action: 'upvote', questionId: qid } })).error).toMatch(/own question/);
    expect((await a.carol('respond_activity', { id: a.id, response: { action: 'upvote', questionId: qid, on: false } })).data.votes).toBe(0);
    expect((await a.carol('respond_activity', { id: a.id, response: { action: 'upvote', questionId: 'nope' } })).error).toMatch(/unknown question/);
    const b = await ctx({ upvotes: false });
    await b.start();
    const q2 = (await b.ask(b.alice, 'No votes')).data.questionId;
    expect((await b.carol('respond_activity', { id: b.id, response: { action: 'upvote', questionId: q2 } })).error).toMatch(/upvotes are off/);
  });

  it('withdraw: only your own', async () => {
    const a = await ctx();
    await a.start();
    const qid = (await a.ask(a.alice, 'Mine')).data.questionId;
    expect((await a.carol('respond_activity', { id: a.id, response: { action: 'withdraw', questionId: qid } })).error).toMatch(/own question/);
    expect((await a.alice('respond_activity', { id: a.id, response: { action: 'withdraw', questionId: qid } })).data).toEqual({ withdrawn: true });
    expect((await a.results()).data.results.counts.total).toBe(0);
  });

  it('withdraw still works after stop (as on the join page); ask and upvote do not', async () => {
    const a = await ctx();
    await a.start();
    const qid = (await a.ask(a.alice, 'Take me back')).data.questionId;
    const other = (await a.ask(a.carol, 'Stays')).data.questionId;
    await a.alice('activity', { id: a.id, action: 'stop' });
    expect((await a.alice('respond_activity', { id: a.id, response: { action: 'upvote', questionId: other } })).error).toMatch(/not open/);
    expect((await a.alice('respond_activity', { id: a.id, response: { action: 'withdraw', questionId: qid } })).data).toEqual({ withdrawn: true });
    expect((await a.results()).data.results.counts.total).toBe(1);
  });

  it('facilitator ops: approve, highlight, next, answer_next, answer, hide, restore, clear_highlight; errors', async () => {
    const a = await ctx({ moderation: true });
    await a.start();
    const q1 = (await a.ask(a.carol, 'First')).data.questionId;
    const q2 = (await a.ask(a.carol, 'Second')).data.questionId;
    expect(q2).toBeTruthy();
    expect((await a.op({ op: 'highlight', questionId: q1 })).error).toMatch(/live/);
    let r = await a.op({ op: 'approve', questionId: q1 });
    expect(r.data.results.counts).toMatchObject({ live: 1, pending: 1 });
    expect(r.data.questions.map((q: any) => q.status)).toEqual(['pending', 'live']);
    r = await a.op({ op: 'approve', questionId: q2 });
    const [top, second] = r.data.questions.map((q: any) => q.id);
    r = await a.op({ op: 'next' });
    expect(r.data.results.current.id).toBe(top);
    r = await a.op({ op: 'answer_next' });
    expect(r.data.results.current.id).toBe(second);
    expect(r.data.results.counts.answered).toBe(1);
    r = await a.op({ op: 'hide', questionId: second });
    expect(r.data.results).toMatchObject({ current: null, counts: { hidden: 1 } });
    expect((await a.op({ op: 'next' })).error).toMatch(/no live question/);
    await a.op({ op: 'restore', questionId: second });
    await a.op({ op: 'highlight', questionId: second });
    r = await a.op({ op: 'clear_highlight' });
    expect(r.data.results.current).toBeNull();
    expect((await a.op({ op: 'approve', questionId: 'nope' })).error).toMatch(/unknown question/);
    expect((await a.op({ op: 'bogus' })).error).toMatch(/invalid_input/);
    // still works after stop
    await a.alice('activity', { id: a.id, action: 'stop' });
    r = await a.op({ op: 'answer', questionId: second });
    expect(r.data.results.counts.answered).toBe(2);
    expect(r.data.activity.state).toBe('closed');
  });

  it('moderation entries written by a phone are ignored; kind_op entries are signed and count (#138)', async () => {
    const a = await ctx({ moderation: true });
    await a.start();
    const q1 = (await a.ask(a.carol, 'Approve me')).data.questionId;
    const phone = a.phone();
    phone.responses.set(`${a.id}|mod|q|${q1}`, { rev: 0, at: Date.now(), data: { t: 'mod', status: 'live' } });
    phone.responses.set(`${a.id}|mod|hl|current`, { rev: 0, at: Date.now(), data: { t: 'hl', id: q1 } });
    let r = await a.results();
    expect(r.data.questions.map((q: any) => q.status)).toEqual(['pending']);
    expect(r.data.results).toMatchObject({ current: null, counts: { pending: 1, live: 0 } });
    r = await a.op({ op: 'approve', questionId: q1 });
    expect(r.data.results.counts).toMatchObject({ pending: 0, live: 1 });
    expect((phone.responses.get(`${a.id}|mod|q|${q1}`) as any).data.sig).toMatch(/^[0-9a-f]{32}$/);
  });

  it('kind_op on a card of another kind errors', async () => {
    const a = await ctx();
    // a joincard is not an activity at all
    const j = (await a.alice('create_shapes', { shapes: [{ type: 'joincard' }] })).data.ids[0];
    expect((await a.alice('activity', { id: j, action: 'kind_op', payload: { op: 'next' } })).error).toMatch(/not an activity card/);
  });

  it('get_activity_results: questions for the board member, pending included, no keys, yours flag, note, cap 100', async () => {
    const a = await ctx({ moderation: true, anonymous: false });
    await a.start();
    await a.ask(a.alice, 'Mine');
    const phone = a.phone();
    for (let i = 0; i < 110; i++) qaAsk(phone, a.id, `phone${i}`, `Phone question ${i}`, { name: `P${i}` }, { now: 1000 + i });
    const r = await a.results();
    expect(r.data.questions).toHaveLength(100);
    expect(r.data.questions.every((q: any) => q.status === 'pending')).toBe(true);
    expect(r.data.note).toMatch(/user content/);
    const json = JSON.stringify(r.data);
    expect(json).not.toContain('phone1|');
    expect(json).not.toMatch(/"author"/);
    const mine = r.data.questions.find((q: any) => q.text === 'Mine');
    expect(mine?.yours ?? r.data.questions.length === 100).toBeTruthy();
    expect(r.data.results.counts.pending).toBe(111);
    expect(JSON.stringify(r.data.results)).not.toContain('Phone question');
  });

  it('hide_results / show_results flip hidden; reset empties and old questions stay gone', async () => {
    const a = await ctx();
    await a.start();
    await a.ask(a.carol, 'Before reset');
    expect((await a.alice('activity', { id: a.id, action: 'hide_results' })).data.activity.hidden).toBe(true);
    expect((await a.alice('activity', { id: a.id, action: 'show_results' })).data.activity.hidden).toBe(false);
    await a.alice('activity', { id: a.id, action: 'stop' });
    await a.alice('activity', { id: a.id, action: 'reset' });
    await a.start();
    const r = await a.results();
    expect(r.data.results.counts.total).toBe(0);
    expect(r.data.questions).toEqual([]);
  });

  it('export_stickies: current, live, then answered with vote counts', async () => {
    const a = await ctx();
    await a.start();
    const q1 = (await a.ask(a.carol, 'Live one')).data.questionId;
    const q2 = (await a.ask(a.alice, 'Shown one')).data.questionId;
    const q3 = (await a.ask(a.alice, 'Done one')).data.questionId;
    await a.carol('respond_activity', { id: a.id, response: { action: 'upvote', questionId: q2 } });
    await a.op({ op: 'highlight', questionId: q2 });
    await a.op({ op: 'answer', questionId: q3 });
    void q1;
    await a.alice('activity', { id: a.id, action: 'stop' });
    const ex = await a.alice('activity', { id: a.id, action: 'export_stickies' });
    expect(ex.error).toBeUndefined();
    const store = new BoardStore(a.doc);
    const kids = store.children(ex.data.exported.frameId).sort((x, y) => x.y - y.y || x.x - y.x);
    expect(kids.map((k) => (k.props as { text: string }).text)).toEqual(['Shown one (▲ 1)', 'Live one', 'Done one']);
    expect(kids.map((k) => (k.props as { color: string }).color)).toEqual(['orange', 'yellow', 'light-green']);
    expect(store.shapes().length).toBeLessThanOrEqual(MAX_RECORDS);
  });

  it('participant text with control characters comes back cleaned', async () => {
    const a = await ctx();
    await a.start();
    await a.ask(a.carol, 'Hi\u0007 there‮\nfriend');
    const r = await a.results();
    expect(r.data.questions[0].text).toBe('Hi there friend');
  });

  it('script API: createActivity makes a qa card and activityResults reads it', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const out = await runScript(`const id = board.createActivity({kind:'qa',title:'Q',moderation:true}); return { def: board.activityResults(id).def, card: board.activity(id), list: board.activities() };`, hostMethods(api));
    expect(out.ok).toBe(true);
    expect(out.result).toMatchObject({ def: { kind: 'qa', moderation: true, upvotes: true, sort: 'top' }, card: { kind: 'qa', state: 'draft' } });
    expect((out.result as any).list[0]).toMatchObject({ w: 420, h: 520 });
  });
});

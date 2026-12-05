import { describe, it, expect, afterAll } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, wordcloudKind } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(wordcloudKind, {
  badResponses: [{ words: ['a', 'A!'] }, { words: ['...'] }, { words: ['a', 'b', 'c', 'd'] }, { words: [5] }, { words: 'x' }, null],
  expectResults: (results, rows) => {
    expect(results.words[0]).toMatchObject({ key: 'focus' });
    expect(rows[0]).toMatchObject({ text: expect.stringMatching(/^focus$/i), value: expect.any(Number) });
  },
});

describe('word cloud over MCP', () => {
  const clients: Client[] = [];
  afterAll(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

  async function started(def: Record<string, unknown> = {}) {
    const env = setup();
    const alice = await connectClient(env.svc, principal('alice'), clients);
    const carol = await connectClient(env.svc, principal('carol'), clients);
    const c = await alice('create_activity', { def: { kind: 'wordcloud', title: 'One word for this sprint?', ...def }, x: 0, y: 0 });
    expect(c.error).toBeUndefined();
    const id: string = c.data.activity.id;
    return { ...env, alice, carol, id };
  }

  it('kind_op def ops cost one rate token per call', async () => {
    const env = setup({ callsPerMinute: 3 });
    const alice = await connectClient(env.svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: { kind: 'wordcloud', title: 'One word?' }, x: 0, y: 0 })).data.activity.id;
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['a'] } })).error).toBeUndefined();
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'unhide', words: ['a'] } })).error).toBeUndefined();
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['b'] } })).error).toMatch(/rate_limited/);
  });

  it('create: defaults and settings; rejects bad settings', async () => {
    const { alice, id } = await started({ maxPerPerson: 2 });
    const r = await alice('get_activity_results', { id });
    expect(r.data.def).toMatchObject({ kind: 'wordcloud', maxPerPerson: 2, maxWords: 50, hidden: [], merges: [] });
    expect((await alice('create_activity', { def: { kind: 'wordcloud', title: 'x', maxPerPerson: 11 } })).error).toMatch(/invalid_input|Invalid/);
    expect((await alice('create_activity', { def: { kind: 'wordcloud', title: '' } })).error).toMatch(/invalid_input|Invalid/);
  });

  it('respond, replace, results order; refusals; activity not open', async () => {
    const { alice, carol, id } = await started({ maxPerPerson: 2 });
    expect((await alice('respond_activity', { id, response: { words: ['Focus'] } })).error).toMatch(/not open/);
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { words: ['Focus', 'team work'] } });
    await carol('respond_activity', { id, response: { words: ['focus!', 'tired'] } });
    let r = await alice('get_activity_results', { id });
    expect(r.data.results.words.map((w: any) => [w.key, w.count])).toEqual([['focus', 2], ['team work', 1], ['tired', 1]]);
    expect(r.data.results.respondents).toBe(2);
    expect(r.data.note).toMatch(/user content/);
    // respond again replaces
    await alice('respond_activity', { id, response: { words: ['calm'] } });
    r = await alice('get_activity_results', { id });
    expect(r.data.results.words.map((w: any) => w.key)).toEqual(['calm', 'focus', 'tired']);
    for (const bad of [{ words: ['...'] }, { words: ['a', 'A'] }, { words: ['a', 'b', 'c'] }]) {
      expect((await alice('respond_activity', { id, response: bad })).error, JSON.stringify(bad)).toMatch(/invalid_input/);
    }
  });

  it('kind_op hide / unhide / merge / unmerge change results; caps; undo; works on drafts', async () => {
    const { alice, carol, id, doc, backend } = await started();
    // draft: hide before the word arrives
    const h = await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['XYZ!'] } });
    expect(h.error).toBeUndefined();
    expect((new BoardStore(doc).get(id)!.props as any).def).toMatchObject({ hidden: ['xyz'] });
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { words: ['xyz', 'team work'] } });
    await carol('respond_activity', { id, response: { words: ['teamwork'] } });
    let words = async () => (await alice('get_activity_results', { id })).data.results.words.map((w: any) => [w.key, w.count]);
    expect(await words()).toEqual([['team work', 1], ['teamwork', 1]]);
    await alice('activity', { id, action: 'kind_op', payload: { op: 'merge', from: ['Team Work'], into: 'teamwork' } });
    expect(await words()).toEqual([['teamwork', 2]]);
    await alice('activity', { id, action: 'kind_op', payload: { op: 'unmerge', words: ['team work'] } });
    await alice('activity', { id, action: 'kind_op', payload: { op: 'unhide', words: ['xyz'] } });
    expect(await words()).toEqual([['team work', 1], ['teamwork', 1], ['xyz', 1]]);
    // the published def follows (participants filter locally)
    const link = new CollabDoc(doc).engage()!;
    await alice('activity', { id, action: 'kind_op', payload: { op: 'merge', from: ['team work'], into: 'teamwork' } });
    const pub = new EngageDoc(backend.engageDocs.get(link.engageId)!).activity(id)!;
    expect(pub.def).toMatchObject({ merges: [{ from: 'team work', into: 'teamwork' }], hidden: [] });
    await alice('activity', { id, action: 'kind_op', payload: { op: 'unmerge', words: ['team work'] } });
    // undo reverts the last op
    await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['xyz'] } });
    expect(await words()).toEqual([['team work', 1], ['teamwork', 1]]);
    expect((await alice('undo_last_change', {})).error).toBeUndefined();
    expect((new BoardStore(doc).get(id)!.props as any).def).toMatchObject({ hidden: [] });
    // bad ops
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'explode' } })).error).toMatch(/invalid_input/);
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['...'] } })).error).toMatch(/invalid_input/);
  });

  it('caps: hiding more than 200 words is refused', async () => {
    const { alice, id } = await started();
    for (let i = 0; i < 10; i++) {
      const r = await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: Array.from({ length: 20 }, (_, j) => `w${i}-${j}`) } });
      expect(r.error).toBeUndefined();
    }
    expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['one more'] } })).error).toMatch(/invalid_input.*200/);
  });

  it('reset clears results and keeps hidden; export makes word (n) stickies within maxWords', async () => {
    const { alice, carol, id, doc, backend } = await started({ maxWords: 10 });
    await alice('activity', { id, action: 'kind_op', payload: { op: 'hide', words: ['bad'] } });
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { words: ['a', 'b', 'bad'] } });
    await carol('respond_activity', { id, response: { words: ['a'] } });
    const link = new CollabDoc(doc).engage()!;
    const engage = new EngageDoc(backend.engageDocs.get(link.engageId)!, 'phones');
    for (let i = 0; i < 12; i++) engage.respond(id, `phone${i}`, { words: [`w${i}`] });
    await alice('activity', { id, action: 'stop' });
    const ex = await alice('activity', { id, action: 'export_stickies' });
    expect(ex.error).toBeUndefined();
    const store = new BoardStore(doc);
    const texts = store.children(ex.data.exported.frameId).map((s) => (s.props as { text?: string }).text);
    expect(texts.length).toBe(10);
    expect(texts[0]).toBe('a (2)');
    expect(texts).not.toContain('bad');
    const reset = await alice('activity', { id, action: 'reset' });
    expect(reset.data.activity).toMatchObject({ state: 'draft', respondents: 0 });
    expect((store.get(id)!.props as any).def).toMatchObject({ hidden: ['bad'] });
  });

  it('raw responses only when not anonymous', async () => {
    const { alice, id } = await started({ anonymous: false });
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { words: ['hi'] } });
    const r = await alice('get_activity_results', { id, includeResponses: true });
    expect(r.data.responses[0]).toMatchObject({ participant: 'p1', data: { words: ['hi'] } });
    const anon = await started();
    await anon.alice('activity', { id: anon.id, action: 'start' });
    expect((await anon.alice('get_activity_results', { id: anon.id, includeResponses: true })).data.responsesNote).toMatch(/anonymous/);
  });

  it('script: create a word cloud and hide a word', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const r = await runScript(`
      const id = board.createActivity({ kind: 'wordcloud', title: 'Mood?' }, { x: 0, y: 0 });
      const def = board.activityKindOp(id, { op: 'hide', words: ['Meh'] });
      return { id, def };
    `, hostMethods(api));
    expect(r.ok).toBe(true);
    expect((r.result as any).def).toMatchObject({ kind: 'wordcloud', hidden: ['meh'] });
    const bad = await runScript(`return board.activityKindOp(board.createActivity({ kind: 'wordcloud', title: 'x' }), { op: 'nope' })`, hostMethods(api));
    expect(bad.ok).toBe(false);
  });
});

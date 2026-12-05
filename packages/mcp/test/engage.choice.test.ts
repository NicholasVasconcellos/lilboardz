/** MCP parity for the multiple choice activity (plan 02, section 6). */
import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, choiceKind } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

const lunch = { kind: 'choice', title: 'Where do we eat?', options: ['Pizza', 'Salad', 'Tacos'] };

describe('choice over MCP', () => {
  it('create fills defaults and accepts plain option strings', async () => {
    const { svc } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const r = await alice('create_activity', { def: lunch, x: 0, y: 0 });
    expect(r.error).toBeUndefined();
    const res = await alice('get_activity_results', { id: r.data.activity.id });
    expect(res.data.def).toMatchObject({
      kind: 'choice', options: [{ text: 'Pizza' }, { text: 'Salad' }, { text: 'Tacos' }],
      maxVotes: 1, showAs: 'count', chart: 'bars', anonymous: true,
    });
  });

  it('create refuses too few or too many options and maxVotes over 20', async () => {
    const { svc } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    for (const def of [
      { ...lunch, options: ['Only'] },
      { ...lunch, options: ['a', '   '] },
      { ...lunch, options: Array.from({ length: 13 }, (_, i) => `o${i}`) },
      { ...lunch, maxVotes: 21 },
    ]) {
      const r = await alice('create_activity', { def });
      expect(r.error, JSON.stringify(def)).toMatch(/invalid_input|option|Invalid|too/i);
    }
  });

  it('answers, results with percent, errors, retract, names, hide, reset', async () => {
    const { svc, doc, backend } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: { ...lunch, maxVotes: 2, anonymous: false } })).data.activity.id;
    await alice('activity', { id, action: 'start' });

    // errors: out of range, repeat, over the limit, empty
    for (const [picks, msg] of [[[3], /0 to 2/], [[1, 1], /once/], [[0, 1, 2], /only 2 picks/], [[], /invalid_input/]] as const) {
      const r = await alice('respond_activity', { id, response: { picks } });
      expect(r.error, JSON.stringify(picks)).toMatch(msg);
    }

    expect((await alice('respond_activity', { id, response: { picks: [0, 2] } })).data).toEqual({ accepted: true, respondents: 1 });
    const link = new CollabDoc(doc).engage()!;
    const phone = new EngageDoc(backend.engageDocs.get(link.engageId)!, 'phone');
    phone.respond(id, 'phoneA', { picks: [1] }, { name: 'Ann' });

    const res = await alice('get_activity_results', { id, includeResponses: true });
    expect(res.data.results).toEqual({ respondents: 2, votes: 3, counts: [1, 1, 1], percents: [50, 50, 50] });
    expect(res.data.rows.map((r: { text: string }) => r.text)).toEqual(['Pizza · 1 (50%)', 'Salad · 1 (50%)', 'Tacos · 1 (50%)']);
    expect(res.data.responses).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Ann', data: { picks: [1] } })]));

    // retract removes our answer
    expect((await alice('respond_activity', { id, retract: true })).data).toEqual({ accepted: true, respondents: 1 });

    // hidden still returns results
    await alice('activity', { id, action: 'hide_results' });
    const hidden = await alice('get_activity_results', { id });
    expect(hidden.data.activity.hidden).toBe(true);
    expect(hidden.data.results.respondents).toBe(1);

    // export: one sticky per option
    await alice('activity', { id, action: 'stop' });
    const ex = await alice('activity', { id, action: 'export_stickies' });
    expect(ex.data.exported.stickies).toBe(3);
    const store = new BoardStore(doc);
    const texts = store.children(ex.data.exported.frameId).map((s) => (s.props as { text: string }).text).sort();
    expect(texts).toEqual(['Pizza · 0 (0%)', 'Salad · 1 (100%)', 'Tacos · 0 (0%)']);

    // reset empties
    await alice('activity', { id, action: 'reset' });
    expect((await alice('get_activity_results', { id })).data.activity).toMatchObject({ state: 'draft', respondents: 0 });
  });

  it('anonymous activities return no raw responses', async () => {
    const { svc } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: lunch })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    await alice('respond_activity', { id, response: { picks: [0] } });
    const res = await alice('get_activity_results', { id, includeResponses: true });
    expect(res.data.responses).toBeUndefined();
    expect(res.data.responsesNote).toMatch(/anonymous/);
  });

  it('the tool descriptions and script typings name the choice kind; poll stays', async () => {
    const { svc } = setup();
    const [a, b] = (await import('@modelcontextprotocol/client')).InMemoryTransport.createLinkedPair();
    const { buildServer } = await import('../src/tools.js');
    await buildServer(svc, principal('alice')).connect(b);
    const { Client } = await import('@modelcontextprotocol/client');
    const c = new Client({ name: 't', version: '1' });
    await c.connect(a);
    clients.push(c);
    const tools = (await c.listTools()).tools;
    expect(tools.find((t) => t.name === 'create_activity')!.description).toContain('choice (Multiple choice)');
    expect(tools.find((t) => t.name === 'poll')!.description).toContain('create_activity kind choice');
    expect(BOARD_API_DTS).toContain("kind 'choice'");
  });

  it('scripts create a choice activity and read its results', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const r = await runScript(`
      const id = board.createActivity({ kind: 'choice', title: 'Pick', options: ['A', { text: 'B' }], maxVotes: 2 });
      return board.activityResults(id);
    `, hostMethods(api));
    expect(r.ok).toBe(true);
    expect(r.result).toMatchObject({ activity: { kind: 'choice', state: 'draft' }, def: { options: [{ text: 'A' }, { text: 'B' }], maxVotes: 2 }, results: null });
  });
});

runKindContract(choiceKind, { badResponses: [{ picks: [3] }, { picks: [0, 0] }, { picks: [0, 1] }, { picks: [] }, { pick: 0 }, null] });

/** MCP parity for `quiz` and `leaderboard` (plan 08, sections 6 and 8). */
import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, quizKind } from '@open-board/schema/engage';
import { BoardStore } from '../src/board/store.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract } from './engage-harness.js';

runKindContract(quizKind, {
  badResponses: [{ option: 7 }, { option: 3 }, { option: -1 }, 'x', null],
  expectResults: (results) => {
    expect(results).toMatchObject({ revealed: false, scores: [] });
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
const Q = { kind: 'quiz', title: 'Largest planet?', options: ['Mars', 'Jupiter', 'Venus'], correct: [1], timeLimitSec: 20 };

describe('quiz over MCP', () => {
  it('create applies defaults and refuses bad quizzes', async () => {
    const { alice } = await ctx();
    const r = await alice('create_activity', { def: { kind: 'quiz', title: 'Q', options: ['a', 'b'], correct: [0] } });
    expect(r.error).toBeUndefined();
    const res = await alice('get_activity_results', { id: r.data.activity.id });
    expect(res.data.def).toMatchObject({ timeLimitSec: 30, speedBonus: true, reveal: 'manual', anonymous: false, options: [{ text: 'a' }, { text: 'b' }] });
    for (const bad of [
      { options: ['a'], correct: [0] },
      { options: ['a', 'b'], correct: [2] },
      { options: ['a', 'b'], correct: [0, 1] },
      { options: ['a', 'b'], correct: [0], timeLimitSec: 3 },
      { options: ['a', 'b'], correct: [] },
    ]) {
      const e = await alice('create_activity', { def: { kind: 'quiz', title: 'Q', ...bad } });
      expect(e.error, JSON.stringify(bad)).toMatch(/invalid_input|Invalid arguments/);
    }
  });

  it('start, answer, stop, reveal, scores; keys never returned', async () => {
    const { alice, carol, engageDoc, doc } = await ctx();
    const id = (await alice('create_activity', { def: Q })).data.activity.id;
    expect((await alice('activity', { id, action: 'start' })).error).toBeUndefined();
    // Phones never see the correct answer before the reveal.
    expect((engageDoc().activity(id)!.def as any).correct).toEqual([]);
    expect((await alice('respond_activity', { id, response: { option: 1 } })).data.accepted).toBe(true);
    expect((await alice('respond_activity', { id, response: { option: 0 } })).error).toMatch(/invalid_input.*cannot be changed/);
    expect((await carol('respond_activity', { id, response: { option: 0, elapsedMs: 3000 } })).data.accepted).toBe(true);
    expect((await alice('activity', { id, action: 'reveal' })).error).toMatch(/stop the activity first/);
    expect((await alice('activity', { id, action: 'stop' })).error).toBeUndefined();
    let res = (await alice('get_activity_results', { id })).data;
    expect(res.results).toMatchObject({ answered: 2, counts: [1, 1, 0], revealed: false, scores: [] });
    expect((await alice('activity', { id, action: 'reveal' })).error).toBeUndefined();
    expect((engageDoc().activity(id)!.def as any).correct).toEqual([1]);
    res = (await alice('get_activity_results', { id })).data;
    expect(res.results.correctCount).toBe(1);
    expect(res.results.scores[0]).toMatchObject({ correct: true, you: true });
    expect(res.results.scores[0].points).toBeGreaterThanOrEqual(500);
    expect(res.results.scores[1]).toMatchObject({ correct: false, points: 0, you: false });
    expect(JSON.stringify(res)).not.toMatch(/"key"/);
    expect(res.note).toMatch(/user content/);
    // Board reads (get_shape, scripts) don't return participant keys either.
    const shape = (await alice('get_shape', { id })).data.shape;
    expect(shape.results.data.scores).toHaveLength(2);
    expect(JSON.stringify(shape)).not.toMatch(/"key"/);
    const scripted = (await alice('run_board_script', { code: `return [board.get(${JSON.stringify(id)}), board.activityResults(${JSON.stringify(id)})];` })).data;
    expect(JSON.stringify(scripted)).toMatch(/"scores"/);
    expect(JSON.stringify(scripted)).not.toMatch(/"key"/);
    // A quiz runs again only after a reset.
    expect((await alice('activity', { id, action: 'start' })).error).toMatch(/reset it first/);
    expect((await alice('activity', { id, action: 'reset' })).error).toBeUndefined();
    expect((await alice('activity', { id, action: 'start' })).error).toBeUndefined();
    void doc;
  });

  it('reveal on a non-quiz is refused', async () => {
    const { alice } = await ctx();
    const id = (await alice('create_activity', { def: { kind: 'choice', title: 'x', options: ['a', 'b'] } })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    await alice('activity', { id, action: 'stop' });
    expect((await alice('activity', { id, action: 'reveal' })).error).toMatch(/invalid_input/);
  });

  it('an overdue timed quiz closes on the next engage call; late answers are refused', async () => {
    const { alice, engageDoc } = await ctx();
    const id = (await alice('create_activity', { def: { ...Q, timeLimitSec: 5, reveal: 'auto' } })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    void engageDoc;
    // 10 s pass on the wall clock.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 10_000);
      expect((await alice('respond_activity', { id, response: { option: 1 } })).error).toMatch(/not open/);
      const res = (await alice('get_activity_results', { id })).data;
      expect(res.activity.state).toBe('closed');
      expect(res.results.revealed).toBe(true);
      expect((engageDoc().activity(id)!.def as any).correct).toEqual([1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a participant rewriting openedAt neither closes the quiz early nor reveals it', async () => {
    const { alice, engageDoc } = await ctx();
    const id = (await alice('create_activity', { def: { ...Q, timeLimitSec: 5, reveal: 'auto' } })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const e = engageDoc();
    e.activitiesMap.set(id, { ...e.activity(id)!, openedAt: e.activity(id)!.openedAt - 60_000 });
    expect((await alice('respond_activity', { id, response: { option: 1 } })).data.accepted).toBe(true);
    const res = (await alice('get_activity_results', { id })).data;
    expect(res.activity.state).toBe('open');
    expect((engageDoc().activity(id)!.def as any).correct).toEqual([]);
  });

  it("a participant's revealed:true is put back; the answers stay on the board", async () => {
    const { alice, carol, engageDoc } = await ctx();
    const id = (await alice('create_activity', { def: Q })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    await carol('respond_activity', { id, response: { option: 1, elapsedMs: 1000 } });
    await alice('activity', { id, action: 'stop' });
    const e = engageDoc();
    e.activitiesMap.set(id, { ...e.activity(id)!, revealed: true });
    const res = (await alice('get_activity_results', { id })).data;
    expect(res.results).toMatchObject({ revealed: false, scores: [] });
    // Any write call runs the bridge, which republishes the redacted def.
    await alice('activity', { id, action: 'hide_results' });
    expect(engageDoc().activity(id)).toMatchObject({ revealed: false, def: { correct: [] } });
    // The facilitator's reveal sticks even if a participant flips the flag back.
    await alice('activity', { id, action: 'reveal' });
    e.activitiesMap.set(id, { ...engageDoc().activity(id)!, revealed: false });
    await alice('activity', { id, action: 'show_results' });
    expect(engageDoc().activity(id)).toMatchObject({ revealed: true, def: { correct: [1] } });
    expect((await alice('get_activity_results', { id })).data.results).toMatchObject({ revealed: true, correctCount: 1 });
  });

  it('quiz answers are final: retract is refused', async () => {
    const { alice } = await ctx();
    const id = (await alice('create_activity', { def: Q })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    expect((await alice('respond_activity', { id, response: { option: 0 } })).data.accepted).toBe(true);
    const r = await alice('respond_activity', { id, retract: true });
    expect(r.error).toMatch(/invalid_input.*final/);
    expect((await alice('respond_activity', { id, response: { option: 1 } })).error).toMatch(/invalid_input.*cannot be changed/);
  });

  it('starting another card or ending the session stops a quiz through the bridge (auto reveal)', async () => {
    const { alice, carol, engageDoc } = await ctx();
    const a = (await alice('create_activity', { def: { ...Q, reveal: 'auto' } })).data.activity.id;
    const b = (await alice('create_activity', { def: { ...Q, reveal: 'auto' } })).data.activity.id;
    await alice('activity', { id: a, action: 'start' });
    await carol('respond_activity', { id: a, response: { option: 1, elapsedMs: 1000 } });
    await alice('activity', { id: b, action: 'start' });
    expect(engageDoc().activity(a)).toMatchObject({ state: 'closed', revealed: true, def: { correct: [1] } });
    expect((await alice('get_activity_results', { id: a })).data.results).toMatchObject({ revealed: true, correctCount: 1 });
    await carol('respond_activity', { id: b, response: { option: 1, elapsedMs: 1000 } });
    const e = engageDoc();
    expect((await alice('engage_session', { action: 'end' })).error).toBeUndefined();
    expect(e.activity(b)).toMatchObject({ state: 'closed', revealed: true });
    expect((await alice('get_activity_results', { id: b })).data.results).toMatchObject({ revealed: true, correctCount: 1 });
  });

  it('leaderboard sums quizzes; reset and hide are refused; respond is refused', async () => {
    const { alice, carol } = await ctx();
    const q1 = (await alice('create_activity', { def: Q })).data.activity.id;
    const q2 = (await alice('create_activity', { def: { ...Q, correct: [0] } })).data.activity.id;
    const lb = (await alice('create_activity', { def: { kind: 'leaderboard' } })).data.activity.id;
    for (const [q, a, c] of [[q1, 1, 1], [q2, 0, 1]] as const) {
      await alice('activity', { id: q, action: 'start' });
      await alice('respond_activity', { id: q, response: { option: a, elapsedMs: 0 } });
      await carol('respond_activity', { id: q, response: { option: c, elapsedMs: 0 } });
      await alice('activity', { id: q, action: 'stop' });
      await alice('activity', { id: q, action: 'reveal' });
    }
    expect((await alice('activity', { id: lb, action: 'start' })).error).toBeUndefined();
    const res = (await alice('get_activity_results', { id: lb })).data;
    expect(res.def.title).toBe('Leaderboard');
    expect(res.results).toMatchObject({ quizzes: 2, players: 2 });
    expect(res.results.rows.map((r: any) => [r.rank, r.points, r.you])).toEqual([[1, 2000, true], [2, 1000, false]]);
    expect((await alice('respond_activity', { id: lb, response: {} })).error).toMatch(/invalid_input/);
    await alice('activity', { id: lb, action: 'stop' });
    expect((await alice('activity', { id: lb, action: 'reset' })).error).toMatch(/cannot be reset/);
    expect((await alice('activity', { id: lb, action: 'hide_results' })).error).toMatch(/invalid_input/);
  });

  it('leaderboard export_stickies: a frame of ranked stickies right of the card', async () => {
    const { alice, carol, doc } = await ctx();
    const q = (await alice('create_activity', { def: Q })).data.activity.id;
    const lb = (await alice('create_activity', { def: { kind: 'leaderboard' }, x: 0, y: 0 })).data.activity.id;
    await alice('activity', { id: q, action: 'start' });
    await alice('respond_activity', { id: q, response: { option: 1, elapsedMs: 0 } });
    await carol('respond_activity', { id: q, response: { option: 0, elapsedMs: 0 } });
    await alice('activity', { id: q, action: 'stop' });
    await alice('activity', { id: q, action: 'reveal' });
    await alice('activity', { id: lb, action: 'start' });
    await alice('activity', { id: lb, action: 'stop' });
    const ex = await alice('activity', { id: lb, action: 'export_stickies' });
    expect(ex.error).toBeUndefined();
    const store = new BoardStore(doc);
    const frame = store.get(ex.data.exported.frameId)!;
    expect(frame.type).toBe('frame');
    expect(frame.x).toBeGreaterThan(store.get(lb)!.x);
    const texts = store.children(frame.id).map((s) => String((s.props as { text?: unknown }).text ?? ''));
    expect(texts.length).toBe(ex.data.exported.stickies);
    expect(texts.length).toBeGreaterThanOrEqual(2);
    expect(texts.join('\n')).toMatch(/1000/);
  });

  it('read-only principals can read but not answer or reveal', async () => {
    const { alice, svc } = await ctx();
    const id = (await alice('create_activity', { def: Q })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const viewer = await connectClient(svc, principal('bob'), clients); // viewer on b1
    expect((await viewer('get_activity_results', { id })).error).toBeUndefined();
    expect((await viewer('respond_activity', { id, response: { option: 1 } })).error).toBeDefined();
    expect((await viewer('activity', { id, action: 'reveal' })).error).toBeDefined();
  });
});

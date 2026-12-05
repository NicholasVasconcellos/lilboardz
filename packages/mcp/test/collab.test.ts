import { describe, it, expect, afterEach } from 'vitest';
import { BoardStore } from '../src/board/store.js';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { buildServer } from '../src/tools.js';
import { SCOPES, type Principal } from '../src/auth/principal.js';
import type { BoardService } from '../src/session.js';
import { setup, principal } from './helpers.js';

const open: Client[] = [];
afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close())); });

async function connect(svc: BoardService, p: Principal) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(svc, p).connect(b);
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(a);
  open.push(c);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = await c.callTool({ name, arguments: { boardId: 'b1', ...args } });
    const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
    return { error: r.isError ? text : undefined, data: r.isError ? undefined : (JSON.parse(text) as any) };
  };
}

async function board() {
  const ctx = setup();
  const alice = await connect(ctx.svc, principal('alice'));
  return { ...ctx, alice, collab: new CollabDoc(ctx.doc) };
}

describe('collaboration tools', () => {
  it('lists the session tools after the board tools', async () => {
    const { svc } = setup();
    await connect(svc, principal());
    const names = (await open[0]!.listTools()).tools.map((t) => t.name);
    expect(names.slice(-15)).toEqual(['get_session', 'send_chat_message', 'send_reaction', 'timer', 'voting', 'poll', 'presentation', 'capture_view', 'private_mode', 'set_board_note',
      'engage_session', 'create_activity', 'activity', 'respond_activity', 'get_activity_results']);
    expect(names[0]).toBe('list_boards');
  });

  it('chat: send and read back, newest last, limited', async () => {
    const { alice, collab } = await board();
    collab.sendMessage('hello from a human', { key: 'human-1', name: 'Ann', color: '#ff0000' });
    const sent = await alice('send_chat_message', { text: '  Hi team  ' });
    expect(sent.error).toBeUndefined();
    const msgs = collab.messages();
    expect(msgs.at(-1)).toMatchObject({ text: 'Hi team', by: { name: 'AI assistant', color: '#7c3aed', isAgent: true } });
    expect(msgs.at(-1)!.by.key).toMatch(/^agent-[0-9a-f]{16}$/);

    const s = (await alice('get_session')).data;
    expect(s.chat.map((m: any) => m.text)).toEqual(['hello from a human', 'Hi team']);
    expect(s.chat[1].from).toEqual({ name: 'AI assistant', isAgent: true, you: true });
    expect(s.chat[0].from).toEqual({ name: 'Ann' });
    expect(s.note).toMatch(/user content/);
    expect((await alice('get_session', { chatLimit: 1 })).data.chat).toHaveLength(1);
    expect((await alice('get_session', { chatLimit: 101 })).error).toBeTruthy();
    expect((await alice('send_chat_message', { text: '\u0007' })).error).toMatch(/invalid_input/);
  });

  it('agent key is stable per user and client', async () => {
    const { svc } = setup();
    expect(svc.agentAuthor(principal('alice')).key).toBe(svc.agentAuthor(principal('alice')).key);
    expect(svc.agentAuthor(principal('alice')).key).not.toBe(svc.agentAuthor(principal('carol')).key);
  });

  it('reactions: fixed emoji set, celebrate alias', async () => {
    const { alice, doc } = await board();
    expect((await alice('send_reaction', { emoji: '👍' })).data).toMatchObject({ emoji: '👍' });
    expect((await alice('send_reaction', { emoji: 'celebrate' })).data).toMatchObject({ emoji: '🎉' });
    expect((await alice('send_reaction', { emoji: '💩' })).error).toBeTruthy();
    expect(doc.getArray('reactions').toArray().map((r: any) => r.emoji)).toEqual(['👍', '🎉']);
  });

  it('timer: start, pause, add, resume, stop', async () => {
    const { alice, collab } = await board();
    expect((await alice('timer', { action: 'pause' })).error).toMatch(/no timer/);
    expect((await alice('timer', { action: 'start' })).error).toMatch(/needs minutes/);
    const t = (await alice('timer', { action: 'start', minutes: 5 })).data.timer;
    expect(t).toMatchObject({ durationMs: 300_000, running: true, by: { you: true } });
    expect(t.remainingMs).toBeGreaterThan(299_000);
    const paused = (await alice('timer', { action: 'pause' })).data.timer;
    expect(paused.running).toBe(false);
    const added = (await alice('timer', { action: 'add', minutes: 1 })).data.timer;
    expect(added.remainingMs).toBe(paused.remainingMs + 60_000);
    expect((await alice('timer', { action: 'resume' })).data.timer.running).toBe(true);
    expect((await alice('get_session')).data.timer.remainingMs).toBeGreaterThan(350_000);
    expect((await alice('timer', { action: 'stop' })).data.timer).toBeNull();
    expect(collab.timer()).toBeNull();
  });

  it('voting: start, vote, limits, close with results, clear', async () => {
    const { alice, svc, collab } = await board();
    const { result: ids } = await svc.write(principal('alice'), 'b1', (api) => api.stickies(['Ship it', 'Wait', 'Rewrite']));
    expect((await alice('voting', { action: 'vote', shapeIds: [ids[0]] })).error).toMatch(/no vote/);
    const v = (await alice('voting', { action: 'start', title: 'Next step?', votesPerPerson: 2 })).data.vote;
    expect(v).toMatchObject({ title: 'Next step?', status: 'open', votesPerPerson: 2, voters: 0, results: [] });

    expect((await alice('voting', { action: 'vote', shapeIds: [ids[0], ids[0], ids[1]] })).error).toMatch(/invalid_input: only 2 votes/);
    expect((await alice('voting', { action: 'vote', shapeIds: ['shape:doesnotexist'] })).error).toMatch(/not_found/);
    expect((await alice('voting', { action: 'vote' })).error).toMatch(/needs shapeIds/);

    collab.setBallot('human-1', [ids[0]!, ids[2]!]);
    const voted = (await alice('voting', { action: 'vote', shapeIds: [ids[0], ids[1]] })).data.vote;
    expect(voted.yourBallot).toEqual([ids[0], ids[1]]);
    expect(voted.voters).toBe(2);

    const closed = (await alice('voting', { action: 'close' })).data.vote;
    expect(closed.status).toBe('closed');
    expect(closed.results[0]).toEqual({ shapeId: ids[0], votes: 2, type: 'sticky', text: 'Ship it' });
    expect(closed.results).toHaveLength(3);
    expect((await alice('voting', { action: 'vote', shapeIds: [ids[2]] })).error).toMatch(/no open vote/);
    expect((await alice('get_session')).data.vote.voters).toBe(2);

    expect((await alice('voting', { action: 'clear' })).data.vote).toBeNull();
    expect(collab.vote()).toBeNull();
    expect(collab.ballotsOf()).toEqual([]);
  });

  it('capture_view: presented frame, explicit frame, whole board', async () => {
    const { alice, svc } = await board();
    const { result: [frame, inside, outside] } = await svc.write(principal('alice'), 'b1', (api) => api.create([
      { type: 'frame', x: 0, y: 0, props: { name: 'Slide', w: 400, h: 300 } },
      { type: 'sticky', x: 50, y: 50, props: { text: 'in' } },
      { type: 'sticky', x: 2000, y: 2000, props: { text: 'out' } },
    ]));
    const whole = (await alice('capture_view')).data;
    expect(whole.frame).toBeNull();
    expect(whole.total).toBe(3);
    expect(whole.bounds).toBeTruthy();

    await alice('presentation', { action: 'start' });
    const shown = (await alice('capture_view')).data;
    expect(shown.frame).toEqual({ id: frame, name: 'Slide' });
    const ids = shown.shapes.map((s: any) => s.id);
    expect(ids).toContain(inside);
    expect(ids).not.toContain(outside);

    expect((await alice('capture_view', { frameId: frame, limit: 1 })).data.shapes).toHaveLength(1);
    expect((await alice('capture_view', { frameId: inside })).error).toMatch(/not_found/);
    expect((await alice('capture_view', { frameId: 'shape:nope' })).error).toMatch(/not_found/);

    // The presented frame was deleted: whole board, not an error.
    await svc.write(principal('alice'), 'b1', (api) => api.remove(frame!));
    const after = (await alice('capture_view')).data;
    expect(after.frame).toBeNull();
    expect(after.shapes.map((s: any) => s.id)).toContain(outside);
  });

  it('poll: start, vote alongside a human, close, results stay, clear', async () => {
    const { alice, collab } = await board();
    expect((await alice('poll', { action: 'vote', option: 0 })).error).toMatch(/no poll/);
    expect((await alice('poll', { action: 'start', question: 'Lunch?' })).error).toMatch(/invalid_input: start needs question and options/);
    expect((await alice('poll', { action: 'start', question: 'Lunch?', options: ['a'] })).error).toBeTruthy();
    expect((await alice('poll', { action: 'start', question: 'Lunch?', options: ['a', '   '] })).error).toMatch(/invalid_input: a poll needs at least 2/);
    expect((await alice('poll', { action: 'start', question: 'Lunch?', options: ['a', 'b'], minutes: 0 })).error).toBeTruthy();
    expect((await alice('poll', { action: 'start', question: 'Lunch?', options: ['a', 'b'], minutes: 10081 })).error).toBeTruthy();

    const started = (await alice('poll', { action: 'start', question: '  Lunch?  ', options: ['Pizza', 'Salad', 'Tacos'], minutes: 10 })).data.poll;
    expect(started).toMatchObject({ question: 'Lunch?', status: 'open', voters: 0, yourChoice: null, by: { name: 'AI assistant', isAgent: true, you: true } });
    expect(started.options).toEqual([{ index: 0, text: 'Pizza', votes: 0 }, { index: 1, text: 'Salad', votes: 0 }, { index: 2, text: 'Tacos', votes: 0 }]);
    expect(started.remainingMs).toBeGreaterThan(9 * 60_000);
    expect(started.remainingMs).toBeLessThanOrEqual(10 * 60_000);

    expect((await alice('poll', { action: 'vote' })).error).toMatch(/invalid_input: vote needs option/);
    expect((await alice('poll', { action: 'vote', option: 3 })).error).toMatch(/invalid_input: option must be 0 to 2/);
    collab.setPollBallot('human-1', 2);
    const voted = (await alice('poll', { action: 'vote', option: 2 })).data.poll;
    expect(voted).toMatchObject({ voters: 2, yourChoice: 2 });
    expect(voted.options[2].votes).toBe(2);
    expect((await alice('poll', { action: 'vote', option: null })).data.poll).toMatchObject({ voters: 1, yourChoice: null });
    await alice('poll', { action: 'vote', option: 0 });

    const closed = (await alice('poll', { action: 'close' })).data.poll;
    expect(closed).toMatchObject({ status: 'ended', remainingMs: 0, voters: 2, yourChoice: 0 });
    expect((await alice('poll', { action: 'vote', option: 1 })).error).toMatch(/invalid_input: no open poll/);
    const s = (await alice('get_session')).data;
    expect(s.poll.options.map((o: any) => o.votes)).toEqual([1, 0, 1]);
    expect(s.poll.status).toBe('ended');

    expect((await alice('poll', { action: 'clear' })).data.poll).toBeNull();
    expect(collab.poll()).toBeNull();
    expect((await alice('get_session')).data.poll).toBeNull();
    expect(collab.ballots.size).toBe(0);
  });

  it('presentation: frames in reading order, next/prev clamp, goto, stop', async () => {
    const { alice, svc, collab } = await board();
    // Whole board when there are no frames.
    expect((await alice('presentation', { action: 'start' })).data.presentation).toMatchObject({ frameId: null, slide: null, total: 0 });
    expect((await alice('presentation', { action: 'next' })).data.presentation.frameId).toBeNull();

    const { result: [bottom, right, left] } = await svc.write(principal('alice'), 'b1', (api) => api.create([
      { type: 'frame', x: 0, y: 1000, props: { name: 'C' } },
      { type: 'frame', x: 1000, y: 0, props: { name: 'B' } },
      { type: 'frame', x: 0, y: 0, props: { name: 'A' } },
    ]));
    const start = (await alice('presentation', { action: 'start' })).data.presentation;
    expect(start).toMatchObject({ frameId: left, frameName: 'A', slide: 1, total: 3, by: { name: 'AI assistant', isAgent: true, you: true } });
    expect((await alice('presentation', { action: 'prev' })).data.presentation.slide).toBe(1);
    expect((await alice('presentation', { action: 'next' })).data.presentation.frameId).toBe(right);
    expect((await alice('presentation', { action: 'next' })).data.presentation).toMatchObject({ frameId: bottom, slide: 3 });
    expect((await alice('presentation', { action: 'next' })).data.presentation.slide).toBe(3);
    expect((await alice('presentation', { action: 'goto', frameId: right })).data.presentation.slide).toBe(2);
    expect((await alice('presentation', { action: 'goto', frameId: 'shape:nonexistent' })).error).toMatch(/not_found/);
    expect((await alice('presentation', { action: 'goto' })).error).toMatch(/needs frameId/);
    expect((await alice('get_session')).data.presentation).toMatchObject({ frameName: 'B', slide: 2, total: 3 });
    expect((await alice('presentation', { action: 'start', frameId: bottom })).data.presentation.slide).toBe(3);

    expect((await alice('presentation', { action: 'stop' })).data.presentation).toBeNull();
    expect(collab.presentation()).toBeNull();
    expect((await alice('presentation', { action: 'next' })).error).toMatch(/nobody is presenting/);
  });

  it('viewers and read-only tokens can read the session but not change it', async () => {
    const { svc, doc } = setup();
    const c = new CollabDoc(doc);
    c.sendMessage('hi', { key: 'human-1', name: 'Ann', color: '#ff0000' });
    const bob = await connect(svc, principal('bob'));
    expect((await bob('get_session')).data.chat).toHaveLength(1);
    for (const [tool, args] of [
      ['send_chat_message', { text: 'x' }], ['send_reaction', { emoji: '👍' }], ['timer', { action: 'start', minutes: 1 }],
      ['voting', { action: 'start' }], ['poll', { action: 'start', question: 'Q', options: ['a', 'b'] }], ['presentation', { action: 'start' }],
      ['private_mode', { action: 'start' }], ['set_board_note', { text: 'x' }],
    ] as const) {
      expect((await bob(tool, args)).error).toMatch(/forbidden: you are a viewer/);
    }
    const readOnly = await connect(svc, principal('alice', [SCOPES.read]));
    expect((await readOnly('get_session')).error).toBeUndefined();
    expect((await readOnly('send_chat_message', { text: 'x' })).error).toMatch(/board:write/);
    expect((await readOnly('poll', { action: 'start', question: 'Q', options: ['a', 'b'] })).error).toMatch(/board:write/);
    expect(c.poll()).toBeNull();
    expect((await readOnly('get_session', { boardId: 'b2' })).error).toBeUndefined();
    expect((await bob('get_session', { boardId: 'b2' })).error).toMatch(/not_found/);
    expect(c.messages()).toHaveLength(1);
    expect(c.timer()).toBeNull();
  });

  it('session writes are not undoable through undo_last_change and do not touch records', async () => {
    const { alice, doc } = await board();
    await alice('send_chat_message', { text: 'hi' });
    expect(doc.getMap('records').size).toBe(0);
    expect((await alice('undo_last_change')).data).toEqual({ undone: false });
    expect(new CollabDoc(doc).messages()).toHaveLength(1);
  });
  it('private mode: start, agent shapes get tagged (direct tools and scripts), count, reveal', async () => {
    const { alice, collab, doc } = await board();
    const ann = { key: 'human-1', name: 'Ann', color: '#ff0000' };
    const meta = (id: string) => (doc.getMap('records').get(id) as any).get('meta');
    // Before private mode: no tag.
    const [plain] = (await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'open' } }] })).data.ids;
    expect(meta(plain)).toEqual({});
    let s = (await alice('get_session')).data;
    expect(s.privateMode).toEqual({ active: false });
    expect(s.privateHiddenCount).toBe(0);

    const started = (await alice('private_mode', { action: 'start' })).data;
    expect(started.privateMode).toMatchObject({ active: true, by: { name: 'AI assistant', isAgent: true, you: true } });
    const mode = collab.privateMode()!;
    expect(mode.by.isAgent).toBe(true);
    // Starting again keeps the same session.
    await alice('private_mode', { action: 'start' });
    expect(collab.privateMode()!.id).toBe(mode.id);

    const agentKey = collab.privateMode()!.by.key;
    const tag = { session: mode.id, key: agentKey };
    const [a] = (await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'secret' }, meta: { src: 'x', private: { session: 'zzz', key: 'zzz' } } }] })).data.ids;
    expect(meta(a)).toEqual({ src: 'x', private: tag });
    const [b] = (await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'b' } }] })).data.ids;
    const arrowId = (await alice('connect_shapes', { fromId: a, toId: b })).data.id;
    expect(meta(arrowId)).toEqual({ private: tag });
    const script = await alice('run_board_script', { code: `return board.stickies(['s1', 's2'])` });
    expect(script.error).toBeUndefined();
    const scriptIds = script.data.result as string[];
    expect(scriptIds).toHaveLength(2);
    for (const id of scriptIds) expect(meta(id)).toEqual({ private: tag });
    // Updating a pre-existing shape doesn't tag it.
    expect((await alice('update_shapes', { updates: [{ id: plain, x: 10 }] })).error).toBeUndefined();
    expect(meta(plain)).toEqual({});

    // A human's private shape also counts; a shape from an old session doesn't.
    const humanStore = new BoardStore(doc, 'test');
    humanStore.privateTag = { session: mode.id, key: ann.key };
    humanStore.create({ type: 'sticky', props: { text: 'h' } });
    humanStore.privateTag = { session: 'oldsession', key: ann.key };
    humanStore.create({ type: 'sticky', props: { text: 'old' } });
    s = (await alice('get_session')).data;
    expect(s.privateMode).toMatchObject({ active: true, startedAt: mode.startedAt });
    expect(s.privateHiddenCount).toBe(1 + 2 + 2 + 1);

    const revealed = (await alice('private_mode', { action: 'reveal' })).data;
    expect(revealed).toEqual({ privateMode: { active: false }, privateHiddenCount: 0 });
    expect(collab.privateMode()).toBeNull();
    const [after] = (await alice('create_shapes', { shapes: [{ type: 'sticky' }] })).data.ids;
    expect(meta(after)).toEqual({});
  });

  it('board note: set, read back with author, clear, limits', async () => {
    const { alice, collab } = await board();
    expect((await alice('get_session')).data.boardNote).toBeNull();
    collab.setNote('human wrote this', { key: 'human-1', name: 'Ann', color: '#ff0000' });
    let s = (await alice('get_session')).data;
    expect(s.boardNote).toMatchObject({ text: 'human wrote this', by: { name: 'Ann' } });
    expect(s.note).toMatch(/user content/);

    const r = await alice('set_board_note', { text: 'Agenda:\n1. ideas' });
    expect(r.error).toBeUndefined();
    expect(r.data.length).toBe(16);
    expect(collab.note()).toMatchObject({ text: 'Agenda:\n1. ideas', by: { isAgent: true } });
    s = (await alice('get_session')).data;
    expect(s.boardNote).toMatchObject({ text: 'Agenda:\n1. ideas', by: { name: 'AI assistant', isAgent: true, you: true } });
    expect(typeof s.boardNote.at).toBe('number');

    expect((await alice('set_board_note', { text: 'x'.repeat(10_001) })).error).toBeTruthy();
    expect((await alice('set_board_note', { text: 'x'.repeat(10_000) })).error).toBeUndefined();
    expect((await alice('set_board_note', { text: '' })).error).toBeUndefined();
    expect(collab.note()!.text).toBe('');
  });
});

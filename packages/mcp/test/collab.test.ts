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
    expect(names.slice(-9)).toEqual(['get_session', 'send_chat_message', 'send_reaction', 'timer', 'voting', 'presentation', 'capture_slide', 'private_mode', 'set_board_note']);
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

  it('capture_slide: the presented frame, an explicit frame, or the whole board', async () => {
    const { alice, svc } = await board();
    const { result: [a, b] } = await svc.write(principal('alice'), 'b1', (api) => api.create([
      { type: 'frame', x: 0, y: 0, props: { name: 'A' } },
      { type: 'frame', x: 1000, y: 0, props: { name: 'B' } },
    ]));
    const { result: [inA, inB] } = await svc.write(principal('alice'), 'b1', (api) => api.create([
      { type: 'sticky', x: 20, y: 20, parentId: a, props: { text: 'in A' } },
      { type: 'sticky', x: 1020, y: 20, parentId: b, props: { text: 'in B' } },
    ]));

    // Not presenting: whole board.
    const whole = (await alice('capture_slide')).data;
    expect(whole).toMatchObject({ frameId: null, slide: null, total: 2, shapeCount: 4 });
    expect(whole.box).toMatchObject({ x: 0, y: 0 });
    expect(whole.note).toMatch(/user content/);

    await alice('presentation', { action: 'start', frameId: b });
    const cur = (await alice('capture_slide')).data;
    expect(cur).toMatchObject({ frameId: b, frameName: 'B', slide: 2, total: 2, shapeCount: 1, box: { x: 1000, y: 0 } });
    expect(cur.shapes.map((s: any) => s.id)).toEqual([inB]);

    const explicit = (await alice('capture_slide', { frameId: a })).data;
    expect(explicit).toMatchObject({ frameId: a, slide: 1 });
    expect(explicit.shapes.map((s: any) => s.id)).toEqual([inA]);

    expect((await alice('capture_slide', { frameId: inA })).error).toMatch(/not_found/);
    expect((await alice('capture_slide', { frameId: 'shape:nope' })).error).toMatch(/not_found/);

    // The presented frame was deleted: whole board, no error.
    await svc.write(principal('alice'), 'b1', (api) => api.remove(b!));
    expect((await alice('capture_slide')).data).toMatchObject({ frameId: null, slide: null, total: 1 });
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
      ['voting', { action: 'start' }], ['presentation', { action: 'start' }],
      ['private_mode', { action: 'start' }], ['set_board_note', { text: 'x' }],
    ] as const) {
      expect((await bob(tool, args)).error).toMatch(/forbidden: you are a viewer/);
    }
    const readOnly = await connect(svc, principal('alice', [SCOPES.read]));
    expect((await readOnly('get_session')).error).toBeUndefined();
    expect((await readOnly('send_chat_message', { text: 'x' })).error).toMatch(/board:write/);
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

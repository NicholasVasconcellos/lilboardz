import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { z } from 'zod';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc, COLLAB_MAP } from '@open-board/schema/collab';
import { CommonDef, EngageDoc, MAX_RESPONDENTS, RESPONSES_MAP, registerKind, suspendKinds, getKind, listKinds, type ActivityKind } from '@open-board/schema/engage';
import { testKind } from '@open-board/schema/engage/testkind';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { setup, principal } from './helpers.js';
import { connectClient, runKindContract, JOIN_URL_RE } from './engage-harness.js';

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

/** A named kind with large text answers, to check capping of raw responses. */
const bigKind: ActivityKind = {
  kind: 'bigtext', label: 'Big text', def: CommonDef.extend({ kind: z.literal('bigtext') }),
  response: z.object({ text: z.string().max(3000) }), results: z.object({ n: z.number().int().min(0).max(MAX_RESPONDENTS) }),
  keys: 'single', canChange: true, liveFields: ['title'],
  defaults: () => ({ kind: 'bigtext', title: 'Big', anonymous: false, hideResults: false, presenterCanAnswer: false }),
  aggregate: (_d, rs) => ({ n: rs.length }),
  exportRows: (_d, s) => [{ text: 'Answers', value: s.n }],
  csvRows: (_d, s) => [['row', 'text'], ...Array.from({ length: s.n }, (_, i) => [`r${i}`, 'y'.repeat(1000)])],
  examples: { def: { kind: 'bigtext', title: 'Big', anonymous: false, hideResults: false, presenterCanAnswer: false }, responses: [{ text: 'hi' }] },
};

async function ctx(opts: { appUrl?: string; changesPerBoardPerMinute?: number } = {}) {
  const base = setup();
  const svc = opts.appUrl || opts.changesPerBoardPerMinute
    ? new BoardService({ backend: base.backend, audit: () => {}, callsPerMinute: 10_000, appUrl: opts.appUrl, changesPerBoardPerMinute: opts.changesPerBoardPerMinute })
    : base.svc;
  const alice = await connectClient(svc, principal('alice'), clients);
  const carol = await connectClient(svc, principal('carol'), clients);
  const bob = await connectClient(svc, principal('bob'), clients);
  const collab = new CollabDoc(base.doc);
  const record = (id: string) => base.doc.getMap<any>('records').get(id)?.toJSON();
  const engageDoc = () => new EngageDoc(base.backend.engageDocs.get(collab.engage()!.engageId)!, 'phones');
  const card = async (title = 'Pick one', extra: Record<string, unknown> = {}) => {
    const r = await alice('create_activity', { def: { kind: 'test', title, ...extra }, x: 0, y: 0 });
    expect(r.error).toBeUndefined();
    return r.data.activity.id as string;
  };
  return { ...base, svc, alice, carol, bob, collab, record, engageDoc, card };
}

it('script typings describe every production activity kind', () => {
  const kinds = listKinds().map((k) => k.kind);
  expect(kinds).toEqual(expect.arrayContaining(['quiz', 'leaderboard']));
  for (const k of kinds) expect(BOARD_API_DTS, k).toContain(`kind:'${k}'`);
});

it('chargeOnce: one rate token for a tool call that makes several service calls', () => {
  const { svc } = setup({ callsPerMinute: 2 });
  const p = principal('alice');
  const once = svc.chargeOnce(p);
  for (let i = 0; i < 5; i++) svc.rate(once);
  svc.rate(p);
  expect(() => svc.rate(p)).toThrow(/too many requests/);
  expect(() => svc.chargeOnce(p)).toThrow(/too many requests/);
});

describe('engage tools', () => {
  let unregister: Array<() => void> = [];
  beforeAll(() => { unregister = [registerKind(testKind), registerKind(bigKind)]; });
  afterAll(() => { for (const u of unregister) u(); });

  it('tool list ends with the five engage tools in order', async () => {
    const { svc } = setup();
    await connectClient(svc, principal(), clients);
    const { tools } = await clients[0]!.listTools();
    expect(tools.map((t) => t.name).slice(-5)).toEqual(['engage_session', 'create_activity', 'activity', 'respond_activity', 'get_activity_results']);
    const by = (n: string) => tools.find((t) => t.name === n)!;
    expect(by('get_activity_results').annotations?.readOnlyHint).toBe(true);
    expect(by('activity').annotations?.destructiveHint).toBe(true);
    expect(by('create_activity').description).toContain('Test activity');
    expect(by('respond_activity').description).toContain('{"pick":0}');
  });

  describe('engage_session', () => {
    it('status, start, start again, end; viewers cannot start', async () => {
      const { alice, bob, collab, engageDoc } = await ctx();
      expect((await alice('engage_session', { action: 'status' })).data).toEqual({ session: null });
      expect((await bob('engage_session', { action: 'start' })).error).toMatch(/forbidden/);
      const s = (await alice('engage_session', { action: 'start', title: 'Retro\u0007 poll' })).data.session;
      expect(s.joinUrl).toMatch(JOIN_URL_RE);
      expect(s).toMatchObject({ title: 'Retro poll', participants: null, current: null, activities: [], by: { you: true, isAgent: true } });
      const again = (await alice('engage_session', { action: 'start' })).data.session;
      expect(again.joinUrl).toBe(s.joinUrl);
      expect(again.startedAt).toBe(s.startedAt);
      expect((await bob('engage_session', { action: 'status' })).data.session.joinUrl).toBe(s.joinUrl);
      const e = engageDoc();
      expect((await alice('engage_session', { action: 'end' })).data).toEqual({ session: null });
      expect(collab.engage()).toBeNull();
      expect(e.session()!.endedAt).not.toBeNull();
      expect((await alice('engage_session', { action: 'end' })).data).toEqual({ session: null });
    });

    it('reactions: off at start, set_reactions turns them on and off; editors only; needs a live session', async () => {
      const { alice, bob, engageDoc } = await ctx();
      expect((await alice('engage_session', { action: 'set_reactions', reactions: false })).error).toMatch(/invalid_input.*no live session/);
      const s = (await alice('engage_session', { action: 'start', reactions: false })).data.session;
      expect(s.reactions).toBe(false);
      expect(engageDoc().session()!.reactions).toBe(false);
      expect((await alice('engage_session', { action: 'set_reactions', reactions: true })).data.session.reactions).toBe(true);
      expect(engageDoc().session()!.reactions).toBe(true);
      expect((await alice('engage_session', { action: 'set_reactions' })).error).toMatch(/invalid_input.*reactions/);
      expect((await bob('engage_session', { action: 'set_reactions', reactions: false })).error).toMatch(/forbidden/);
      expect((await alice('engage_session', { action: 'status' })).data.session.reactions).toBe(true);
      await alice('engage_session', { action: 'end' });
      expect((await alice('engage_session', { action: 'start' })).data.session.reactions).toBe(true);
    });

    it('uses appUrl for the join link', async () => {
      const { alice } = await ctx({ appUrl: 'https://boards.example.org/' });
      const s = (await alice('engage_session', { action: 'start' })).data.session;
      expect(s.joinUrl).toMatch(/^https:\/\/boards\.example\.org\/join\/#[A-Za-z0-9]{22}$/);
    });

    it('a malformed board link behaves as no session', async () => {
      const { alice, doc } = await ctx();
      doc.getMap(COLLAB_MAP).set('engage', { engageId: 'not-an-id', sessionId: 's', by: 'x', startedAt: 1 });
      expect((await alice('engage_session', { action: 'status' })).data).toEqual({ session: null });
      expect((await alice('get_session')).data.engage).toBeNull();
      const id = (await alice('create_activity', { def: { kind: 'test', title: 'Q' } })).data.activity.id;
      expect((await alice('respond_activity', { id, response: { pick: 0 } })).error).toMatch(/not open/);
      expect((await alice('activity', { id, action: 'start' })).data.joinUrl).toMatch(JOIN_URL_RE);
    });

    it('a link to a session that is gone behaves as no session', async () => {
      const { alice, collab, backend } = await ctx();
      await alice('engage_session', { action: 'start' });
      backend.engageDocs.clear();
      expect((await alice('engage_session', { action: 'status' })).data).toEqual({ session: null });
      expect((await alice('get_session')).data.engage).toEqual({ active: false, participants: null, current: null });
      expect(collab.engage()).not.toBeNull();
    });
    it('reads fall back to the board snapshot when the session room is unreachable; writes still fail', async () => {
      const { alice, card, backend, collab } = await ctx();
      const id = await card();
      await alice('activity', { id, action: 'start' });
      await alice('respond_activity', { id, response: { pick: 1 } });
      const { BoardError } = await import('../src/errors.js');
      (backend as { openEngage?: unknown }).openEngage = async () => { throw new BoardError('unavailable', 'no one is connected'); };
      expect((await alice('engage_session', { action: 'status' })).data).toEqual({ session: null });
      const r = await alice('get_activity_results', { id });
      expect(r.error).toBeUndefined();
      expect(r.data.activity.respondents).toBe(1);
      const link = collab.engage();
      expect((await alice('activity', { id, action: 'start' })).error).toMatch(/no one is connected/);
      expect(collab.engage()).toEqual(link);
    });
  });

  describe('create_activity', () => {
    it('creates a draft card with cleaned strings, defaults and a summary', async () => {
      const { alice, record } = await ctx();
      const r = await alice('create_activity', { def: { kind: 'test', title: '\u0007Pick‮ one ' }, x: 10, y: 20 });
      expect(r.data.activity).toEqual({ id: expect.stringMatching(/^shape:/), kind: 'test', title: 'Pick one', state: 'draft', hidden: false, revision: 0, respondents: 0 });
      const rec = record(r.data.activity.id);
      expect(rec).toMatchObject({ type: 'activity', x: 10, y: 20, props: { w: 480, h: 360, def: { kind: 'test', title: 'Pick one', anonymous: true, hideResults: false, presenterCanAnswer: false } } });
      const found = (await alice('find_shapes', { type: 'activity' })).data.shapes;
      expect(found).toEqual([expect.objectContaining({ type: 'activity', text: 'Pick one', kind: 'test' })]);
      expect((await alice('find_shapes', { text: 'pick' })).data.total).toBe(1);
    });

    it('rejects unknown kinds and bad defs', async () => {
      const { alice } = await ctx();
      expect((await alice('create_activity', { def: { kind: 'nope', title: 'x' } })).error).toBeTruthy();
      expect((await alice('create_activity', { def: { kind: 'test' } })).error).toBeTruthy();
      expect((await alice('create_activity', { def: { kind: 'test', title: '\u0007' } })).error).toMatch(/invalid_input/);
      // create_shapes takes activity cards too, through the same check
      expect((await alice('create_shapes', { shapes: [{ type: 'activity', props: { def: { kind: 'nope', title: 'x' } } }] })).error).toMatch(/unknown activity kind/);
      expect((await alice('create_shapes', { shapes: [{ type: 'activity', props: { def: { kind: 'test', title: 'ok' } } }, { type: 'joincard' }] })).data.ids).toHaveLength(2);
      const join = (await alice('find_shapes', { type: 'joincard' })).data.shapes[0];
      expect(join).toMatchObject({ name: 'Join instructions', w: 360, h: 420 });
    });

    it('a kind this server does not have is refused', async () => {
      for (const u of unregister) u();
      const restore = suspendKinds();
      try {
        const { alice } = await ctx();
        expect((await alice('create_activity', { def: { kind: 'test', title: 'x' } })).error).toMatch(/no activity kinds are available/);
      } finally { restore(); unregister = [registerKind(testKind), registerKind(bigKind)]; }
    });

    it('frameId parents the card; undo removes it', async () => {
      const { alice, record } = await ctx();
      const frame = (await alice('create_shapes', { shapes: [{ type: 'frame', x: 100, y: 100 }] })).data.ids[0];
      const id = (await alice('create_activity', { def: { kind: 'test', title: 'In a frame' }, frameId: frame })).data.activity.id;
      expect(record(id)).toMatchObject({ parentId: frame, x: 140, y: 140 });
      expect((await alice('undo_last_change')).data.undone).toBe(true);
      expect(record(id)).toBeUndefined();
    });
  });

  describe('activity', () => {
    it('start starts a session; a second start closes the first; stop', async () => {
      const { alice, card, collab, engageDoc } = await ctx();
      const a = await card('A'), b = await card('B');
      const s1 = await alice('activity', { id: a, action: 'start' });
      expect(s1.data.joinUrl).toMatch(JOIN_URL_RE);
      expect(s1.data.activity.state).toBe('open');
      expect(collab.engage()).not.toBeNull();
      const s2 = await alice('activity', { id: b, action: 'start' });
      expect(s2.data.joinUrl).toBe(s1.data.joinUrl);
      const status = (await alice('engage_session', { action: 'status' })).data.session;
      expect(status.current).toBe(b);
      expect(Object.fromEntries(status.activities.map((x: any) => [x.id, x.state]))).toEqual({ [a]: 'closed', [b]: 'open' });
      expect((await alice('activity', { id: b, action: 'stop' })).data.activity.state).toBe('closed');
      expect(engageDoc().activity(b)!.state).toBe('closed');
      // reopen keeps the session
      expect((await alice('activity', { id: a, action: 'start' })).data.activity.state).toBe('open');
    });

    it('hide and show reach get_activity_results and the board record', async () => {
      const { alice, card, record } = await ctx();
      const id = await card();
      expect((await alice('activity', { id, action: 'hide_results' })).error).toMatch(/no results yet/);
      await alice('activity', { id, action: 'start' });
      await alice('activity', { id, action: 'hide_results' });
      expect((await alice('get_activity_results', { id })).data.activity.hidden).toBe(true);
      expect(record(id).results.hidden).toBe(true);
      await alice('activity', { id, action: 'show_results' });
      expect((await alice('get_activity_results', { id })).data.activity.hidden).toBe(false);
      expect(record(id).results.hidden).toBe(false);
    });

    it('reset is refused while open, then clears answers', async () => {
      const { alice, card, record, engageDoc } = await ctx();
      const id = await card();
      await alice('activity', { id, action: 'start' });
      await alice('respond_activity', { id, response: { pick: 1 } });
      expect((await alice('activity', { id, action: 'reset' })).error).toMatch(/stop the activity first/);
      await alice('activity', { id, action: 'stop' });
      const r = await alice('activity', { id, action: 'reset' });
      expect(r.data.activity).toMatchObject({ state: 'draft', revision: 1, respondents: 0 });
      expect(record(id).results).toBeNull();
      expect([...engageDoc().responses.keys()].filter((k) => k.startsWith(id))).toEqual([]);
      // stays a draft over later calls (the bridge doesn't bring the closed snapshot back)
      await alice('engage_session', { action: 'status' });
      expect(record(id).results).toBeNull();
    });

    it('unknown id is not_found; a non-activity shape is invalid_input; reveal and kind_op need kinds that have them', async () => {
      const { alice, card } = await ctx();
      expect((await alice('activity', { id: 'shape:nope', action: 'start' })).error).toMatch(/not_found/);
      const sticky = (await alice('create_shapes', { shapes: [{ type: 'sticky' }] })).data.ids[0];
      expect((await alice('activity', { id: sticky, action: 'start' })).error).toMatch(/invalid_input.*not an activity/);
      expect((await alice('get_activity_results', { id: sticky })).error).toMatch(/invalid_input/);
      const id = await card();
      await alice('activity', { id, action: 'start' });
      expect((await alice('activity', { id, action: 'reveal' })).error).toMatch(/invalid_input.*nothing to reveal/);
      expect((await alice('activity', { id, action: 'kind_op', payload: { op: 'x' } })).error).toMatch(/invalid_input.*no extra actions/);
      expect((await alice('activity', { id, action: 'kind_op' })).error).toMatch(/invalid_input.*kind_op needs payload/);
    });

    it('export_stickies: frame and stickies, budgeted, undoable', async () => {
      const { alice, card, doc } = await ctx();
      const id = await card();
      expect((await alice('activity', { id, action: 'export_stickies' })).error).toMatch(/no results to export/);
      await alice('activity', { id, action: 'start' });
      await alice('respond_activity', { id, response: { pick: 2 } });
      await alice('activity', { id, action: 'stop' });
      const ex = await alice('activity', { id, action: 'export_stickies' });
      expect(ex.data).toMatchObject({ activity: { id, state: 'closed' }, exported: { stickies: 3 } });
      const store = new BoardStore(doc);
      const kids = store.children(ex.data.exported.frameId);
      expect(kids.map((k) => [k.type, (k.props as any).text])).toEqual([['sticky', 'Option 1 (0)'], ['sticky', 'Option 2 (0)'], ['sticky', 'Option 3 (1)']]);
      expect(store.get(ex.data.exported.frameId)!.x).toBe(480 + 80);
      expect((await alice('undo_last_change')).data.undone).toBe(true);
      expect(new BoardStore(doc).get(ex.data.exported.frameId)).toBeUndefined();
      expect(new BoardStore(doc).get(id)).toBeDefined();
    });

    it('export_stickies works from the stored snapshot when the session room is unreachable', async () => {
      const { alice, card, backend } = await ctx();
      const id = await card();
      await alice('activity', { id, action: 'start' });
      await alice('respond_activity', { id, response: { pick: 1 } });
      await alice('activity', { id, action: 'stop' });
      const { BoardError } = await import('../src/errors.js');
      (backend as { openEngage?: unknown }).openEngage = async () => { throw new BoardError('unavailable', 'no one is connected'); };
      const ex = await alice('activity', { id, action: 'export_stickies' });
      expect(ex.error).toBeUndefined();
      expect(ex.data.exported.stickies).toBe(3);
    });

    it('export_stickies respects the per-board change budget', async () => {
      const { alice, card } = await ctx({ changesPerBoardPerMinute: 3 });
      const id = await card();
      await alice('activity', { id, action: 'start' });
      await alice('activity', { id, action: 'stop' });
      expect((await alice('activity', { id, action: 'export_stickies' })).error).toMatch(/rate_limited/);
    });
  });

  describe('respond_activity', () => {
    it('accepted when open; bad answers get a zod message; refused when closed', async () => {
      const { alice, card } = await ctx();
      const id = await card();
      expect((await alice('respond_activity', { id, response: { pick: 0 } })).error).toMatch(/not open/);
      await alice('activity', { id, action: 'start' });
      expect((await alice('respond_activity', { id, response: { pick: 0 } })).data).toEqual({ accepted: true, respondents: 1 });
      expect((await alice('respond_activity', { id, response: { pick: 7 } })).error).toMatch(/invalid_input: pick/);
      await alice('activity', { id, action: 'stop' });
      expect((await alice('respond_activity', { id, response: { pick: 1 } })).error).toMatch(/invalid_input: activity is not open/);
    });

    it('two principals count twice, the same one once; retract; anonymous stores no name', async () => {
      const { alice, carol, bob, card, engageDoc } = await ctx();
      const id = await card();
      await alice('activity', { id, action: 'start' });
      await alice('respond_activity', { id, response: { pick: 0 } });
      await alice('respond_activity', { id, response: { pick: 1 } });
      expect((await carol('respond_activity', { id, response: { pick: 1 } })).data.respondents).toBe(2);
      expect((await bob('respond_activity', { id, response: { pick: 1 } })).error).toMatch(/forbidden/);
      expect((await alice('get_activity_results', { id })).data.results).toEqual({ counts: [0, 2, 0] });
      const envs = [...engageDoc().responses.entries()].filter(([k]) => k.startsWith(id)).map(([, v]) => v as any);
      expect(envs).toHaveLength(2);
      for (const e of envs) expect(e.name).toBeUndefined();
      expect((await carol('respond_activity', { id, retract: true })).data.respondents).toBe(1);

      const named = await card('Named', { anonymous: false });
      await alice('activity', { id: named, action: 'start' });
      await alice('respond_activity', { id: named, response: { pick: 0 } });
      const env = engageDoc().responses.get(`${named}|${[...engageDoc().responses.keys()].find((k) => k.startsWith(named))!.split('|')[1]}`) as any;
      expect(env.name).toBe('AI assistant');
    });

    it('board record results are refreshed after an answer', async () => {
      const { alice, card, record } = await ctx();
      const id = await card();
      await alice('activity', { id, action: 'start' });
      expect(record(id).results).toMatchObject({ state: 'open', respondents: 0, data: { counts: [0, 0, 0] } });
      await alice('respond_activity', { id, response: { pick: 2 } });
      expect(record(id).results).toMatchObject({ respondents: 1, data: { counts: [0, 0, 1] } });
    });
  });

  describe('get_activity_results', () => {
    it('def, results, rows and the untrusted note; raw answers only for named activities, pseudonymous', async () => {
      const { alice, carol, card, engageDoc } = await ctx();
      const anon = await card('Anon');
      await alice('activity', { id: anon, action: 'start' });
      await alice('respond_activity', { id: anon, response: { pick: 0 } });
      const r = (await alice('get_activity_results', { id: anon, includeResponses: true })).data;
      expect(r.def).toMatchObject({ kind: 'test', title: 'Anon', anonymous: true });
      expect(r.results).toEqual({ counts: [1, 0, 0] });
      expect(r.rows).toEqual([{ text: 'Option 1', value: 1 }, { text: 'Option 2', value: 0 }, { text: 'Option 3', value: 0 }]);
      expect(r.responses).toBeUndefined();
      expect(r.note).toMatch(/user content/);

      const named = await card('Named', { anonymous: false });
      await alice('activity', { id: named, action: 'start' });
      await alice('respond_activity', { id: named, response: { pick: 0 } });
      await carol('respond_activity', { id: named, response: { pick: 2 } });
      engageDoc().respond(named, 'secretParticipantKey1', { pick: 1 }, { name: 'Ann‮' });
      const n = (await alice('get_activity_results', { id: named, includeResponses: true, limit: 2 })).data;
      expect(n.responses).toHaveLength(2);
      const all = (await alice('get_activity_results', { id: named, includeResponses: true })).data;
      expect(all.responses.map((x: any) => x.participant).sort()).toEqual(['p1', 'p2', 'p3']);
      expect(all.responses.find((x: any) => x.name === 'Ann')).toMatchObject({ data: { pick: 1 } });
      const json = JSON.stringify(all);
      expect(json).not.toContain('secretParticipantKey1');
      expect(json).not.toMatch(/agent-[0-9a-f]{16}/);
      expect((await alice('get_activity_results', { id: named })).data.responses).toBeUndefined();
      expect((await alice('get_activity_results', { id: named, limit: 101 })).error).toBeTruthy();
    });

    it('format csv: the results as CSV, like the app; null without results; long CSV is cut at a row', async () => {
      const { alice, bob, card, engageDoc } = await ctx();
      const id = await card();
      expect((await alice('get_activity_results', { id, format: 'csv' })).data).toMatchObject({ csv: null, note: expect.stringMatching(/user content/) });
      await alice('activity', { id, action: 'start' });
      await alice('respond_activity', { id, response: { pick: 1 } });
      const r = (await bob('get_activity_results', { id, format: 'csv' })).data;
      expect(r.csv).toBe('\uFEFFitem,value\r\nOption 1,0\r\nOption 2,1\r\nOption 3,0\r\n');
      expect(r.activity).toMatchObject({ id, respondents: 1 });
      expect(r.results).toBeUndefined();
      expect(r.truncated).toBeUndefined();
      const big = (await alice('create_activity', { def: { kind: 'bigtext', title: 'Essays', anonymous: false } })).data.activity.id;
      await alice('activity', { id: big, action: 'start' });
      for (let i = 0; i < 30; i++) engageDoc().respond(big, `person${i}`, { text: 'x' });
      const cut = (await alice('get_activity_results', { id: big, format: 'csv' })).data;
      expect(cut.truncated).toBe(true);
      expect(cut.csv.length).toBeLessThanOrEqual(24_000);
      expect(cut.csv).toMatch(/^\uFEFFrow,text\r\nr0,y+\r\n/);
      expect(cut.csv).toMatch(/\r\nr\d+,y{1000}\r\n$/);
    });

    it('viewers can read results; output is capped', async () => {
      const { alice, bob, engageDoc } = await ctx();
      const id = (await alice('create_activity', { def: { kind: 'bigtext', title: 'Essays', anonymous: false } })).data.activity.id;
      await alice('activity', { id, action: 'start' });
      const e = engageDoc();
      for (let i = 0; i < 60; i++) e.respond(id, `person${i}`, { text: 'x'.repeat(2000) });
      expect((await bob('get_activity_results', { id })).data.results).toEqual({ n: 60 });
      const r = (await alice('get_activity_results', { id, includeResponses: true, limit: 100 })).data;
      expect(r.truncated).toBe(true);
      expect(r.preview.length).toBeLessThanOrEqual(32_000);
    });
  });

  it('get_session includes engage', async () => {
    const { alice, card } = await ctx();
    expect((await alice('get_session')).data.engage).toBeNull();
    const id = await card();
    await alice('activity', { id, action: 'start' });
    expect((await alice('get_session')).data.engage).toEqual({ active: true, participants: null, current: id });
    await alice('engage_session', { action: 'end' });
    expect((await alice('get_session')).data.engage).toBeNull();
  });

  it('hocuspocus-style backends without engage support say so', async () => {
    const backend = new MemoryBackend();
    backend.addBoard('b1', 'B', { alice: 'owner' });
    (backend as { openEngage?: unknown }).openEngage = async () => { const { BoardError } = await import('../src/errors.js'); throw new BoardError('unavailable', 'engage sessions need link mode for now'); };
    const svc = new BoardService({ backend, audit: () => {} });
    const alice = await connectClient(svc, principal('alice'), clients);
    expect((await alice('engage_session', { action: 'start' })).error).toMatch(/unavailable: engage sessions need link mode/);
  });

  it('BoardApi and scripts: createActivity, activities, activityResults, exportActivity', async () => {
    const { doc } = setup();
    const api = new BoardApi(new BoardStore(doc), false);
    const r = await runScript(`
      const id = board.createActivity({ kind: 'test', title: 'From a script' }, { x: 5, y: 5 });
      return { id, list: board.activities(), one: board.activity(id), res: board.activityResults(id) };
    `, hostMethods(api));
    expect(r.ok).toBe(true);
    const out = r.result as any;
    expect(out.list).toEqual([expect.objectContaining({ id: out.id, kind: 'test', title: 'From a script', state: 'draft', x: 5, y: 5, w: 480, h: 360 })]);
    expect(out.res).toMatchObject({ activity: { state: 'draft' }, def: { kind: 'test' }, results: null, rows: [] });
    const bad = await runScript(`return board.createActivity({ kind: 'nope', title: 'x' })`, hostMethods(api));
    expect(bad.ok).toBe(false);
    const noResults = await runScript(`return board.exportActivity(${JSON.stringify(out.id)})`, hostMethods(api));
    expect(noResults.error).toMatch(/no results to export/);
    expect(getKind('test')).toBeDefined();
  });
});

runKindContract(testKind, { badResponses: [{ pick: 3 }, { pick: -1 }, {}, 'zero', null] });

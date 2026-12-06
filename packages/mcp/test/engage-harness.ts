/**
 * Generic MCP test for an activity kind (plan 01, 6.3). Each kind plan (02 to 11) calls
 * runKindContract(itsKind); 01 calls it with the test kind.
 *
 * Registers the kind for the block, builds an in-memory server and walks one card through:
 * create, start (session auto-start, join URL), answers from two principals plus three direct
 * engage doc writes, results, hide and show, bad answers, stop, answer after stop, export,
 * reset (draft again, old answers ignored) and end.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, RESPONSES_MAP, getKind, registerKind, type ActivityKind } from '@open-board/schema/engage';
import { buildServer } from '../src/tools.js';
import { BoardStore } from '../src/board/store.js';
import type { BoardService } from '../src/session.js';
import type { Principal } from '../src/auth/principal.js';
import { setup, principal } from './helpers.js';

export type Call = (name: string, args?: Record<string, unknown>) => Promise<{ error?: string; data?: any }>;

/** An in-memory MCP client for one principal (closed by the caller through `clients`). */
export async function connectClient(svc: BoardService, p: Principal, clients: Client[], boardId = 'b1'): Promise<Call> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(svc, p).connect(b);
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(a);
  clients.push(c);
  return async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: { boardId, ...args } });
    const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
    return { error: r.isError ? text : undefined, data: r.isError ? undefined : JSON.parse(text) };
  };
}

export const JOIN_URL_RE = /^https:\/\/lilboardz\.com\/join\/#[A-Za-z0-9]{22}$/;

export function runKindContract(kind: ActivityKind, opts: {
  def?: unknown; responses?: unknown[]; badResponses?: unknown[];
  expectResults?: (results: any, rows: Array<{ text: string; value?: number }>) => void;
} = {}): void {
  describe(`MCP kind contract: ${kind.kind}`, () => {
    let unregister: (() => void) | undefined;
    const clients: Client[] = [];
    beforeAll(() => { if (!getKind(kind.kind)) unregister = registerKind(kind); });
    afterAll(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); unregister?.(); });

    it('create, start, answer, results, hide, stop, export, reset, end', async () => {
      const { svc, doc, backend } = setup();
      const alice = await connectClient(svc, principal('alice'), clients);
      const carol = await connectClient(svc, principal('carol'), clients);
      const responses = opts.responses ?? kind.examples.responses;
      expect(responses.length).toBeGreaterThan(0);
      const item = (i: number) => (kind.keys === 'multi' ? { itemId: `item${i}` } : {});
      const answer = (i: number) => responses[i % responses.length];

      // create
      const created = await alice('create_activity', { def: opts.def ?? kind.examples.def, x: 0, y: 0 });
      expect(created.error).toBeUndefined();
      const id: string = created.data.activity.id;
      expect(created.data.activity).toMatchObject({ kind: kind.kind, state: 'draft', respondents: 0 });

      // start: the session starts too
      const started = await alice('activity', { id, action: 'start' });
      expect(started.error).toBeUndefined();
      expect(started.data.joinUrl).toMatch(JOIN_URL_RE);
      expect(started.data.activity.state).toBe('open');
      const link = new CollabDoc(doc).engage()!;
      expect(started.data.joinUrl.endsWith(link.engageId)).toBe(true);

      // two principals, then three participants writing straight to the engage doc
      expect((await alice('respond_activity', { id, response: answer(0), ...item(0) })).data).toMatchObject({ accepted: true, respondents: 1 });
      expect((await carol('respond_activity', { id, response: answer(1), ...item(0) })).data).toMatchObject({ accepted: true, respondents: 2 });
      const engage = new EngageDoc(backend.engageDocs.get(link.engageId)!, 'phones');
      for (let i = 0; i < 3; i++) engage.respond(id, `phone${i}`, answer(i + 2), { name: `Phone ${i}` }, kind.keys === 'multi' ? { itemId: 'item0' } : undefined);

      // results (the call bridges them onto the board too)
      const res = await alice('get_activity_results', { id });
      expect(res.error).toBeUndefined();
      expect(res.data.activity).toMatchObject({ state: 'open', respondents: 5 });
      expect(kind.results.safeParse(res.data.results).success).toBe(true);
      expect(Array.isArray(res.data.rows)).toBe(true);
      expect(res.data.note).toMatch(/user content/);
      opts.expectResults?.(res.data.results, res.data.rows);
      const record = () => doc.getMap<any>('records').get(id).toJSON();
      expect(record().results).toMatchObject({ state: 'open', respondents: 5, session: link.sessionId });

      // hide and show
      expect((await alice('activity', { id, action: 'hide_results' })).data.activity.hidden).toBe(true);
      expect((await alice('get_activity_results', { id })).data.activity.hidden).toBe(true);
      expect(record().results.hidden).toBe(true);
      expect((await alice('activity', { id, action: 'show_results' })).data.activity.hidden).toBe(false);
      expect(record().results.hidden).toBe(false);

      // bad answers are refused and change nothing
      for (const bad of opts.badResponses ?? [null]) {
        const r = await alice('respond_activity', { id, response: bad, ...item(1) });
        expect(r.error, JSON.stringify(bad)).toMatch(/invalid_input/);
      }
      expect((await alice('get_activity_results', { id })).data.activity.respondents).toBe(5);

      // stop, then answers are refused
      expect((await alice('activity', { id, action: 'stop' })).data.activity.state).toBe('closed');
      expect((await carol('respond_activity', { id, response: answer(0), ...item(0) })).error).toMatch(/not open/);
      expect(record().results).toMatchObject({ state: 'closed', respondents: 5 });

      // export: a frame right of the card with the shapes in it
      const ex = await alice('activity', { id, action: 'export_stickies' });
      expect(ex.error).toBeUndefined();
      const store = new BoardStore(doc);
      const frame = store.get(ex.data.exported.frameId)!;
      expect(frame.type).toBe('frame');
      expect(frame.x).toBeGreaterThan(store.get(id)!.x);
      expect(store.children(frame.id).length).toBe(ex.data.exported.stickies);

      // reset: draft again; an old answer arriving late is ignored
      const reset = await alice('activity', { id, action: 'reset' });
      expect(reset.data.activity).toMatchObject({ state: 'draft', revision: 1, respondents: 0 });
      expect(record().results).toBeNull();
      engage.doc.getMap(RESPONSES_MAP).set(kind.keys === 'multi' ? `${id}|late|item0` : `${id}|late`, { rev: 0, at: 1, data: answer(0) });
      await alice('activity', { id, action: 'start' });
      const after = await alice('get_activity_results', { id });
      expect(after.data.activity).toMatchObject({ state: 'open', respondents: 0, revision: 1 });

      // end
      expect((await alice('engage_session', { action: 'end' })).data).toEqual({ session: null });
      expect(new CollabDoc(doc).engage()).toBeNull();
      expect(engage.session()!.endedAt).not.toBeNull();
      expect(record().results.state).toBe('closed');
    });

    it('raw responses: named activities give names and p1, p2 aliases; anonymous ones a note', async () => {
      const responses = opts.responses ?? kind.examples.responses;
      const item = kind.keys === 'multi' ? { itemId: 'item0' } : {};
      const base = (opts.def ?? kind.examples.def) as Record<string, unknown>;
      for (const anonymous of [false, true]) {
        const { svc, doc, backend } = setup();
        const alice = await connectClient(svc, principal('alice'), clients);
        const carol = await connectClient(svc, principal('carol'), clients);
        const created = await alice('create_activity', { def: { ...base, anonymous }, x: 0, y: 0 });
        if (created.error) { expect(created.error).toMatch(/invalid_input|Invalid/); continue; }
        const id: string = created.data.activity.id;
        expect((await alice('activity', { id, action: 'start' })).error).toBeUndefined();
        expect((await alice('respond_activity', { id, response: responses[0], ...item })).error).toBeUndefined();
        expect((await carol('respond_activity', { id, response: responses[1 % responses.length], ...item })).error).toBeUndefined();
        const engage = new EngageDoc(backend.engageDocs.get(new CollabDoc(doc).engage()!.engageId)!, 'phones');
        engage.respond(id, 'secretPhoneKey0', responses[2 % responses.length], { name: 'Phone 0' }, kind.keys === 'multi' ? { itemId: 'item0' } : undefined);
        const r = (await alice('get_activity_results', { id, includeResponses: true })).data;
        // Kinds that fix anonymous (quiz players always have a name) store their own value instead.
        if (r.def.anonymous !== anonymous) { expect(kind.def.safeParse({ ...base, anonymous }).success).toBe(false); continue; }
        if (anonymous) {
          expect(r.responses).toBeUndefined();
          expect(r.responsesNote).toMatch(/anonymous/);
          continue;
        }
        expect(r.responsesNote).toBeUndefined();
        expect(r.responses.length).toBeGreaterThanOrEqual(3);
        const aliases = new Set(r.responses.map((x: { participant: string }) => x.participant));
        expect([...aliases].every((a) => /^p\d+$/.test(a as string))).toBe(true);
        expect(aliases.size).toBe(3);
        expect(r.responses.find((x: { name?: string }) => x.name === 'Phone 0')).toBeDefined();
        expect(JSON.stringify(r)).not.toContain('secretPhoneKey0');
      }
    });
  });
}

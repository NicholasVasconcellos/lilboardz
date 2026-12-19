/** Engage service: host announce on writes only (#85), end with a stale link (#86), no open stamping under a live host (#158). */
import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import type { Client } from '@modelcontextprotocol/client';
import { CollabDoc } from '@open-board/schema/collab';
import { EngageDoc, RESPONSES_MAP } from '@open-board/schema/engage';
import type { EngageHandle, OpenEngageOptions } from '../src/board/backend.js';
import type { Principal } from '../src/auth/principal.js';
import { setup, principal } from './helpers.js';
import { connectClient } from './engage-harness.js';

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

const Q = { kind: 'quiz', title: 'Largest planet?', options: ['Mars', 'Jupiter', 'Venus'], correct: [1], timeLimitSec: 20 };

describe('engage service', () => {
  it('announces the agent as a host only on write calls and session starts', async () => {
    const base = setup();
    const seen: Array<{ tool: string; opts: OpenEngageOptions }> = [];
    let tool = '';
    const orig = base.backend.openEngage.bind(base.backend);
    base.backend.openEngage = (p: Principal, id: string, o: OpenEngageOptions) => { seen.push({ tool, opts: o }); return orig(p, id, o); };
    const alice = await connectClient(base.svc, principal('alice'), clients);
    const call = async (name: string, args: Record<string, unknown>) => { tool = `${name}:${String(args.action ?? '')}`; return alice(name, args); };
    const id = (await call('create_activity', { def: Q })).data.activity.id;
    await call('activity', { id, action: 'start' });
    await call('get_activity_results', { id });
    await call('engage_session', { action: 'status' });
    await call('get_session', {});
    await call('respond_activity', { id, response: { option: 1 } });
    const hostOf = (t: string) => seen.filter((s) => s.tool === t).map((s) => s.opts.host === true);
    expect(hostOf('activity:start')).toEqual([true]); // create: true
    expect(hostOf('get_activity_results:')).toEqual([false]);
    expect(hostOf('engage_session:status')).toEqual([false]);
    expect(hostOf('get_session:')).toEqual([false]);
    expect(hostOf('respond_activity:')).toEqual([true]);
  });

  it('end clears a board link whose session already ended or is missing', async () => {
    const { svc, doc, backend } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    await alice('engage_session', { action: 'start' });
    const link = new CollabDoc(doc).engage()!;
    // Ended elsewhere (another host tab) without clearing the board link.
    new EngageDoc(backend.engageDocs.get(link.engageId)!, 'web').endSession();
    expect((await alice('engage_session', { action: 'end' })).data).toEqual({ session: null });
    expect(new CollabDoc(doc).engage()).toBeNull();

    // Missing: the engage room is gone.
    await alice('engage_session', { action: 'start' });
    backend.engageDocs.delete(new CollabDoc(doc).engage()!.engageId);
    expect((await alice('engage_session', { action: 'end' })).data).toEqual({ session: null });
    expect(new CollabDoc(doc).engage()).toBeNull();
  });

  it('end keeps the link when the room only synced empty (not verifiably ended)', async () => {
    const { svc, doc, backend } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    await alice('engage_session', { action: 'start' });
    const link = new CollabDoc(doc).engage()!;
    backend.engageDocs.set(link.engageId, new Y.Doc());
    await alice('engage_session', { action: 'end' });
    expect(new CollabDoc(doc).engage()).toEqual(link);
  });

  it('a viewer cannot clear a stale link', async () => {
    const { svc, doc, backend } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const bob = await connectClient(svc, principal('bob'), clients);
    await alice('engage_session', { action: 'start' });
    backend.engageDocs.delete(new CollabDoc(doc).engage()!.engageId);
    expect((await bob('engage_session', { action: 'end' })).error).toMatch(/forbidden|editor/);
    expect(new CollabDoc(doc).engage()).not.toBeNull();
  });

  it('skips open-phase quiz stamps while another host is present; stamps at close', async () => {
    const { svc, doc, backend } = setup();
    let host = true;
    const orig = backend.openEngage.bind(backend);
    backend.openEngage = async (p: Principal, id: string, o: OpenEngageOptions): Promise<EngageHandle> => ({ ...(await orig(p, id, o)), hostPresent: () => host });
    const alice = await connectClient(svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: Q })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const engage = new EngageDoc(backend.engageDocs.get(new CollabDoc(doc).engage()!.engageId)!, 'phones');
    engage.respond(id, 'phone0', { option: 1, elapsedMs: 1 }, { name: 'P0' });
    const stamps = () => [...engage.doc.getMap(RESPONSES_MAP).keys()].filter((k) => k.startsWith(`${id}|stamp|`)).length;
    await alice('get_activity_results', { id });
    expect(stamps()).toBe(0);
    host = false;
    await alice('get_activity_results', { id });
    expect(stamps()).toBeGreaterThan(0);
  });

  it('sweeps stamps at close even while a host is present', async () => {
    const { svc, doc, backend } = setup();
    const orig = backend.openEngage.bind(backend);
    backend.openEngage = async (p: Principal, id: string, o: OpenEngageOptions): Promise<EngageHandle> => ({ ...(await orig(p, id, o)), hostPresent: () => true });
    const alice = await connectClient(svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: Q })).data.activity.id;
    await alice('activity', { id, action: 'start' });
    const engage = new EngageDoc(backend.engageDocs.get(new CollabDoc(doc).engage()!.engageId)!, 'phones');
    engage.respond(id, 'phone0', { option: 1, elapsedMs: 1 }, { name: 'P0' });
    await alice('activity', { id, action: 'stop' });
    expect([...engage.doc.getMap(RESPONSES_MAP).keys()].some((k) => k.startsWith(`${id}|stamp|`))).toBe(true);
  });
});

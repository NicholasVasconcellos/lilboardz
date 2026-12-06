/** MCP def writes follow the kind's liveFields while an activity is open or answered (#116, #129, #141, #115). */
import { describe, it, expect, afterEach } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { setup, principal } from './helpers.js';
import { connectClient } from './engage-harness.js';

const clients: Client[] = [];
afterEach(async () => { await Promise.all(clients.splice(0).map((c) => c.close())); });

describe('update_shapes on activity defs', () => {
  it('choice: structural edits refused while answered, live edits pass, allowed again after reset', async () => {
    const { svc } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: { kind: 'choice', title: 'Lunch?', options: ['Pizza', 'Salad', 'Tacos'], anonymous: false } })).data.activity.id;
    const def = (await alice('get_activity_results', { id })).data.def;
    const edit = (d: Record<string, unknown>) => alice('update_shapes', { updates: [{ id, props: { def: d } }] });

    // Draft: anything goes.
    expect((await edit({ ...def, maxVotes: 2 })).error).toBeUndefined();
    await alice('activity', { id, action: 'start' });
    expect((await alice('respond_activity', { id, response: { picks: [2] } })).data.accepted).toBe(true);

    const fewer = { ...def, maxVotes: 2, options: def.options.slice(1) };
    expect((await edit(fewer)).error).toMatch(/stop and reset.*options/);
    expect((await edit({ ...def, maxVotes: 1 })).error).toMatch(/maxVotes/);
    expect((await edit({ ...def, maxVotes: 2, anonymous: true, title: 'Dinner?', options: [{ text: 'P' }, { text: 'S' }, { text: 'T' }] })).error).toBeUndefined();
    // Back to named after answers: refused (#141).
    const cur = (await alice('get_activity_results', { id })).data.def;
    expect((await edit({ ...cur, anonymous: false })).error).toMatch(/anonymous/);

    await alice('activity', { id, action: 'stop' });
    expect((await edit({ ...cur, options: cur.options.slice(1) })).error).toMatch(/options/);
    await alice('activity', { id, action: 'reset' });
    expect((await edit({ ...cur, options: cur.options.slice(1) })).error).toBeUndefined();
  });

  it('points (#115): item text and order pass while open; adding an item or changing the total is refused', async () => {
    const { svc } = setup();
    const alice = await connectClient(svc, principal('alice'), clients);
    const id = (await alice('create_activity', { def: { kind: 'points', title: 'Split', items: ['A', 'B', 'C'] } })).data.activity.id;
    const def = (await alice('get_activity_results', { id })).data.def;
    const edit = (d: Record<string, unknown>) => alice('update_shapes', { updates: [{ id, props: { def: d } }] });
    await alice('activity', { id, action: 'start' });
    const items = def.items as Array<{ id: string; text: string }>;
    expect((await edit({ ...def, items: [{ ...items[2]!, text: 'Cee' }, items[0], items[1]] })).error).toBeUndefined();
    expect((await edit({ ...def, items: [...items, { id: 'zz', text: 'D' }] })).error).toMatch(/items/);
    expect((await edit({ ...def, total: 10 })).error).toMatch(/total/);
  });
});

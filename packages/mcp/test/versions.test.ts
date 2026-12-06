import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { deflateSync } from 'fflate';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { VERSIONS_MAP, listVersions, type VersionHeader } from '@open-board/schema/versions';
import { parseRecord } from '@open-board/schema';
import { buildServer } from '../src/tools.js';
import { BoardStore } from '../src/board/store.js';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { SCOPES, type Principal } from '../src/auth/principal.js';
import { principal } from './helpers.js';

const open: Client[] = [];
afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close())); });

function setup(o: { versionWritesPerBoardPerMinute?: number; restoresPerBoardPerMinute?: number; versionReadsPerBoardPerMinute?: number } = {}) {
  const backend = new MemoryBackend();
  const doc = backend.addBoard('b1', 'Board 1', { alice: 'owner', bob: 'viewer', carol: 'editor' });
  const svc = new BoardService({ backend, audit: () => {}, callsPerMinute: 10_000, scriptsPerMinute: 10_000, ...o });
  return { doc, svc };
}

async function connect(svc: BoardService, p: Principal = principal('alice')) {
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

const stickies = (doc: Y.Doc) => new BoardStore(doc).shapes().filter((s) => s.type === 'sticky').map((s) => String((s.props as { text?: string }).text)).sort();

async function boardWithVersion() {
  const ctx = setup();
  const alice = await connect(ctx.svc);
  await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'one' } }, { type: 'sticky', x: 300, props: { text: 'two' } }] });
  const saved = (await alice('save_version', { name: 'Two stickies' })).data;
  const ids = new BoardStore(ctx.doc).shapes().map((s) => s.id);
  await alice('update_shapes', { updates: [{ id: ids[0], props: { text: 'one, edited' } }] });
  await alice('delete_shapes', { ids: [ids[1]] });
  await alice('create_shapes', { shapes: [{ type: 'sticky', x: 600, props: { text: 'three' } }] });
  return { ...ctx, alice, saved };
}

describe('records written by MCP', () => {
  it('carry their own id, as the web store and versions require', async () => {
    const { svc, doc } = setup();
    await svc.write(principal('alice'), 'b1', (api) => { const [a, b] = api.create([{ type: 'sticky' }, { type: 'sticky', x: 400 }]); api.connect(a!, b!); });
    const maps = [...doc.getMap<Y.Map<unknown>>('records')];
    expect(maps).toHaveLength(5);
    for (const [id, m] of maps) expect(parseRecord(m.toJSON())?.id).toBe(id);
  });
});

describe('version history tools', () => {
  it('sit after undo_last_change and before the session tools', async () => {
    const { svc } = setup();
    await connect(svc);
    const names = (await open[0]!.listTools()).tools.map((t) => t.name);
    const i = names.indexOf('undo_last_change');
    expect(names.slice(i, i + 7)).toEqual(['undo_last_change', 'list_versions', 'get_version', 'save_version', 'rename_version', 'restore_version', 'get_session']);
    const tools = (await open[0]!.listTools()).tools;
    expect(tools.find((t) => t.name === 'restore_version')!.annotations).toMatchObject({ destructiveHint: true });
    expect(tools.find((t) => t.name === 'list_versions')!.annotations).toMatchObject({ readOnlyHint: true });
    expect(tools.find((t) => t.name === 'get_version')!.annotations).toMatchObject({ readOnlyHint: true });
  });

  it('save then list: named version by the AI, with untrusted note', async () => {
    const { svc, doc } = setup();
    const alice = await connect(svc);
    await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'hi' } }] });
    const saved = await alice('save_version', { name: '  Draft 1\u0007 ' });
    expect(saved.error).toBeUndefined();
    expect(saved.data).toMatchObject({ name: 'Draft 1' });
    expect(saved.data.id).toMatch(/^[A-Za-z0-9_-]{6,64}$/);
    expect(Date.parse(saved.data.at)).toBeGreaterThan(0);

    const list = (await alice('list_versions')).data;
    expect(list.total).toBe(1);
    expect(list.limits).toEqual({ named: 40, unnamed: 30 });
    expect(list.note).toMatch(/user content/);
    expect(list.versions[0]).toMatchObject({ id: saved.data.id, kind: 'manual', name: 'Draft 1', by: { name: 'AI assistant', isAgent: true, you: true }, records: 1 });
    // The create marked the AI as an editor; the save collected and cleared the mark.
    expect(list.versions[0].editors).toEqual([{ name: 'AI assistant', isAgent: true, you: true }]);
    expect([...doc.getMap(VERSIONS_MAP).keys()].filter((k) => k.startsWith('e:'))).toEqual([]);
    expect((await alice('list_versions', { namedOnly: true })).data.total).toBe(1);
    expect((await alice('save_version', { name: '\u0007' })).error).toMatch(/invalid_input/);
    expect((await alice('list_versions', { limit: 101 })).error).toBeTruthy();
  });

  it('saving a version is not undone by undo_last_change', async () => {
    const { svc, doc } = setup();
    const alice = await connect(svc);
    await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'a' } }] });
    await alice('save_version', { name: 'v1' });
    expect((await alice('undo_last_change')).data.undone).toBe(true);
    expect(stickies(doc)).toEqual([]);
    expect(listVersions(doc)).toHaveLength(1);
  });

  it('rename sets and removes a name', async () => {
    const { svc, doc } = setup();
    const alice = await connect(svc);
    const { id } = (await alice('save_version', { name: 'First' })).data;
    const r = await alice('rename_version', { versionId: id, name: 'Kickoff' });
    expect(r.data).toMatchObject({ id, name: 'Kickoff' });
    expect(listVersions(doc)[0]!.name).toBe('Kickoff');
    const cleared = await alice('rename_version', { versionId: id, name: '' });
    expect(cleared.data).toMatchObject({ id, name: null });
    expect(listVersions(doc)[0]!.name).toBeUndefined();
    expect((await alice('list_versions', { namedOnly: true })).data.total).toBe(0);
    expect((await alice('rename_version', { versionId: 'missing-id', name: 'x' })).error).toMatch(/^not_found/);
  });

  it('get_version: summary, diff against the board and find', async () => {
    const { alice, saved } = await boardWithVersion();
    const v = await alice('get_version', { versionId: saved.id, find: { text: 'two' } });
    expect(v.error).toBeUndefined();
    expect(v.data.version).toMatchObject({ id: saved.id, name: 'Two stickies', kind: 'manual' });
    expect(v.data.summary).toMatchObject({ shapeCount: 2, counts: { sticky: 2 } });
    expect(v.data.diff).toEqual({ added: 1, updated: 1, removed: 1, boardInfo: false });
    expect(v.data.shapes.total).toBe(1);
    expect(v.data.shapes.shapes[0].text).toBe('two');
    expect(v.data.note).toMatch(/user content/);
    expect((await alice('get_version', { versionId: 'nope-nope' })).error).toMatch(/^not_found/);
  });

  it('restore dry run changes nothing', async () => {
    const { alice, doc, saved } = await boardWithVersion();
    const before = Y.encodeStateVector(doc);
    const r = (await alice('restore_version', { versionId: saved.id, dryRun: true })).data;
    expect(r).toEqual({ restored: false, dryRun: true, added: 1, updated: 1, removed: 1 });
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(stickies(doc)).toEqual(['one, edited', 'three']);
  });

  it('restore changes records, writes both versions and can be undone', async () => {
    const { alice, doc, saved } = await boardWithVersion();
    await alice('update_board', { name: 'Renamed' });
    const r = (await alice('restore_version', { versionId: saved.id })).data;
    expect(r).toMatchObject({ restored: true, dryRun: false, added: 1, updated: 1, removed: 1 });
    expect(stickies(doc)).toEqual(['one', 'two']);
    expect(new BoardStore(doc).info().name).toBe('');

    const list = listVersions(doc);
    expect(list.map((h) => h.kind)).toEqual(['restore', 'before-restore', 'manual']);
    expect(list[0]!.id).toBe(r.newVersionId);
    expect(list[1]!.id).toBe(r.beforeVersionId);
    expect(list[0]!.from).toMatchObject({ id: saved.id, name: 'Two stickies' });
    // No editor mark left behind: the restore version already holds the result.
    expect([...doc.getMap(VERSIONS_MAP).keys()].filter((k) => k.startsWith('e:'))).toEqual([]);

    // Restoring the same version again: nothing to do, nothing written.
    expect((await alice('restore_version', { versionId: saved.id })).data).toMatchObject({ restored: false, added: 0, updated: 0, removed: 0 });
    expect(listVersions(doc)).toHaveLength(3);

    expect((await alice('undo_last_change')).data.undone).toBe(true);
    expect(stickies(doc)).toEqual(['one, edited', 'three']);
    expect(new BoardStore(doc).info().name).toBe('Renamed');
    expect(listVersions(doc)).toHaveLength(3);

    // The before-restore version holds the board as it was.
    const before = (await alice('get_version', { versionId: r.beforeVersionId })).data;
    expect(before.diff).toEqual({ added: 0, updated: 0, removed: 0, boardInfo: false });
  });

  it('viewer cannot save, rename or restore; token without delete scope cannot restore', async () => {
    const { svc, doc, saved } = await boardWithVersion();
    const bob = await connect(svc, principal('bob'));
    expect((await bob('list_versions')).data.total).toBe(1);
    expect((await bob('save_version', { name: 'x' })).error).toMatch(/^forbidden/);
    expect((await bob('rename_version', { versionId: saved.id, name: 'x' })).error).toMatch(/^forbidden/);
    expect((await bob('restore_version', { versionId: saved.id })).error).toMatch(/^forbidden/);

    const carol = await connect(svc, principal('carol', [SCOPES.read, SCOPES.write]));
    expect((await carol('restore_version', { versionId: saved.id })).error).toMatch(/board:delete/);
    expect((await carol('restore_version', { versionId: saved.id, dryRun: true })).error).toMatch(/board:delete/);
    expect((await carol('save_version', { name: 'carol' })).error).toBeUndefined();
    expect(stickies(doc)).toEqual(['one, edited', 'three']);

    const reader = await connect(svc, principal('alice', [SCOPES.read]));
    expect((await reader('save_version', { name: 'x' })).error).toMatch(/board:write/);
  });

  it('save and rename share a per-board rate limit', async () => {
    const { svc } = setup({ versionWritesPerBoardPerMinute: 2 });
    const alice = await connect(svc);
    const { id } = (await alice('save_version', { name: 'a' })).data;
    expect((await alice('rename_version', { versionId: id, name: 'b' })).error).toBeUndefined();
    expect((await alice('save_version', { name: 'c' })).error).toMatch(/^rate_limited/);
    // Across users too.
    const carol = await connect(svc, principal('carol'));
    expect((await carol('rename_version', { versionId: id, name: 'd' })).error).toMatch(/^rate_limited/);
  });

  it('restores are rate limited per board; dry runs are not', async () => {
    const { svc, doc } = setup({ restoresPerBoardPerMinute: 1 });
    const alice = await connect(svc);
    await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'a' } }] });
    const v1 = (await alice('save_version', { name: 'one' })).data.id;
    await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'b' } }] });
    const v2 = (await alice('save_version', { name: 'two' })).data.id;
    expect((await alice('restore_version', { versionId: v1 })).data.restored).toBe(true);
    expect((await alice('restore_version', { versionId: v2, dryRun: true })).data).toMatchObject({ dryRun: true, added: 1 });
    expect((await alice('restore_version', { versionId: v2 })).error).toMatch(/^rate_limited/);
    expect(stickies(doc)).toEqual(['a']);
  });

  it('opening versions is rate limited per board, and capped per call or script', async () => {
    const { svc } = setup({ versionReadsPerBoardPerMinute: 2 });
    const alice = await connect(svc);
    await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'a' } }] });
    const { id } = (await alice('save_version', { name: 'one' })).data;
    expect((await alice('get_version', { versionId: id })).error).toBeUndefined();
    // Across users too.
    const carol = await connect(svc, principal('carol'));
    expect((await carol('get_version', { versionId: id })).error).toBeUndefined();
    expect((await alice('get_version', { versionId: id })).error).toMatch(/^rate_limited/);
    await svc.close();
    const ctx = await boardWithVersion();
    try {
      const r = await ctx.svc.script(principal('alice'), 'b1', `
        const id = board.versions().versions[0].id;
        for (let i = 0; i < 3; i++) board.version(id);
        try { board.version(id); return 'opened'; } catch (e) { return String(e.message ?? e); }
      `);
      expect(r.ok).toBe(true);
      expect(String(r.result)).toMatch(/at most 3 versions/);
    } finally { await ctx.svc.close(); }
  });

  it('script version opens count against the per-board limit; unused ones are given back (#96)', async () => {
    const { svc } = setup({ versionReadsPerBoardPerMinute: 4 });
    const alice = await connect(svc);
    await alice('create_shapes', { shapes: [{ type: 'sticky', props: { text: 'a' } }] });
    const { id } = (await alice('save_version', { name: 'one' })).data;
    const open = (n: number) => svc.script(principal('alice'), 'b1', `
      const id = board.versions().versions[0].id;
      const out = [];
      for (let i = 0; i < ${n}; i++) { try { board.version(id); out.push('ok'); } catch (e) { out.push(String(e.message ?? e)); } }
      return out;
    `);
    try {
      // A script that opens none spends nothing.
      expect((await open(0)).result).toEqual([]);
      expect((await open(2)).result).toEqual(['ok', 'ok']);
      expect((await alice('get_version', { versionId: id })).error).toBeUndefined();
      // One token left: the script gets one open, then the board's limit.
      const r = (await open(2)).result as string[];
      expect(r[0]).toBe('ok');
      expect(r[1]).toMatch(/^rate_limited/);
      expect((await alice('get_version', { versionId: id })).error).toMatch(/^rate_limited/);
    } finally { await svc.close(); }
  });

  it('refuses a forged oversized or damaged version', async () => {
    const { svc, doc } = setup();
    const alice = await connect(svc);
    const map = doc.getMap<unknown>(VERSIONS_MAP);
    // 17 MiB of zeros deflates to a few KiB: a zip bomb past MAX_VERSION_RAW_BYTES.
    const bomb = deflateSync(new Uint8Array(17 * 1024 * 1024));
    const header = (id: string, data: Uint8Array): VersionHeader => ({
      v: 1, id, at: Date.now() - 1000, by: { key: 'peer-1', name: 'Mallory', color: '#ff0000' }, kind: 'manual', name: 'Forged',
      counts: { records: 1 }, bytes: data.byteLength, rawBytes: 1000, hash: '0123456789abcdef',
    });
    const junk = new Uint8Array([1, 2, 3, 4, 5]);
    doc.transact(() => {
      map.set('h:bomb-version', header('bomb-version', bomb));
      map.set('d:bomb-version', bomb);
      map.set('h:junk-version', header('junk-version', junk));
      map.set('d:junk-version', junk);
    });
    expect((await alice('list_versions')).data.versions.map((v: any) => v.by)).toEqual([{ name: 'Mallory' }, { name: 'Mallory' }]);
    expect((await alice('get_version', { versionId: 'bomb-version' })).error).toMatch(/^limit_exceeded/);
    expect((await alice('restore_version', { versionId: 'bomb-version' })).error).toMatch(/^limit_exceeded/);
    expect((await alice('get_version', { versionId: 'junk-version' })).error).toMatch(/^invalid_input/);
    expect((await alice('restore_version', { versionId: 'junk-version', dryRun: true })).error).toMatch(/^invalid_input/);
  });

  it('scripts can read versions but not change them', async () => {
    const { svc, doc, saved } = await boardWithVersion();
    try {
      const r = await svc.script(principal('alice'), 'b1', `
        const list = board.versions();
        const v = board.version(list.versions[0].id, { type: 'sticky' });
        return { total: list.total, name: v.version.name, n: v.shapes.total, diff: v.diff, canSave: typeof board.saveVersion };
      `);
      expect(r.ok).toBe(true);
      expect(r.result).toEqual({ total: 1, name: 'Two stickies', n: 2, diff: { added: 1, updated: 1, removed: 1, boardInfo: false }, canSave: 'undefined' });
      expect(r.saved).toBe(false);
      expect(listVersions(doc).map((h) => h.id)).toEqual([saved.id]);
    } finally { await svc.close(); }
  });

  it('a restore over many records charges the board budget at most 1000', async () => {
    const backend = new MemoryBackend();
    const doc = backend.addBoard('b1', 'Board 1', { alice: 'owner' });
    const svc = new BoardService({ backend, audit: () => {}, callsPerMinute: 10_000, changesPerBoardPerMinute: 2500 });
    const alice = await connect(svc);
    const { id } = (await alice('save_version', { name: 'empty' })).data;
    await svc.write(principal('alice'), 'b1', (api) => api.stickies(Array.from({ length: 1200 }, (_, i) => `s${i}`)), {});
    // 1200 of 2500 used; a 1200-record restore charged in full would not fit.
    expect((await alice('restore_version', { versionId: id })).data).toMatchObject({ restored: true, removed: 1200 });
    expect(new BoardStore(doc).shapes()).toHaveLength(0);
  });
});

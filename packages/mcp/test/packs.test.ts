import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { PACK_FORMAT } from '@open-board/schema';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { buildServer } from '../src/tools.js';
import { PackSource, MAX_IMPORTED_BYTES_PER_USER } from '../src/packs.js';
import { BoardStore } from '../src/board/store.js';
import { principal } from './helpers.js';
import { SCOPES } from '../src/auth/principal.js';

const icon = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="currentColor">${body}</svg>`;

function packsDir() {
  const dir = mkdtempSync(join(tmpdir(), 'packs-'));
  const pack = {
    format: PACK_FORMAT, id: 'demo', name: 'Demo', license: 'MIT',
    shapes: [
      { id: 'database', name: 'Database', tags: ['sql', 'storage'], svg: icon('<ellipse cx="12" cy="5" rx="9" ry="3"/>'), w: 24, h: 24, recolor: true },
      { id: 'server', name: 'Server', tags: ['compute'], svg: icon('<rect width="20" height="8" x="2" y="2"/>'), w: 24, h: 24, recolor: true },
      // A tampered pack file: must be cleaned on load.
      { id: 'evil', name: 'Evil', svg: `<svg viewBox="0 0 10 10" onload="alert(1)"><script>x</script><rect width="1" height="1"/></svg>`, w: 10, h: 10 },
    ],
  };
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(pack));
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ format: PACK_FORMAT, packs: [{ id: 'demo', name: 'Demo', license: 'MIT', count: 3, file: 'demo.json', preview: [] }] }));
  return dir;
}

let c: Client;
let doc: ReturnType<MemoryBackend['addBoard']>;
let svc: BoardService;

async function connectAs(userId: string, scopes?: string[]) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(svc, principal(userId, scopes)).connect(a);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(b);
  return client;
}

beforeAll(async () => {
  const backend = new MemoryBackend();
  doc = backend.addBoard('b1', 'Board 1', { alice: 'owner', bob: 'viewer' });
  svc = new BoardService({ backend, audit: () => {}, callsPerMinute: 10_000, packs: new PackSource(packsDir()) });
  c = await connectAs('alice');
});

const data = (r: unknown) => (r as { structuredContent: Record<string, unknown> }).structuredContent;
const text = (r: unknown) => JSON.stringify(r);

describe('shape packs over MCP', () => {
  it('lists packs and searches shapes', async () => {
    expect(data(await c.callTool({ name: 'list_shape_packs', arguments: {} }))).toMatchObject({ packs: [{ id: 'demo', count: 3, source: 'bundled' }] });
    const r = data(await c.callTool({ name: 'search_pack_shapes', arguments: { query: 'sql' } }));
    expect(r.shapes).toEqual([{ pack: 'demo', id: 'database', name: 'Database', tags: ['sql', 'storage'], w: 24, h: 24, recolor: true }]);
  });

  it('adds pack shapes as icon records, scaled and colored', async () => {
    const r = data(await c.callTool({ name: 'add_pack_shapes', arguments: { boardId: 'b1', shapes: [
      { pack: 'demo', id: 'database', x: 10, y: 20, color: 'blue' },
      { pack: 'demo', id: 'evil', x: 0, y: 0, w: 100 },
    ] } }));
    const ids = r.ids as string[];
    expect(ids).toHaveLength(2);
    const store = new BoardStore(doc);
    const db = store.get(ids[0]!)!;
    expect(db).toMatchObject({ type: 'icon', x: 10, y: 20, props: { w: 64, h: 64, color: 'blue', name: 'Database', pack: 'demo', shape: 'database' } });
    const evil = store.get(ids[1]!)!;
    expect(evil.props).toMatchObject({ w: 100, h: 100 });
    expect(String((evil.props as { svg: string }).svg)).not.toMatch(/onload|script/);
    const found = data(await c.callTool({ name: 'find_shapes', arguments: { boardId: 'b1', type: 'icon', text: 'database' } }));
    expect(found).toMatchObject({ shapes: [{ type: 'icon', name: 'Database', pack: 'demo/database' }] });
  });

  it('adds pack shapes with a background box and outline', async () => {
    const r = data(await c.callTool({ name: 'add_pack_shapes', arguments: { boardId: 'b1', shapes: [
      { pack: 'demo', id: 'server', x: 0, y: 0, fill: 'solid', fillColor: 'white', strokeColor: 'red' },
      { pack: 'demo', id: 'server', x: 100, y: 0 },
    ] } }));
    const [withBg, plain] = r.ids as string[];
    const store = new BoardStore(doc);
    expect(store.get(withBg!)!.props).toMatchObject({ fill: 'solid', fillColor: 'white', strokeColor: 'red' });
    const p = store.get(plain!)!.props as Record<string, unknown>;
    expect('fill' in p || 'fillColor' in p || 'strokeColor' in p).toBe(false);
    const found = data(await c.callTool({ name: 'find_shapes', arguments: { boardId: 'b1', ids: [withBg, plain] } }));
    const summaries = found.shapes as Array<{ id: string; fill?: string }>;
    expect(summaries.find((x) => x.id === withBg)?.fill).toBe('solid');
    expect(summaries.find((x) => x.id === plain)?.fill).toBeUndefined();
    expect(text(await c.callTool({ name: 'add_pack_shapes', arguments: { boardId: 'b1', shapes: [{ pack: 'demo', id: 'server', x: 0, y: 0, fillColor: 'chartreuse' }] } }))).toMatch(/invalid|fillColor/i);
  });

  it('unknown pack or shape is a clear error', async () => {
    expect(text(await c.callTool({ name: 'add_pack_shapes', arguments: { boardId: 'b1', shapes: [{ pack: 'demo', id: 'nope', x: 0, y: 0 }] } }))).toContain('not_found');
    expect(text(await c.callTool({ name: 'search_pack_shapes', arguments: { query: 'x', packId: 'nope' } }))).toContain('not_found');
  });

  it('imports an AI-made pack and uses it', async () => {
    const r = data(await c.callTool({ name: 'import_shape_pack', arguments: { pack: {
      id: 'coffee', name: 'Coffee shop', license: 'CC0-1.0',
      shapes: [{ id: 'cup', name: 'Cup', svg: icon('<path d="M4 8h12v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/>') }, { id: 'bad', svg: 'not svg' }],
    } } }));
    expect(r).toMatchObject({ id: 'coffee', count: 1, skipped: [{ id: 'bad' }] });
    const list = data(await c.callTool({ name: 'list_shape_packs', arguments: {} }));
    expect((list.packs as Array<{ id: string; source: string }>)[0]).toMatchObject({ id: 'coffee', source: 'imported' });
    const add = data(await c.callTool({ name: 'add_pack_shapes', arguments: { boardId: 'b1', shapes: [{ pack: 'coffee', id: 'cup', x: 0, y: 0, h: 128 }] } }));
    expect(add.ids).toHaveLength(1);
    expect(text(await c.callTool({ name: 'import_shape_pack', arguments: { pack: { name: 'x' } } }))).toContain('invalid_input');
  });

  it('imported packs are per user, never shadow bundled ids, and need write scope', async () => {
    const cup = icon('<circle cx="12" cy="12" r="8"/>');
    expect(data(await c.callTool({ name: 'import_shape_pack', arguments: { pack: { id: 'mine', name: 'Mine', shapes: [{ id: 'cup', svg: cup }] } } }))).toMatchObject({ id: 'mine' });
    const carol = await connectAs('carol');
    expect(text(await carol.callTool({ name: 'search_pack_shapes', arguments: { query: '', packId: 'mine' } }))).toContain('not_found');
    const carolList = data(await carol.callTool({ name: 'list_shape_packs', arguments: {} }));
    expect((carolList.packs as Array<{ id: string }>).map((x) => x.id)).not.toContain('mine');
    // A bundled id cannot be replaced, for anyone.
    const clash = text(await carol.callTool({ name: 'import_shape_pack', arguments: { pack: { id: 'demo', name: 'Demo', shapes: [{ id: 'database', svg: cup }] } } }));
    expect(clash).toContain('built-in');
    const s = data(await c.callTool({ name: 'search_pack_shapes', arguments: { query: 'sql', packId: 'demo' } }));
    expect(s.shapes).toHaveLength(1);
    // Read-only tokens cannot import.
    const reader = await connectAs('dave', [SCOPES.read]);
    expect(text(await reader.callTool({ name: 'import_shape_pack', arguments: { pack: { id: 'r', name: 'R', shapes: [{ id: 'a', svg: cup }] } } }))).toMatch(/forbidden|scope/i);
  });

  it('caps imported bytes per user', async () => {
    const erin = await connectAs('erin');
    const big = icon(`<path d="M0 0${' L1 1'.repeat(15_000)}"/>`);
    const shapes = Array.from({ length: 40 }, (_, k) => ({ id: `s${k}`, svg: big }));
    let last = '';
    for (let k = 0; k < 10; k++) {
      last = text(await erin.callTool({ name: 'import_shape_pack', arguments: { pack: { id: `p${k}`, name: `P${k}`, shapes } } }));
      if (last.includes('limited')) break;
    }
    expect(last).toContain(`${Math.round(MAX_IMPORTED_BYTES_PER_USER / 1e6)} MB`);
  });

  it('create_shapes accepts raw svg icons and cleans them', async () => {
    const r = data(await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'icon', props: { svg: '<svg width="10" height="10" onclick="x()"><circle r="4" cx="5" cy="5"/></svg>' } }] } }));
    const s = new BoardStore(doc).get((r.ids as string[])[0]!)!;
    expect((s.props as { svg: string }).svg).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="4" cx="5" cy="5"/></svg>');
    expect(text(await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'icon', props: { svg: '<html/>' } }] } }))).toMatch(/svg/i);
  });
});

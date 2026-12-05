import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { parseRecord } from '@open-board/schema';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { buildServer } from '../src/tools.js';
import { principal, setup } from './helpers.js';

const fresh = () => new BoardApi(new BoardStore(new Y.Doc()), false);

describe('custom colors (#rrggbb)', () => {
  it('creates shapes with custom fill, border, text and highlight colors, stored lowercase', () => {
    const api = fresh();
    const [geo, sticky, arrow] = api.create([
      { type: 'geo', props: { geo: 'rectangle', color: '#1A2B3C', fillColor: '#FFAA00', fill: 'solid', textColor: '#00ff00', highlight: '#ff00ff' } },
      { type: 'sticky', props: { color: '#c0ffee' } },
      { type: 'arrow', props: { color: '#123456' } },
    ]);
    expect(api.get(geo!).props).toMatchObject({ color: '#1a2b3c', fillColor: '#ffaa00', textColor: '#00ff00', highlight: '#ff00ff' });
    expect(api.get(sticky!).props).toMatchObject({ color: '#c0ffee' });
    expect(api.get(arrow!).props).toMatchObject({ color: '#123456' });
    for (const id of [geo, sticky, arrow]) expect(parseRecord(api.get(id!))).not.toBeNull();
  });

  it('updates between palette names and custom colors', () => {
    const api = fresh();
    const [id] = api.create({ type: 'geo', props: { geo: 'ellipse' } });
    api.update({ id: id!, props: { fillColor: '#ABCDEF', color: 'red' } });
    expect(api.get(id!).props).toMatchObject({ fillColor: '#abcdef', color: 'red' });
    api.update({ id: id!, props: { fillColor: 'blue' } });
    expect(api.get(id!).props).toMatchObject({ fillColor: 'blue' });
  });

  it('rejects malformed colors', () => {
    const api = fresh();
    for (const bad of ['#abc', '#12345g', 'purple', 'rgb(1,2,3)', '#1234567', 'url(x)']) {
      expect(() => api.create({ type: 'geo', props: { geo: 'rectangle', fillColor: bad } })).toThrow();
    }
  });

  it('scripts and typings know custom colors', async () => {
    expect(BOARD_API_DTS).toContain('#${string}');
    const api = fresh();
    const r = await runScript(`const [id]=board.create({type:'geo',props:{geo:'rectangle',fillColor:'#7F3FBF',fill:'solid'}});return board.get(id).props.fillColor`, hostMethods(api));
    expect(r.ok && r.result).toBe('#7f3fbf');
  });

  it('create_shapes and add_pack_shapes tools accept #rrggbb', async () => {
    const { svc, doc } = setup();
    const [a, b] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(a);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(b);
    const tools = await c.listTools();
    const pack = tools.tools.find((t) => t.name === 'add_pack_shapes')!;
    expect(JSON.stringify(pack.inputSchema)).toContain('#');
    const r = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'geo', props: { geo: 'rectangle', fillColor: '#00AA88', color: '#112233' } }] } });
    expect(r.isError).toBeFalsy();
    const recs = [...doc.getMap('records').values()].map((m) => (m as Y.Map<unknown>).get('props') as Record<string, unknown>);
    expect(recs.some((p) => p.fillColor === '#00aa88' && p.color === '#112233')).toBe(true);
    const bad = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'geo', props: { geo: 'rectangle', fillColor: '#zzz' } }] } });
    expect(bad.isError).toBe(true);
  });
});

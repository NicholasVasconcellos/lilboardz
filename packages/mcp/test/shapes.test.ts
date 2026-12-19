import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { GEO_KINDS, shapeKinds } from '../src/schema.js';
import { BOARD_API_DTS } from '../src/codemode/typings.js';
import { hostMethods } from '../src/codemode/host.js';
import { runScript } from '../src/codemode/sandbox.js';
import { parseRecord } from '@open-board/schema';

const fresh = () => new BoardApi(new BoardStore(new Y.Doc()), false);

describe('create input', () => {
  it('a non-object entry is a BoardError, not a TypeError, and creates nothing (#94)', () => {
    for (const bad of [[null], [{ type: 'sticky' }, null], [42], null, [[]]] as unknown[]) {
      const api = fresh();
      expect(() => api.create(bad as never), JSON.stringify(bad)).toThrow(expect.objectContaining({ code: 'invalid_input' }));
      expect(api.store.shapes()).toHaveLength(0);
      expect(api.writes).toBe(0);
    }
  });
});

describe('geo shape kinds', () => {
  it('lists every built-in kind, including flowchart and BPMN', () => {
    expect(GEO_KINDS.length).toBeGreaterThan(70);
    for (const id of ['rectangle', 'speech', 'cylinder', 'terminator', 'document', 'bpmn-gateway', 'bpmn-pool']) expect(GEO_KINDS).toContain(id);
    expect(shapeKinds({ category: 'bpmn' }).every((k) => k.categories.includes('bpmn'))).toBe(true);
    expect(shapeKinds({ query: 'decision' }).map((k) => k.id)).toContain('diamond');
  });

  it('creates every kind as a valid record, sized to the kind by default', () => {
    const api = fresh();
    const ids = api.create(GEO_KINDS.map((geo, i) => ({ type: 'geo' as const, x: i * 10, props: { geo, text: geo } })));
    expect(ids).toHaveLength(GEO_KINDS.length);
    const circle = api.get(ids[GEO_KINDS.indexOf('ellipse')]!);
    expect(circle.props).toMatchObject({ w: 140, h: 140 });
    for (const id of ids) expect(parseRecord(api.get(id))).not.toBeNull();
    const [sized] = api.create({ type: 'geo', props: { geo: 'ellipse', w: 50 } });
    expect(api.get(sized!).props).toMatchObject({ w: 50, h: 140 });
  });

  it('rejects unknown built-in kinds but accepts pack ids', () => {
    const api = fresh();
    expect(() => api.create({ type: 'geo', props: { geo: 'rectangel' } })).toThrow(/unknown shape kind/);
    expect(() => api.create({ type: 'geo', props: { geo: 'Bad Id' } })).toThrow();
    const [id] = api.create({ type: 'geo', props: { geo: 'azure/sql-database' } });
    expect(api.get(id!).props).toMatchObject({ geo: 'azure/sql-database' });
    expect(() => api.update({ id: id!, props: { geo: 'nope' } })).toThrow(/unknown shape kind/);
    api.update({ id: id!, props: { geo: 'cloud' } });
    expect(api.get(id!).props).toMatchObject({ geo: 'cloud' });
  });

  it('typings list the embed type', () => {
    expect(BOARD_API_DTS).toMatch(/type Type=[^;]*'embed'/);
    expect(BOARD_API_DTS).toContain('embed  {url:');
  });

  it('scripts can list kinds and the typings name them', async () => {
    expect(BOARD_API_DTS).toContain('shapeKinds(');
    expect(BOARD_API_DTS).toContain('bpmn-gateway');
    const api = fresh();
    const r = await runScript(`return board.shapeKinds({query:'cylinder'}).map(k=>k.id)`, hostMethods(api));
    expect(r.ok && r.result).toEqual(expect.arrayContaining(['cylinder']));
  });
});

describe('find selection queries (groupId, sameAs, excludeIds)', () => {
  const board = () => {
    const api = fresh();
    const [r1, r2, e1, s1, s2] = api.create([
      { type: 'geo', x: 0, props: { geo: 'rectangle' } },
      { type: 'geo', x: 200, props: { geo: 'rectangle' } },
      { type: 'geo', x: 400, props: { geo: 'ellipse' } },
      { type: 'sticky', x: 600 },
      { type: 'sticky', x: 800 },
    ]) as [string, string, string, string, string];
    return { api, r1, r2, e1, s1, s2 };
  };

  it('find groupId returns the group\'s members', () => {
    const { api, r1, e1, s1 } = board();
    const g = api.group([r1, e1]);
    const found = api.find({ groupId: g }).shapes.map((s) => s.id).sort();
    expect(found).toEqual([r1, e1].sort());
    expect(api.find({ groupId: g, type: 'geo' }).total).toBe(2);
    expect(api.find({ groupId: 'nope' }).total).toBe(0);
    expect(found).not.toContain(s1);
  });

  it('find sameAs matches type and geo kind; unknown id is not_found', () => {
    const { api, r1, r2, e1, s1, s2 } = board();
    expect(api.find({ sameAs: r1 }).shapes.map((s) => s.id).sort()).toEqual([r1, r2].sort());
    expect(api.find({ sameAs: e1 }).shapes.map((s) => s.id)).toEqual([e1]);
    expect(api.find({ sameAs: s1 }).shapes.map((s) => s.id).sort()).toEqual([s1, s2].sort());
    expect(() => api.find({ sameAs: 'shape:missing' })).toThrow(/not found/);
  });

  it('find excludeIds removes ids and keeps paging totals right', () => {
    const { api, r1, e1 } = board();
    const r = api.find({ excludeIds: [r1, e1], limit: 2 });
    expect(r.total).toBe(3);
    expect(r.shapes).toHaveLength(2);
    expect(r.nextOffset).toBe(2);
    expect(r.shapes.map((s) => s.id)).not.toContain(r1);
    const rest = api.find({ excludeIds: [r1, e1], limit: 2, offset: 2 });
    expect(rest.shapes).toHaveLength(1);
    expect(rest.nextOffset).toBeNull();
  });

  it('script typings list the new find fields', () => {
    expect(BOARD_API_DTS).toMatch(/groupId\?:string/);
    expect(BOARD_API_DTS).toMatch(/sameAs\?:string/);
    expect(BOARD_API_DTS).toMatch(/excludeIds\?:string\[\]/);
  });
});

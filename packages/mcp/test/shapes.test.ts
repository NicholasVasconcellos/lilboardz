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

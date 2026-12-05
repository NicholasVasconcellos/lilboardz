import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { parseRecord } from '@open-board/schema';

const fresh = () => { const doc = new Y.Doc(); return { doc, api: new BoardApi(new BoardStore(doc), false) }; };

describe('BoardApi', () => {
  it('creates shapes in the app layout (flat Y.Map, props as JSON) that pass the shared schema', () => {
    const { doc, api } = fresh();
    const [id] = api.create({ type: 'sticky', x: 10, y: 20, props: { text: 'hello\nworld' } });
    const s = api.get(id!);
    expect(s.props).toMatchObject({ text: 'hello\nworld', color: 'yellow', w: 200 });
    const m = doc.getMap('records').get(id!) as Y.Map<unknown>;
    expect(m.get('props')).toEqual(s.props);
    expect(parseRecord({ id, ...m.toJSON() })).not.toBeNull();
    expect(id).toMatch(/^shape:[A-Za-z0-9]{16}$/);
  });

  it('skips invalid records written by others instead of crashing', () => {
    const { doc, api } = fresh();
    const bad = new Y.Map<unknown>(); bad.set('type', 'sticky'); bad.set('props', { evil: true });
    doc.getMap('records').set('shape:planted123', bad);
    api.create({ type: 'sticky' });
    expect(api.find().total).toBe(1);
  });

  it('emoji, sticker and gif shapes: defaults, search, validation', () => {
    const { doc, api } = fresh();
    const [e, st, g] = api.create([
      { type: 'emoji', props: { emoji: '👋🏽' } },
      { type: 'emoji', x: 120, props: { emoji: '🎉', sticker: true, w: 160, h: 160 } },
      { type: 'gif', x: 400, props: { gifId: '3o7TKSjRrfIPjeiVyM', alt: 'party cat' } },
    ]);
    expect(api.get(e!).props).toEqual({ w: 96, h: 96, emoji: '👋🏽', sticker: false });
    expect(api.get(g!).props).toMatchObject({ provider: 'giphy', gifId: '3o7TKSjRrfIPjeiVyM', w: 240, h: 180 });
    for (const id of [e, st, g]) expect(parseRecord({ id, ...(doc.getMap('records').get(id!) as Y.Map<unknown>).toJSON() })).not.toBeNull();
    expect(api.find({ text: '🎉' }).shapes.map((s) => s.id)).toEqual([st]);
    expect(api.find({ text: 'party' }).shapes[0]).toMatchObject({ id: g, type: 'gif', text: 'party cat' });
    expect(api.find({ type: 'emoji' }).shapes[0]).toMatchObject({ emoji: '👋🏽' });
    expect(api.summary().counts).toMatchObject({ emoji: 2, gif: 1 });
    // Only real emoji; GIFs only by id, never a URL.
    expect(() => api.create({ type: 'emoji', props: { emoji: 'hello' } })).toThrow();
    expect(() => api.create({ type: 'emoji' })).toThrow();
    expect(() => api.create({ type: 'gif', props: { gifId: 'https://evil.example/a.gif' } })).toThrow();
    expect(() => api.create({ type: 'gif', props: { gifId: 'abcd1234', provider: 'tenor' } })).toThrow();
    api.update({ id: e!, props: { emoji: '👋🏿' } });
    expect(api.get(e!).props).toMatchObject({ emoji: '👋🏿' });
  });

  it('partial update changes only listed props', () => {
    const { api } = fresh();
    const [id] = api.create({ type: 'geo', props: { geo: 'diamond', color: 'blue', text: 'x' } });
    api.update({ id: id!, props: { text: 'y' } });
    expect(api.get(id!).props).toMatchObject({ geo: 'diamond', color: 'blue', text: 'y' });
  });

  it('rejects bad input', () => {
    const { api } = fresh();
    expect(() => api.create({ type: 'sticky', props: { color: 'neon' } })).toThrow();
    expect(() => api.create({ type: 'sticky', x: 1e9 })).toThrow();
    expect(() => api.create({ type: 'sticky', props: { text: 'x'.repeat(10_001) } })).toThrow();
    expect(() => api.create({ type: 'sticky', parentId: 'page:other' })).toThrow();
    expect(() => api.create({ type: 'sticky', meta: { constructor: 1 } })).toThrow();
    expect(() => api.create({ type: 'arrow', props: { start: { x: 5e6, y: 0 } } })).toThrow();
    expect(() => api.create({ type: 'nope' as never })).toThrow();
    const [id] = api.create({ type: 'sticky' });
    expect(() => api.update({ id: id!, props: { bogus: 1 } })).toThrow();
    expect(() => api.create({ type: 'sticky', meta: { big: 'x'.repeat(5000) } })).toThrow();
  });

  it('frames: parenting, cycle check, cascade delete, bindings removed', () => {
    const { api, doc } = fresh();
    const [f] = api.create({ type: 'frame', props: { name: 'F' } });
    const [a, b] = api.create([{ type: 'sticky', parentId: f }, { type: 'sticky', x: 400 }]);
    const arrow = api.connect(a!, b!, { text: 'next' });
    expect(api.connections(a)).toEqual([{ id: arrow, from: a, to: b, label: 'next' }]);
    expect(() => api.update({ id: f!, parentId: f })).toThrow();
    expect(() => api.update({ id: a!, parentId: 'page:' + 'x'.repeat(1000) })).toThrow();
    expect(() => api.create({ type: 'sticky', parentId: a })).toThrow(/frames/);
    expect(doc.getMap('records').size).toBe(3 + 1 + 2); // frame, 2 stickies, arrow, 2 bindings
    const removed = api.remove(f!);
    expect(removed.sort()).toEqual([f, a].sort());
    expect([...doc.getMap('records').keys()].some((k) => k.startsWith('binding:') && (doc.getMap('records').get(k) as Y.Map<unknown>).get('toId') === a)).toBe(false);
  });

  it('locked shapes cannot be edited or deleted until unlocked', () => {
    const { api } = fresh();
    const [id] = api.create({ type: 'sticky', isLocked: true });
    expect(() => api.update({ id: id!, x: 5 })).toThrow(/locked/);
    expect(() => api.remove(id!)).toThrow(/locked/);
    api.update({ id: id!, isLocked: false });
    expect(api.remove(id!)).toEqual([id]);
  });

  it('find filters and pages', () => {
    const { api } = fresh();
    api.stickies(Array.from({ length: 30 }, (_, i) => `note ${i}`), { cols: 10 });
    api.create({ type: 'text', props: { text: 'note title' } });
    const r = api.find({ type: 'sticky', limit: 10 });
    expect(r.total).toBe(30); expect(r.shapes).toHaveLength(10); expect(r.nextOffset).toBe(10);
    expect(api.find({ text: 'NOTE 2' }).total).toBe(1 + 10);
    expect(api.find({ within: { x: 0, y: 0, w: 100, h: 100 } }).total).toBeGreaterThanOrEqual(1);
    expect(api.summary().counts).toEqual({ sticky: 30, text: 1 });
  });

  it('enforces write and delete limits', () => {
    const doc = new Y.Doc();
    const api = new BoardApi(new BoardStore(doc), false, { maxWrites: 5, maxDeletes: 2, maxFind: 10 });
    expect(() => api.stickies(['a', 'b', 'c', 'd', 'e', 'f'])).toThrow(/writes/);
    const api2 = new BoardApi(new BoardStore(doc), false, { maxWrites: 50, maxDeletes: 2, maxFind: 10 });
    const ids = api2.stickies(['a', 'b', 'c']);
    expect(() => api2.remove(ids)).toThrow(/deletions/);
  });

  it('read-only api refuses writes', () => {
    const api = new BoardApi(new BoardStore(new Y.Doc()), true);
    expect(() => api.create({ type: 'sticky' })).toThrow(/read-only/);
  });
});

describe('performance on big boards (review finding H1)', () => {
  it('summary, bulk create and delete stay fast with thousands of frames', () => {
    const doc = new Y.Doc();
    const api = new BoardApi(new BoardStore(doc), false, { maxWrites: 10_000, maxDeletes: 10_000, maxFind: 500 });
    let t = Date.now();
    api.create(Array.from({ length: 4000 }, (_, i) => ({ type: 'frame' as const, x: i * 10 })));
    const createMs = Date.now() - t;
    t = Date.now();
    const fresh = new BoardApi(new BoardStore(doc), true);
    expect(fresh.summary().shapeCount).toBe(4000);
    const summaryMs = Date.now() - t;
    t = Date.now();
    new BoardApi(new BoardStore(doc), false, { maxWrites: 10, maxDeletes: 5000, maxFind: 10 }).remove(fresh.find({ limit: 500 }).shapes.map((s) => s.id));
    const deleteMs = Date.now() - t;
    expect(createMs).toBeLessThan(3000);
    expect(summaryMs).toBeLessThan(500);
    expect(deleteMs).toBeLessThan(1000);
  });

  it('500 updates on a 20k-shape board take under 1 s (security review #2)', () => {
    const doc = new Y.Doc();
    const big = new BoardApi(new BoardStore(doc), false, { maxWrites: 20_000, maxDeletes: 10, maxFind: 500 });
    big.create(Array.from({ length: 20_000 }, (_, i) => ({ type: 'sticky' as const, x: (i % 200) * 210, y: Math.floor(i / 200) * 210 })));
    const api = new BoardApi(new BoardStore(doc), false);
    const ids = api.find({ limit: 500 }).shapes.map((s) => s.id);
    const t = Date.now();
    api.update(ids.map((id) => ({ id, x: 5, props: { text: 'moved', color: 'red' } })));
    expect(Date.now() - t).toBeLessThan(1000);
    expect(api.get(ids[0]!).props).toMatchObject({ text: 'moved', color: 'red' });
    expect(api.find({ text: 'moved' }).total).toBe(500);
  });
});

import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { MAX_TOTAL_SVG_BYTES, parseRecord, sanitizeSvg } from '@open-board/schema';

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

  it('icon background: update sets fill and strokeColor, null clears, unknown props are rejected', () => {
    const { doc, api } = fresh();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';
    const [id] = api.create({ type: 'icon', props: { svg, name: 'box' } });
    api.update({ id: id!, props: { fill: 'solid', fillColor: 'yellow', strokeColor: 'blue' } });
    expect(api.get(id!).props).toMatchObject({ fill: 'solid', fillColor: 'yellow', strokeColor: 'blue' });
    const m = doc.getMap('records').get(id!) as Y.Map<unknown>;
    expect(parseRecord({ id, ...m.toJSON() })).not.toBeNull();
    api.update({ id: id!, props: { strokeColor: null } });
    expect('strokeColor' in api.get(id!).props).toBe(false);
    expect(() => api.update({ id: id!, props: { fillColor: 'neon' } })).toThrow();
    expect(() => api.update({ id: id!, props: { background: 'red' } })).toThrow();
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
    expect(api.connections(a)).toEqual([{ id: arrow, from: a, fromAnchor: { x: 1, y: 0.5 }, to: b, toAnchor: { x: 0, y: 0.5 }, label: 'next' }]);
    expect(() => api.update({ id: f!, parentId: f })).toThrow();
    expect(() => api.update({ id: a!, parentId: 'page:' + 'x'.repeat(1000) })).toThrow();
    expect(() => api.create({ type: 'sticky', parentId: a })).toThrow(/frames/);
    expect(doc.getMap('records').size).toBe(3 + 1 + 2); // frame, 2 stickies, arrow, 2 bindings
    const removed = api.remove(f!);
    expect(removed.sort()).toEqual([f, a].sort());
    expect([...doc.getMap('records').keys()].some((k) => k.startsWith('binding:') && (doc.getMap('records').get(k) as Y.Map<unknown>).get('toId') === a)).toBe(false);
  });

  it('arrow options: kind/bend/heads validate, reverse swaps heads', () => {
    const { api } = fresh();
    const [a, b] = api.create([{ type: 'geo' }, { type: 'geo', x: 400 }]);
    const arrow = api.connect(a!, b!, { kind: 'elbow', bend: 20, dash: 'dashed' });
    expect(api.get(arrow).props).toMatchObject({ kind: 'elbow', bend: 20, arrowheadStart: 'none', arrowheadEnd: 'arrow' });
    api.update({ id: arrow, props: { kind: 'curved', arrowheadStart: 'dot' } });
    api.reverse(arrow);
    expect(api.get(arrow).props).toMatchObject({ kind: 'curved', arrowheadStart: 'arrow', arrowheadEnd: 'dot' });
    expect(() => api.update({ id: arrow, props: { kind: 'zigzag' } })).toThrow();
    expect(() => api.reverse(a!)).toThrow(/not an arrow/);
  });

  it('next() adds a styled copy beside the shape, bound by an arrow, skipping occupied spots', () => {
    const { api } = fresh();
    const [a] = api.create({ type: 'geo', x: 0, y: 0, props: { w: 100, h: 50, color: 'blue', fill: 'solid', text: 'A' } });
    api.create({ type: 'sticky', x: 180, y: 0 }); // blocks the first spot to the right
    const { id, arrow } = api.next(a!, 'right', { text: 'B' });
    const s = api.get(id);
    expect(s).toMatchObject({ type: 'geo', x: 540, y: 0 }); // 180 and 360 overlap the 200px sticky
    expect(s.props).toMatchObject({ w: 100, h: 50, color: 'blue', fill: 'solid', text: 'B' });
    expect(api.connections(a)).toEqual([{ id: arrow, from: a, fromAnchor: { x: 1, y: 0.5 }, to: id, toAnchor: { x: 0, y: 0.5 } }]);
    expect(api.get(api.next(a!, 'top').id)).toMatchObject({ x: 0, y: -130 });
    expect(() => api.next(arrow, 'left')).toThrow();
    expect(() => api.next(a!, 'up' as never)).toThrow();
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

describe('text styling, new shapes, links and comments', () => {
  it('creates and updates styled text and new geo kinds that pass the shared schema', () => {
    const { doc, api } = fresh();
    const [id] = api.create({
      type: 'geo',
      props: { geo: 'star', text: 'Hi', font: 'serif', fontSize: 30, bold: true, underline: true, textColor: 'red', highlight: 'yellow', fillColor: 'blue', fill: 'solid', strokeWidth: 0 },
    });
    const m = doc.getMap('records').get(id!) as Y.Map<unknown>;
    expect(parseRecord({ id, ...m.toJSON() })).not.toBeNull();
    api.update({ id: id!, props: { geo: 'speech', italic: true, textColor: null } });
    const p = api.get(id!).props as Record<string, unknown>;
    expect(p).toMatchObject({ geo: 'speech', italic: true, bold: true, font: 'serif' });
    expect('textColor' in p).toBe(false);
    expect(() => api.update({ id: id!, props: { text: null } })).toThrow();
    expect(() => api.create({ type: 'geo', props: { geo: 'blob' } })).toThrow();
  });

  it('only accepts http, https and mailto links', () => {
    const { api } = fresh();
    const [id] = api.create({ type: 'sticky', props: { link: 'https://example.com/a' } });
    expect(api.find({ ids: [id!] }).shapes[0]).toMatchObject({ link: 'https://example.com/a' });
    expect(() => api.create({ type: 'sticky', props: { link: 'javascript:alert(1)' } })).toThrow(/link/);
    expect(() => api.update({ id: id!, props: { link: 'data:text/html,x' } })).toThrow(/link/);
    api.update({ id: id!, props: { link: null } });
    expect('link' in api.get(id!).props).toBe(false);
  });

  it('comments pin to shapes (also locked ones) and show as counts in find', () => {
    const { api } = fresh();
    const [id] = api.create({ type: 'sticky', isLocked: true, props: { text: 'x' } });
    const t1 = api.comment({ shapeId: id!, text: 'Looks good' });
    api.comment({ shapeId: id!, text: 'Second' });
    expect(api.comments({ shapeId: id! }).threads.map((t) => t.comments[0]!.text)).toEqual(['Looks good', 'Second']);
    expect(api.find({ ids: [id!] }).shapes[0]).toMatchObject({ comments: 2 });
    api.resolveComment(t1);
    expect(api.find({ ids: [id!] }).shapes[0]).toMatchObject({ comments: 1 });
    expect(() => api.comment({ shapeId: id!, text: '   ' })).toThrow(/empty/);
    expect(() => new BoardApi(api.store, true).comment({ shapeId: id!, text: 'no' })).toThrow();
  });
});

describe('board info (name and icon)', () => {
  it('reads and writes the same meta map the app uses', () => {
    const { doc, api } = fresh();
    expect(api.info()).toEqual({ name: '', icon: '' });
    expect(api.setInfo({ name: '  Sprint retro ', icon: 'rocket' })).toEqual({ name: 'Sprint retro', icon: 'rocket' });
    const meta = doc.getMap('meta');
    expect(meta.get('name')).toBe('Sprint retro');
    expect(meta.get('icon')).toBe('rocket');
    expect(api.summary()).toMatchObject({ name: 'Sprint retro', icon: 'rocket', shapeCount: 0 });
    expect(api.changed.has('board:meta')).toBe(true);
    api.setInfo({ icon: '' });
    expect(meta.has('icon')).toBe(false);
    expect(api.info().name).toBe('Sprint retro');
  });

  it('reads legacy emoji as ids and stores legacy input as the id', () => {
    const { doc, api } = fresh();
    const meta = doc.getMap('meta');
    meta.set('icon', '🎯');
    expect(api.info().icon).toBe('target');
    expect(meta.get('icon')).toBe('🎯'); // no rewrite on read
    expect(api.setInfo({ icon: '💡' })).toMatchObject({ icon: 'bulb' });
    expect(meta.get('icon')).toBe('bulb');
    expect(() => api.setInfo({ icon: 'constructor' })).toThrow(/icon/);
  });

  it('rejects bad names and icons; ignores junk written by others', () => {
    const { doc, api } = fresh();
    expect(() => api.setInfo({ icon: '<img src=x>' })).toThrow(/icon/);
    expect(() => api.setInfo({ name: 'x'.repeat(201) })).toThrow(/200/);
    expect(() => api.setInfo({ name: 5 as never })).toThrow(/string/);
    doc.getMap('meta').set('icon', 'javascript:');
    expect(api.info().icon).toBe('');
  });

  it('read-only calls cannot rename', () => {
    const doc = new Y.Doc();
    expect(() => new BoardApi(new BoardStore(doc), true).setInfo({ name: 'x' })).toThrow(/read-only/);
  });

  it('refuses icon writes past the total SVG budget', () => {
    const doc = new Y.Doc();
    const store = new BoardStore(doc);
    const svg = sanitizeSvg(`<svg viewBox="0 0 10 10"><path d="M0 0${' L1 1'.repeat(18_000)}"/></svg>`).svg;
    const fit = Math.floor(MAX_TOTAL_SVG_BYTES / svg.length);
    for (let i = 0; i < fit; i++) store.create({ type: 'icon', props: { svg, name: 'x', w: 64, h: 64 } });
    expect(() => store.create({ type: 'icon', props: { svg, name: 'x', w: 64, h: 64 } })).toThrow(/icon SVG/);
    // A fresh store over the same doc counts what is there.
    const again = new BoardStore(doc);
    const small = sanitizeSvg('<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>').svg;
    expect(() => again.create({ type: 'icon', props: { svg, name: 'x', w: 64, h: 64 } })).toThrow(/icon SVG/);
    const first = again.shapes()[0]!;
    again.update({ id: first.id, props: { svg: small } });
    expect(() => again.create({ type: 'icon', props: { svg: small, name: 'y', w: 64, h: 64 } })).not.toThrow();
  }, 30_000);
});

describe('web embeds', () => {
  it('embed shapes from a URL', () => {
    const YT = 'dQw4w9WgXcQ';
    const { doc, api } = fresh();
    const raw = (id: string) => (doc.getMap('records').get(id) as Y.Map<unknown>).toJSON();

    // create with props.url stores a provider source and default title and size, and no url key
    const [v] = api.create({ type: 'embed', x: 10, props: { url: `https://www.youtube.com/watch?v=${YT}&t=30s` } });
    expect(api.get(v!).props).toEqual({ w: 640, h: 360, title: 'YouTube video', source: { provider: 'youtube', id: YT, start: 30 } });
    expect(JSON.stringify(raw(v!).props)).not.toContain('"url"');
    expect(parseRecord({ id: v, ...raw(v!) })).not.toBeNull();

    // a generic https url is stored as a web source
    const [w] = api.create({ type: 'embed', props: { url: 'https://example.com/docs' } });
    expect(api.get(w!).props).toEqual({ w: 640, h: 480, title: 'example.com', source: { provider: 'web', url: 'https://example.com/docs' } });

    // explicit title, w and h win
    const [t] = api.create({ type: 'embed', props: { url: `https://youtu.be/${YT}`, title: 'Demo', w: 320, h: 180 } });
    expect(api.get(t!).props).toMatchObject({ title: 'Demo', w: 320, h: 180 });

    // only one side given: the other follows the provider's ratio
    const [ow] = api.create({ type: 'embed', props: { url: `https://youtu.be/${YT}`, w: 320 } });
    expect(api.get(ow!).props).toMatchObject({ w: 320, h: 180 });
    const [oh] = api.create({ type: 'embed', props: { url: 'https://example.org/page', h: 300 } });
    expect(api.get(oh!).props).toMatchObject({ w: 400, h: 300 });

    // http, localhost, IP and javascript: urls are rejected with a clear message
    for (const url of ['http://example.com/', 'https://localhost/x', 'https://10.0.0.1/', 'javascript:alert(1)', 42]) {
      expect(() => api.create({ type: 'embed', props: { url } }), String(url)).toThrow(/url must be an https page link/);
    }

    // url and source together are rejected; neither is rejected
    expect(() => api.create({ type: 'embed', props: { url: `https://youtu.be/${YT}`, source: { provider: 'youtube', id: YT } } })).toThrow(/not both/);
    expect(() => api.create({ type: 'embed', props: {} })).toThrow();
    expect(() => api.create({ type: 'embed', props: { source: { provider: 'web', url: 'javascript:alert(1)' } } })).toThrow();

    // update with props.url swaps the source and resets the title unless one is passed
    api.update({ id: v!, props: { url: 'https://www.figma.com/design/AbCdEf0123456789XyZ012/x?node-id=1-2' } });
    expect(api.get(v!).props).toEqual({ w: 640, h: 360, title: 'Figma design', source: { provider: 'figma', kind: 'design', key: 'AbCdEf0123456789XyZ012', node: '1-2' } });
    api.update({ id: v!, props: { url: 'https://vimeo.com/123456', title: 'Kept' } });
    expect(api.get(v!).props).toMatchObject({ title: 'Kept', source: { provider: 'vimeo', id: '123456' } });
    api.update({ id: v!, props: { title: 'Renamed' } });
    expect(api.get(v!).props).toMatchObject({ title: 'Renamed', source: { provider: 'vimeo', id: '123456' } });
    expect(JSON.stringify(raw(v!).props)).not.toContain('"url"');

    // find by title or site name returns the embed with its link
    expect(api.find({ text: 'Demo' }).shapes[0]).toMatchObject({ id: t, type: 'embed', text: 'Demo · youtube.com', link: `https://www.youtube.com/watch?v=${YT}` });
    expect(api.find({ text: 'example.com' }).shapes.map((s) => s.id)).toEqual([w]);

    // embeds never rotate (the app ignores rotation for them)
    expect(() => api.rotate([w!], 90)).toThrow(/nothing to turn/);

    // url on a non-embed type is still rejected
    expect(() => api.create({ type: 'sticky', props: { url: 'https://example.com/' } })).toThrow();
    expect(() => api.update({ id: w!, props: { bogus: 1 } })).toThrow();
  });
});

describe('bindTerminal', () => {
  const arrowAt = (api: BoardApi) => api.create({ type: 'arrow', x: 0, y: 0, props: { start: { x: 0, y: 0 }, end: { x: 200, y: 0 } } })[0]!;
  const storeOf = (api: BoardApi) => (api as unknown as { store: BoardStore }).store;

  it('attaches a loose end with a precise anchor', () => {
    const { api } = fresh();
    const a = arrowAt(api);
    const [g] = api.create({ type: 'geo', x: 200, y: -30, props: { w: 100, h: 60 } });
    const id = storeOf(api).bindTerminal(a, 'end', g!, { x: 0, y: 0.5 });
    const b = storeOf(api).bindings().find((x) => x.id === id)!;
    expect(b).toMatchObject({ fromId: a, toId: g, terminal: 'end', normalizedAnchor: { x: 0, y: 0.5 }, isPrecise: true });
    expect(parseRecord({ ...b })).toBeTruthy();
  });

  it('rejects a bound terminal, a locked arrow, a non-arrow, an arrow target and a missing shape', () => {
    const { api } = fresh();
    const a = arrowAt(api);
    const other = arrowAt(api);
    const [g] = api.create({ type: 'geo', x: 200, y: -30 });
    const s = storeOf(api);
    s.bindTerminal(a, 'end', g!, { x: 0, y: 0.5 });
    expect(() => s.bindTerminal(a, 'end', g!, { x: 0, y: 0.5 })).toThrow(/already connected/);
    expect(() => s.bindTerminal(g!, 'end', g!, { x: 0, y: 0.5 })).toThrow(/not an arrow/);
    expect(() => s.bindTerminal(a, 'start', other, { x: 0, y: 0.5 })).toThrow(/cannot attach to an arrow/);
    expect(() => s.bindTerminal(a, 'start', 'shape:nope', { x: 0, y: 0.5 })).toThrow(/not found/);
    expect(() => s.bindTerminal(a, 'middle' as never, g!, { x: 0, y: 0.5 })).toThrow(/terminal must be/);
    api.update({ id: other, isLocked: true });
    expect(() => s.bindTerminal(other, 'start', g!, { x: 0, y: 0.5 })).toThrow(/locked/);
  });
});

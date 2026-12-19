import { describe, it, expect, afterAll } from 'vitest';
import * as Y from 'yjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { setup, principal } from './helpers.js';

const fresh = () => new BoardApi(new BoardStore(new Y.Doc()), false);
const props = (api: BoardApi, id: string) => api.store.get(id)!.props as Record<string, unknown>;

describe('default styles (MCP parity with the app)', () => {
  it('classic boards without defaults create exactly what they did before', () => {
    const api = fresh();
    const [s, g, a] = api.create([{ type: 'sticky' }, { type: 'geo', x: 300 }, { type: 'arrow', x: 600 }]);
    expect(props(api, s!)).toEqual({ w: 200, h: 200, color: 'yellow', size: 'm', align: 'middle', text: '' });
    expect(props(api, g!)).toEqual({ w: 160, h: 100, geo: 'rectangle', color: 'black', fill: 'white', dash: 'solid', size: 'm', align: 'middle', text: '' });
    expect(Object.keys(props(api, a!)).sort()).toEqual(['arrowheadEnd', 'arrowheadStart', 'bend', 'color', 'dash', 'end', 'size', 'start', 'text']);
  });

  it('board defaults apply on every theme, above the theme, below explicit props', () => {
    const api = fresh();
    api.setDefaultStyles({ sticky: { color: 'pink' }, geo: { fill: 'solid' } });
    const [s1] = api.create({ type: 'sticky' });
    expect(props(api, s1!).color).toBe('pink');
    api.setTheme('glass');
    const [s2, g, s3] = api.create([{ type: 'sticky' }, { type: 'geo' }, { type: 'sticky', props: { color: 'green' } }]);
    expect(props(api, s2!).color).toBe('pink');
    expect(props(api, g!)).toMatchObject({ fill: 'solid', color: 'blue', strokeWidth: 2 });
    expect(props(api, s3!).color).toBe('green');
  });

  it('a given color skips the default fill color', () => {
    const api = fresh();
    api.setDefaultStyles({ geo: { fillColor: 'pink' } });
    const [a, b] = api.create([{ type: 'geo' }, { type: 'geo', props: { color: 'red' } }]);
    expect(props(api, a!).fillColor).toBe('pink');
    expect(props(api, b!).fillColor).toBeUndefined();
  });

  it('connectors and next() arrows use arrow defaults; next() copies keep the source look', () => {
    const api = fresh();
    const [g1, g2] = api.create([{ type: 'geo', props: { color: 'red' } }, { type: 'geo', x: 400 }]);
    api.setDefaultStyles({ arrow: { kind: 'curved', color: 'violet' }, geo: { color: 'green' } });
    const c = api.connect(g1!, g2!);
    expect(props(api, c)).toMatchObject({ kind: 'curved', color: 'violet' });
    expect(props(api, api.connect(g1!, g2!, { color: 'black' })).color).toBe('black');
    const n = api.next(g1!, 'bottom');
    expect(props(api, n.id).color).toBe('red');
    expect(props(api, n.arrow)).toMatchObject({ kind: 'curved', color: 'violet' });
  });

  it('stickies() uses the default size for size and spacing', () => {
    const api = fresh();
    api.setDefaultStyles({ sticky: { w: 300, h: 100 } });
    const ids = api.stickies(['a', 'b', 'c', 'd'], { cols: 2 });
    const s = ids.map((id) => api.store.get(id)!);
    expect(props(api, ids[0]!)).toMatchObject({ w: 300, h: 100 });
    expect(s[1]!.x - s[0]!.x).toBe(320);
    expect(s[2]!.y - s[0]!.y).toBe(120);
  });

  it('a default geo size applies to the default kind only', () => {
    const api = fresh();
    api.setDefaultStyles({ geo: { w: 240, h: 60 } });
    const [r, e, own] = api.create([{ type: 'geo' }, { type: 'geo', props: { geo: 'ellipse' } }, { type: 'geo', props: { w: 50 } }]);
    expect(props(api, r!)).toMatchObject({ w: 240, h: 60 });
    expect(props(api, e!).w).not.toBe(240);
    expect(props(api, own!).w).toBe(50);
  });

  it('partial merge; null clears a key, a type, or everything', () => {
    const api = fresh();
    api.setDefaultStyles({ sticky: { color: 'pink', w: 300 }, arrow: { kind: 'elbow' } });
    expect(api.setDefaultStyles({ sticky: { w: null } }).board).toEqual({ sticky: { color: 'pink' }, arrow: { kind: 'elbow' } });
    expect(api.setDefaultStyles({ arrow: null }).board).toEqual({ sticky: { color: 'pink' } });
    const r = api.setDefaultStyles(null);
    expect(r.board).toEqual({});
    expect(r.effective.sticky.color).toBe('yellow');
    expect(api.store.meta.has('styleDefaults')).toBe(false);
  });

  it('get returns board, theme and effective layers', () => {
    const api = fresh();
    api.setTheme('glass');
    api.setDefaultStyles({ arrow: { kind: 'elbow' } });
    const d = api.defaultStyles();
    expect(d.board).toEqual({ arrow: { kind: 'elbow' } });
    expect(d.theme.arrow).toMatchObject({ kind: 'curved' });
    expect(d.effective.arrow).toMatchObject({ kind: 'elbow', color: 'grey' });
  });

  it('rejects bad input and reads bad stored data as empty', () => {
    const api = fresh();
    for (const bad of [{ sticky: { nope: 1 } }, { frame: {} }, { arrow: { kind: 'zigzag' } }, { geo: { geo: 'unicorn' } }, { sticky: { w: 1 } }, 'x']) {
      let code = '';
      try { api.setDefaultStyles(bad); } catch (e) { code = (e as { code?: string }).code ?? ''; }
      expect(code, JSON.stringify(bad)).toBe('invalid_input');
    }
    api.setDefaultStyles({ geo: { geo: 'mypack/thing' } }); // pack kinds may not be loaded here
    api.store.meta.set('styleDefaults', { sticky: { color: '<script>' }, geo: 'x' });
    expect(api.defaultStyles().board).toEqual({});
    api.store.meta.set('styleDefaults', 42);
    expect(api.create({ type: 'sticky' })).toHaveLength(1);
  });

  it('missing styles is invalid_input, spends no op and clears nothing (#83)', () => {
    const api = fresh();
    api.setDefaultStyles({ sticky: { color: 'pink' } });
    const writes = api.writes;
    expect(() => api.setDefaultStyles(undefined)).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    expect(api.writes).toBe(writes);
    expect(api.defaultStyles().board).toEqual({ sticky: { color: 'pink' } });
  });

  it('read-only access cannot set defaults', () => {
    const api = new BoardApi(new BoardStore(new Y.Doc()), true);
    expect(() => api.setDefaultStyles({ sticky: { color: 'pink' } })).toThrow(/read-only/);
    expect(api.defaultStyles().board).toEqual({});
  });
});

describe('default styles through the service', () => {
  const ctx = setup();
  afterAll(() => ctx.svc.close());

  it('scripts can set defaults and new shapes follow them', async () => {
    const r = await ctx.svc.script(principal(), 'b1', `
      board.setDefaultStyles({ sticky: { color: 'violet' } });
      const id = board.create({ type: 'sticky' })[0];
      return { id, d: board.defaultStyles().board };
    `);
    expect(r.ok).toBe(true);
    const { id, d } = r.result as { id: string; d: object };
    expect(d).toEqual({ sticky: { color: 'violet' } });
    expect(new BoardStore(ctx.doc).get(id)!.props).toMatchObject({ color: 'violet' });
  });

  it('script setDefaultStyles() with no argument is invalid_input like the tool, not a spent no-op (#79)', async () => {
    const r = await ctx.svc.script(principal(), 'b1', `
      let code = '';
      try { board.setDefaultStyles(); } catch (e) { code = String(e.message); }
      return code;
    `);
    expect(r.ok).toBe(true);
    expect(r.result).toMatch(/^invalid_input/);
    expect(r.writes).toBe(0);
  });

  it('undo after a restart restores the previous defaults', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ob-undo-styles-'));
    const backend = new MemoryBackend();
    const doc = backend.addBoard('b1', 'B', { alice: 'owner' });
    const first = new BoardService({ backend, audit: () => {}, undoDir: dir });
    await first.write(principal(), 'b1', (api) => api.setDefaultStyles({ arrow: { kind: 'elbow' } }));
    await first.write(principal(), 'b1', (api) => api.setDefaultStyles({ arrow: { kind: 'curved' }, sticky: { color: 'pink' } }));
    await first.close();
    const second = new BoardService({ backend, audit: () => {}, undoDir: dir });
    expect(await second.undoLast(principal(), 'b1')).toBe(true);
    expect(new BoardStore(doc).styleDefaults()).toEqual({ arrow: { kind: 'elbow' } });
    expect(await second.undoLast(principal(), 'b1')).toBe(true);
    expect(doc.getMap('meta').has('styleDefaults')).toBe(false);
    await second.close();
  });
});

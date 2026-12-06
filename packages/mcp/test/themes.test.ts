import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { classic, THEMES, type BoardTheme } from '@open-board/schema';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { hasGeoKind } from '../src/schema.js';

const fresh = () => new BoardApi(new BoardStore(new Y.Doc()), false);
// A non-default theme with distinctive defaults, independent of what the theme threads choose.
const custom = THEMES.find((t) => t.id !== classic.id)!;

describe('themes (MCP parity with the theme picker)', () => {
  it('lists the library and marks the current theme', () => {
    const api = fresh();
    const list = api.themes();
    expect(list.map((t) => t.id)).toEqual(THEMES.map((t) => t.id));
    expect(list.filter((t) => t.current).map((t) => t.id)).toEqual(['classic']);
    expect(api.theme()).toBe('classic');
  });

  it('sets the board theme in board meta and rejects unknown ids', () => {
    const api = fresh();
    const r = api.setTheme(custom.id);
    expect(r).toEqual({ theme: custom.id, restyled: [] });
    expect(api.store.meta.get('theme')).toBe(custom.id);
    expect(() => api.setTheme('<img>')).toThrow(/unknown theme/);
    expect(api.theme()).toBe(custom.id);
  });

  it('new shapes take the theme defaults unless props say otherwise', () => {
    const api = fresh();
    const [plain] = api.create([{ type: 'sticky' }]);
    expect(api.get(plain!).props).not.toHaveProperty('font');
    api.setTheme(custom.id);
    const d = custom.defaults;
    const [s, g, own] = api.create([{ type: 'sticky' }, { type: 'geo' }, { type: 'sticky', props: { color: 'red' } }]);
    expect(api.get(s!).props).toMatchObject({ color: d.sticky.color });
    expect(api.get(g!).props).toMatchObject({ color: d.geo.color, fill: d.geo.fill, dash: d.geo.dash });
    expect(api.get(own!).props).toMatchObject({ color: 'red' });
  });

  it('applyToAll restyles shapes, keeps colors by default, skips locked', () => {
    const api = fresh();
    const [a, b, locked] = api.create([
      { type: 'geo', props: { color: 'red', fill: 'none', dash: 'dotted', textColor: 'green' } },
      { type: 'arrow', props: { color: 'blue', dash: 'dashed' } },
      { type: 'geo', props: { dash: 'dotted' }, isLocked: true },
    ]);
    const theme: BoardTheme = custom;
    const { restyled } = api.setTheme(theme.id, { applyToAll: true });
    expect(restyled).toContain(a);
    expect(restyled).not.toContain(locked);
    expect(api.get(a!).props).toMatchObject({ color: 'red', fill: theme.defaults.geo.fill, dash: theme.defaults.geo.dash, textColor: 'green' });
    expect(api.get(b!).props).toMatchObject({ color: 'blue', dash: theme.defaults.arrow.dash, kind: theme.defaults.arrow.kind });
    // With colors: colors reset and text color overrides cleared.
    api.applyTheme({ ids: [a!], colors: true });
    expect(api.get(a!).props).toMatchObject({ color: theme.defaults.geo.color });
    expect(api.get(a!).props).not.toHaveProperty('textColor');
  });

  it('exposes each theme\'s fonts and typography', () => {
    for (const t of fresh().themes()) {
      const theme = THEMES.find((x) => x.id === t.id)!;
      expect(t.typography).toEqual(theme.typography);
      expect(t.fonts).toEqual(theme.fonts);
      for (const k of ['sticky', 'geo', 'text', 'label'] as const) expect(t.typography[k]).toMatchObject({ font: expect.any(String), weight: expect.any(Number), lineHeight: expect.any(Number) });
    }
  });

  it('new text shapes follow the theme font (no font written) and auto-fit (no fontSize)', () => {
    const api = fresh();
    const withFont = THEMES.find((t) => t.defaults.sticky.font && t.defaults.sticky.font !== 'sans')!;
    api.setTheme(withFont.id);
    const [s, g, own] = api.create([{ type: 'sticky' }, { type: 'geo' }, { type: 'sticky', props: { font: 'mono', fontSize: 30 } }]);
    for (const id of [s, g]) {
      expect(api.get(id!).props).not.toHaveProperty('font');
      expect(api.get(id!).props).not.toHaveProperty('fontSize');
    }
    expect(api.get(own!).props).toMatchObject({ font: 'mono', fontSize: 30 });
  });

  it('font and fontSize overrides clear with null (back to theme font and auto-fit)', () => {
    const api = fresh();
    const [s] = api.create([{ type: 'sticky', props: { font: 'serif', fontSize: 40 } }]);
    api.update([{ id: s!, props: { font: null, fontSize: null } as never }]);
    expect(api.get(s!).props).not.toHaveProperty('font');
    expect(api.get(s!).props).not.toHaveProperty('fontSize');
  });

  it('apply to all drops own fonts, and sizes only with sizes:true', () => {
    const api = fresh();
    const [a, b] = api.create([
      { type: 'geo', props: { font: 'mono', fontSize: 30 } },
      { type: 'sticky', props: { font: 'hand', fontSize: 50 } },
    ]);
    api.setTheme(custom.id, { applyToAll: true });
    expect(api.get(a!).props).not.toHaveProperty('font');
    expect(api.get(a!).props).toMatchObject({ fontSize: 30 });
    api.applyTheme({ ids: [b!], sizes: true });
    expect(api.get(b!).props).not.toHaveProperty('font');
    expect(api.get(b!).props).not.toHaveProperty('fontSize');
  });

  it('theme list exposes default node and kind', () => {
    const list = fresh().themes();
    const by = (id: string) => list.find((t) => t.id === id)!.defaults;
    expect(by('3d').node).toBe('geo');
    expect(by('3d').geo.geo).toBe('rounded');
    expect(by('amorphous').node).toBe('sticky');
    expect(by('classic').node).toBeUndefined();
  });

  it("every theme's geo kind is a real built-in shape", () => {
    for (const t of THEMES) if (t.defaults.geo.geo) expect(hasGeoKind(t.defaults.geo.geo), t.id).toBe(true);
  });

  it('defaultNode follows the board theme', () => {
    const api = fresh();
    expect(api.defaultNode()).toEqual({ type: 'sticky' });
    api.setTheme('3d');
    expect(api.defaultNode()).toEqual({ type: 'geo', geo: 'rounded' });
    api.setTheme('amorphous');
    expect(api.defaultNode()).toEqual({ type: 'sticky' });
  });

  it("type 'node' creates the theme's node", () => {
    const api = fresh();
    const [c] = api.create({ type: 'node' });
    expect(api.get(c!)).toMatchObject({ type: 'sticky', props: { w: 200, h: 200 } });
    api.setTheme('3d');
    const d = THEMES.find((t) => t.id === '3d')!.defaults.geo;
    const [g] = api.create({ type: 'node', x: 10, y: 20 });
    expect(api.get(g!)).toMatchObject({ type: 'geo', x: 10, y: 20, props: { geo: 'rounded', w: 180, h: 110, color: d.color, fill: d.fill } });
  });

  it('node props win over theme', () => {
    const api = fresh();
    api.setTheme('3d');
    const [a, b] = api.create([{ type: 'node', props: { geo: 'diamond' } }, { type: 'node', props: { text: 'hi', color: 'red' } }]);
    expect(api.get(a!).props).toMatchObject({ geo: 'diamond' });
    expect(api.get(b!).props).toMatchObject({ geo: 'rounded', text: 'hi', color: 'red' });
  });

  it('geo without a kind takes the theme kind on themed boards and stays rectangle on classic', () => {
    const api = fresh();
    const [c] = api.create({ type: 'geo' });
    expect(api.get(c!).props).toMatchObject({ geo: 'rectangle' });
    api.setTheme('3d');
    const [t] = api.create({ type: 'geo' });
    expect(api.get(t!).props).toMatchObject({ geo: 'rounded' });
  });

  it('a bad type is still rejected', () => {
    expect(() => fresh().create({ type: 'nodes' as never })).toThrow();
  });
});

describe('paper theme and dash-dot (MCP parity)', () => {
  it('paper is listed, settable and gives new shapes its defaults', () => {
    const api = fresh();
    expect(api.themes().map((t) => t.id)).toContain('paper');
    api.setTheme('paper');
    expect(api.theme()).toBe('paper');
    const [g, s, t] = api.create([{ type: 'geo' }, { type: 'sticky' }, { type: 'geo', x: 400 }]);
    expect(api.get(g!).props).toMatchObject({ color: 'black', fill: 'solid', fillColor: 'blue', dash: 'solid' });
    expect(api.get(s!).props).toMatchObject({ color: 'yellow' });
    const arrow = api.connect(g!, t!, {});
    expect(api.get(arrow).props).toMatchObject({ kind: 'curved', color: 'black' });
  });

  it('accepts dash-dot on shapes and arrows, rejects unknown dashes', () => {
    const api = fresh();
    const [a, b] = api.create([{ type: 'geo', props: { dash: 'dashdot' } }, { type: 'geo', x: 400 }]);
    expect(api.get(a!).props).toMatchObject({ dash: 'dashdot' });
    const arrow = api.connect(a!, b!, { dash: 'dashdot' });
    expect(api.get(arrow).props).toMatchObject({ dash: 'dashdot' });
    expect(() => api.update({ id: arrow, props: { dash: 'wavy' } })).toThrow();
  });
});

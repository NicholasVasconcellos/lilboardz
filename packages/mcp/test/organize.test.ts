import { describe, it, expect, afterAll } from 'vitest';
import * as Y from 'yjs';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { buildServer } from '../src/tools.js';
import { setup, principal } from './helpers.js';

const fresh = () => new BoardApi(new BoardStore(new Y.Doc()), false);
const three = (api: BoardApi) => api.create([
  { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
  { type: 'sticky', x: 150, y: 40, props: { w: 100, h: 100 } },
  { type: 'sticky', x: 500, y: 80, props: { w: 100, h: 100 } },
]);

describe('organize (right-click menu parity)', () => {
  it('groups and ungroups via meta.groupId', () => {
    const api = fresh();
    const [a, b, c] = three(api);
    const g = api.group([a!, b!]);
    expect(api.find({ ids: [a!] }).shapes[0]!.groupId).toBe(g);
    expect(api.groupMembers([a!]).sort()).toEqual([a!, b!].sort());
    expect(api.groupMembers([c!])).toEqual([c!]);
    api.ungroup([a!, b!]);
    expect(api.groupMembers([a!])).toEqual([a!]);
    expect(() => api.group([a!])).toThrow(/at least 2/);
  });

  it('locks and unlocks, idempotently', () => {
    const api = fresh();
    const [a] = three(api);
    api.lock([a!]);
    expect(api.lock([a!])).toEqual([]);
    expect(() => api.update({ id: a!, x: 5 })).toThrow(/locked/);
    api.lock([a!], false);
    expect(api.get(a!).isLocked).toBe(false);
  });

  it('aligns and distributes', () => {
    const api = fresh();
    const ids = three(api);
    api.align(ids, 'top');
    expect(ids.map((id) => api.get(id).y)).toEqual([0, 0, 0]);
    api.distribute(ids, 'x');
    expect(ids.map((id) => api.get(id).x)).toEqual([0, 250, 500]);
    expect(() => api.distribute(ids.slice(0, 2), 'x')).toThrow(/at least 3/);
  });

  it('wraps shapes in a frame', () => {
    const api = fresh();
    const ids = three(api);
    const f = api.frame(ids, { name: 'Ideas', padding: 10 });
    expect(api.get(f)).toMatchObject({ type: 'frame', x: -10, y: -10, props: { name: 'Ideas', w: 620, h: 200 } });
    expect(api.find({ parentId: f }).total).toBe(3);
  });

  it('is reachable from scripts', async () => {
    const ctx = setup();
    try {
      const r = await ctx.svc.script(principal(), 'b1', `
        const ids = board.stickies(['a','b','c']);
        const g = board.group(ids.slice(0, 2));
        board.align(ids, 'left');
        const f = board.frame(ids, { name: 'F' });
        return { members: board.groupMembers([ids[0]]).length, g: typeof g, kids: board.find({ parentId: f }).total };
      `);
      expect(r.ok).toBe(true);
      expect(r.result).toEqual({ members: 2, g: 'string', kids: 3 });
    } finally {
      ctx.svc.close();
    }
  });
});

/**
 * Parity fixture, shared with apps/web/src/app/engine/commands.test.ts ("app fixture parity"):
 * 5 stickies, a rotated geo, a frame with a child, 4 arrows. Keep the numbers identical in both files.
 */
function parityFixture(api: BoardApi) {
  const st = (x: number, y: number) => ({ type: 'sticky' as const, x, y, props: { w: 100, h: 100 } });
  const [s1, s2, s3, s4, s5, geo, f] = api.create([
    st(0, 0), st(230, 30), st(470, -20), st(20, 260), st(300, 250),
    { type: 'geo', x: 620, y: 40, rotation: Math.PI / 2, props: { geo: 'rectangle', w: 160, h: 80 } },
    { type: 'frame', x: 900, y: 300, props: { w: 300, h: 200, name: 'Frame' } },
  ]) as string[];
  const [kid] = api.create([{ ...st(1010, 330), parentId: f! }]);
  const ends = { from: 'bottom', to: 'top' } as const;
  api.connect(s1!, s2!, {}, ends);
  api.connect(s2!, s3!, {}, ends);
  api.connect(s2!, geo!, {}, ends);
  api.connect(s4!, f!, {}, ends);
  return { sel: [s1!, s2!, s3!, s4!, s5!, geo!, f!], all: [s1!, s2!, s3!, s4!, s5!, geo!, f!, kid!] };
}
const PARITY_TIDY = [[0, -20], [220, -20], [440, -20], [0, 260], [220, 260], [820, 20], [440, 260], [550, 290]];
const PARITY_LAYOUT = [[0, 0], [180, 0], [360, -85], [0, 345], [0, 575], [330, 95], [180, 295], [290, 325]];
const FREE_ARROW_BOTTOM = [[0, 300], [300, 350], [300, 300]];
const FREE_ARROW_RIGHT = [[450, 0], [350, 100], [300, 300]];
const xy = (api: BoardApi, ids: string[]) => ids.map((id) => [api.get(id).x, api.get(id).y]);
const anchorsOf = (api: BoardApi, arrow: string) =>
  Object.fromEntries(api.store.bindings().filter((b) => b.fromId === arrow).map((b) => [b.terminal, b.normalizedAnchor]));

describe('align, distribute, tidy, layout (shared layout math)', () => {
  it('align skips locked shapes and reports them as skipped', () => {
    const api = fresh();
    const [a, b, c] = three(api);
    api.lock([c!]);
    expect(api.organize([a!, b!, c!], { op: 'align', kind: 'top' })).toEqual({ updated: [b!], skipped: [c!] });
    expect(api.get(c!).y).toBe(80);
    expect(() => api.align([a!, c!], 'top')).toThrow(/at least 2 movable/);
  });

  it('align skips bound arrows', () => {
    const api = fresh();
    const [a, b] = three(api);
    const arrow = api.connect(a!, b!);
    const r = api.organize([a!, b!, arrow], { op: 'align', kind: 'left' });
    expect(r.skipped).toEqual([arrow]);
    expect(api.get(b!).x).toBe(0);
  });

  it("align moves a frame's children with it", () => {
    const api = fresh();
    const [f, s] = api.create([{ type: 'frame', x: 0, y: 100, props: { w: 300, h: 300 } }, { type: 'sticky', x: 500, y: 0, props: { w: 100, h: 100 } }]);
    const [kid] = api.create([{ type: 'sticky', x: 20, y: 120, parentId: f!, props: { w: 100, h: 100 } }]);
    api.align([f!, s!], 'top');
    expect(xy(api, [f!, kid!])).toEqual([[0, 0], [20, 20]]);
    expect(api.get(kid!).parentId).toBe(f);
  });

  it('align moves a listed grandchild once, with its listed grandparent frame', () => {
    const api = fresh();
    const [outer, s] = api.create([{ type: 'frame', x: 0, y: 100, props: { w: 400, h: 300 } }, { type: 'sticky', x: 500, y: 0, props: { w: 100, h: 100 } }]);
    const [inner] = api.create([{ type: 'frame', x: 20, y: 120, parentId: outer!, props: { w: 200, h: 200 } }]);
    const [kid] = api.create([{ type: 'sticky', x: 40, y: 140, parentId: inner!, props: { w: 100, h: 100 } }]);
    api.align([kid!, outer!, s!], 'top');
    expect(xy(api, [outer!, inner!, kid!])).toEqual([[0, 0], [20, 20], [40, 40]]);
  });

  it('align moves a listed child of a listed locked frame', () => {
    const api = fresh();
    const [f, s] = api.create([{ type: 'frame', x: 0, y: 100, props: { w: 300, h: 300 } }, { type: 'sticky', x: 500, y: 0, props: { w: 100, h: 100 } }]);
    const [kid] = api.create([{ type: 'sticky', x: 20, y: 120, parentId: f!, props: { w: 100, h: 100 } }]);
    api.lock([f!]);
    expect(api.organize([f!, kid!, s!], { op: 'align', kind: 'top' }).skipped).toEqual([f]);
    expect(xy(api, [f!, kid!])).toEqual([[0, 100], [20, 0]]);
  });

  it('free arrows measure like the app (curve and elbow route; parity with commands.test.ts)', () => {
    const api = fresh();
    const ids = api.create([
      { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
      { type: 'arrow', x: 300, y: 100, props: { start: { x: 0, y: 0 }, end: { x: 200, y: 0 }, kind: 'curved' } },
      { type: 'arrow', x: 300, y: 300, props: { start: { x: 0, y: 0 }, end: { x: 200, y: 100 }, kind: 'elbow', bend: 150 } },
    ]) as string[];
    const before = xy(api, ids);
    api.align(ids, 'bottom');
    expect(xy(api, ids)).toEqual(FREE_ARROW_BOTTOM);
    api.update(ids.map((id, i) => ({ id, x: before[i]![0]!, y: before[i]![1]! })));
    api.align(ids, 'right');
    expect(xy(api, ids)).toEqual(FREE_ARROW_RIGHT);
  });

  it('align ignores rotation on an embed, as the app does', () => {
    const api = fresh();
    const [a, e] = api.create([
      { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
      { type: 'embed', x: 300, y: 0, props: { url: 'https://youtu.be/dQw4w9WgXcQ' } },
    ]);
    api.store.update({ id: e!, rotation: Math.PI / 2 });
    expect(api.get(e!).rotation).toBeCloseTo(Math.PI / 2);
    api.align([a!, e!], 'left');
    expect(api.get(e!).x).toBe(0);
  });

  it('align measures a rotated shape by its rotated box', () => {
    const api = fresh();
    const [a, r] = api.create([
      { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
      { type: 'sticky', x: 300, y: 0, rotation: Math.PI / 2, props: { w: 200, h: 100 } },
    ]);
    api.align([a!, r!], 'left');
    expect(api.get(r!).x).toBeCloseTo(-50);
  });

  it('align reparents a shape that leaves its frame', () => {
    const api = fresh();
    const [f, s] = api.create([{ type: 'frame', x: 0, y: 0, props: { w: 300, h: 300 } }, { type: 'sticky', x: 1000, y: 400, props: { w: 100, h: 100 } }]);
    const [kid] = api.create([{ type: 'sticky', x: 20, y: 20, parentId: f!, props: { w: 100, h: 100 } }]);
    api.align([kid!, s!], 'right');
    expect(api.get(kid!).parentId).toBe('page:main');
    api.update({ id: kid!, x: 20 });
    api.align([kid!, s!], 'top');
    api.align([kid!, s!], 'left');
    expect(api.get(s!).parentId).toBe(f);
  });

  it('tidy snaps shapes into a grid', () => {
    const api = fresh();
    const ids = api.create([[3, 0], [160, 12], [0, 150], [148, 162]].map(([x, y]) => ({ type: 'sticky' as const, x, y, props: { w: 100, h: 100 } })));
    const r = api.tidy(ids);
    expect(r.skipped).toEqual([]);
    const p = xy(api, ids);
    expect(p[0]![0]).toBe(p[2]![0]);
    expect(p[1]![0]).toBe(p[3]![0]);
    expect(p[0]![1]).toBe(p[1]![1]);
  });

  it('tidy honors cols and gap', () => {
    const api = fresh();
    const ids = api.create([0, 150, 300, 450].map((x) => ({ type: 'sticky' as const, x, y: 0, props: { w: 100, h: 100 } })));
    api.tidy(ids, { cols: 2, gap: 10 });
    expect(xy(api, ids)).toEqual([[0, 0], [110, 0], [0, 110], [110, 110]]);
  });

  it('layout arranges a connected chain right and down', () => {
    const api = fresh();
    const ids = api.create([[0, 0], [40, 300], [500, 90]].map(([x, y]) => ({ type: 'sticky' as const, x, y, props: { w: 100, h: 100 } })));
    api.connect(ids[0]!, ids[1]!);
    api.connect(ids[1]!, ids[2]!);
    api.layout(ids);
    expect(xy(api, ids)).toEqual([[0, 0], [180, 0], [360, 0]]);
    api.layout(ids, { direction: 'down', rankGap: 20 });
    expect(xy(api, ids)).toEqual([[0, 0], [0, 120], [0, 240]]);
  });

  it('layout resets bends and re-anchors arrow ends', () => {
    const api = fresh();
    const ids = api.create([[0, 0], [40, 300]].map(([x, y]) => ({ type: 'sticky' as const, x, y, props: { w: 100, h: 100 } })));
    const arrow = api.connect(ids[0]!, ids[1]!, { bend: 30 }, { from: 'bottom', to: 'top' });
    api.layout(ids, { direction: 'right' });
    expect((api.get(arrow).props as { bend: number }).bend).toBe(0);
    expect(anchorsOf(api, arrow)).toEqual({ start: { x: 1, y: 0.5 }, end: { x: 0, y: 0.5 } });
    expect(api.changed.has(arrow)).toBe(true);
  });

  it('layout: two bindings on one arrow end use the lowest binding id (same rule as the app)', () => {
    const api = fresh();
    const ids = api.create([[0, 0], [40, 300], [500, 600]].map(([x, y]) => ({ type: 'sticky' as const, x, y, props: { w: 100, h: 100 } })));
    const arrow = api.connect(ids[0]!, ids[1]!, {}, { from: 'bottom', to: 'top' });
    const end = api.store.bindings().find((b) => b.fromId === arrow && b.terminal === 'end')!;
    const extra = { ...end, id: 'binding:------', toId: ids[2]! };
    api.store.records.set(extra.id, new Y.Map(Object.entries(extra)));
    api.layout(ids, { direction: 'right' });
    const anchor = (bid: string) => api.store.bindings().find((b) => b.id === bid)!.normalizedAnchor;
    expect(anchor(extra.id)).toEqual({ x: 0, y: 0.5 });
    expect(anchor(end.id)).toEqual({ x: 0.5, y: 0 });
  });

  it('layout without arrows is invalid_input', () => {
    const api = fresh();
    const ids = three(api);
    expect(() => api.layout(ids)).toThrow(/at least one arrow/);
    expect(() => api.organize(ids, { op: 'layout', direction: 'up' as never })).toThrow(/direction/);
  });

  it('app fixture parity', () => {
    const api = fresh();
    const { sel, all } = parityFixture(api);
    const before = xy(api, all);
    api.tidy(sel);
    expect(xy(api, all)).toEqual(PARITY_TIDY);
    // Back to the start, then lay out.
    api.update(all.map((id, i) => ({ id, x: before[i]![0]!, y: before[i]![1]! })));
    expect(xy(api, all)).toEqual(before);
    api.layout(sel, { direction: 'right' });
    expect(xy(api, all)).toEqual(PARITY_LAYOUT);
  });

  it('tidy and layout through organize_shapes return updated and skipped', async () => {
    const ctx = setup();
    const [a, b] = InMemoryTransport.createLinkedPair();
    await buildServer(ctx.svc, principal()).connect(b);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(a);
    try {
      const call = async (args: Record<string, unknown>) => {
        const r = await c.callTool({ name: 'organize_shapes', arguments: { boardId: 'b1', ...args } });
        const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
        return r.isError ? { error: text } : JSON.parse(text);
      };
      const ids = await ctx.svc.write(principal(), 'b1', (api) => {
        const list = api.create([[0, 0], [40, 300], [500, 90]].map(([x, y]) => ({ type: 'sticky' as const, x, y, props: { w: 100, h: 100 } })));
        api.connect(list[0]!, list[1]!);
        return list;
      });
      const list = ids.result as string[];
      const t = await call({ action: 'tidy', ids: list, gap: 10 });
      expect(t.skipped).toEqual([]);
      expect(Array.isArray(t.updated)).toBe(true);
      const l = await call({ action: 'layout', ids: list.slice(0, 2), direction: 'down' });
      expect(l).toMatchObject({ skipped: [] });
      const al = await call({ action: 'align', ids: list, align: 'left' });
      expect(al).toHaveProperty('skipped');
      expect((await call({ action: 'layout', ids: [list[2], list[1]] })).error).toMatch(/at least one arrow/);
    } finally {
      await c.close();
      ctx.svc.close();
    }
  });

  it('tidy and layout are reachable from scripts', async () => {
    const ctx = setup();
    try {
      const r = await ctx.svc.script(principal(), 'b1', `
        const ids = board.stickies(['a','b','c']);
        board.connect(ids[0], ids[1]);
        const t = board.tidy(ids, { cols: 1 });
        const l = board.layout(ids.slice(0, 2), { direction: 'down' });
        return { t: t.skipped.length, l: l.updated.length > 0 };
      `);
      expect(r.ok).toBe(true);
      expect(r.result).toEqual({ t: 0, l: true });
    } finally {
      ctx.svc.close();
    }
  });
});

describe('locked shapes (app parity)', () => {
  it('can be grouped, reordered and framed, but not moved, edited or turned', () => {
    const api = fresh();
    const [a, b] = three(api);
    api.lock([a!]);
    const g = api.group([a!, b!]);
    expect(api.find({ ids: [a!] }).shapes[0]!.groupId).toBe(g);
    api.ungroup([a!]);
    api.update({ id: a!, order: 'front' });
    const f = api.frame([a!, b!]);
    expect(api.get(a!).parentId).toBe(f);
    expect(api.get(a!).isLocked).toBe(true);
    expect(() => api.update({ id: a!, x: 5 })).toThrow(/locked/);
    expect(() => api.update({ id: a!, meta: { groupId: 'x', other: 1 } })).toThrow(/locked/);
    expect(() => api.update({ id: a!, props: { text: 'hi' } })).toThrow(/locked/);
    expect(() => api.rotate([a!], 90)).toThrow(/nothing to turn/);
    expect(api.rotate([a!, b!], 90)).toEqual([b!]);
  });
});

describe('rotate & flip', () => {
  const near = (n: number, m: number) => expect(Math.abs(n - m)).toBeLessThan(1e-9);

  it('rotates one shape in place and keeps 90° steps exact', () => {
    const api = fresh();
    const [a] = api.create([{ type: 'geo', x: 0, y: 0, props: { geo: 'triangle', w: 100, h: 50 } }]);
    api.rotate([a!], 90);
    expect(api.get(a!)).toMatchObject({ x: 0, y: 0, rotation: Math.PI / 2 });
    expect(api.find({ ids: [a!] }).shapes[0]!.rotation).toBe(90);
    api.rotate([a!], -180);
    expect(api.get(a!).rotation).toBe((3 * Math.PI) / 2);
    api.setRotation([a!], 0);
    expect(api.get(a!).rotation).toBe(0);
    expect(api.find({ ids: [a!] }).shapes[0]!.rotation).toBeUndefined();
  });

  it('rotates several shapes around their combined center', () => {
    const api = fresh();
    const [a, b] = api.create([
      { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
      { type: 'sticky', x: 200, y: 0, props: { w: 100, h: 100 } },
    ]);
    api.rotate([a!, b!], 90); // pivot (150, 50): a's center (50,50) -> (150,-50)
    near(api.get(a!).x, 100); near(api.get(a!).y, -100);
    near(api.get(b!).x, 100); near(api.get(b!).y, 100);
  });

  it('flips geo shapes by toggling flipX / flipY and mirrors the angle', () => {
    const api = fresh();
    const [a] = api.create([{ type: 'geo', x: 10, y: 20, rotation: Math.PI / 4, props: { geo: 'triangle', w: 100, h: 50 } }]);
    api.flip([a!], 'horizontal');
    expect(api.get(a!)).toMatchObject({ x: 10, y: 20, props: { flipX: true } });
    near(api.get(a!).rotation, (7 * Math.PI) / 4);
    expect(api.find({ ids: [a!] }).shapes[0]!.flipX).toBe(true);
    api.flip([a!], 'horizontal');
    expect((api.get(a!).props as Record<string, unknown>).flipX).toBeUndefined();
    api.flip([a!], 'vertical');
    expect((api.get(a!).props as Record<string, unknown>).flipY).toBe(true);
  });

  it('mirrors positions, pen points, arrow ends and bound anchors', () => {
    const api = fresh();
    const [s1, s2, pen] = api.create([
      { type: 'sticky', x: 0, y: 0, props: { w: 100, h: 100 } },
      { type: 'sticky', x: 300, y: 0, props: { w: 100, h: 100 } },
      { type: 'draw', x: 0, y: 200, props: { points: [[0, 0, 0.5], [100, 50, 0.5]] } },
    ]);
    const arrow = api.connect(s1!, s2!);
    const before = api.store.bindings().find((b) => b.toId === s1)!;
    api.store.setAnchor(before.id, { x: 0.9, y: 0.5 });
    api.flip([s1!, s2!, pen!], 'horizontal'); // pivot x = 200
    expect(api.get(s1!).x).toBe(300);
    expect(api.get(s2!).x).toBe(0);
    expect((api.get(pen!).props as { points: number[][] }).points.map((p) => p[0])).toEqual([100, 0]);
    expect(api.store.bindings().find((b) => b.id === before.id)!.normalizedAnchor.x).toBeCloseTo(0.1);
    expect(api.get(arrow).isLocked).toBe(false);
  });

  it('flip keeps a side-routed elbow\'s bend on the right side', () => {
    const api = fresh();
    const [a, b] = api.create([{ type: 'geo', x: 0, y: 0, props: { w: 100, h: 60 } }, { type: 'geo', x: 400, y: -300, props: { w: 100, h: 60 } }]);
    // Top to bottom: vertical first, so the bend shifts a horizontal segment.
    const arrow = api.connect(a!, b!, { kind: 'elbow', bend: 20 }, { from: 'top', to: 'bottom' });
    api.flip([a!, b!, arrow], 'horizontal');
    expect((api.get(arrow).props as { bend: number }).bend).toBe(20);
    api.flip([a!, b!, arrow], 'vertical');
    expect((api.get(arrow).props as { bend: number }).bend).toBe(-20);
  });

  it('skips frames and rejects bad input', () => {
    const api = fresh();
    const [a] = three(api);
    const f = api.frame([a!]);
    expect(() => api.rotate([f], 45)).toThrow(/nothing to turn/);
    expect(() => api.rotate([a!], Number.NaN)).toThrow(/degrees/);
    expect(() => api.flip([a!], 'diagonal' as never)).toThrow(/axis/);
  });

  it('organize_shapes tool: rotate, set_rotation, flip', async () => {
    const ctx = setup();
    const [a, b] = InMemoryTransport.createLinkedPair();
    await buildServer(ctx.svc, principal()).connect(b);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(a);
    try {
      const call = async (args: Record<string, unknown>) => {
        const r = await c.callTool({ name: 'organize_shapes', arguments: { boardId: 'b1', ...args } });
        const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
        return r.isError ? { error: text } : JSON.parse(text);
      };
      const created = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'geo', props: { geo: 'triangle' } }] } });
      const id = JSON.parse((created.content as Array<{ text: string }>)[0]!.text).ids[0] as string;
      expect(await call({ action: 'rotate', ids: [id], degrees: 90 })).toEqual({ updated: [id] });
      expect((await call({ action: 'rotate', ids: [id] })).error).toMatch(/needs degrees/);
      expect(await call({ action: 'flip_horizontal', ids: [id] })).toEqual({ updated: [id] });
      await call({ action: 'set_rotation', ids: [id], degrees: 45 });
      const r = await ctx.svc.read(principal(), 'b1', (api) => api.get(id));
      expect(r).toMatchObject({ rotation: Math.PI / 4, props: { flipX: true } });
    } finally {
      await c.close();
      ctx.svc.close();
    }
  });

  it('is reachable from scripts', async () => {
    const ctx = setup();
    try {
      const r = await ctx.svc.script(principal(), 'b1', `
        const [id] = board.stickies(['a']);
        board.rotate([id], 45);
        board.flip([id], 'vertical');
        return board.find({ ids: [id] }).shapes[0].rotation;
      `);
      expect(r.ok).toBe(true);
      expect(r.result).toBe(315);
    } finally {
      ctx.svc.close();
    }
  });
});

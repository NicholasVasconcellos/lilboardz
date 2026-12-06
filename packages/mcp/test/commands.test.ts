import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describeCommands, planCommand } from '@open-board/schema/commands';
import { getTheme } from '@open-board/schema';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { BoardStore } from '../src/board/store.js';
import { BoardApi } from '../src/board/api.js';
import { buildServer } from '../src/tools.js';
import { setup, principal } from './helpers.js';

const fresh = () => { const doc = new Y.Doc(); const store = new BoardStore(doc); return { doc, store, api: new BoardApi(store, false) }; };
const props = (store: BoardStore, id: string) => store.get(id)!.props as Record<string, unknown>;

describe('BoardApi.command', () => {
  it('run_board_command builds a swimlane: pool, nested lane frames, right parents', () => {
    const { api, store } = fresh();
    const r = api.command('#swimlane vertical, Design, Build, Ship');
    const pool = store.get(r.refs.pool!)!;
    expect(pool.type).toBe('frame');
    expect(pool.parentId).toBe('page:main');
    const lanes = [0, 1, 2].map((i) => store.get(r.refs[`lane:${i}`]!)!);
    expect(lanes.map((l) => (l.props as { name: string }).name)).toEqual(['Design', 'Build', 'Ship']);
    for (const l of lanes) expect(l.parentId).toBe(pool.id);
    expect(lanes[1]!.x).toBe(lanes[0]!.x + (lanes[0]!.props as { w: number }).w);
    expect(r.ids).toHaveLength(4);
    expect(r.arrows).toEqual([]);
  });

  it('run_board_command flow creates bound arrows with side anchors', () => {
    const { api, store } = fresh();
    const r = api.command('#flow down, A, B, C');
    expect(r.arrows).toHaveLength(2);
    const bs = store.bindings().filter((b) => b.fromId === r.arrows[0]);
    const start = bs.find((b) => b.terminal === 'start')!, end = bs.find((b) => b.terminal === 'end')!;
    expect(start.toId).toBe(r.refs['step:0']);
    expect(start.normalizedAnchor).toEqual({ x: 0.5, y: 1 });
    expect(end.toId).toBe(r.refs['step:1']);
    expect(end.normalizedAnchor).toEqual({ x: 0.5, y: 0 });
    // kind=node: the board's default shape kind
    expect(props(store, r.refs['step:0']!).geo).toBe('rectangle');
    expect(props(store, r.refs['step:0']!).text).toBe('A');
  });

  it('default placement is right of existing content; x,y override it', () => {
    const { api, store } = fresh();
    expect(store.get(api.command('#grid 1, 1').ids[0]!)).toMatchObject({ x: 0, y: 0 });
    api.create({ type: 'geo', x: 1000, y: -50, props: { w: 100, h: 100 } });
    const b = api.summary().bounds!;
    const r = api.command('#stickies a, b');
    expect(store.get(r.ids[0]!)).toMatchObject({ x: b.x + b.w + 120, y: b.y });
    const q = api.command('#stickies c', { x: -500, y: 300 });
    expect(store.get(q.ids[0]!)).toMatchObject({ x: -500, y: 300 });
  });

  it('defaults: inside parentId when given; a lone x or y keeps the other default', () => {
    const { api, store } = fresh();
    const [f] = api.create({ type: 'frame', x: 500, y: 700, props: { w: 2000, h: 2000 } });
    const r = api.command('#stickies a', { parentId: f });
    expect(store.get(r.ids[0]!)).toMatchObject({ x: 540, y: 760, parentId: f });
    const q = api.command('#stickies b', { x: -300 });
    const b = api.summary().bounds!;
    expect(store.get(q.ids[0]!)!.y).toBe(b.y);
    expect(store.get(q.ids[0]!)!.x).toBe(-300);
  });

  it('parentId puts top-level shapes in that frame', () => {
    const { api, store } = fresh();
    const [f] = api.create({ type: 'frame', x: 0, y: 0, props: { w: 2000, h: 2000 } });
    const r = api.command('#kanban A, B', { x: 100, y: 100, parentId: f });
    expect(store.get(r.refs.pool!)!.parentId).toBe(f);
    expect(store.get(r.refs['col:0']!)!.parentId).toBe(r.refs.pool);
  });

  it('parse errors return invalid_input with the same message as planCommand', () => {
    const { api } = fresh();
    const p = planCommand('#grid 3, 99');
    if (p.ok) throw new Error('expected an error');
    expect(() => api.command('#grid 3, 99')).toThrow(p.errors[0]!.message);
    try {
      api.command('#nope');
    } catch (e) {
      expect((e as { code?: string }).code).toBe('invalid_input');
    }
  });

  it('theme defaults apply to created shapes', () => {
    const { api, store } = fresh();
    api.setTheme('dark');
    const r = api.command('#stickies one');
    const want = getTheme('dark').defaults.sticky.color;
    expect(props(store, r.ids[0]!).color).toBe(want);
  });

  it('every command runs through the MCP adapter', () => {
    const { api } = fresh();
    for (const c of describeCommands()) {
      const line = c.name === 'stickies' ? '#stickies a, b' : `#${c.name}`;
      expect(() => api.command(line), line).not.toThrow();
    }
  });

  it('command respects maxWrites', () => {
    const api = new BoardApi(new BoardStore(new Y.Doc()), false, { maxWrites: 5, maxDeletes: 10, maxFind: 10 });
    expect(() => api.command('#grid 3, 3')).toThrow(/writes/);
  });
});

describe('text command tools', () => {
  const open: Client[] = [];
  afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close())); });

  async function client(svc: BoardService) {
    const [t1, t2] = InMemoryTransport.createLinkedPair();
    await buildServer(svc, principal('alice')).connect(t2);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(t1);
    open.push(c);
    return async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: args });
      const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
      return { error: r.isError ? text : undefined, data: r.isError ? undefined : (JSON.parse(text) as any) };
    };
  }

  it('run_board_command writes once; a failing command writes nothing; undo_last_change reverts the whole command', async () => {
    const { svc, doc } = setup();
    const call = await client(svc);
    const before = new BoardStore(doc).shapes().length;
    const bad = await call('run_board_command', { boardId: 'b1', command: '#grid 3, 99' });
    expect(bad.error).toMatch(/cols: expected a number from 1 to 20/);
    expect(new BoardStore(doc).shapes()).toHaveLength(before);
    const r = (await call('run_board_command', { boardId: 'b1', command: '#flow A, B, C' })).data;
    expect(r.ids).toHaveLength(3);
    expect(r.arrows).toHaveLength(2);
    expect(new BoardStore(doc).shapes()).toHaveLength(before + 5);
    const undo = await call('undo_last_change', { boardId: 'b1' });
    expect(undo.error).toBeUndefined();
    expect(new BoardStore(doc).shapes()).toHaveLength(before);
    expect(new BoardStore(doc).bindings()).toHaveLength(0);
  });

  it('list_board_commands equals describeCommands()', async () => {
    const { svc } = setup();
    const call = await client(svc);
    expect((await call('list_board_commands', {})).data).toEqual({ commands: describeCommands() });
  });

  it('board.command and board.commands work in a script', async () => {
    const { svc, doc } = setup();
    const call = await client(svc);
    const r = await call('run_board_script', { boardId: 'b1', code: `
      const k = board.command('#kanban To do, Doing, Done', { x: 0, y: 0 });
      return { n: k.ids.length, pool: !!k.refs.pool, names: board.commands().map((c) => c.name) };
    ` });
    expect(r.error).toBeUndefined();
    expect(r.data.result.n).toBe(4);
    expect(r.data.result.pool).toBe(true);
    expect(r.data.result.names).toEqual(describeCommands().map((c) => c.name));
    expect(new BoardStore(doc).shapes().filter((s) => s.type === 'frame')).toHaveLength(4);
  });

  it('command respects maxWrites (limit_exceeded, nothing saved)', async () => {
    const backend = new MemoryBackend();
    const doc = backend.addBoard('b1', 'Board 1', { alice: 'owner' });
    const svc = new BoardService({ backend, audit: () => {}, callsPerMinute: 10_000, scriptsPerMinute: 10_000, limits: { maxWrites: 5 } });
    const call = await client(svc);
    const r = await call('run_board_command', { boardId: 'b1', command: '#grid 3, 3' });
    expect(r.error).toMatch(/limit_exceeded|writes/);
    expect(new BoardStore(doc).shapes()).toHaveLength(0);
  });
});

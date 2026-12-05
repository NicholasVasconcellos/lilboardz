import { describe, it, expect, afterAll } from 'vitest';
import { setup, principal } from './helpers.js';
import { BoardStore } from '../src/board/store.js';
import { SCOPES } from '../src/auth/principal.js';

const ctx = setup();
afterAll(() => ctx.svc.close());

describe('code mode through the service (worker + staging)', () => {
  it('chains many edits in one atomic commit and returns a small result', async () => {
    const { svc, doc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const f = board.create({ type: 'frame', props: { name: 'Retro', w: 2000, h: 1000 } })[0];
      const ids = board.stickies(['went well', 'to improve', 'actions'], { parentId: f, color: 'green' });
      board.connect(ids[0], ids[1], { text: 'then' });
      board.arrange(ids, { cols: 3 });
      const n = board.next(ids[2], 'right', { text: 'follow-up' });
      board.reverse(n.arrow);
      return { frame: f, n: board.find({ parentId: f }).total };
    `);
    expect(r.ok).toBe(true);
    expect(r.saved).toBe(true);
    expect((r.result as { n: number }).n).toBe(4);
    expect(new BoardStore(doc).shapes().length).toBe(7);
  });

  it('board.addAtArrowEnd works from a script', async () => {
    const { svc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const [s] = board.create({ type: 'geo', x: 9000, y: 9000, props: { geo: 'ellipse' } });
      const [a] = board.create({ type: 'arrow', x: 9100, y: 9200, props: { start: { x: 0, y: 0 }, end: { x: 0, y: 300 } } });
      const n = board.addAtArrowEnd(a, { text: 'after' });
      const c = board.connections(n.id);
      return { terminal: n.terminal, geo: board.get(n.id).props.geo, linked: c.length, s: typeof s };
    `);
    expect(r.ok).toBe(true);
    expect(r.result).toEqual({ terminal: 'end', geo: 'rectangle', linked: 1, s: 'string' });
  });

  it('board.flow() is available in code mode', async () => {
    const { svc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const [s] = board.create({ type: 'sticky', x: 5000, y: 5000 });
      const f = board.flow(s, [{ dir: 'right', text: 'a' }, { dir: 'bottom', branch: true }, { dir: 'bottom' }, { dir: 'left', from: 'start' }]);
      const m = board.next(s, 'top', { mode: 'fork' });
      return { n: f.nodes.length, a: f.arrows.length, m: typeof m.id };
    `);
    expect(r.ok).toBe(true);
    expect(r.result).toEqual({ n: 4, a: 4, m: 'string' });
  });

  it('run_board_script: board.find({ sameAs, excludeIds, groupId })', async () => {
    const { svc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const [a, b, c] = board.create([
        { type: 'geo', x: 5000, props: { geo: 'hexagon' } },
        { type: 'geo', x: 5200, props: { geo: 'hexagon' } },
        { type: 'geo', x: 5400, props: { geo: 'star' } },
      ]);
      const g = board.group([a, c]);
      return {
        same: board.find({ sameAs: a }).total,
        except: board.find({ sameAs: a, excludeIds: [a] }).shapes.map((s) => s.id),
        group: board.find({ groupId: g }).total,
        b,
      };
    `, true);
    expect(r.ok).toBe(true);
    const out = r.result as { same: number; except: string[]; group: number; b: string };
    expect(out.same).toBe(2);
    expect(out.except).toEqual([out.b]);
    expect(out.group).toBe(2);
  });

  it('sets an icon background and outline via board.update', async () => {
    const { svc, doc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg>';
      const id = board.create({ type: 'icon', props: { svg, name: 'box' } })[0];
      board.update({ id, props: { fill: 'solid', fillColor: 'white', strokeColor: 'grey' } });
      return id;
    `);
    expect(r).toMatchObject({ ok: true, saved: true });
    expect(new BoardStore(doc).get(r.result as string)!.props).toMatchObject({ fill: 'solid', fillColor: 'white', strokeColor: 'grey' });
  });

  it("board.create({type:'embed',props:{url}}) works in a script", async () => {
    const { svc, doc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const id = board.create({ type: 'embed', props: { url: 'https://youtu.be/dQw4w9WgXcQ' } })[0];
      return { id, found: board.find({ type: 'embed', text: 'YouTube' }).shapes.map((s) => s.link) };
    `);
    expect(r).toMatchObject({ ok: true, saved: true });
    const res = r.result as { id: string; found: string[] };
    expect(new BoardStore(doc).get(res.id)!.props).toMatchObject({ title: 'YouTube video', source: { provider: 'youtube', id: 'dQw4w9WgXcQ' } });
    expect(res.found).toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('a throwing script saves nothing', async () => {
    const { svc, doc } = ctx;
    const before = new BoardStore(doc).shapes().length;
    const r = await svc.script(principal(), 'b1', `board.stickies(['a','b']); throw new Error('nope')`);
    expect(r).toMatchObject({ ok: false, saved: false });
    expect(r.error).toMatch(/nope/);
    expect(new BoardStore(doc).shapes().length).toBe(before);
  });

  it('dry run reports changes without saving', async () => {
    const { svc, doc } = ctx;
    const before = new BoardStore(doc).shapes().length;
    const r = await svc.script(principal(), 'b1', `return board.stickies(['a','b']).length`, true);
    expect(r).toMatchObject({ ok: true, saved: false, result: 2, changed: 2 });
    expect(new BoardStore(doc).shapes().length).toBe(before);
  });

  it('infinite loop does not block the main thread and is stopped', async () => {
    const { svc } = ctx;
    let ticks = 0;
    const iv = setInterval(() => ticks++, 20);
    const r = await svc.script(principal(), 'b1', `while(true){}`);
    clearInterval(iv);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/timeout/);
    expect(ticks).toBeGreaterThan(50); // event loop kept running during the ~5 s script
  });

  it('needs board:script scope, editor role, and board:delete for deletions', async () => {
    const { svc } = ctx;
    await expect(svc.script(principal('alice', [SCOPES.read, SCOPES.write]), 'b1', 'return 1')).rejects.toThrow(/board:script/);
    await expect(svc.script(principal('bob'), 'b1', 'return 1')).rejects.toThrow(/viewer/);
    const noDel = principal('alice', [SCOPES.read, SCOPES.write, SCOPES.script]);
    await expect(svc.script(noDel, 'b1', `board.remove(board.find({type:'sticky'}).shapes.map(s=>s.id).slice(0,1))`)).rejects.toThrow(/board:delete/);
  });

  it('a caught limit error still blocks the save (review finding M1)', async () => {
    const { svc, doc } = ctx;
    await svc.write(principal(), 'b1', (api) => api.create(Array.from({ length: 250 }, () => ({ type: 'text' as const }))));
    const before = new BoardStore(doc).shapes().length;
    const r = await svc.script(principal(), 'b1', `const ids = board.find({type:'text',limit:500}).shapes.map(s=>s.id); try { board.remove(ids) } catch (e) {} board.create({type:'text'}); return 'done'`);
    expect(r.ok).toBe(false);
    expect(r.saved).toBe(false);
    expect(new BoardStore(doc).shapes().length).toBe(before);
  });

  it('one script at a time per user (review finding M3)', async () => {
    const { svc } = ctx;
    const slow = svc.script(principal('carol'), 'b1', `const t=Date.now(); while(Date.now()-t<800){}; return 1`);
    await new Promise((r) => setTimeout(r, 50));
    await expect(svc.script(principal('carol'), 'b1', `return 2`)).rejects.toThrow(/already have a script/);
    await expect(svc.script(principal('alice'), 'b1', `return 3`)).resolves.toMatchObject({ result: 3 });
    await expect(slow).resolves.toMatchObject({ result: 1 });
  });

  it('script edits are undoable', async () => {
    const { svc, doc } = ctx;
    const before = new BoardStore(doc).shapes().length;
    await svc.script(principal('carol'), 'b1', `board.stickies(['x','y','z'])`);
    expect(new BoardStore(doc).shapes().length).toBe(before + 3);
    expect(await svc.undoLast(principal('carol'), 'b1')).toBe(true);
    expect(new BoardStore(doc).shapes().length).toBe(before);
  });

  it("script can read board.defaultNode() and create type 'node'", async () => {
    const { svc, doc } = ctx;
    const r = await svc.script(principal(), 'b1', `
      const n = board.defaultNode();
      const [id] = board.create({ type: 'node', props: { text: 'idea' } });
      return { n, type: board.get(id).type };
    `);
    expect(r.ok).toBe(true);
    expect(new BoardStore(doc).themeId()).toBe('classic');
    expect(r.result).toEqual({ n: { type: 'sticky' }, type: 'sticky' });
  });
});

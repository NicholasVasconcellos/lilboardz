import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { KEYMAP } from '@open-board/schema/keymap';
import { LESSONS } from '@open-board/schema';
import { SignJWT } from 'jose';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createHttpServer } from '../src/http.js';
import { createVerifier } from '../src/auth/verifier.js';
import { setup, ALL } from './helpers.js';
import { BoardStore } from '../src/board/store.js';
import type { AddressInfo } from 'node:net';

const SECRET = 'test-secret-test-secret-test-secret-123';
const ISSUER = 'https://app.test';
let base = '';
let url = '';
let http: ReturnType<typeof createHttpServer>;
const ctx = setup();

async function token(sub = 'alice', scope = ALL.join(' '), aud?: string, opts: { exp?: string; secret?: string } = {}) {
  return new SignJWT({ scope, client_id: 'test-client' })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer(ISSUER).setAudience(aud ?? url).setSubject(sub)
    .setIssuedAt().setExpirationTime(opts.exp ?? '5m').sign(new TextEncoder().encode(opts.secret ?? SECRET));
}

beforeAll(async () => {
  // Bind first to learn the port, then build the server with the right public URL.
  const probe = createHttpServer({ publicUrl: 'http://localhost/mcp', issuer: ISSUER, verifier: createVerifier({ issuer: ISSUER, audience: 'http://localhost/mcp', hs256Secret: SECRET, allowDevSecret: true }), service: ctx.svc, port: 0, host: '127.0.0.1' });
  await probe.listen();
  const port = (probe.server.address() as AddressInfo).port;
  await new Promise<void>((r) => probe.server.close(() => r()));
  base = `http://localhost:${port}`;
  url = `${base}/mcp`;
  http = createHttpServer({ publicUrl: url, issuer: ISSUER, verifier: createVerifier({ issuer: ISSUER, audience: url, hs256Secret: SECRET, allowDevSecret: true }), service: ctx.svc, port, host: '127.0.0.1' });
  await http.listen();
});
afterAll(() => http.close());

async function client(t: string) {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${t}` } } }));
  return c;
}

describe('HTTP transport', () => {
  it('refuses the HS256 dev secret unless explicitly in development', () => {
    expect(() => createVerifier({ issuer: ISSUER, audience: url, hs256Secret: SECRET })).toThrow(/development/);
  });

  it('serves protected resource metadata', async () => {
    const r = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ resource: url, authorization_servers: [ISSUER] });
  });

  it('401 with resource_metadata when no token / bad token', async () => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain('resource_metadata=');
    for (const t of [
      await token('alice', ALL.join(' '), 'https://other.example/mcp'), // wrong audience
      await token('alice', ALL.join(' '), undefined, { secret: 'x'.repeat(40) }), // wrong key
      await token('alice', ALL.join(' '), undefined, { exp: '-1m' }), // expired
      'not-a-jwt',
    ]) {
      const r2 = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: '{}' });
      expect(r2.status).toBe(401);
    }
  });

  it('rejects a malformed boards claim instead of widening access (review finding M5)', async () => {
    const t = await new SignJWT({ scope: ALL.join(' '), boards: 'b2' }).setProtectedHeader({ alg: 'HS256' }).setIssuer(ISSUER).setAudience(url).setSubject('alice').setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));
    const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: '{}' });
    expect(r.status).toBe(401);
  });

  it('refuses foreign Origin and Host (DNS rebinding)', async () => {
    const t = await token();
    const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${t}`, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(r.status).toBe(403);
    const r2 = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${t}`, origin: 'http://localhost:1', 'content-type': 'application/json' }, body: '{}' });
    expect(r2.status).toBe(403); // same host, different port
  });

  it('missing scope on a write tool gets an insufficient_scope challenge', async () => {
    const t = await token('alice', 'board:read');
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${t}` } } }));
    const err = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'sticky' }] } }).then((r) => JSON.stringify(r), (e) => String(e));
    expect(err).toMatch(/insufficient_scope|403|board:write/);
    await c.close().catch(() => {});
  });

  it('engage_session (a mixed read/write tool) gets the board:write challenge too', async () => {
    const t = await token('alice', 'board:read');
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${t}` } } }));
    const err = await c.callTool({ name: 'engage_session', arguments: { boardId: 'b1', action: 'start' } }).then((r) => JSON.stringify(r), (e) => String(e));
    expect(err).toMatch(/insufficient_scope|403|board:write/);
    await c.close().catch(() => {});
  });

  it('modern client: lists tools and edits a board end to end', async () => {
    const c = await client(await token());
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name)).toEqual(['list_boards', 'rename_board', 'star_board', 'list_spaces', 'create_space', 'rename_space', 'delete_space', 'move_board_to_space', 'get_board_summary', 'find_shapes', 'get_shape', 'list_shape_kinds', 'list_shortcuts', 'list_tutorials', 'create_shapes', 'update_shapes', 'reset_aspect_ratio', 'delete_shapes', 'connect_shapes', 'connect_sequence', 'move_connector_segment', 'set_connection_anchor', 'get_flow', 'add_next_shape', 'add_shape_at_arrow_end', 'build_flow', 'run_board_command', 'list_board_commands', 'organize_shapes', 'list_comments', 'add_comment', 'reply_comment', 'resolve_comment', 'move_comment', 'delete_comment', 'update_board', 'list_themes', 'set_board_theme', 'apply_theme_to_shapes', 'get_default_styles', 'set_default_styles', 'run_board_script', 'list_shape_packs', 'search_pack_shapes', 'add_pack_shapes', 'import_shape_pack', 'undo_last_change', 'list_versions', 'get_version', 'save_version', 'rename_version', 'restore_version', 'get_session', 'send_chat_message', 'send_reaction', 'timer', 'voting', 'poll', 'presentation', 'capture_view', 'private_mode', 'set_board_note', 'engage_session', 'create_activity', 'activity', 'respond_activity', 'get_activity_results']);
    expect(tools.find((t) => t.name === 'find_shapes')?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === 'delete_shapes')?.annotations?.destructiveHint).toBe(true);

    const kinds = await c.callTool({ name: 'list_shape_kinds', arguments: { query: 'database' } });
    expect((kinds.structuredContent as { kinds: Array<{ id: string }> }).kinds.map((k) => k.id)).toContain('cylinder');

    // list_shortcuts: every listed entry, platform key names, search and group filters.
    type Row = { id: string; group: string; keys: string[]; mcpTool?: string };
    const sc = async (args: Record<string, unknown>) => (await c.callTool({ name: 'list_shortcuts', arguments: args })).structuredContent as { platform: string; shortcuts: Row[] };
    const all = await sc({});
    expect(all.platform).toBe('windows');
    expect(all.shortcuts.length).toBe(KEYMAP.filter((b) => !('listed' in b && b.listed === false)).length);
    expect(all.shortcuts.find((r) => r.id === 'edit.undo')!.keys).toEqual(['Ctrl+Z']);
    expect((await sc({ platform: 'mac' })).shortcuts.find((r) => r.id === 'edit.undo')!.keys).toEqual(['⌘Z']);
    expect((await sc({ query: 'undo' })).shortcuts.map((r) => r.id)).toContain('edit.undo');
    const arrange = (await sc({ group: 'Arrange' })).shortcuts;
    expect(arrange.length).toBeGreaterThan(5);
    expect(arrange.every((r) => r.group === 'Arrange')).toBe(true);
    // Rows that point at a tool name a real one.
    const names = new Set(tools.map((t) => t.name));
    for (const r of all.shortcuts) if (r.mcpTool) expect(names.has(r.mcpTool), `${r.id} -> ${r.mcpTool}`).toBe(true);
    expect((await c.callTool({ name: 'list_shortcuts', arguments: { group: 'Nope' } })).isError).toBe(true);
    // list_shortcuts returns default keys with the per-device note; rows mark customizable entries.
    expect((all as unknown as { note: string }).note).toMatch(/Default keys.*Settings > Advanced/);
    // list_tutorials: every lesson with steps and an app path; one lesson by id; unknown id is an error.
    type Lesson = { id: string; path: string; steps: Array<{ title: string; keys: string[] }> };
    const tut = (await c.callTool({ name: 'list_tutorials', arguments: {} })).structuredContent as { lessons: Lesson[] };
    expect(tut.lessons.length).toBe(LESSONS.length);
    expect(tut.lessons.every((l) => l.path === `/app/?tour=${l.id}` && l.steps.length > 0)).toBe(true);
    const one = (await c.callTool({ name: 'list_tutorials', arguments: { lesson: 'frames-undo-help', platform: 'mac' } })).structuredContent as { lessons: Lesson[] };
    expect(one.lessons.map((l) => l.id)).toEqual(['frames-undo-help']);
    expect(one.lessons[0]!.steps.find((s) => s.title === 'Undo anything')!.keys).toEqual(['⌘Z', '⌘⇧Z']);
    expect((await c.callTool({ name: 'list_tutorials', arguments: { lesson: 'nope' } })).isError).toBe(true);
    expect(tools.find((t) => t.name === 'list_tutorials')?.annotations?.readOnlyHint).toBe(true);
    const custom = (id: string) => (all.shortcuts.find((r) => r.id === id) as Row & { customizable?: boolean })!.customizable;
    expect(custom('edit.undo')).toBe(true);
    expect(custom('edit.escape')).toBe(false);
    const flow = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'geo', props: { geo: 'terminator', text: 'Start' } }] } });
    expect(flow.isError).toBeFalsy();
    const boards = await c.callTool({ name: 'list_boards', arguments: {} });
    expect(JSON.stringify(boards.content)).toContain('b1');
    const space = await c.callTool({ name: 'create_space', arguments: { name: 'Work' } });
    const spaceId = (space.structuredContent as { space: { id: string } }).space.id;
    expect((await c.callTool({ name: 'move_board_to_space', arguments: { boardId: 'b1', spaceId } })).isError).toBeFalsy();
    expect((await c.callTool({ name: 'star_board', arguments: { boardId: 'b1', starred: true } })).isError).toBeFalsy();
    const inSpace = await c.callTool({ name: 'list_boards', arguments: { spaceId, view: 'starred' } });
    expect((inSpace.structuredContent as { boards: Array<{ id: string; starred: boolean }> }).boards).toMatchObject([{ id: 'b1', starred: true }]);
    const created = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'sticky', props: { text: 'from MCP' } }] } });
    expect(created.isError).toBeFalsy();
    const node = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'node', props: { text: 'node' } }] } });
    expect(node.isError).toBeFalsy();
    const nodeId = (node.structuredContent as { ids: string[] }).ids[0]!;
    expect(new BoardStore(ctx.doc).get(nodeId)!.type).toBe('sticky');
    const renamed = await c.callTool({ name: 'update_board', arguments: { boardId: 'b1', name: 'Retro', icon: 'rocket' } });
    expect(renamed.structuredContent).toMatchObject({ name: 'Retro', icon: 'rocket' });
    for (const bad of ['<b>', 'unicorn', '🚀']) {
      const badIcon = await c.callTool({ name: 'update_board', arguments: { boardId: 'b1', icon: bad } }).then((r) => r.isError, () => true);
      expect(badIcon, bad).toBe(true);
    }
    const themes = await c.callTool({ name: 'list_themes', arguments: { boardId: 'b1' } });
    expect((themes.structuredContent as { themes: Array<{ id: string; current: boolean }> }).themes.find((t) => t.current)?.id).toBe('classic');
    expect((themes.structuredContent as { themes: Array<{ typography: { sticky: { font: string } } }> }).themes[0]!.typography.sticky.font).toBeTruthy();
    const sized = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'sticky', props: { text: 'sized', font: 'serif', fontSize: 40 } }] } });
    const sizedId = (sized.structuredContent as { ids: string[] }).ids[0]!;
    const themed = await c.callTool({ name: 'set_board_theme', arguments: { boardId: 'b1', themeId: 'dark', applyToAll: true, resetTextSizes: true } });
    const sizedProps = new BoardStore(ctx.doc).get(sizedId)!.props as Record<string, unknown>;
    expect('font' in sizedProps || 'fontSize' in sizedProps).toBe(false);
    expect(themed.structuredContent).toMatchObject({ theme: 'dark' });
    expect(new BoardStore(ctx.doc).themeId()).toBe('dark');
    expect((await c.callTool({ name: 'set_board_theme', arguments: { boardId: 'b1', themeId: 'nope' } })).isError).toBe(true);
    expect((await c.callTool({ name: 'apply_theme_to_shapes', arguments: { boardId: 'b1' } })).isError).toBeFalsy();
    const setDefaults = await c.callTool({ name: 'set_default_styles', arguments: { boardId: 'b1', styles: { arrow: { kind: 'elbow', arrowheadStart: 'dot' } } } });
    expect(setDefaults.structuredContent).toMatchObject({ board: { arrow: { kind: 'elbow', arrowheadStart: 'dot' } }, effective: { arrow: { kind: 'elbow' } } });
    const two = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'geo', x: 5000, y: 0 }, { type: 'geo', x: 5400, y: 0 }] } });
    const [g1, g2] = (two.structuredContent as { ids: string[] }).ids;
    const linked = await c.callTool({ name: 'connect_shapes', arguments: { boardId: 'b1', fromId: g1, toId: g2 } });
    expect(linked.isError).toBeFalsy();
    const conn = new BoardStore(ctx.doc).shapes().filter((s) => s.type === 'arrow').pop()!;
    expect(conn.props).toMatchObject({ kind: 'elbow', arrowheadStart: 'dot' });
    expect((await c.callTool({ name: 'set_default_styles', arguments: { boardId: 'b1', styles: { arrow: { kind: 'zigzag' } } } })).isError).toBe(true);
    expect((await c.callTool({ name: 'set_default_styles', arguments: { boardId: 'b1' } })).isError).toBe(true);
    const got = await c.callTool({ name: 'get_default_styles', arguments: { boardId: 'b1' } });
    expect((got.structuredContent as { board: object }).board).toEqual({ arrow: { kind: 'elbow', arrowheadStart: 'dot' } });
    expect((await c.callTool({ name: 'set_default_styles', arguments: { boardId: 'b1', reset: true } })).structuredContent).toMatchObject({ board: {} });
    const script = await c.callTool({ name: 'run_board_script', arguments: { boardId: 'b1', code: `return board.find({text:'from mcp'}).total` } });
    expect((script.structuredContent as { result: number }).result).toBe(1);
    const ids = (created.structuredContent as { ids: string[] }).ids;
    const locked = await c.callTool({ name: 'organize_shapes', arguments: { boardId: 'b1', action: 'lock', ids } });
    expect(locked.isError).toBeFalsy();
    expect(new BoardStore(ctx.doc).get(ids[0]!)?.isLocked).toBe(true);
    expect(new BoardStore(ctx.doc).shapes().some((s) => (s.props as { text?: string }).text === 'from MCP')).toBe(true);
    const newId = (created.structuredContent as { ids: string[] }).ids[0]!;
    const commented = await c.callTool({ name: 'add_comment', arguments: { boardId: 'b1', shapeId: newId, text: 'nice' } });
    expect(commented.isError).toBeFalsy();
    const listed = await c.callTool({ name: 'list_comments', arguments: { boardId: 'b1', shapeId: newId } });
    expect(JSON.stringify(listed.structuredContent)).toContain('nice');
    // Audit lines carry a hashed board label, never the raw id (it's the secret in link mode).
    const logged = (ctx.audit as Array<{ board?: string }>).map((e) => e.board).filter(Boolean);
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.every((b) => /^b_[0-9a-f]{12}$/.test(b!) && b !== "b1")).toBe(true);
    await c.close();
  });

  it('viewer gets a clear tool error, not a crash', async () => {
    const c = await client(await token('bob'));
    const r = await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [{ type: 'sticky' }] } });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toMatch(/viewer/);
    await c.close();
  });

  it('legacy 2025-11-25 client (initialize handshake) still works', async () => {
    const t = await token();
    const headers = { authorization: `Bearer ${t}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' };
    const init = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'legacy', version: '1' } } }) });
    expect(init.status).toBe(200);
    const text = await init.text();
    expect(text).toContain('open-board');
    const list = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
    expect(await list.text()).toContain('run_board_script');
  });
});

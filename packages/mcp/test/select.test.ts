import { describe, it, expect, beforeAll } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { buildServer } from '../src/tools.js';
import { principal } from './helpers.js';

let c: Client;

beforeAll(async () => {
  const backend = new MemoryBackend();
  backend.addBoard('b1', 'Board 1', { alice: 'owner' });
  const svc = new BoardService({ backend, audit: () => {}, callsPerMinute: 10_000 });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(svc, principal('alice')).connect(a);
  c = new Client({ name: 'test', version: '1' });
  await c.connect(b);
});

const data = (r: unknown) => (r as { structuredContent: Record<string, unknown> }).structuredContent;
const ids = (r: unknown) => (data(r).shapes as Array<{ id: string }>).map((s) => s.id).sort();

describe('find_shapes selection queries over MCP', () => {
  it('find_shapes tool accepts groupId, sameAs and excludeIds', async () => {
    const made = data(await c.callTool({ name: 'create_shapes', arguments: { boardId: 'b1', shapes: [
      { type: 'geo', x: 0, props: { geo: 'rectangle' } },
      { type: 'geo', x: 200, props: { geo: 'rectangle' } },
      { type: 'geo', x: 400, props: { geo: 'diamond' } },
    ] } })).ids as string[];
    const [r1, r2, d1] = made as [string, string, string];
    const g = data(await c.callTool({ name: 'organize_shapes', arguments: { boardId: 'b1', action: 'group', ids: [r1, d1] } }));
    const groupId = String(g.groupId);

    expect(ids(await c.callTool({ name: 'find_shapes', arguments: { boardId: 'b1', sameAs: r1 } }))).toEqual([r1, r2].sort());
    expect(ids(await c.callTool({ name: 'find_shapes', arguments: { boardId: 'b1', excludeIds: [r1] } }))).toEqual([r2, d1].sort());
    expect(ids(await c.callTool({ name: 'find_shapes', arguments: { boardId: 'b1', groupId } }))).toEqual([r1, d1].sort());
    const missing = await c.callTool({ name: 'find_shapes', arguments: { boardId: 'b1', sameAs: 'shape:missing' } });
    expect((missing as { isError?: boolean }).isError).toBe(true);
  });
});

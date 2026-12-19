import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { setup, principal } from './helpers.js';
import { SCOPES } from '../src/auth/principal.js';
import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';

describe('board library (stars, spaces, rename)', () => {
  it('stars and spaces are per user and filter list_boards', async () => {
    const { svc } = setup();
    const alice = principal('alice');
    await svc.starBoard(alice, 'b2', true);
    const space = svc.createSpace(alice, '  Work  ');
    expect(space.name).toBe('Work');
    await svc.moveBoardToSpace(alice, 'b1', space.id);

    expect((await svc.listBoards(alice, { view: 'starred' })).map((b) => b.id)).toEqual(['b2']);
    expect((await svc.listBoards(alice, { spaceId: space.id })).map((b) => b.id)).toEqual(['b1']);
    expect((await svc.listBoards(alice, { spaceId: null })).map((b) => b.id)).toEqual(['b2']);
    expect((await svc.listBoards(alice, { view: 'all' })).map((b) => b.name)).toEqual(['Board 1', 'Board 2']);
    expect(svc.listSpaces(alice)).toMatchObject([{ id: space.id, name: 'Work', boardCount: 1 }]);
    // Bob sees none of Alice's stars or spaces.
    expect(svc.listSpaces(principal('bob'))).toEqual([]);
    expect((await svc.listBoards(principal('bob')))[0]).toMatchObject({ id: 'b1', starred: false, spaceId: null });
  });

  it('deleting a space keeps its boards; unknown spaces are rejected', async () => {
    const { svc } = setup();
    const alice = principal('alice');
    const s = svc.createSpace(alice, 'Temp');
    await svc.moveBoardToSpace(alice, 'b1', s.id);
    svc.renameSpace(alice, s.id, 'Renamed');
    expect(svc.listSpaces(alice)[0]?.name).toBe('Renamed');
    svc.deleteSpace(alice, s.id);
    expect(svc.listSpaces(alice)).toEqual([]);
    expect((await svc.listBoards(alice)).find((b) => b.id === 'b1')?.spaceId).toBeNull();
    await expect(svc.moveBoardToSpace(alice, 'b1', 'space:missing1')).rejects.toThrow('space not found');
    expect(() => svc.deleteSpace(alice, 'space:missing1')).toThrow('space not found');
    expect(() => svc.createSpace(alice, '   ')).toThrow(/empty/);
  });

  it('cannot star or file boards you have no access to', async () => {
    const { svc } = setup();
    await expect(svc.starBoard(principal('bob'), 'b2', true)).rejects.toThrow('board not found');
    await expect(svc.starBoard(principal('alice', undefined, ['b2']), 'b1', true)).rejects.toThrow('board not found');
  });

  it('rename_board writes the board name for everyone; needs editor', async () => {
    const { svc, doc } = setup();
    await expect(svc.renameBoard(principal('alice'), 'b1', ' Plan‮ B ')).resolves.toBe('Plan B');
    expect(doc.getMap('meta').get('name')).toBe('Plan B');
    expect((await svc.listBoards(principal('alice'))).find((b) => b.id === 'b1')?.name).toBe('Plan B');
    await expect(svc.renameBoard(principal('bob'), 'b1', 'x')).rejects.toThrow(/viewer/);
    await expect(svc.renameBoard(principal('alice', [SCOPES.read]), 'b1', 'x')).rejects.toThrow(/board:write/);
    await expect(svc.renameBoard(principal('alice'), 'b1', '   ')).rejects.toThrow(/empty/);
  });

  it('persists to a directory across restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lib-'));
    const make = () => {
      const backend = new MemoryBackend();
      backend.addBoard('b1', 'Board 1', { alice: 'owner' }, new Y.Doc());
      return new BoardService({ backend, audit: () => {}, libraryDir: dir });
    };
    const a = make();
    await a.starBoard(principal('alice'), 'b1', true);
    a.createSpace(principal('alice'), 'Kept');
    const b = make();
    expect((await b.listBoards(principal('alice')))[0]?.starred).toBe(true);
    expect(b.listSpaces(principal('alice'))[0]?.name).toBe('Kept');
    await a.close(); await b.close();
  });
});

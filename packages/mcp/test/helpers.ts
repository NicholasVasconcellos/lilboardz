import { MemoryBackend } from '../src/board/backend.js';
import { BoardService } from '../src/session.js';
import { SCOPES, type Principal } from '../src/auth/principal.js';

export const ALL = Object.values(SCOPES);
export function principal(userId = 'alice', scopes: string[] = ALL, boards?: string[]): Principal {
  return { userId, clientId: 'test', scopes: new Set(scopes), boards: boards ? new Set(boards) : undefined, expiresAt: Math.floor(Date.now() / 1000) + 3600 };
}
export function setup(opts: { callsPerMinute?: number; scriptsPerMinute?: number } = {}) {
  const backend = new MemoryBackend();
  const doc = backend.addBoard('b1', 'Board 1', { alice: 'owner', bob: 'viewer', carol: 'editor' });
  backend.addBoard('b2', 'Board 2', { alice: 'editor' });
  const audit: unknown[] = [];
  const svc = new BoardService({ backend, audit: (e) => audit.push(e), callsPerMinute: opts.callsPerMinute ?? 10_000, scriptsPerMinute: opts.scriptsPerMinute ?? 10_000 });
  return { backend, doc, svc, audit };
}

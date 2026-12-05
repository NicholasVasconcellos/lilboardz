/**
 * Per-user board library for MCP: stars, spaces (folders) and last-opened times.
 * Same model and rules as the web app's sidebar (@open-board/schema). Not board data:
 * it never syncs to peers. In memory, optionally persisted as one JSON file per user.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyLibrary, parseLibrary, type Library } from '@open-board/schema';

const MAX_USERS_IN_MEMORY = 5000;

export class LibraryStore {
  private mem = new Map<string, Library>();
  constructor(private readonly dir?: string) { if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 }); }

  private file(userId: string) {
    // Hash so user ids never become path parts.
    return join(this.dir!, `${createHash('sha256').update(userId).digest('hex').slice(0, 32)}.json`);
  }

  get(userId: string): Library {
    let lib = this.mem.get(userId);
    if (lib) return lib;
    lib = emptyLibrary();
    if (this.dir) {
      const f = this.file(userId);
      try { if (existsSync(f)) lib = parseLibrary(JSON.parse(readFileSync(f, 'utf8'))); } catch { /* corrupt: start fresh */ }
    }
    this.remember(userId, lib);
    return lib;
  }

  update(userId: string, fn: (lib: Library) => Library): Library {
    const prev = this.get(userId);
    const next = fn(prev);
    if (next === prev) return prev;
    this.remember(userId, next);
    if (this.dir) writeFileSync(this.file(userId), JSON.stringify(next), { mode: 0o600 });
    return next;
  }

  private remember(userId: string, lib: Library) {
    this.mem.delete(userId);
    this.mem.set(userId, lib);
    // Persisted users can be re-read from disk; without a dir this just bounds memory.
    if (this.mem.size > MAX_USERS_IN_MEMORY) { const first = this.mem.keys().next().value; if (first !== undefined) this.mem.delete(first); }
  }
}

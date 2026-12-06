/**
 * Worker thread that runs one script against a staged copy of a board.
 * Runs off the main thread so a slow or hostile script can't stall other users,
 * and the pool can hard-kill it if QuickJS's own limits are not enough.
 */
import { parentPort } from 'node:worker_threads';
import * as Y from 'yjs';
import { BoardApi, type Limits } from '../board/api.js';
import { BoardStore } from '../board/store.js';
import { runScript, type SandboxLimits } from './sandbox.js';
import { hostMethods } from './host.js';
import { BoardError } from '../errors.js';
import type { CommentAuthor } from '@open-board/schema';

export interface ScriptJob {
  id: number; state: Uint8Array; code: string; sandbox: SandboxLimits; limits: Limits;
  /** Private-mode tag for shapes the script creates (see BoardStore.privateTag). */
  privateTag?: { session: string; key: string };
  author?: CommentAuthor;
  /** Versions the script may open (tokens reserved from the board's version-read limit). */
  versionReads?: number;
}
export interface ScriptJobResult {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
  errorCode?: string;
  logs: string;
  ms: number;
  hostCalls: number;
  writes: number;
  deletes: number;
  changed: number;
  changedIds?: string[];
  diff?: Uint8Array;
  /** Versions the script opened. */
  versionReads?: number;
}

export async function runJob(job: ScriptJob): Promise<ScriptJobResult> {
  const stage = new Y.Doc({ gc: false });
  Y.applyUpdate(stage, job.state);
  const sv = Y.encodeStateVector(stage);
  const store = new BoardStore(stage, 'mcp-stage');
  if (job.privateTag) store.privateTag = job.privateTag;
  const api = new BoardApi(store, false, job.limits, job.author);
  if (job.versionReads !== undefined) api.versionReadBudget = job.versionReads;
  const base = { id: job.id, writes: 0, deletes: 0, changed: 0 };
  try {
    const run = await runScript(job.code, hostMethods(api), job.sandbox);
    const counts = { writes: api.writes, deletes: api.deletes, changed: api.changed.size, versionReads: api.versionReads };
    if (run.ok && api.poisoned) return { ...base, ...counts, ok: false, error: 'limit_exceeded: a limit was hit during the script (even if caught); nothing was saved', logs: run.logs, ms: run.ms, hostCalls: run.hostCalls };
    if (!run.ok) return { ...base, ...counts, ok: false, error: run.error, logs: run.logs, ms: run.ms, hostCalls: run.hostCalls };
    const diff = api.changed.size ? Y.encodeStateAsUpdate(stage, sv) : undefined;
    return { ...base, ...counts, ok: true, result: run.result, logs: run.logs, ms: run.ms, hostCalls: run.hostCalls, diff, changedIds: [...api.changed] };
  } catch (e) {
    return { ...base, versionReads: api.versionReads, ok: false, error: e instanceof BoardError ? e.message : 'sandbox error', errorCode: e instanceof BoardError ? e.code : undefined, logs: '', ms: 0, hostCalls: 0 };
  } finally {
    stage.destroy();
  }
}

if (parentPort) {
  const port = parentPort;
  port.on('message', async (job: ScriptJob) => {
    const r = await runJob(job);
    port.postMessage(r, r.diff ? [r.diff.buffer as ArrayBuffer] : []);
  });
}

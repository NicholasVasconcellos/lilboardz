/**
 * Code mode sandbox. Runs model-written JavaScript in a QuickJS interpreter compiled to WebAssembly.
 *
 * Isolation:
 *  - Separate WASM heap: script code can't see Node, the filesystem, the network, env vars or timers.
 *  - The only way out is one host function that takes and returns JSON strings, so no host object
 *    references ever cross the boundary.
 *  - Fresh runtime per run, with memory, stack, wall-clock and host-call limits.
 */
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule, type QuickJSHandle } from 'quickjs-emscripten-core';
import { BoardError } from '../errors.js';

export interface SandboxLimits {
  timeoutMs: number;
  memoryBytes: number;
  stackBytes: number;
  maxHostCalls: number;
  maxLogBytes: number;
  maxResultBytes: number;
  maxCodeBytes: number;
}
export const DEFAULT_SANDBOX_LIMITS: SandboxLimits = {
  timeoutMs: 5_000,
  memoryBytes: 64 * 1024 * 1024,
  stackBytes: 512 * 1024,
  maxHostCalls: 5_000,
  maxLogBytes: 16 * 1024,
  maxResultBytes: 64 * 1024,
  maxCodeBytes: 32 * 1024,
};

/** Host methods exposed to scripts. Args and return values must be JSON. */
export type HostMethods = Record<string, (...args: unknown[]) => unknown>;

export interface RunResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  logs: string;
  hostCalls: number;
  ms: number;
}

let modulePromise: Promise<QuickJSWASMModule> | undefined;
function quickjs() {
  modulePromise ??= newQuickJSWASMModuleFromVariant(import('@jitl/quickjs-wasmfile-release-sync'));
  return modulePromise;
}

/** Prelude runs before the script: builds a frozen `board` object and hides the raw bridge. */
function prelude(names: string[]) {
  return `
(() => {
  const call = globalThis.__host;
  delete globalThis.__host;
  const api = {};
  for (const name of ${JSON.stringify(names)}) {
    api[name] = (...args) => {
      const out = call(name, JSON.stringify(args));
      return out === undefined ? undefined : JSON.parse(out);
    };
  }
  Object.defineProperty(globalThis, 'board', { value: Object.freeze(api), writable: false, configurable: false });
  delete globalThis.eval; // not a security boundary (we're in a sandbox), just keeps scripts simple
})();`;
}

export async function runScript(code: string, methods: HostMethods, limits: SandboxLimits = DEFAULT_SANDBOX_LIMITS): Promise<RunResult> {
  if (Buffer.byteLength(code) > limits.maxCodeBytes) throw new BoardError('limit_exceeded', `script is over ${limits.maxCodeBytes} bytes`);
  const qjs = await quickjs();
  const runtime = qjs.newRuntime();
  runtime.setMemoryLimit(limits.memoryBytes);
  runtime.setMaxStackSize(limits.stackBytes);
  const started = Date.now();
  const deadline = started + limits.timeoutMs;
  let timedOut = false;
  runtime.setInterruptHandler(() => {
    if (Date.now() > deadline) { timedOut = true; return true; }
    return false;
  });
  const ctx = runtime.newContext();
  let logs = '';
  let logsFull = false;
  let hostCalls = 0;
  const handles: QuickJSHandle[] = [];
  const done = (r: Omit<RunResult, 'logs' | 'hostCalls' | 'ms'>): RunResult => ({ ...r, logs, hostCalls, ms: Date.now() - started });

  try {
    // console.log -> captured, size-capped
    const consoleObj = ctx.newObject(); handles.push(consoleObj);
    const log = ctx.newFunction('log', (...args) => {
      // Check the cap before dumping: dumping a huge value is the expensive part.
      if (logsFull) return;
      const parts: string[] = [];
      let size = logs.length;
      for (const h of args) {
        const v = ctx.typeof(h) === 'string' ? ctx.getString(h) : safeStringify(ctx.dump(h));
        parts.push(v);
        size += v.length + 1;
        if (size > limits.maxLogBytes) break;
      }
      const line = parts.join(' ') + '\n';
      if (logs.length + line.length > limits.maxLogBytes) {
        if (!logsFull) logs += '…[log truncated]\n';
        logsFull = true;
      } else logs += line;
    });
    handles.push(log);
    for (const k of ['log', 'info', 'warn', 'error']) ctx.setProp(consoleObj, k, log);
    ctx.setProp(ctx.global, 'console', consoleObj);

    // The single bridge: (name, argsJson) -> resultJson
    const host = ctx.newFunction('__host', (nameH, argsH) => {
      if (++hostCalls > limits.maxHostCalls) {
        return { error: ctx.newError(`more than ${limits.maxHostCalls} board calls in one script`) };
      }
      if (Date.now() > deadline) { timedOut = true; return { error: ctx.newError('script timed out') }; }
      const name = ctx.getString(nameH);
      const fn = Object.prototype.hasOwnProperty.call(methods, name) ? methods[name] : undefined;
      if (!fn) return { error: ctx.newError(`board.${name} is not a function`) };
      try {
        const args = JSON.parse(ctx.getString(argsH)) as unknown[];
        const out = fn(...args);
        return out === undefined ? ctx.undefined : ctx.newString(JSON.stringify(out));
      } catch (e) {
        const msg = e instanceof BoardError ? `${e.code}: ${e.message}` : zodMessage(e) ?? 'internal error';
        const err = ctx.newError(msg);
        return { error: err };
      }
    });
    handles.push(host);
    ctx.setProp(ctx.global, '__host', host);

    const pre = ctx.evalCode(prelude(Object.keys(methods)), 'prelude.js');
    if (pre.error) { const e = ctx.dump(pre.error); pre.error.dispose(); throw new Error(`prelude failed: ${safeStringify(e)}`); }
    pre.value.dispose();

    const wrapped = `(async () => {\n${code}\n})().then((v) => JSON.stringify(v === undefined ? null : v))`;
    const ev = ctx.evalCode(wrapped, 'script.js');
    if (ev.error) {
      const e = errText(ctx.dump(ev.error)); ev.error.dispose();
      return done({ ok: false, error: timedOut ? 'timeout: script ran longer than ' + limits.timeoutMs + ' ms' : e });
    }
    const promise = ev.value;
    // Drive microtasks until the script settles. Host calls are sync, so this terminates or hits the deadline.
    for (;;) {
      const jobs = runtime.executePendingJobs();
      if (jobs.error) { jobs.error.dispose(); break; }
      if (jobs.value === 0) break;
    }
    const state = ctx.getPromiseState(promise);
    promise.dispose();
    if (timedOut) return done({ ok: false, error: `timeout: script ran longer than ${limits.timeoutMs} ms` });
    if (state.type === 'pending') return done({ ok: false, error: 'script never finished (awaited something that never resolves)' });
    if (state.type === 'rejected') {
      const e = errText(ctx.dump(state.error)); state.error.dispose();
      return done({ ok: false, error: e });
    }
    const json = ctx.getString(state.value); state.value.dispose();
    if (json.length > limits.maxResultBytes) {
      return done({ ok: true, result: { truncated: true, preview: json.slice(0, limits.maxResultBytes) } });
    }
    return done({ ok: true, result: JSON.parse(json) });
  } catch (e) {
    if (e instanceof BoardError) throw e;
    const msg = String((e as Error)?.message ?? e);
    if (/out of memory|InternalError/i.test(msg)) return done({ ok: false, error: 'script ran out of memory' });
    return done({ ok: false, error: timedOut ? `timeout: script ran longer than ${limits.timeoutMs} ms` : 'sandbox error' });
  } finally {
    for (const h of handles) if (h.alive) h.dispose();
    try { ctx.dispose(); } catch { /* ignore leaks on abort */ }
    try { runtime.dispose(); } catch { /* ignore */ }
  }
}

function errText(e: unknown): string {
  if (e && typeof e === 'object') {
    const o = e as { name?: string; message?: string; stack?: string };
    const where = o.stack?.split('\n').find((l) => l.includes('script.js'))?.trim();
    return `${o.name ?? 'Error'}: ${o.message ?? ''}${where ? ` (${where})` : ''}`;
  }
  return String(e);
}
function zodMessage(e: unknown): string | undefined {
  const issues = (e as { issues?: Array<{ path: unknown[]; message: string }> })?.issues;
  if (!Array.isArray(issues)) return undefined;
  return 'invalid_input: ' + issues.slice(0, 5).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}
export { zodMessage };
function safeStringify(v: unknown) {
  try { return JSON.stringify(v); } catch { return String(v); }
}

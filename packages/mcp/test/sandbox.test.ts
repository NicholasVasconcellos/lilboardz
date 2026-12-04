import { describe, it, expect } from 'vitest';
import { runScript, DEFAULT_SANDBOX_LIMITS } from '../src/codemode/sandbox.js';

const fast = { ...DEFAULT_SANDBOX_LIMITS, timeoutMs: 300 };

describe('code mode sandbox', () => {
  it('runs code, calls host, returns JSON and logs', async () => {
    const r = await runScript(`const a = board.add(2, 3); console.log('sum', a, {k:1}); return { a, b: await board.add(a, 1) };`, { add: (x, y) => (x as number) + (y as number) });
    expect(r).toMatchObject({ ok: true, result: { a: 5, b: 6 } });
    expect(r.logs).toContain('sum 5 {"k":1}');
  });

  it('has no Node, network, timers or module loading', async () => {
    const r = await runScript(`return [typeof process, typeof require, typeof fetch, typeof setTimeout, typeof globalThis.__host, typeof eval, typeof WebAssembly, typeof import.meta];`, {}).catch((e) => ({ ok: false, error: String(e) }));
    // import.meta is a syntax error in a script; check without it too
    const r2 = await runScript(`return [typeof process, typeof require, typeof fetch, typeof setTimeout, typeof globalThis.__host, typeof eval, typeof XMLHttpRequest];`, {});
    expect(r.ok).toBe(false);
    expect(r2.result).toEqual(Array(7).fill('undefined'));
    const r3 = await runScript(`return await import('fs')`, {});
    expect(r3.ok).toBe(false);
  });

  it('board object is frozen and the bridge is hidden', async () => {
    const r = await runScript(`'use strict'; try { board.add = () => 1 } catch (e) { return 'frozen' } return 'mutable'`, { add: () => 0 });
    expect(r.result).toBe('frozen');
    const r2 = await runScript(`return Object.keys(board)`, { a: () => 1 });
    expect(r2.result).toEqual(['a']);
  });

  it('stops infinite loops', async () => {
    const t = Date.now();
    const r = await runScript(`while (true) {}`, {}, fast);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/timeout/);
    expect(Date.now() - t).toBeLessThan(3000);
  });

  it('stops promise loops', async () => {
    const r = await runScript(`const f = () => Promise.resolve().then(f); f(); await new Promise(() => {});`, {}, fast);
    expect(r.ok).toBe(false);
  });

  it('caps memory', async () => {
    const r = await runScript(`const a = []; for (;;) a.push('x'.repeat(1e6));`, {}, { ...DEFAULT_SANDBOX_LIMITS, memoryBytes: 16 * 1024 * 1024, timeoutMs: 5000 });
    expect(r.ok).toBe(false);
  });

  it('caps stack depth', async () => {
    const r = await runScript(`const f = () => f(); f();`, {});
    expect(r.ok).toBe(false);
  });

  it('caps host calls, logs and result size', async () => {
    const r = await runScript(`for (let i = 0; i < 100; i++) board.n();`, { n: () => 1 }, { ...DEFAULT_SANDBOX_LIMITS, maxHostCalls: 10 });
    expect(r.ok).toBe(false); expect(r.error).toMatch(/more than 10/);
    const r2 = await runScript(`for (let i = 0; i < 1e4; i++) console.log('x'.repeat(100)); return 'x'.repeat(1e6)`, {});
    expect(r2.logs.length).toBeLessThan(DEFAULT_SANDBOX_LIMITS.maxLogBytes + 100);
    expect(r2.result).toMatchObject({ truncated: true });
  });

  it('host errors become script exceptions without leaking host details', async () => {
    const r = await runScript(`try { board.boom() } catch (e) { return e.message }`, { boom: () => { throw new Error('secret path /etc/x') } });
    expect(r.result).toBe('internal error');
    const r2 = await runScript(`board.nope()`, { a: () => 1 });
    expect(r2.ok).toBe(false);
  });

  it('cannot reach host prototypes through the bridge', async () => {
    const r = await runScript(`return board.echo({ __proto__: { polluted: true } , constructor: 1})`, { echo: (o) => { return { keys: Object.keys(o as object), polluted: ({} as Record<string, unknown>).polluted ?? null }; } });
    expect(r.result).toMatchObject({ polluted: null });
    const r2 = await runScript(`return board['__proto__'] === undefined || Object.getPrototypeOf(board) === Object.prototype`, { a: () => 1 });
    expect(r2.ok).toBe(true);
    // Classic escape attempt: the Function constructor is QuickJS's own, so it still can't see Node.
    const r3 = await runScript(`return board.a.constructor('return [typeof process, typeof require]')()`, { a: () => 1 });
    expect(r3.result).toEqual(['undefined', 'undefined']);
  });

  it('rejects oversize code', async () => {
    await expect(runScript('x'.repeat(DEFAULT_SANDBOX_LIMITS.maxCodeBytes + 1), {})).rejects.toThrow(/bytes/);
  });
});

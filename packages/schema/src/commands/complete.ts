/**
 * Completion engine for the command bar: what the list shows, which parameter is
 * active, and whether the line can run. Pure; the web bar renders it.
 */
import { bind, findParam } from "./bind";
import { getCommand, listCommands, nearest, usage } from "./registry";
import { planCommand } from "./run";
import { scan } from "./scan";
import type { CommandSpec, Diagnostic, ParamSpec, Span, Token } from "./types";

export interface CompletionItem {
  label: string;
  insert: string;
  detail?: string;
  hint?: string;
  disabled?: boolean;
}

export interface Completion {
  phase: "name" | "args";
  /** Empty = list closed. */
  items: CompletionItem[];
  /** Range of the line an accepted item replaces. */
  replace: Span;
  command?: string;
  signature?: { parts: string[]; active: number };
  param?: { name: string; doc: string; defaultDoc?: string };
  errors: Diagnostic[];
  warnings: Diagnostic[];
  canRun: boolean;
  /** Plan bounds when canRun (ghost outline). */
  bounds?: { w: number; h: number };
}

function isSubsequence(q: string, s: string): boolean {
  let i = 0;
  for (const c of s) if (c === q[i]) i++;
  return i === q.length;
}

/** Rank of a command for a typed name (lower is better); null = no match. */
function nameRank(c: CommandSpec, q: string): number | null {
  if (!q) return 0;
  if (c.name.startsWith(q)) return 0;
  if (c.aliases.some((a) => a.startsWith(q))) return 1;
  if (c.name.includes(q) || c.aliases.some((a) => a.includes(q))) return 2;
  if (isSubsequence(q, c.name)) return 3;
  return null;
}

function fmtDefault(p: ParamSpec): string | undefined {
  if (p.defaultDoc) return `Default: ${p.defaultDoc}`;
  if (p.default === undefined) return undefined;
  if (Array.isArray(p.default)) return p.default.length ? `Default: ${p.default.join(", ")}` : undefined;
  return `Default: ${String(p.default)}`;
}

function signature(spec: CommandSpec, active: ParamSpec | undefined): { parts: string[]; active: number } {
  const parts = [`#${spec.name}`];
  let idx = -1;
  for (const p of spec.params) {
    if (!p.positional && p !== active) continue;
    if (p === active) idx = parts.length;
    parts.push(p.positional ? `[${p.name}${p.rest ? "…" : ""}]` : `${p.name}=…`);
  }
  return { parts, active: idx };
}

function valuesOf(p: ParamSpec): string[] {
  if (p.type.kind === "enum") return [...p.type.values];
  if (p.type.kind === "bool") return ["yes", "no"];
  return [];
}

function nameCompletion(line: string, caret: number, recent: readonly string[]): Completion {
  const s = scan(line);
  const q = s.name.toLowerCase();
  const start = s.sigil ? s.sigil.start : s.nameSpan.start;
  let end = s.nameSpan.end;
  while (end < line.length && /\s/.test(line[end]!)) end++;
  const replace = { start, end };
  const ranked = listCommands()
    .map((c, order) => ({ c, order, rank: nameRank(c, q) }))
    .filter((x): x is { c: CommandSpec; order: number; rank: number } => x.rank !== null)
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      const ra = recent.indexOf(a.c.name), rb = recent.indexOf(b.c.name);
      const ka = ra < 0 ? Infinity : ra, kb = rb < 0 ? Infinity : rb;
      return ka - kb || a.order - b.order;
    });
  const items: CompletionItem[] = ranked.map(({ c }) => ({ label: `#${c.name}`, insert: `#${c.name} `, detail: c.summary, hint: usage(c) }));
  if (!items.length && q) {
    items.push({ label: `No command named '${s.name}'`, insert: "", disabled: true });
    const near = nearest(q);
    if (near) items.push({ label: `Did you mean #${near}?`, insert: `#${near} `, hint: usage(getCommand(near)!) });
  }
  const exact = getCommand(s.name);
  const base: Completion = { phase: "name", items, replace, errors: [], warnings: [], canRun: false };
  void caret;
  if (!exact) return base;
  const r = planCommand(line);
  return {
    ...base,
    command: exact.name,
    signature: signature(exact, undefined),
    errors: r.ok ? [] : r.errors,
    warnings: r.warnings,
    canRun: r.ok,
    bounds: r.ok ? r.plan.bounds : undefined,
  };
}

/** Completion state for `line` with the caret at `caret`. */
export function complete(line: string, caret: number, recent: readonly string[] = []): Completion {
  line = typeof line === "string" ? line : "";
  caret = Math.max(0, Math.min(line.length, caret));
  const s = scan(line);
  if (caret <= s.nameSpan.end || !s.hasSpaceAfterName) return nameCompletion(line, caret, recent);

  const spec = getCommand(s.name);
  const r = planCommand(line);
  const result = r.ok ? { errors: [], warnings: r.warnings, canRun: true, bounds: r.plan.bounds } : { errors: r.errors, warnings: r.warnings, canRun: false };
  if (!spec) return { phase: "args", items: [], replace: { start: caret, end: caret }, ...result };

  // The token holding the caret (or a virtual empty one).
  let k = s.args.findIndex((t) => caret >= t.slot.start && caret <= t.slot.end);
  let tok: Token;
  if (k < 0) {
    k = s.args.length;
    tok = { start: caret, end: caret, raw: "", value: "", quoted: false, valueSpan: { start: caret, end: caret }, slot: { start: caret, end: caret } };
  } else tok = s.args[k]!;
  const before = bind(spec, s.args.slice(0, k));
  const isLast = k >= s.args.length - 1;

  let active: ParamSpec | undefined;
  let items: CompletionItem[] = [];
  let replace: Span = tok.value || tok.key ? { start: tok.start, end: tok.end } : { start: caret, end: caret };

  const keyParam = tok.key ? findParam(spec, tok.key) : undefined;
  if (keyParam) {
    active = keyParam;
    const typed = line.slice(tok.valueSpan.start, Math.max(tok.valueSpan.start, caret)).trim().toLowerCase();
    items = valuesOf(keyParam).filter((v) => v.startsWith(typed)).map((v) => ({ label: v, insert: v }));
    replace = tok.value ? { start: tok.valueSpan.start, end: tok.valueSpan.end } : { start: caret, end: caret };
  } else {
    const typed = tok.quoted ? null : line.slice(tok.start, Math.max(tok.start, caret)).trim().toLowerCase();
    const nextP = before.next ? findParam(spec, before.next) : undefined;
    // Values of the next param (and of optional params it may skip to).
    if (typed !== null) {
      const positional = spec.params.filter((p) => p.positional);
      for (let i = nextP ? positional.indexOf(nextP) : positional.length; i < positional.length; i++) {
        const p = positional[i]!;
        if (before.given.has(p.name) && !p.rest) continue;
        const vals = valuesOf(p).filter((v) => v.startsWith(typed));
        if (vals.length) {
          active = p;
          items = vals.map((v) => ({ label: v, insert: isLast ? `${v}, ` : v, detail: p.name }));
          break;
        }
        if (!typed || p.rest) break;
      }
    }
    if (!active) {
      if (tok.value || tok.quoted) {
        const full = bind(spec, s.args.slice(0, k + 1));
        const bound = full.tokenParam[k];
        active = bound ? findParam(spec, bound) : nextP;
      } else active = nextP;
    }
    // Named-only params as `name=`.
    if (typed !== null && (typed || !before.next)) {
      for (const p of spec.params) {
        if (p.positional || before.given.has(p.name)) continue;
        if (p.name.startsWith(typed)) items.push({ label: `${p.name}=`, insert: `${p.name}=`, detail: p.doc });
      }
    }
  }

  const sig = signature(spec, active);
  return {
    phase: "args",
    items,
    replace,
    command: spec.name,
    signature: sig,
    param: active ? { name: active.name, doc: active.doc, defaultDoc: fmtDefault(active) } : undefined,
    ...result,
  };
}

/** Applies an item: returns the new line and caret. A leading "/" becomes "#". */
export function applyCompletion(line: string, c: Completion, item: CompletionItem): { line: string; caret: number } {
  if (item.disabled) return { line, caret: c.replace.end };
  let out = line.slice(0, c.replace.start) + item.insert + line.slice(c.replace.end);
  let caret = c.replace.start + item.insert.length;
  const m = /^(\s*)\//.exec(out);
  if (m) out = `${m[1]}#${out.slice(m[0].length)}`;
  caret = Math.min(caret, out.length);
  return { line: out, caret };
}

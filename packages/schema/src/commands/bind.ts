/**
 * Binds scanned tokens to a command's parameters (rules in docs/plans/r3/09-text-commands.md §3.5):
 * 1. A token is named only if its `key` (unquoted, before "=") is a parameter name or alias.
 * 2. Positional tokens walk positional params in order; a token that doesn't fit an optional
 *    param skips it; a rest param takes every remaining token; an empty token skips one param.
 * 3. Quoted tokens are always text.
 * 4. If no param accepts a token, the error names the first param tried (or the param that
 *    rejected it outright, e.g. a number out of range); the token then occupies that param.
 * 5. Named args fill their param; giving a param twice is an error.
 * 6. Only the first failed token is reported (later errors are often knock-on); binding still runs to the end.
 */
import { Color } from "../index";
import type { CommandSpec, Diagnostic, ParamSpec, ParamType, Token } from "./types";

export type Coerced = { ok: true; value: unknown } | { ok: false; expected: string; hard?: boolean };

const TRUE = new Set(["yes", "true", "on"]);
const FALSE = new Set(["no", "false", "off"]);

/** Human description of what a type accepts: "a number from 1 to 20". */
export function describeType(t: ParamType): string {
  switch (t.kind) {
    case "enum":
      return `one of ${t.values.join(", ")}`;
    case "int":
      return `a number from ${t.min} to ${t.max}`;
    case "text":
      return `text up to ${t.maxLen} characters`;
    case "color":
      return "a color name or #rrggbb";
    case "bool":
      return "yes or no";
  }
}

/** Short type label for listings: "enum", "int 1-20". */
export function typeLabel(t: ParamType): string {
  switch (t.kind) {
    case "enum":
      return `enum(${t.values.join("|")})`;
    case "int":
      return `int ${t.min}-${t.max}`;
    default:
      return t.kind;
  }
}

/** Resolves an enum value or alias (case-insensitive). */
export function enumValue(t: Extract<ParamType, { kind: "enum" }>, raw: string): string | undefined {
  const v = raw.toLowerCase();
  if (t.values.includes(v)) return v;
  const a = t.aliases?.[v];
  return a && t.values.includes(a) ? a : undefined;
}

export function coerce(type: ParamType, tok: Pick<Token, "value" | "quoted">): Coerced {
  const expected = describeType(type);
  const v = tok.value;
  if (type.kind === "text") {
    return v.length <= type.maxLen ? { ok: true, value: v } : { ok: false, expected, hard: true };
  }
  if (tok.quoted) return { ok: false, expected };
  switch (type.kind) {
    case "enum": {
      const e = enumValue(type, v);
      return e ? { ok: true, value: e } : { ok: false, expected };
    }
    case "int": {
      if (!/^-?\d{1,9}$/.test(v)) return { ok: false, expected };
      const n = Number(v);
      // A number out of range is a clear mistake: report it rather than reading it as text.
      return n >= type.min && n <= type.max ? { ok: true, value: n } : { ok: false, expected, hard: true };
    }
    case "bool": {
      const l = v.toLowerCase();
      if (TRUE.has(l)) return { ok: true, value: true };
      if (FALSE.has(l)) return { ok: true, value: false };
      return { ok: false, expected };
    }
    case "color": {
      const r = Color.safeParse(v.toLowerCase());
      return r.success ? { ok: true, value: r.data } : { ok: false, expected };
    }
  }
}

export interface Bound {
  values: Record<string, unknown>;
  given: Set<string>;
  /** Per token: the param it bound to (null: skipped or failed). */
  tokenParam: Array<string | null>;
  /** Next unfilled positional param (the rest param stays "next"). */
  next: string | null;
  errors: Diagnostic[];
}

export function findParam(spec: CommandSpec, key: string): ParamSpec | undefined {
  const k = key.toLowerCase();
  return spec.params.find((p) => p.name.toLowerCase() === k || p.aliases?.some((a) => a.toLowerCase() === k));
}

const shown = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);

/** Fold a token with an unknown `key=` back into plain positional text. */
function unkeyed(t: Token): Token {
  if (!t.key) return t;
  const value = t.quoted ? t.raw : t.raw.replace(/\\,/g, ",");
  return { ...t, key: undefined, keySpan: undefined, value, quoted: false, valueSpan: { start: t.start, end: t.end } };
}

export function bind(spec: CommandSpec, toks: readonly Token[]): Bound {
  const values: Record<string, unknown> = {};
  const given = new Set<string>();
  const errors: Diagnostic[] = [];
  const tokenParam: Array<string | null> = [];
  const positional = spec.params.filter((p) => p.positional);
  const rest: string[] = [];
  let pi = 0;
  const fail = (t: Token, p: ParamSpec, expected: string) =>
    errors.push({ start: t.valueSpan.start, end: Math.max(t.valueSpan.end, t.valueSpan.start), param: p.name, message: `${p.name}: expected ${expected}, got '${shown(t.value)}'` });

  // Named args first, so positional binding skips params given by name wherever they appear.
  const named = new Map<number, ParamSpec>();
  toks.forEach((t, i) => {
    if (!t.key) return;
    const p = findParam(spec, t.key);
    if (p) named.set(i, p);
  });

  toks.forEach((raw, i) => {
    const p = named.get(i);
    if (p) {
      tokenParam[i] = p.name;
      if (given.has(p.name)) {
        errors.push({ start: raw.start, end: raw.end, param: p.name, message: `${p.name}: given twice` });
        return;
      }
      given.add(p.name);
      if (p.rest) {
        const r = coerce(p.type, raw);
        if (!r.ok) fail(raw, p, r.expected);
        else if (raw.value) rest.push(raw.value);
        return;
      }
      const r = coerce(p.type, raw);
      if (r.ok) values[p.name] = r.value;
      else fail(raw, p, r.expected);
      return;
    }
    const t = unkeyed(raw);
    tokenParam[i] = null;
    // Skip params given by name.
    while (pi < positional.length && !positional[pi]!.rest && given.has(positional[pi]!.name)) pi++;
    if (!t.value && !t.quoted) {
      // Empty token: skip one param (inside rest it is just ignored).
      if (pi < positional.length && !positional[pi]!.rest) pi++;
      return;
    }
    let first: { p: ParamSpec; expected: string; at: number } | null = null;
    while (pi < positional.length) {
      const q = positional[pi]!;
      if (!q.rest && given.has(q.name)) {
        pi++;
        continue;
      }
      const r = coerce(q.type, t);
      if (q.rest) {
        if (r.ok) {
          rest.push(t.value);
          tokenParam[i] = q.name;
          given.add(q.name);
          return;
        }
        // Rule 4: name the first param tried (unless the rest param rejects it outright); the token occupies it.
        const f = r.hard || !first ? { p: q, expected: r.expected, at: pi } : first;
        fail(t, f.p, f.expected);
        if (!f.p.rest) pi = f.at + 1;
        return;
      }
      if (r.ok) {
        values[q.name] = r.value;
        given.add(q.name);
        tokenParam[i] = q.name;
        pi++;
        return;
      }
      if (!first) first = { p: q, expected: r.expected, at: pi };
      if (r.hard) {
        // A clear mistake for this param (e.g. out of range): name it, and the token takes it.
        fail(t, q, r.expected);
        pi++;
        return;
      }
      pi++;
    }
    // A failed token occupies the first param it tried, so later tokens still bind (no "too many" noise).
    if (first) {
      fail(t, first.p, first.expected);
      pi = first.at + 1;
    } else errors.push({ start: t.start, end: t.end, message: `too many arguments: '${shown(t.value)}' is not used` });
  });

  const restParam = positional.find((p) => p.rest);
  if (restParam && given.has(restParam.name)) values[restParam.name] = rest;
  while (pi < positional.length && !positional[pi]!.rest && given.has(positional[pi]!.name)) pi++;
  const next = pi < positional.length ? positional[pi]!.name : null;
  for (const p of spec.params) {
    if (given.has(p.name) || p.default === undefined) continue;
    values[p.name] = Array.isArray(p.default) ? [...p.default] : p.default;
  }
  return { values, given, tokenParam, next, errors: errors.slice(0, 1) };
}

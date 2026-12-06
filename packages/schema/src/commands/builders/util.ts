import type { Diagnostics, ParamSpec } from "../types";

/**
 * Rule 6: reconcile an explicit count with a list of names.
 * Count wins (extra names dropped with a warning, missing ones filled); no count = number
 * of names; neither = `dflt`. More than `max` is an error naming `param`.
 */
export function reconcile(
  count: number | undefined, names: readonly string[], fallback: (i: number) => string,
  dflt: number, out: Diagnostics, max: number, param = "names",
): string[] {
  const clean = names.map((n) => n.trim());
  let n = count ?? (clean.length || dflt);
  if (n > max) {
    out.errors.push({ start: 0, end: 0, param, message: `${param}: at most ${max}, got ${n}` });
    n = max;
  }
  if (count !== undefined && clean.length > count) {
    const extra = clean.length - count;
    out.warnings.push({ start: 0, end: 0, param, message: `${extra} extra ${extra === 1 ? "name" : "names"} ignored` });
  }
  const res: string[] = [];
  for (let i = 0; i < n; i++) res.push(clean[i] || fallback(i));
  return res;
}

export const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
export const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
export const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export const p = {
  enum: (name: string, values: readonly string[], doc: string, dflt: string, aliases?: Record<string, string>, positional = true): ParamSpec =>
    ({ name, type: { kind: "enum", values, aliases }, doc, positional, default: dflt }),
  int: (name: string, min: number, max: number, doc: string, dflt?: number, positional = true, defaultDoc?: string): ParamSpec =>
    ({ name, type: { kind: "int", min, max }, doc, positional, default: dflt, defaultDoc }),
  text: (name: string, maxLen: number, doc: string, dflt?: string, positional = true): ParamSpec =>
    ({ name, type: { kind: "text", maxLen }, doc, positional, default: dflt }),
  rest: (name: string, maxLen: number, doc: string, dflt: readonly string[], defaultDoc?: string): ParamSpec =>
    ({ name, type: { kind: "text", maxLen }, doc, positional: true, rest: true, default: dflt, defaultDoc }),
  color: (name: string, doc: string): ParamSpec => ({ name, type: { kind: "color" }, doc, positional: false }),
};

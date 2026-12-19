import { bind } from "./bind";
import { checkPlan } from "./plan";
import { getCommand, nearest } from "./registry";
import { scan } from "./scan";
import type { CommandSpec, Diagnostic, Diagnostics, Plan, Scan } from "./types";

export type CommandResult =
  | { ok: true; command: string; noun: string; plan: Plan; warnings: Diagnostic[] }
  | { ok: false; command?: string; errors: Diagnostic[]; warnings: Diagnostic[] };

/** Builder diagnostics without a position point at the args (or the name). */
function place(d: Diagnostic, s: Scan, len: number): Diagnostic {
  if (d.start !== 0 || d.end !== 0) return d;
  const first = s.args[0];
  return first ? { ...d, start: first.start, end: Math.max(first.start, len) } : { ...d, ...s.nameSpan };
}

/** Parse, bind and build: everything up to records. Never throws. */
export function planCommand(line: string): CommandResult {
  const s = scan(line);
  const text = typeof line === "string" ? line : "";
  if (s.errors.length) return { ok: false, command: getCommand(s.name)?.name, errors: s.errors, warnings: [] };
  if (!s.name) return { ok: false, errors: [{ ...s.nameSpan, message: "type a command name, e.g. #kanban" }], warnings: [] };
  const spec: CommandSpec | undefined = getCommand(s.name);
  if (!spec) {
    const near = nearest(s.name);
    return { ok: false, errors: [{ ...s.nameSpan, message: `No command named '${s.name}'.${near ? ` Did you mean #${near}?` : ""}` }], warnings: [] };
  }
  const b = bind(spec, s.args);
  const out: Diagnostics = { errors: [...b.errors], warnings: [] };
  if (out.errors.length) return { ok: false, command: spec.name, errors: out.errors, warnings: [] };
  let plan: Plan;
  try {
    plan = spec.build(b.values, out);
  } catch {
    out.errors.push({ ...s.nameSpan, message: `#${spec.name} failed to build` });
    return { ok: false, command: spec.name, errors: out.errors, warnings: [] };
  }
  const errors = [...out.errors.map((d) => place(d, s, text.length)), ...checkPlan(plan).map((d) => place(d, s, text.length))];
  const warnings = out.warnings.map((d) => place(d, s, text.length));
  if (errors.length) return { ok: false, command: spec.name, errors, warnings };
  return { ok: true, command: spec.name, noun: spec.noun, plan, warnings };
}

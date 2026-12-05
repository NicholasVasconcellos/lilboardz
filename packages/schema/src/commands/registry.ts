import { typeLabel } from "./bind";
import { flow } from "./builders/flow";
import { grid } from "./builders/grid";
import { kanban } from "./builders/kanban";
import { matrix } from "./builders/matrix";
import { mindmap } from "./builders/mindmap";
import { stickies } from "./builders/stickies";
import { swimlane } from "./builders/swimlane";
import { table } from "./builders/table";
import { timeline } from "./builders/timeline";
import type { CommandSpec, ParamValue } from "./types";

/** Registry order = display order. */
const COMMANDS: readonly CommandSpec[] = [swimlane, kanban, grid, table, flow, stickies, mindmap, timeline, matrix];

export function listCommands(): readonly CommandSpec[] {
  return COMMANDS;
}

/** By name or alias, case-insensitive. */
export function getCommand(name: string): CommandSpec | undefined {
  const n = String(name).toLowerCase();
  return COMMANDS.find((c) => c.name === n) ?? COMMANDS.find((c) => c.aliases.includes(n));
}

/** `#swimlane [orientation], [lanes], [names…]` (positional params only). */
export function usage(spec: CommandSpec): string {
  const parts = spec.params.filter((p) => p.positional).map((p) => `[${p.name}${p.rest ? "…" : ""}]`);
  return parts.length ? `#${spec.name} ${parts.join(", ")}` : `#${spec.name}`;
}

export interface CommandParamInfo {
  name: string;
  aliases?: string[];
  type: string;
  values?: string[];
  positional: boolean;
  rest?: boolean;
  default?: ParamValue;
  defaultDoc?: string;
  doc: string;
}
export interface CommandInfo {
  name: string;
  aliases: string[];
  summary: string;
  usage: string;
  params: CommandParamInfo[];
}

/** Plain JSON description of every command (MCP, shortcuts panel). */
export function describeCommands(): CommandInfo[] {
  return COMMANDS.map((c) => ({
    name: c.name,
    aliases: [...c.aliases],
    summary: c.summary,
    usage: usage(c),
    params: c.params.map((p) => {
      const o: CommandParamInfo = { name: p.name, type: typeLabel(p.type), positional: p.positional, doc: p.doc };
      if (p.aliases?.length) o.aliases = [...p.aliases];
      if (p.type.kind === "enum") o.values = [...p.type.values];
      if (p.rest) o.rest = true;
      if (p.default !== undefined) o.default = Array.isArray(p.default) ? [...p.default] : p.default;
      if (p.defaultDoc) o.defaultDoc = p.defaultDoc;
      return o;
    }),
  }));
}

/** Levenshtein distance, capped (stops early past `max`). */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Closest command name (canonical) within edit distance 2 of a name or alias. */
export function nearest(name: string): string | undefined {
  const n = name.toLowerCase();
  if (!n) return undefined;
  let best: { name: string; d: number } | undefined;
  for (const c of COMMANDS) {
    for (const k of [c.name, ...c.aliases]) {
      const d = editDistance(n, k, 2);
      if (d <= 2 && (!best || d < best.d)) best = { name: c.name, d };
    }
  }
  return best?.name;
}

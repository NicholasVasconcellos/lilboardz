/**
 * Command bar state machine (pure): docs/plans/r3/09-text-commands.md §3.1-3.3.
 * Name phase preselects the first row; args phase does not, so typing then Enter runs.
 */
import { applyCompletion, complete, type Completion, type CompletionItem } from "@open-board/schema/commands";

export interface BarState {
  line: string;
  caret: number;
  /** Highlighted row, -1 none. */
  active: number;
  listOpen: boolean;
  completion: Completion;
  /** Bumped when Enter is pressed with errors, so the live region announces them again. */
  nudge: number;
}

export type BarKey = "ArrowDown" | "ArrowUp" | "Tab" | "Enter" | "Escape";
export type BarEvent =
  | { type: "input"; line: string; caret: number }
  | { type: "caret"; caret: number }
  | { type: "key"; key: BarKey }
  | { type: "pick"; index: number };
export type BarEffect = { type: "run"; line: string } | { type: "close" } | null;

const firstEnabled = (items: readonly CompletionItem[], from = 0, dir = 1): number => {
  const n = items.length;
  for (let k = 0; k < n; k++) {
    const i = (((from + k * dir) % n) + n) % n;
    if (!items[i]!.disabled) return i;
  }
  return -1;
};

/** "/kanban" is shown as "#kanban". */
function normalize(line: string, caret: number): { line: string; caret: number } {
  const m = /^(\s*)\//.exec(line);
  return m ? { line: `${m[1]}#${line.slice(m[0].length)}`, caret } : { line, caret };
}

function at(line: string, caret: number, recent: readonly string[], nudge = 0): BarState {
  const completion = complete(line, caret, recent);
  const listOpen = completion.items.length > 0;
  const active = listOpen && completion.phase === "name" ? firstEnabled(completion.items) : -1;
  return { line, caret, active, listOpen, completion, nudge };
}

export function initBar(recent: readonly string[]): BarState {
  return at("#", 1, recent);
}

const keep = (state: BarState) => ({ state, effect: null as BarEffect });

function accept(s: BarState, i: number, recent: readonly string[]): { state: BarState; effect: BarEffect } {
  const item = s.completion.items[i];
  if (!item || item.disabled) return keep(s);
  const next = applyCompletion(s.line, s.completion, item);
  return keep(at(next.line, next.caret, recent, s.nudge));
}

export function reduceBar(s: BarState, e: BarEvent, recent: readonly string[]): { state: BarState; effect: BarEffect } {
  switch (e.type) {
    case "input": {
      if (!e.line.trim()) return { state: s, effect: { type: "close" } };
      const n = normalize(e.line, e.caret);
      return keep(at(n.line, n.caret, recent, s.nudge));
    }
    case "caret": {
      if (e.caret === s.caret) return keep(s);
      return keep(at(s.line, e.caret, recent, s.nudge));
    }
    case "pick":
      return accept(s, e.index, recent);
    case "key": {
      const items = s.completion.items;
      switch (e.key) {
        case "ArrowDown":
        case "ArrowUp": {
          if (!items.length) return keep(s);
          if (!s.listOpen) return keep({ ...s, listOpen: true });
          const dir = e.key === "ArrowDown" ? 1 : -1;
          const from = s.active < 0 ? (dir === 1 ? 0 : items.length - 1) : s.active + dir;
          return keep({ ...s, active: firstEnabled(items, from, dir) });
        }
        case "Tab": {
          if (!s.listOpen || !items.length) return keep(s);
          return accept(s, s.active >= 0 ? s.active : firstEnabled(items), recent);
        }
        case "Enter": {
          const c = s.completion;
          // An exact command name with defaults runs straight away (#kanban + Enter).
          if (c.phase === "name" && c.command && c.canRun) return { state: s, effect: { type: "run", line: s.line } };
          if (s.listOpen && s.active >= 0 && items[s.active]) return accept(s, s.active, recent);
          if (c.canRun) return { state: s, effect: { type: "run", line: s.line } };
          return keep({ ...s, nudge: s.nudge + 1 });
        }
        case "Escape": {
          if (s.listOpen && items.length && s.line.trim() !== "#") return keep({ ...s, listOpen: false, active: -1 });
          return { state: s, effect: { type: "close" } };
        }
      }
    }
  }
  return keep(s);
}

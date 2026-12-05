/** Recently used command names (ranking only), per browser. */
import { getCommand } from "@open-board/schema/commands";

export const RECENT_KEY = "ob.cmd.recent";
const MAX = 8;

export function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    for (const v of raw) {
      const c = typeof v === "string" ? getCommand(v) : undefined;
      if (c && !out.includes(c.name)) out.push(c.name);
    }
    return out.slice(0, MAX);
  } catch {
    return [];
  }
}

export function pushRecent(name: string): void {
  const c = getCommand(name);
  if (!c) return;
  const next = [c.name, ...loadRecent().filter((n) => n !== c.name)].slice(0, MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: recents are a nicety.
  }
}

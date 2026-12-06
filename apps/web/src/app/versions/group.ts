/** Version list layout for the history panel: day sections, runs of autosaves folded. */
import type { VersionHeader } from "@open-board/schema/versions";

export type VersionRow =
  | { type: "version"; header: VersionHeader }
  | { type: "group"; headers: VersionHeader[] };

/** Local calendar day, "YYYY-MM-DD". */
export function localDayKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const isPlainAuto = (h: VersionHeader) => h.kind === "auto" && !h.name;

/**
 * Sections by day (newest first). A run of 2+ consecutive unnamed autosaves within a day
 * shows its newest as a row and the rest as one group right under it.
 */
export function groupVersions(
  list: readonly VersionHeader[],
  opts: { namedOnly: boolean; dayKey?: (at: number) => string },
): Array<{ day: string; rows: VersionRow[] }> {
  const dayKey = opts.dayKey ?? localDayKey;
  const out: Array<{ day: string; rows: VersionRow[] }> = [];
  const items = opts.namedOnly ? list.filter((h) => h.name) : list;
  let i = 0;
  while (i < items.length) {
    const h = items[i]!;
    const day = dayKey(h.at);
    let section = out[out.length - 1];
    if (!section || section.day !== day) {
      section = { day, rows: [] };
      out.push(section);
    }
    section.rows.push({ type: "version", header: h });
    i++;
    if (opts.namedOnly || !isPlainAuto(h)) continue;
    const rest: VersionHeader[] = [];
    while (i < items.length && isPlainAuto(items[i]!) && dayKey(items[i]!.at) === day) rest.push(items[i++]!);
    if (rest.length) section.rows.push({ type: "group", headers: rest });
  }
  return out;
}

/** "Today", "Yesterday" or a date. */
export function dayLabel(day: string, now = Date.now(), dayKey: (at: number) => string = localDayKey): string {
  if (day === dayKey(now)) return "Today";
  if (day === dayKey(now - 86_400_000)) return "Yesterday";
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y!, m! - 1, d!);
  const sameYear = y === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, { weekday: sameYear ? "short" : undefined, month: "short", day: "numeric", year: sameYear ? undefined : "numeric" });
}

export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function formatDateTime(at: number): string {
  return new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** The row title: the name, or what kind of version it is. */
export function versionLabel(h: VersionHeader): string {
  if (h.name) return h.name;
  switch (h.kind) {
    case "auto":
      return "Autosave";
    case "manual":
      return "Saved version";
    case "before-restore":
      return "Before restore";
    case "restore":
      if (!h.from) return "Restored version";
      return h.from.name ? `Restored “${h.from.name}”` : `Restored from ${formatDateTime(h.from.at)}`;
  }
}

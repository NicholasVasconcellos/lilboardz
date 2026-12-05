import { describe, expect, it } from "vitest";
import type { VersionHeader } from "@open-board/schema/versions";
import { dayLabel, groupVersions, localDayKey, versionLabel } from "./group";

const by = { key: "user-a", name: "Ana", color: "#3b5bdb" };
let n = 0;
const v = (at: number, over: Partial<VersionHeader> = {}): VersionHeader => ({
  v: 1, id: `ver${String(n++).padStart(5, "0")}`, at, by, kind: "auto", counts: { records: 1 }, bytes: 10, rawBytes: 20,
  hash: "0123456789abcdef", ...over,
});

const H = 3_600_000;
const day1 = new Date(2026, 5, 2, 18).getTime();
const day0 = new Date(2026, 5, 1, 18).getTime();

describe("groupVersions", () => {
  const list = [
    v(day1, { kind: "manual", name: "Final" }),
    v(day1 - H),
    v(day1 - 2 * H),
    v(day1 - 3 * H),
    v(day1 - 4 * H, { kind: "restore" }),
    v(day1 - 5 * H),
    v(day0),
    v(day0 - H),
    v(day0 - 2 * H, { name: "Named auto" }),
  ];

  it("splits by day and folds runs of unnamed autosaves", () => {
    const g = groupVersions(list, { namedOnly: false });
    expect(g.map((s) => s.day)).toEqual([localDayKey(day1), localDayKey(day0)]);
    expect(g[0]!.rows.map((r) => (r.type === "group" ? `group:${r.headers.length}` : versionLabel(r.header)))).toEqual([
      "Final", "Autosave", "group:2", "Restored version", "Autosave",
    ]);
    // A run never crosses into the next day.
    expect(g[1]!.rows.map((r) => r.type)).toEqual(["version", "group", "version"]);
  });

  it("shows only named versions, ungrouped", () => {
    const g = groupVersions(list, { namedOnly: true });
    expect(g.flatMap((s) => s.rows.map((r) => (r.type === "version" ? r.header.name : "group")))).toEqual(["Final", "Named auto"]);
  });

  it("labels versions by name or kind", () => {
    expect(versionLabel(v(0, { kind: "before-restore" }))).toBe("Before restore");
    expect(versionLabel(v(0, { kind: "manual" }))).toBe("Saved version");
    expect(versionLabel(v(0, { kind: "restore", from: { id: "abcdef01", at: day0, name: "Kickoff" } }))).toBe("Restored “Kickoff”");
    expect(versionLabel(v(0, { kind: "restore", from: { id: "abcdef01", at: day0 } }))).toMatch(/^Restored from /);
    expect(versionLabel(v(0, { name: "Mine", kind: "before-restore" }))).toBe("Mine");
  });

  it("names days Today and Yesterday", () => {
    expect(dayLabel(localDayKey(day1), day1)).toBe("Today");
    expect(dayLabel(localDayKey(day0), day1)).toBe("Yesterday");
    expect(dayLabel(localDayKey(day0 - 5 * 24 * H), day1)).not.toMatch(/Today|Yesterday/);
  });
});

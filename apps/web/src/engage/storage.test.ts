import { describe, expect, it } from "vitest";
import { createBoardId } from "@open-board/schema";
import { cleanupSeen, noteSeen, readAutostart, readSeen, SEEN_KEY, SEEN_MAX, SEEN_TTL_MS, writeAutostart } from "./storage";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("engage storage", () => {
  it("keeps the last 20 sessions and deletes docs older than 7 days", () => {
    const s = mem();
    const old = createBoardId(), fresh = createBoardId(), keep = createBoardId();
    noteSeen(old, 0, s);
    noteSeen(keep, 0, s);
    noteSeen(fresh, SEEN_TTL_MS, s);
    const deleted: string[] = [];
    const gone = cleanupSeen({ now: SEEN_TTL_MS + 10, keep, storage: s, deleteDb: (n) => deleted.push(n) });
    expect(gone).toEqual([old]);
    expect(deleted).toEqual([`engage-${old}`]);
    expect(readSeen(s).map((e) => e.id).sort()).toEqual([fresh, keep].sort());
    for (let i = 0; i < SEEN_MAX + 5; i++) noteSeen(createBoardId(), i, s);
    expect(readSeen(s)).toHaveLength(SEEN_MAX);
  });

  it("noteSeen returns the ids pushed off the list or expired, never the one noted", () => {
    const s = mem();
    const ids = Array.from({ length: SEEN_MAX + 2 }, () => createBoardId());
    const dropped = ids.flatMap((id, i) => noteSeen(id, i, s));
    expect(dropped).toEqual(ids.slice(0, 2));
    expect(noteSeen(ids[2]!, SEEN_TTL_MS + 100, s).sort()).toEqual(ids.slice(3).sort());
    expect(readSeen(s).map((e) => e.id)).toEqual([ids[2]]);
    // Duplicates in a stored list count once.
    s.setItem(SEEN_KEY, JSON.stringify([{ id: ids[0], at: 1 }, { id: ids[0], at: 2 }]));
    expect(readSeen(s)).toEqual([{ id: ids[0], at: 1 }]);
  });

  it("ignores malformed lists", () => {
    const s = mem();
    s.setItem(SEEN_KEY, '[{"id":"../x","at":1},{"id":5},"nope"]');
    expect(readSeen(s)).toEqual([]);
    s.setItem(SEEN_KEY, "not json");
    expect(cleanupSeen({ storage: s, deleteDb: () => {} })).toEqual([]);
  });

  it("autostart defaults on", () => {
    const s = mem();
    expect(readAutostart(s)).toBe(true);
    writeAutostart(false, s);
    expect(readAutostart(s)).toBe(false);
  });
});

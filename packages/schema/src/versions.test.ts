import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { deflateSync } from "fflate";
import type { Author } from "./collab";
import { META_MAP, ROOT_MAP, SCHEMA_VERSION, randomId, type AnyRecord } from "./index";
import {
  MAX_FOREIGN_VALUE_BYTES, MAX_FOREIGN_VERSION_BYTES, MAX_FOREIGN_VERSION_ENTRIES, MAX_VERSIONS_TOTAL_BYTES, MAX_NAMED_VERSIONS, MAX_UNNAMED_VERSIONS, MAX_VERSION_BYTES, MAX_VERSION_EDITORS, MAX_VERSIONS_LISTED, VERSION_PRUNE_FUTURE_MS, VERSION_SKEW_MS, VERSIONS_MAP,
  VersionError, applyRestore, contentToDoc, createVersion, decodeContent, docContent, encodeContent, listVersions,
  markEditor, pruneVersions, readVersion, renameVersion, restorePlan, sameJson, type VersionContent, type VersionHeader,
} from "./versions";

const me: Author = { key: "u1", name: "Ann", color: "#1971c2" };
const bob: Author = { key: "u2", name: "Bob", color: "#e03131" };
const T = 1_700_000_000_000;
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
};

const sticky = (id: string, text = "hi", x = 0): AnyRecord => ({
  id: `shape:${id}`, type: "sticky", parentId: "page:main", index: "a1",
  x, y: 0, rotation: 0, opacity: 1, isLocked: false, meta: {},
  props: { w: 200, h: 200, color: "yellow", size: "m", align: "middle", text },
});
const binding = (id: string, from: string, to: string): AnyRecord => ({
  id: `binding:${id}`, type: "arrow", fromId: `shape:${from}`, toId: `shape:${to}`,
  terminal: "end", normalizedAnchor: { x: 0.5, y: 0.5 }, isPrecise: false,
});
const content = (records: AnyRecord[] = [sticky("aaaaaa")], name = "Board"): VersionContent => ({ meta: { name, icon: "" }, records });

const map = (doc: Y.Doc) => doc.getMap<unknown>(VERSIONS_MAP);
const save = (doc: Y.Doc, c: VersionContent, kind: VersionHeader["kind"] = "auto", now = T, name?: string) =>
  createVersion(doc, { by: me, kind, content: c, now, name });
const hex = () => Array.from({ length: 16 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof VersionError ? e.code : "other";
  }
  return "ok";
};
/** Write a header + payload straight into the map (payload bytes are not valid deflate). */
function forge(doc: Y.Doc, h: Partial<VersionHeader> & { at: number }, bytes = 10): string {
  const id = h.id ?? randomId();
  const header = { v: 1, id, by: me, kind: "auto", counts: { records: 1 }, bytes, rawBytes: 100, hash: hex(), ...h };
  doc.transact(() => {
    map(doc).set(`h:${id}`, header);
    map(doc).set(`d:${id}`, new Uint8Array(bytes));
  });
  return id;
}
const ids = (doc: Y.Doc) => listVersions(doc, { now: T + 1e9 }).map((h) => h.id);

describe("encode / decode", () => {
  it("round trips content and meta", () => {
    const c: VersionContent = { meta: { name: "Plan", icon: "rocket", theme: "classic" }, records: [sticky("bbbbbb"), sticky("aaaaaa")] };
    const enc = encodeContent(c);
    expect(enc.records).toBe(2);
    expect(enc.hash).toMatch(/^[0-9a-f]{16}$/);
    const out = decodeContent(enc.data);
    expect(out.meta).toEqual(c.meta);
    expect(out.records.map((r) => r.id)).toEqual(["shape:aaaaaa", "shape:bbbbbb"]);
    expect(out.skipped).toBe(0);
  });
  it("hash is stable under record and key order and changes with content", () => {
    const a = encodeContent(content([sticky("aaaaaa"), sticky("bbbbbb")]));
    const b = encodeContent(content([sticky("bbbbbb"), sticky("aaaaaa")]));
    expect(a.hash).toBe(b.hash);
    expect(encodeContent(content([sticky("aaaaaa", "x"), sticky("bbbbbb")])).hash).not.toBe(a.hash);
    const reordered = Object.fromEntries(Object.entries(sticky("aaaaaa")).reverse()) as AnyRecord;
    expect(encodeContent(content([sticky("bbbbbb"), reordered])).hash).toBe(a.hash);
  });
  it("refuses a zip bomb", () => {
    const bomb = deflateSync(new Uint8Array(20 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(100_000);
    expect(code(() => decodeContent(bomb))).toBe("too_big");
  });
  it("throws on corrupt bytes, bad payloads and newer schema", () => {
    const dec = (d: Uint8Array) => code(() => decodeContent(d));
    const json = (v: unknown) => deflateSync(new TextEncoder().encode(JSON.stringify(v)));
    expect(dec(new Uint8Array([1, 2, 3, 4, 5]))).toBe("corrupt");
    expect(dec(new Uint8Array(0))).toBe("corrupt");
    expect(dec(encodeContent(content()).data.subarray(0, 20))).toBe("corrupt");
    expect(dec(deflateSync(new TextEncoder().encode("{nope")))).toBe("corrupt");
    expect(dec(json({ meta: {}, records: [] }))).toBe("corrupt");
    expect(dec(json({ schemaVersion: SCHEMA_VERSION + 1, meta: {}, records: [] }))).toBe("newer");
  });
  it("drops invalid records, repeated ids and dangling bindings; sanitizes meta", () => {
    const raw = {
      schemaVersion: 1,
      meta: { name: "N", icon: "<img>", theme: "Not A Theme" },
      records: [sticky("aaaaaa"), { id: "shape:x", type: "sticky" }, sticky("aaaaaa", "dup"), sticky("bbbbbb"),
        binding("cccccc", "aaaaaa", "bbbbbb"), binding("dddddd", "aaaaaa", "zzzzzz")],
    };
    const out = decodeContent(deflateSync(new TextEncoder().encode(JSON.stringify(raw))));
    expect(out.records.map((r) => r.id)).toEqual(["shape:aaaaaa", "shape:bbbbbb", "binding:cccccc"]);
    expect((out.records[0] as { props: { text: string } }).props.text).toBe("hi");
    expect(out.skipped).toBe(3);
    expect(out.meta).toEqual({ name: "N", icon: "" });
  });
});

describe("listVersions", () => {
  it("sorts newest first, caps the list and skips bad entries", () => {
    const doc = new Y.Doc();
    for (let i = 0; i < 120; i++) forge(doc, { at: T + i });
    const list = listVersions(doc, { now: T });
    expect(list).toHaveLength(MAX_VERSIONS_LISTED);
    expect(list[0]!.at).toBe(T + 119);
    expect(list.every((h, i) => i === 0 || list[i - 1]!.at >= h.at)).toBe(true);
  });
  it("ignores future dates, bad headers, length mismatches, id mismatches and format 2", () => {
    const doc = new Y.Doc();
    const good = forge(doc, { at: T, name: "kept" });
    forge(doc, { at: T + VERSION_SKEW_MS + 1 });
    forge(doc, { at: T, kind: "nope" as "auto" });
    forge(doc, { at: T, v: 2 as 1 });
    const short = forge(doc, { at: T });
    map(doc).set(`d:${short}`, new Uint8Array(3));
    const other = forge(doc, { at: T });
    map(doc).set(`h:${randomId()}`, map(doc).get(`h:${other}`));
    map(doc).delete(`h:${other}`);
    map(doc).set("h:junk", "x");
    forge(doc, { at: T - 1 });
    expect(listVersions(doc, { now: T }).map((h) => h.id)[0]).toBe(good);
    expect(listVersions(doc, { now: T })).toHaveLength(2);
    expect(listVersions(doc, { now: T, namedOnly: true }).map((h) => h.id)).toEqual([good]);
  });
});

describe("readVersion", () => {
  it("reads a saved version and reports errors", () => {
    const doc = new Y.Doc();
    const r = save(doc, content([sticky("aaaaaa"), binding("bbbbbb", "aaaaaa", "cccccc")]));
    if (!r.ok) throw new Error(r.reason);
    const v = readVersion(doc, r.header.id, T);
    expect(v.header).toEqual(r.header);
    expect(v.records).toHaveLength(1);
    expect(v.skipped).toBe(1);
    const read = (id: string) => code(() => readVersion(doc, id, T));
    expect(read("missing")).toBe("not_found");
    forge(doc, { id: "newerone", at: T, v: 2 as 1 });
    expect(read("newerone")).toBe("newer");
    forge(doc, { id: "badbytes", at: T });
    expect(read("badbytes")).toBe("corrupt");
  });
});

describe("createVersion", () => {
  it("saves header, payload and editors in one transaction, then clears editors", () => {
    const doc = new Y.Doc();
    markEditor(doc, bob, null, T);
    markEditor(doc, me, null, T);
    markEditor(doc, me, null, T + 5);
    expect((map(doc).get("e:u1") as { at: number }).at).toBe(T);
    let txs = 0;
    doc.on("afterTransaction", () => txs++);
    const r = save(doc, content(), "manual", T, "  First ‮ ");
    expect(txs).toBe(1);
    if (!r.ok) throw new Error(r.reason);
    expect(r.header.name).toBe("First");
    expect(r.header.editors?.map((a) => a.key)).toEqual(["u1", "u2"]);
    expect([...map(doc).keys()].filter((k) => k.startsWith("e:"))).toEqual([]);
    expect(save(doc, content(), "manual", T + 1).ok && listVersions(doc, { now: T })[0]!.editors).toBeUndefined();
  });
  it("caps editors and ignores forged marks", () => {
    const doc = new Y.Doc();
    for (let i = 0; i < MAX_VERSION_EDITORS + 3; i++) markEditor(doc, { ...me, key: `k${String(i).padStart(2, "0")}` }, null, T);
    map(doc).set("e:zz", { by: me, at: T });
    const r = save(doc, content());
    expect(r.ok && r.header.editors?.length).toBe(MAX_VERSION_EDITORS);
    expect(r.ok && r.header.editors?.[0]!.key).toBe("k00");
  });
  it("refuses empty autosaves and duplicates", () => {
    const doc = new Y.Doc();
    expect(save(doc, content([]))).toEqual({ ok: false, reason: "empty" });
    expect(save(doc, content([]), "manual").ok).toBe(true);
    expect(save(doc, content()).ok).toBe(true);
    expect(save(doc, content(), "auto", T + 1)).toEqual({ ok: false, reason: "duplicate" });
    expect(save(doc, content(), "before-restore", T + 1)).toEqual({ ok: false, reason: "duplicate" });
    expect(save(doc, content(), "manual", T + 1).ok).toBe(true);
    expect(save(doc, content(), "restore", T + 2).ok).toBe(true);
  });
  it("refuses a version over the size cap", () => {
    const doc = new Y.Doc();
    const big = Array.from({ length: 100 }, (_, i) => sticky(`big${String(i).padStart(4, "0")}`, randomId(20_000)));
    expect(save(doc, content(big), "manual")).toEqual({ ok: false, reason: "too_big" });
    expect(map(doc).size).toBe(0);
  });
  it("refuses a 41st named version and a save past the byte budget", () => {
    const doc = new Y.Doc();
    for (let i = 0; i < MAX_NAMED_VERSIONS; i++) forge(doc, { at: T - 1000 + i, name: `n${i}` });
    expect(save(doc, content(), "manual", T, "one more")).toEqual({ ok: false, reason: "too_many_named" });
    expect(save(doc, content(), "manual", T).ok).toBe(true);

    const full = new Y.Doc();
    for (let i = 0; i < 6; i++) forge(full, { at: T - 1000 + i, name: `n${i}` }, 1024 * 1024);
    expect(save(full, content(), "manual", T, "x")).toEqual({ ok: false, reason: "full" });
    expect(save(full, content())).toEqual({ ok: false, reason: "full" });
  });
  it("keeps `at` after the newest version, within the skew", () => {
    const doc = new Y.Doc();
    forge(doc, { at: T + 1000 });
    const a = save(doc, content(), "auto", T);
    expect(a.ok && a.header.at).toBe(T + 1001);
    const b = save(doc, content([sticky("bbbbbb")]), "auto", T + 5000);
    expect(b.ok && b.header.at).toBe(T + 5000);
    forge(doc, { at: T + VERSION_SKEW_MS });
    const c = save(doc, content([sticky("cccccc")]), "auto", T);
    expect(c.ok && c.header.at).toBe(T + VERSION_SKEW_MS);
  });
});

describe("pruneVersions", () => {
  it("keeps the newest 30 unnamed versions", () => {
    const doc = new Y.Doc();
    const first = forge(doc, { at: T - 10_000 });
    const named = forge(doc, { at: T - 20_000, name: "keep" });
    for (let i = 0; i < MAX_UNNAMED_VERSIONS - 1; i++) forge(doc, { at: T - 5000 + i });
    expect(pruneVersions(doc, null, T)).toEqual([]);
    const r = save(doc, content(), "auto", T);
    expect(r.ok).toBe(true);
    const left = ids(doc);
    expect(left).toHaveLength(MAX_UNNAMED_VERSIONS + 1);
    expect(left).not.toContain(first);
    expect(left).toContain(named);
    expect(map(doc).has(`d:${first}`)).toBe(false);
  });
  it("deletes the newer of adjacent unnamed autosaves with the same hash", () => {
    const doc = new Y.Doc();
    const old = forge(doc, { at: T, hash: "0000000000000001" });
    const dup = forge(doc, { at: T + 1, hash: "0000000000000001" });
    const named = forge(doc, { at: T + 2, hash: "0000000000000001", name: "n" });
    const other = forge(doc, { at: T + 3, hash: "0000000000000001", kind: "manual" });
    expect(pruneVersions(doc, null, T)).toEqual([dup]);
    expect(ids(doc)).toEqual([other, named, old]);
  });
  it("deletes garbage but leaves newer formats alone", () => {
    const doc = new Y.Doc();
    const good = forge(doc, { at: T });
    const future = forge(doc, { at: T + VERSION_PRUNE_FUTURE_MS + 1 });
    const ahead = forge(doc, { at: T + VERSION_SKEW_MS + 1 });
    const bad = forge(doc, { at: T, kind: "x" as "auto" });
    const newer = forge(doc, { at: T, v: 2 as 1 });
    const short = forge(doc, { at: T });
    map(doc).set(`d:${short}`, new Uint8Array(2));
    map(doc).set("d:orphan1", new Uint8Array(4));
    const noData = forge(doc, { at: T });
    map(doc).delete(`d:${noData}`);
    expect(pruneVersions(doc, null, T)).toEqual([bad, future, noData, "orphan1", short].sort());
    expect([...map(doc).keys()].sort()).toEqual([`d:${ahead}`, `d:${good}`, `d:${newer}`, `h:${ahead}`, `h:${good}`, `h:${newer}`].sort());
  });
  it("a peer whose clock is behind keeps versions it sees as from the future", () => {
    const doc = new Y.Doc();
    const ids = Array.from({ length: 3 }, (_, i) => forge(doc, { at: T + i }));
    // Clock 20 minutes slow: the versions are hidden from its list, but not deleted.
    const slow = T - 20 * 60_000;
    expect(listVersions(doc, { now: slow })).toEqual([]);
    expect(pruneVersions(doc, null, slow)).toEqual([]);
    expect(listVersions(doc, { now: T }).map((h) => h.id).sort()).toEqual([...ids].sort());
  });
  it("keeps the newest 40 named; older named ones count as unnamed", () => {
    const doc = new Y.Doc();
    const oldNamed = forge(doc, { at: T - 100, name: "old" });
    for (let i = 0; i < MAX_NAMED_VERSIONS; i++) forge(doc, { at: T + i, name: `n${i}` });
    expect(pruneVersions(doc, null, T)).toEqual([]);
    for (let i = 0; i < MAX_UNNAMED_VERSIONS; i++) forge(doc, { at: T - 50 + i });
    expect(pruneVersions(doc, null, T)).toEqual([oldNamed]);
  });
  it("drops oldest unprotected, then oldest protected, until under the byte budget", () => {
    const doc = new Y.Doc();
    const MiB = 1024 * 1024;
    const named = [0, 1, 2, 3].map((i) => forge(doc, { at: T + i, name: `n${i}` }, MiB));
    const plain = [4, 5, 6].map((i) => forge(doc, { at: T + i }, MiB));
    expect(pruneVersions(doc, null, T)).toEqual([plain[0]]);
    forge(doc, { at: T + 7, name: "n4" }, MiB);
    forge(doc, { at: T + 8, name: "n5" }, MiB);
    expect(pruneVersions(doc, null, T)).toEqual([plain[1]!, plain[2]!].sort());
    forge(doc, { at: T + 9, name: "n6" }, MiB);
    expect(pruneVersions(doc, null, T)).toEqual([named[0]]);
    expect(ids(doc)).toHaveLength(6);
  });
  it("keeps plausible foreign keys, drops junk ones", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    const good = forge(doc, { at: T });
    m.set("t:obj", { at: T, x: 1 });
    m.set("t:bytes", new Uint8Array(8));
    m.set("t:str", "x");
    m.set("t:num", 5);
    m.set("t:arr", [1, 2]);
    m.set("t:ymap", new Y.Map());
    m.set("t:big", new Uint8Array(MAX_FOREIGN_VALUE_BYTES));
    m.set("t:future", { at: T + VERSION_PRUNE_FUTURE_MS + 1 });
    const newerFuture = forge(doc, { at: T + VERSION_PRUNE_FUTURE_MS + 1, v: 2 as 1 });
    const newerBad = forge(doc, { at: T, v: 2 as 1 });
    m.set(`d:${newerBad}`, "not bytes");
    expect(pruneVersions(doc, null, T)).toEqual([newerBad, newerFuture].sort());
    expect([...m.keys()].sort()).toEqual([`d:${good}`, `h:${good}`, "t:bytes", "t:obj"].sort());
  });
  it("caps the number of foreign entries, oldest go first", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    const newer = Array.from({ length: 5 }, (_, i) => forge(doc, { at: T - 100 + i, v: 2 as 1 }));
    for (let i = 0; i < MAX_FOREIGN_VERSION_ENTRIES - 6; i++) m.set(`x:${i}`, { at: T + i });
    // 5 newer-format versions (2 keys each) + (cap - 6) keys: the 2 oldest versions go, header and payload.
    expect(pruneVersions(doc, null, T)).toEqual(newer.slice(0, 2).sort());
    expect(m.has(`d:${newer[0]}`)).toBe(false);
    expect(m.has(`h:${newer[2]}`) && m.has(`d:${newer[2]}`)).toBe(true);
    expect(pruneVersions(doc, null, T)).toEqual([]);
  });
  it("caps the bytes of foreign entries (key + value, UTF-8)", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    const size = MAX_FOREIGN_VALUE_BYTES - 8;
    const n = Math.floor(MAX_FOREIGN_VERSION_BYTES / size);
    // No `at`: ties sort by key, so the last keys are the ones past the budget.
    for (let i = 0; i < n + 2; i++) m.set(`x:${String(i).padStart(4, "0")}`, new Uint8Array(size - 6));
    expect(pruneVersions(doc, null, T)).toEqual([]);
    expect([...m.keys()]).toHaveLength(n);
    expect(m.has(`x:${String(n).padStart(4, "0")}`)).toBe(false);
  });
  it("counts keys and multi-byte JSON as UTF-8", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    m.set("k".repeat(MAX_FOREIGN_VALUE_BYTES), new Uint8Array(1));
    // ~0.7M UTF-16 units, ~2 MiB as UTF-8.
    m.set("t:euro", { s: "\u20ac".repeat(Math.ceil(MAX_FOREIGN_VALUE_BYTES / 3)) });
    m.set("t:ok", { s: "\u20ac".repeat(1000) });
    pruneVersions(doc, null, T);
    expect([...m.keys()]).toEqual(["t:ok"]);
  });
  it("never trims a newer-format history within the newer format's own limits", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    const count = MAX_NAMED_VERSIONS + MAX_UNNAMED_VERSIONS;
    const bytes = Math.floor(MAX_VERSIONS_TOTAL_BYTES / count);
    const newer: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = forge(doc, { at: T - i, v: 2 as 1, ...(i >= 30 ? { name: `Milestone ${i}` } : {}) }, bytes);
      m.set(`t:${id}`, new Uint8Array(2000)); // companion without `at`
      newer.push(id);
    }
    expect(pruneVersions(doc, null, T)).toEqual([]);
    expect(m.size).toBe(3 * count);
  });
  it("drops a newer-format version as a unit, companions included", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    const newer = Array.from({ length: 3 }, (_, i) => forge(doc, { at: T - 10 + i, v: 2 as 1 }));
    for (const id of newer) m.set(`t:${id}`, new Uint8Array(4));
    for (let i = 0; i < MAX_FOREIGN_VERSION_ENTRIES - 6; i++) m.set(`x:${i}`, { at: T });
    expect(pruneVersions(doc, null, T)).toEqual([newer[0]]);
    expect([`h:${newer[0]}`, `d:${newer[0]}`, `t:${newer[0]}`].some((k) => m.has(k))).toBe(false);
    for (const id of newer.slice(1)) expect(m.has(`h:${id}`) && m.has(`d:${id}`) && m.has(`t:${id}`)).toBe(true);
  });
  it("foreign entries dated past the skew never evict current ones", () => {
    const doc = new Y.Doc();
    const m = map(doc);
    const current = forge(doc, { at: T - 1000, v: 2 as 1 });
    for (let i = 0; i < MAX_FOREIGN_VERSION_ENTRIES; i++) m.set(`x:${i}`, { at: T + VERSION_SKEW_MS + 1 });
    expect(pruneVersions(doc, null, T)).toEqual([]);
    expect(m.has(`h:${current}`) && m.has(`d:${current}`)).toBe(true);
    expect(m.size).toBe(MAX_FOREIGN_VERSION_ENTRIES);
  });
  it("two peers pruning separately converge", () => {
    const a = new Y.Doc();
    for (let i = 0; i < MAX_UNNAMED_VERSIONS; i++) forge(a, { at: T + i });
    const b = new Y.Doc();
    sync(a, b);
    expect(save(a, content([sticky("aaaaaa")]), "auto", T + 1000).ok).toBe(true);
    expect(save(b, content([sticky("bbbbbb")]), "auto", T + 1000).ok).toBe(true);
    sync(a, b);
    pruneVersions(a, null, T + 1000);
    pruneVersions(b, null, T + 1000);
    sync(a, b);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toHaveLength(MAX_UNNAMED_VERSIONS);
    expect([...map(a).keys()].sort()).toEqual([...map(b).keys()].sort());
  });
});

describe("renameVersion", () => {
  it("sets and clears the name without touching the payload", () => {
    const doc = new Y.Doc();
    const r = save(doc, content());
    if (!r.ok) throw new Error(r.reason);
    const data = map(doc).get(`d:${r.header.id}`);
    let changed: string[] = [];
    map(doc).observe((e) => (changed = [...e.keysChanged]));
    const n = renameVersion(doc, r.header.id, "  Launch ", null, T);
    expect(n.ok && n.header.name).toBe("Launch");
    expect(changed).toEqual([`h:${r.header.id}`]);
    expect(map(doc).get(`d:${r.header.id}`)).toBe(data);
    const c = renameVersion(doc, r.header.id, "  ", null, T);
    expect(c.ok && "name" in c.header).toBe(false);
    expect(listVersions(doc, { now: T, namedOnly: true })).toEqual([]);
    expect(renameVersion(doc, "missing", "x", null, T)).toEqual({ ok: false, reason: "not_found" });
  });
  it("enforces the named cap but allows renaming a named version", () => {
    const doc = new Y.Doc();
    const named = forge(doc, { at: T, name: "n0" });
    for (let i = 1; i < MAX_NAMED_VERSIONS; i++) forge(doc, { at: T + i, name: `n${i}` });
    const plain = forge(doc, { at: T - 1 });
    expect(renameVersion(doc, plain, "x", null, T)).toEqual({ ok: false, reason: "too_many_named" });
    expect(renameVersion(doc, named, "renamed", null, T).ok).toBe(true);
  });
});

describe("restore", () => {
  it("plans adds, updates, removes and meta changes", () => {
    const cur = [sticky("aaaaaa"), sticky("bbbbbb"), sticky("cccccc")];
    const target = content([sticky("aaaaaa"), sticky("bbbbbb", "changed"), sticky("dddddd")], "Old");
    const p = restorePlan(cur, { name: "Board", icon: "" }, target);
    expect(p.deletes).toEqual(["shape:cccccc"]);
    expect(p.puts.map((r) => r.id)).toEqual(["shape:bbbbbb", "shape:dddddd"]);
    expect([p.added, p.updated, p.removed]).toEqual([1, 1, 1]);
    expect(p.meta).toEqual({ name: "Old", icon: "" });
    const same = restorePlan(target.records, target.meta, target);
    expect([same.puts.length, same.deletes.length, same.meta]).toEqual([0, 0, null]);
    expect(restorePlan([], { name: "Old", icon: "", theme: "classic" }, target).meta).toEqual({ name: "Old", icon: "" });
  });
  it("sameJson ignores key order only", () => {
    expect(sameJson({ a: 1, b: [{ c: 1, d: 2 }] }, { b: [{ d: 2, c: 1 }], a: 1 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson(null, {})).toBe(false);
    expect(sameJson("x", "x")).toBe(true);
  });
  it("ignores key order when comparing records", () => {
    const target = content([sticky("aaaaaa")]);
    const reordered = target.records.map((r) => {
      const o = Object.fromEntries(Object.entries(r).reverse()) as Record<string, unknown>;
      o.props = Object.fromEntries(Object.entries(o.props as object).reverse());
      return o as unknown as AnyRecord;
    });
    expect(restorePlan(reordered, target.meta, target).puts).toEqual([]);
  });
  it("docContent reads records stored without an id field (older MCP writes)", () => {
    const c = content([sticky("aaaaaa")]);
    const doc = contentToDoc(c);
    (doc.getMap<Y.Map<unknown>>(ROOT_MAP).get("shape:aaaaaa") as Y.Map<unknown>).delete("id");
    expect(docContent(doc).records.map((r) => r.id)).toEqual(["shape:aaaaaa"]);
  });

  it("applyRestore and contentToDoc round trip through docContent", () => {
    const c: VersionContent = { meta: { name: "V", icon: "bug", theme: "classic" }, records: [sticky("aaaaaa"), sticky("bbbbbb"), binding("cccccc", "aaaaaa", "bbbbbb")] };
    const v = contentToDoc(c);
    expect(v.getMap(META_MAP).get("schemaVersion")).toBe(SCHEMA_VERSION);
    expect(docContent(v)).toEqual(c);

    const live = contentToDoc({ meta: { name: "Now", icon: "", theme: "classic" }, records: [sticky("aaaaaa", "edited", 5), sticky("eeeeee")] });
    const target: VersionContent = { meta: { name: "V", icon: "bug" }, records: c.records };
    const rec = live.getMap<Y.Map<unknown>>(ROOT_MAP).get("shape:aaaaaa")!;
    let keys: string[] = [];
    rec.observe((e) => (keys = [...e.keysChanged].sort()));
    live.transact(() => applyRestore(live, restorePlan(docContent(live).records, docContent(live).meta, target)), "origin");
    expect(keys).toEqual(["props", "x"]);
    expect(docContent(live)).toEqual(target);
    expect(encodeContent(docContent(live)).hash).toBe(encodeContent(target).hash);
  });

  it("applyRestore doesn't rewrite fields that differ only in key order", () => {
    const live = contentToDoc(content([sticky("aaaaaa", "hi", 5)]));
    const rec = live.getMap<Y.Map<unknown>>(ROOT_MAP).get("shape:aaaaaa")!;
    // The version's props as a decoded payload orders them: same value, other key order.
    const target = sticky("aaaaaa");
    (target as { props: object }).props = Object.fromEntries(Object.entries((target as { props: object }).props).reverse());
    let keys: string[] = [];
    rec.observe((e) => (keys = [...e.keysChanged].sort()));
    applyRestore(live, restorePlan(docContent(live).records, docContent(live).meta, content([target])));
    expect(keys).toEqual(["x"]);
  });
});

// In-process two-peer check (#95): updates are applied both ways between two Y.Docs.
// Real y-webrtc between two browsers is not exercised here.
describe("two peers, a version near MAX_VERSION_BYTES", () => {
  it("syncs incrementally to the other peer, which lists and opens it", () => {
    // Random text barely compresses: estimate how many 20k-char stickies fit, then trim to fit.
    const mk = (n: number) => Array.from({ length: n }, (_, i) => sticky(`big${String(i).padStart(4, "0")}`, randomId(20_000)));
    const per = encodeContent(content(mk(4))).data.byteLength / 4;
    let recs = mk(Math.floor(MAX_VERSION_BYTES / per));
    let bytes = encodeContent(content(recs)).data.byteLength;
    while (bytes > MAX_VERSION_BYTES) {
      recs = recs.slice(0, -1);
      bytes = encodeContent(content(recs)).data.byteLength;
    }
    expect(bytes).toBeGreaterThan(MAX_VERSION_BYTES * 0.97);

    const a = new Y.Doc();
    const b = new Y.Doc();
    sync(a, b);
    const sent: Uint8Array[] = [];
    const fromB: Uint8Array[] = [];
    a.on("update", (u: Uint8Array) => sent.push(u));
    b.on("update", (u: Uint8Array, origin: unknown) => origin !== "a" && fromB.push(u));
    const r = save(a, content(recs), "manual", T, "Big one");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.header.bytes).toBe(bytes);
    for (const u of sent) Y.applyUpdate(b, u, "a");
    // b's own state goes back to a (nothing new from b's side, and a stays unchanged).
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
    expect(fromB).toEqual([]);

    const [h] = listVersions(b, { now: T });
    expect(h).toMatchObject({ id: r.header.id, name: "Big one", bytes, counts: { records: recs.length } });
    const got = readVersion(b, h!.id, T);
    expect(got.records).toHaveLength(recs.length);
    expect(sameJson(got.records, recs)).toBe(true);
    // Both peers see the same versions map.
    expect(Y.encodeStateVector(a)).toEqual(Y.encodeStateVector(b));
  });
});

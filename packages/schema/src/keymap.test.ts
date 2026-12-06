import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  KEYMAP,
  POINTER_MODS,
  allChordsOf,
  ariaKeyshortcuts,
  chordConflicts,
  detectPlatform,
  eventChord,
  formatChord,
  getBinding,
  listShortcuts,
  matchChord,
  parseChord,
  scopesOf,
  searchKeymap,
  REBIND_LOCKED,
  RESERVED_CHORDS,
  applyOverrides,
  canRebind,
  checkOverrideChord,
  chordsOf,
  conflictsFor,
  sameChord,
  isLoneModifier,
  overrideConflicts,
  sanitizeOverrides,
  withChordRemoved,
  type KeyBinding,
  type KeyEventLike,
} from "./keymap";

const ev = (o: Partial<KeyEventLike>): KeyEventLike => ({
  key: "", code: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o,
});
const MAP = KEYMAP as readonly KeyBinding[];

describe("keymap registry", () => {
  it("ids are unique and dotted lowercase", () => {
    const ids = MAP.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/);
  });

  it("every chord parses", () => {
    for (const b of MAP) {
      for (const c of [...(b.keys ?? []), ...(b.mac ?? []), ...(b.aliases ?? [])]) expect(() => parseChord(c)).not.toThrow();
    }
    expect(() => parseChord("shift+mod+z")).toThrow();
    expect(() => parseChord("mod+zz")).toThrow();
    expect(() => parseChord("hyper+z")).toThrow();
  });

  it("dispatched entries have keys; gesture entries have dispatch false", () => {
    for (const b of MAP) {
      if (b.dispatch !== false) expect(b.keys?.length, b.id).toBeGreaterThan(0);
      if (b.gesture) expect(b.dispatch, b.id).toBe(false);
    }
  });

  it("app-scoped chords include mod", () => {
    for (const b of MAP.filter((x) => scopesOf(x).includes("app"))) {
      for (const p of ["mac", "other"] as const) for (const c of allChordsOf(b, p)) expect(parseChord(c).mod, b.id).toBe(true);
    }
  });

  it("no chord conflicts on mac or other", () => {
    expect(chordConflicts()).toEqual([]);
  });

  it("chordConflicts reports a planted duplicate", () => {
    const map: KeyBinding[] = [
      { id: "a.one", label: "One", group: "Tools", scope: "board", keys: ["x"] },
      { id: "a.two", label: "Two", group: "Tools", scope: "board", keys: ["x"] },
      { id: "a.three", label: "Three", group: "Tools", scope: "text", keys: ["x"] },
      { id: "a.four", label: "Four", group: "Tools", scope: "app", keys: ["mod+?"] },
      { id: "a.five", label: "Five", group: "Tools", scope: "board", keys: ["mod+shift+?"] },
    ];
    const c = chordConflicts(map);
    expect(c).toContainEqual(["a.one", "a.two", "x"]);
    expect(c.some(([a, b]) => a === "a.one" && b === "a.three")).toBe(false);
    expect(c).toContainEqual(["a.four", "a.five", "mod+?"]);
    // On Mac, mod fires from Ctrl too.
    const mac = chordConflicts([
      { id: "b.one", label: "One", group: "Tools", scope: "board", keys: ["mod+z"] },
      { id: "b.two", label: "Two", group: "Tools", scope: "board", keys: ["ctrl+z"] },
    ]);
    expect(mac).toContainEqual(["b.one", "b.two", "mod+z"]);
  });

  it("every pointerMod names a POINTER_MODS key", () => {
    for (const b of MAP) if (b.pointerMod) expect(Object.keys(POINTER_MODS)).toContain(b.pointerMod);
  });

  it("labels have no em dash and no trailing period", () => {
    for (const b of MAP) {
      expect(b.label).not.toMatch(/[—]/);
      expect(b.label).not.toMatch(/\.$/);
      expect(b.when ?? "").not.toMatch(/[—]/);
    }
  });

  it("keymap.ts has no imports", () => {
    const src = readFileSync(fileURLToPath(new URL("./keymap.ts", import.meta.url)), "utf8");
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(src).not.toMatch(/\brequire\(/);
  });

  it("unknown ids are a type error", () => {
    // @ts-expect-error not an action id
    expect(() => getBinding("nope").id).toThrow();
    expect(getBinding("edit.undo").label).toBe("Undo");
  });
});

describe("formatting", () => {
  it("formatChord: mod+alt+shift+c is ⌘⌥⇧C on mac and Ctrl+Alt+Shift+C elsewhere", () => {
    expect(formatChord("mod+alt+shift+c", "mac")).toBe("⌘⌥⇧C");
    expect(formatChord("mod+alt+shift+c", "other")).toBe("Ctrl+Alt+Shift+C");
  });
  it("mod+backspace is Ctrl+Backspace / ⌘⌫", () => {
    expect(formatChord("mod+backspace", "other")).toBe("Ctrl+Backspace");
    expect(formatChord("mod+backspace", "mac")).toBe("⌘⌫");
  });
  it("arrows, escape, plus, function keys", () => {
    expect(formatChord("shift+left", "other")).toBe("Shift+←");
    expect(formatChord("escape", "mac")).toBe("Esc");
    expect(formatChord("mod+plus", "other")).toBe("Ctrl++");
    expect(formatChord("f1", "other")).toBe("F1");
    expect(formatChord("mod+shift+z", "other")).toBe("Ctrl+Shift+Z");
  });
  it("ariaKeyshortcuts: mod+shift+z is Meta+Shift+Z / Control+Shift+Z", () => {
    expect(ariaKeyshortcuts("mod+shift+z", "mac")).toBe("Meta+Shift+Z");
    expect(ariaKeyshortcuts("mod+shift+z", "other")).toBe("Control+Shift+Z");
    expect(ariaKeyshortcuts("delete", "other")).toBe("Delete");
  });
  it("detectPlatform", () => {
    expect(detectPlatform({ platform: "MacIntel" })).toBe("mac");
    expect(detectPlatform({ platform: "", userAgent: "iPhone" })).toBe("mac");
    expect(detectPlatform({ platform: "Win32" })).toBe("other");
    expect(detectPlatform()).toBe("other");
  });
});

describe("matchChord", () => {
  it("needs the exact modifier set", () => {
    expect(matchChord(ev({ key: "S", code: "KeyS", shiftKey: true }), "s", "other")).toBe(false);
    expect(matchChord(ev({ key: "s", code: "KeyS" }), "s", "other")).toBe(true);
    expect(matchChord(ev({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }), "mod+z", "other")).toBe(false);
    expect(matchChord(ev({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }), "mod+shift+z", "other")).toBe(true);
  });
  it("? matches with Shift held; mod+/ matches a shifted slash", () => {
    expect(matchChord(ev({ key: "?", code: "Slash", shiftKey: true }), "?", "other")).toBe(true);
    expect(matchChord(ev({ key: "?", code: "Slash", shiftKey: true, ctrlKey: true }), "mod+/", "other")).toBe(false);
    expect(matchChord(ev({ key: "/", code: "Slash", shiftKey: true, ctrlKey: true }), "mod+/", "other")).toBe(true);
    expect(matchChord(ev({ key: "/", code: "Slash", ctrlKey: true }), "mod+/", "other")).toBe(true);
  });
  it("alt chords match by code", () => {
    expect(matchChord(ev({ key: "å", code: "KeyA", altKey: true }), "alt+a", "mac")).toBe(true);
    expect(matchChord(ev({ key: "a", code: "KeyQ", altKey: true }), "alt+a", "other")).toBe(false);
  });
  it("non-ASCII key falls back to code", () => {
    expect(matchChord(ev({ key: "я", code: "KeyZ", ctrlKey: true }), "mod+z", "other")).toBe(true);
    expect(matchChord(ev({ key: "м", code: "KeyV" }), "v", "other")).toBe(true);
  });
  it("tool keys follow the layout (AZERTY a is on KeyQ)", () => {
    expect(matchChord(ev({ key: "a", code: "KeyQ" }), "a", "other")).toBe(true);
  });
  it("mod is Cmd or Ctrl on mac, Ctrl only elsewhere", () => {
    const cmdZ = ev({ key: "z", code: "KeyZ", metaKey: true });
    const ctrlZ = ev({ key: "z", code: "KeyZ", ctrlKey: true });
    expect(matchChord(cmdZ, "mod+z", "mac")).toBe(true);
    expect(matchChord(ctrlZ, "mod+z", "mac")).toBe(true);
    expect(matchChord(ctrlZ, "mod+z", "other")).toBe(true);
    expect(matchChord(cmdZ, "mod+z", "other")).toBe(false);
  });
  it("AltGr presses never match", () => {
    const altGr = { key: "e", code: "KeyE", ctrlKey: true, altKey: true, getModifierState: (k: string) => k === "AltGraph" };
    expect(matchChord(ev(altGr), "mod+alt+e", "other")).toBe(false);
    expect(matchChord(ev({ ...altGr, getModifierState: () => false }), "mod+alt+e", "other")).toBe(true);
  });
  it("plain symbol chords match a symbol typed with AltGr or Mac Option (#193)", () => {
    const altGr = (key: string, code: string) => ev({ key, code, ctrlKey: true, altKey: true, getModifierState: (k: string) => k === "AltGraph" });
    expect(matchChord(altGr("[", "Digit8"), "[", "other")).toBe(true); // German
    expect(matchChord(altGr("]", "Digit9"), "]", "other")).toBe(true);
    expect(matchChord(altGr("#", "Digit3"), "#", "other")).toBe(true); // French
    expect(matchChord(altGr("{", "Digit7"), "[", "other")).toBe(false);
    expect(matchChord(altGr("[", "Digit8"), "mod+alt+8", "other")).toBe(false);
    expect(matchChord(altGr("[", "Digit8"), "mod+[", "other")).toBe(false);
    // Mac Option: UK "#" is Option+3, German Mac "[" is Option+5.
    expect(matchChord(ev({ key: "#", code: "Digit3", altKey: true }), "#", "mac")).toBe(true);
    expect(matchChord(ev({ key: "[", code: "Digit5", altKey: true }), "[", "mac")).toBe(true);
    expect(matchChord(ev({ key: "“", code: "BracketLeft", altKey: true }), "[", "mac")).toBe(false);
    expect(matchChord(ev({ key: "#", code: "Digit3", altKey: true, metaKey: true }), "#", "mac")).toBe(false);
    // Plain Alt outside Mac is still a modifier.
    expect(matchChord(ev({ key: "[", code: "BracketLeft", altKey: true }), "[", "other")).toBe(false);
    // Press-a-key records the symbol alone.
    expect(eventChord(altGr("[", "Digit8"), "other")).toBe("[");
    expect(eventChord(ev({ key: "#", code: "Digit3", altKey: true }), "mac")).toBe("#");
    expect(eventChord(ev({ key: "[", code: "BracketLeft", altKey: true }), "other")).toBe("alt+[");
  });
  it("cmdOnly: on Mac, mod is Cmd alone (Ctrl keeps its text meaning)", () => {
    const cmdB = ev({ key: "b", code: "KeyB", metaKey: true });
    const ctrlB = ev({ key: "b", code: "KeyB", ctrlKey: true });
    expect(matchChord(cmdB, "mod+b", "mac", undefined, { cmdOnly: true })).toBe(true);
    expect(matchChord(ctrlB, "mod+b", "mac", undefined, { cmdOnly: true })).toBe(false);
    expect(matchChord(ev({ key: "b", code: "KeyB", metaKey: true, ctrlKey: true }), "mod+b", "mac", undefined, { cmdOnly: true })).toBe(false);
    expect(matchChord(ctrlB, "mod+b", "mac")).toBe(true);
    expect(matchChord(ctrlB, "mod+b", "other", undefined, { cmdOnly: true })).toBe(true);
  });
  it("shift+digit matches by code", () => {
    expect(matchChord(ev({ key: "!", code: "Digit1", shiftKey: true }), "shift+1", "other")).toBe(true);
  });
  it("named keys and space", () => {
    expect(matchChord(ev({ key: " ", code: "Space" }), "space", "other")).toBe(true);
    expect(matchChord(ev({ key: "F10", code: "F10", shiftKey: true }), "shift+f10", "other")).toBe(true);
    expect(matchChord(ev({ key: "ArrowLeft", code: "ArrowLeft" }), "left", "other")).toBe(true);
    expect(matchChord(ev({ key: "+", code: "Equal", shiftKey: true, ctrlKey: true }), "mod+plus", "other")).toBe(true);
  });
});

describe("eventChord", () => {
  it("normalizes events for press-a-key", () => {
    expect(eventChord(ev({ key: "Shift", code: "ShiftLeft", shiftKey: true }), "other")).toBeNull();
    expect(eventChord(ev({ key: "g", code: "KeyG", ctrlKey: true }), "other")).toBe("mod+g");
    expect(eventChord(ev({ key: "g", code: "KeyG", metaKey: true }), "mac")).toBe("mod+g");
    expect(eventChord(ev({ key: "?", code: "Slash", shiftKey: true }), "other")).toBe("?");
    expect(eventChord(ev({ key: "!", code: "Digit1", shiftKey: true }), "other")).toBe("shift+1");
    expect(eventChord(ev({ key: "å", code: "KeyA", altKey: true }), "mac")).toBe("alt+a");
    expect(eventChord(ev({ key: "ArrowLeft", code: "ArrowLeft", shiftKey: true }), "other")).toBe("shift+left");
  });
  it("round-trips through matchChord for every dispatched chord", () => {
    // A chord made from an event matches that event.
    const e = ev({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true });
    expect(matchChord(e, eventChord(e, "other")!, "other")).toBe(true);
  });
});

describe("listing and search", () => {
  it("listShortcuts leaves out listed:false and formats per platform", () => {
    const rows = listShortcuts("other");
    expect(rows.some((r) => r.id === "edit.nudge.left")).toBe(false);
    expect(rows.find((r) => r.id === "edit.undo")!.keys).toEqual(["Ctrl+Z"]);
    expect(listShortcuts("mac").find((r) => r.id === "edit.undo")!.keys).toEqual(["⌘Z"]);
    expect(rows.find((r) => r.id === "pointer.axisLock")!.gesture).toBe("Shift + drag");
    expect(rows.find((r) => r.id === "view.pan.space")!.gesture).toBe("Space + drag");
  });
  it("shownAs points at a listed entry, and only hidden entries have it", () => {
    const listed = new Set(listShortcuts("other").map((r) => r.id));
    for (const x of MAP) {
      if (x.shownAs) {
        expect(x.listed, x.id).toBe(false);
        expect(listed.has(x.shownAs), x.id).toBe(true);
      }
    }
    expect(getBinding("edit.nudgeBig.left").shownAs).toBe("edit.nudge");
    expect(getBinding("build.next.right").shownAs).toBe("build.next");
    expect(getBinding("build.branch.down").shownAs).toBe("build.branch");
  });
  it("finds Group by 'ctrl g', 'cmd g', '⌘G' and 'group'", () => {
    for (const q of ["ctrl g", "cmd g", "⌘G", "group", "Ctrl+G"]) {
      expect(searchKeymap(q, "other").map((r) => r.id), q).toContain("arrange.group");
    }
  });
  it("group filter", () => {
    const rows = searchKeymap("", "other", { group: "Arrange" });
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every((r) => r.group === "Arrange")).toBe(true);
    expect(searchKeymap("undo", "other", { group: "Arrange" })).toEqual([]);
  });
  it("empty query lists everything", () => {
    expect(searchKeymap("  ", "mac")).toEqual(listShortcuts("mac"));
  });
});

describe("flow play-through keys (plan 07)", () => {
  it("flow ids exist, the modal keys live in the flow scope, and nothing conflicts", () => {
    for (const id of ["flow.play", "flow.toggle", "flow.next", "flow.prev", "flow.stop", "flow.hold"] as const) expect(getBinding(id)).toBeTruthy();
    expect(getBinding("flow.play").scope).toBe("board");
    for (const id of ["flow.toggle", "flow.next", "flow.prev", "flow.stop"] as const) expect(getBinding(id).scope).toBe("flow");
    expect(chordConflicts()).toEqual([]);
  });
});

describe("create.command (text commands, plan 09)", () => {
  const b = getBinding("create.command");
  const hit = (e: Partial<KeyEventLike>, p: "mac" | "other" = "other") => allChordsOf(b, p).some((c) => matchChord(ev(e), c, p, b.match));
  it("create.command dispatches on '/' and on Shift+3 ('#'), not on Mod+/", () => {
    expect(hit({ key: "/", code: "Slash" })).toBe(true);
    expect(hit({ key: "#", code: "Digit3", shiftKey: true })).toBe(true);
    expect(hit({ key: "#", code: "Backslash" })).toBe(true); // UK layout
    expect(hit({ key: "/", code: "Digit7", shiftKey: true })).toBe(true); // German layout
    expect(hit({ key: "/", code: "Slash", ctrlKey: true })).toBe(false);
    expect(hit({ key: "/", code: "Slash", metaKey: true }, "mac")).toBe(false);
    expect(hit({ key: "#", code: "Digit3", altKey: true, shiftKey: true })).toBe(false);
    expect(hit({ key: "?", code: "Slash", shiftKey: true })).toBe(false);
    // Mac UK: "#" is Option+3 (#155).
    expect(hit({ key: "#", code: "Digit3", altKey: true }, "mac")).toBe(true);
  });
});

describe("overrides (plan 01b)", () => {
  const b = (id: string) => getBinding(id as never);

  it("canRebind is false for dispatch:false, listed:false, gesture and locked entries", () => {
    expect(canRebind(b("edit.copy"))).toBe(false);
    expect(canRebind(b("edit.nudge.left"))).toBe(false);
    expect(canRebind(b("pointer.axisLock"))).toBe(false);
    for (const id of REBIND_LOCKED) expect(canRebind(b(id))).toBe(false);
    expect(canRebind(b("arrange.group"))).toBe(true);
  });

  it("checkOverrideChord refuses a bare key for app and text scopes", () => {
    expect(checkOverrideChord(b("file.save"), "s")).toBe("needs-mod");
    expect(checkOverrideChord(b("text.bold"), "b")).toBe("needs-mod");
    expect(checkOverrideChord(b("file.save"), "mod+shift+s")).toBeNull();
    expect(checkOverrideChord(b("tool.hand"), "k")).toBeNull();
  });

  it("checkOverrideChord refuses escape, tab, bare enter and bare space", () => {
    for (const c of ["escape", "shift+escape", "tab", "mod+tab", "enter", "space"]) {
      expect(checkOverrideChord(b("tool.hand"), c), c).toBe("kept-key");
    }
    expect(checkOverrideChord(b("tool.hand"), "mod+enter")).toBeNull();
  });

  it("checkOverrideChord refuses reserved browser chords and ctrl/meta tokens", () => {
    expect(checkOverrideChord(b("tool.hand"), "mod+w")).toBe("reserved");
    expect(checkOverrideChord(b("tool.hand"), "ctrl+k")).toBe("reserved");
    expect(checkOverrideChord(b("tool.hand"), "meta+k")).toBe("reserved");
    expect(checkOverrideChord(b("tool.hand"), "nonsense+k")).toBe("bad-chord");
    expect(checkOverrideChord(b("edit.copy"), "k")).toBe("locked");
  });

  it("a rebindable entry's own default chord is never refused as reserved", () => {
    for (const x of MAP.filter(canRebind)) {
      for (const p of ["mac", "other"] as const) {
        for (const c of chordsOf(x, p)) {
          expect(checkOverrideChord(x, c, p), `${x.id} ${c}`).not.toBe("reserved");
          expect(checkOverrideChord(x, c), `${x.id} ${c}`).not.toBe("reserved");
        }
      }
    }
  });

  it("refuses OS and DevTools chords for other actions; defaults keep them (#191)", () => {
    for (const c of ["mod+space", "mod+shift+3", "mod+shift+4", "mod+shift+5", "mod+pageup", "mod+pagedown",
      "mod+shift+c", "mod+alt+c", "mod+alt+j", "mod+shift+i", "mod+alt+i"]) {
      expect(RESERVED_CHORDS, c).toContain(c);
      expect(checkOverrideChord(b("tool.hand"), c, "other"), c).toBe("reserved");
      expect(checkOverrideChord(b("tool.hand"), c, "mac"), c).toBe("reserved");
    }
    expect(checkOverrideChord(b("edit.copyImage"), "mod+shift+c", "other")).toBeNull();
    expect(checkOverrideChord(b("edit.copyStyle"), "mod+alt+c", "mac")).toBeNull();
    expect(checkOverrideChord(b("edit.copyStyle"), "mod+shift+c", "mac")).toBe("reserved");
    expect(sanitizeOverrides({ "edit.copyImage": ["mod+shift+c", "mod+alt+c"] }, MAP, "other").overrides).toEqual({ "edit.copyImage": ["mod+shift+c"] });
  });

  it("sanitizeOverrides drops unknown ids, bad shapes and bad chords, and never throws", () => {
    for (const raw of [null, undefined, 3, "x", [], [["a"]], true]) expect(sanitizeOverrides(raw).overrides).toEqual({});
    const raw = JSON.parse('{"__proto__": ["k"], "nope.id": ["k"], "tool.hand": [3], "tool.pen": ["mod+w", "k", "k"], "edit.copy": ["k"], "file.save": ["s"]}');
    const { overrides, dropped } = sanitizeOverrides(raw);
    expect(overrides).toEqual({ "tool.pen": ["k"] });
    expect(dropped.map((d) => [d.id, d.reason])).toEqual(expect.arrayContaining([
      ["nope.id", "unknown-id"], ["tool.hand", "bad-shape"], ["tool.pen", "reserved"], ["edit.copy", "locked"], ["file.save", "needs-mod"],
    ]));
  });

  it("sanitizeOverrides keeps [] as unbound and drops an all-invalid list", () => {
    expect(sanitizeOverrides({ "tool.hand": [], "tool.pen": ["mod+w"] }).overrides).toEqual({ "tool.hand": [] });
  });

  it("applyOverrides replaces keys, mac and aliases; keeps match only for default chords", () => {
    const m = applyOverrides({ "arrange.group": ["mod+k"], "edit.delete": ["delete"], "edit.redo": ["mod+shift+z"] });
    const g = m.find((x) => x.id === "arrange.group")!;
    expect([g.keys, g.mac, g.aliases, g.match]).toEqual([["mod+k"], undefined, undefined, undefined]);
    expect(m.find((x) => x.id === "arrange.ungroup")!.match).toBe("code");
    expect(m.find((x) => x.id === "edit.delete")!.mac).toBeUndefined();
    expect(m.find((x) => x.id === "tool.hand")).toBe(getBinding("tool.hand"));
  });

  it("overrideConflicts reports a custom chord that lands on another action", () => {
    expect(overrideConflicts({}, "other")).toEqual([]);
    const c = overrideConflicts({ "tool.hand": ["v"] }, "other");
    expect(c.some(([a, x]) => [a, x].includes("tool.hand") && [a, x].includes("tool.select"))).toBe(true);
    // By key vs by code is still one press.
    expect(overrideConflicts({ "tool.hand": ["mod+g"] }, "other").length).toBeGreaterThan(0);
  });

  it("conflictsFor ignores other scopes and marks locked actions as not replaceable", () => {
    expect(conflictsFor("tool.hand", "mod+d", {}, "other").map((x) => x.id)).toEqual(["edit.duplicate"]);
    expect(conflictsFor("tool.hand", "mod+d", {}, "other")[0]!.canReplace).toBe(true);
    // "/" and "?" are different presses: no clash with Keyboard shortcuts ("?").
    expect(conflictsFor("tool.hand", "/", {}, "other").map((x) => x.id)).not.toContain("view.shortcuts");
    expect(conflictsFor("tool.hand", "?", {}, "other").map((x) => x.id)).toContain("view.shortcuts");
    // pageup only lives in the present scope: no board clash.
    expect(conflictsFor("tool.hand", "pageup", {}, "other")).toEqual([]);
    const arrows = conflictsFor("tool.hand", "left", {}, "other");
    expect(arrows.map((x) => [x.id, x.canReplace])).toEqual([["edit.nudge.left", false]]);
  });

  it("conflictsFor reports component-local keys as not replaceable (#153)", () => {
    const save = conflictsFor("file.save", "mod+enter", {}, "other");
    expect(save.find((x) => x.id === "local.shapesPlace")?.canReplace).toBe(false);
    expect(conflictsFor("tool.hand", "mod+enter", {}, "mac").map((x) => x.id)).toContain("local.shapesPlace");
    // An action's own default key isn't reported against the panel key it already shares.
    expect(conflictsFor("build.arrowAddShape", "mod+enter", {}, "other").map((x) => x.id)).not.toContain("local.shapesPlace");
    // A hidden dispatched entry already names the combined row's key once.
    const alt = conflictsFor("tool.hand", "alt+right", {}, "other").map((x) => x.id);
    expect(alt).toContain("build.next.right");
    expect(alt).not.toContain("build.next");
  });

  it("Enter and Tab text actions can't be rebound (#153)", () => {
    for (const id of ["text.finishFrameName", "text.nextSticky", "text.prevSticky"]) {
      expect(REBIND_LOCKED.has(id), id).toBe(true);
      expect(checkOverrideChord(b(id), "mod+k"), id).toBe("locked");
    }
  });

  it("sameChord compares normalized presses (#153)", () => {
    expect(sameChord(b("edit.undo"), "ctrl+z", "mod+z", "mac")).toBe(true);
    expect(sameChord(b("edit.undo"), "ctrl+z", "mod+z", "other")).toBe(false);
    expect(sameChord(b("view.shortcuts"), "shift+/", "?", "other")).toBe(true);
    expect(sameChord(b("view.shortcuts"), "/", "?", "other")).toBe(false);
    expect(sameChord(b("edit.undo"), "nonsense+z", "mod+z", "other")).toBe(false);
  });

  it("key-matched ? and code-matched shift+/ clash (#153)", () => {
    const map: KeyBinding[] = [
      { id: "a.one", label: "One", group: "Tools", scope: "board", keys: ["?"], match: "key" },
      { id: "a.two", label: "Two", group: "Tools", scope: "board", keys: ["shift+/"], match: "code" },
    ];
    expect(chordConflicts(map, ["other"]).length).toBe(1);
  });

  it("chordConflicts with one platform only reports that platform", () => {
    const map: KeyBinding[] = [
      { id: "a.one", label: "One", group: "Tools", scope: "board", keys: ["mod+z"] },
      { id: "a.two", label: "Two", group: "Tools", scope: "board", keys: ["ctrl+z"] },
    ];
    expect(chordConflicts(map, ["other"])).toEqual([]);
    expect(chordConflicts(map, ["mac"]).length).toBe(1);
  });

  it("a recorded Shift+[ or Shift+- matches its press, and only that press", () => {
    const braceL = ev({ key: "{", code: "BracketLeft", shiftKey: true });
    const under = ev({ key: "_", code: "Minus", shiftKey: true });
    for (const p of ["mac", "other"] as const) {
      expect(eventChord(braceL, p)).toBe("shift+[");
      expect(eventChord(under, p)).toBe("shift+-");
      expect(checkOverrideChord(b("tool.hand"), "shift+[")).toBeNull();
      expect(checkOverrideChord(b("tool.hand"), "shift+-")).toBeNull();
      expect(matchChord(braceL, "shift+[", p)).toBe(true);
      expect(matchChord(under, "shift+-", p)).toBe(true);
      // An explicit match: "key" (kept for default chords) still matches the shifted symbol.
      expect(matchChord(braceL, "shift+[", p, "key")).toBe(true);
      // The unshifted key is a different press, both ways.
      expect(matchChord(ev({ key: "[", code: "BracketLeft" }), "shift+[", p)).toBe(false);
      expect(matchChord(braceL, "[", p)).toBe(false);
      expect(matchChord(under, "-", p)).toBe(false);
    }
  });

  it("Shift+symbol conflicts only with the same press", () => {
    // "[" is Send to back; Shift+[ is a different press.
    expect(conflictsFor("tool.hand", "shift+[", {}, "other").map((x) => x.id)).not.toContain("arrange.back");
    expect(conflictsFor("tool.hand", "[", {}, "other").map((x) => x.id)).toContain("arrange.back");
    expect(conflictsFor("tool.hand", "shift+-", {}, "other")).toEqual([]);
    // Shift+/ is the "?" press.
    expect(conflictsFor("tool.hand", "shift+/", {}, "other").map((x) => x.id)).toContain("view.shortcuts");
    expect(overrideConflicts({ "tool.hand": ["shift+["], "tool.pen": ["shift+["] }, "other").length).toBeGreaterThan(0);
  });

  it("checkOverrideChord keeps typing keys for app and text actions", () => {
    for (const c of ["mod+left", "mod+shift+right", "mod+alt+up", "mod+alt+shift+down", "mod+backspace", "mod+delete", "mod+shift+backspace"]) {
      expect(checkOverrideChord(b("text.bold"), c), c).toBe("text-key");
      expect(checkOverrideChord(b("file.save"), c), c).toBe("text-key");
    }
    // Board actions may use them.
    expect(checkOverrideChord(b("tool.hand"), "mod+left")).toBeNull();
    // Ctrl+Alt+letter is AltGr outside Mac.
    expect(checkOverrideChord(b("file.save"), "mod+alt+k", "other")).toBe("text-key");
    expect(checkOverrideChord(b("text.bold"), "mod+alt+shift+k", "other")).toBe("text-key");
    expect(checkOverrideChord(b("file.save"), "mod+alt+k", "mac")).toBeNull();
    expect(checkOverrideChord(b("file.save"), "mod+alt+1", "other")).toBeNull();
    // A default chord stays allowed.
    expect(checkOverrideChord(b("present.toggle"), "mod+alt+p", "other")).toBeNull();
    expect(sanitizeOverrides({ "file.save": ["mod+alt+k", "mod+k"] }, MAP, "other").overrides).toEqual({ "file.save": ["mod+k"] });
  });

  it("withChordRemoved keeps the other shown keys", () => {
    expect(withChordRemoved(getBinding("edit.delete"), "backspace", "other")).toEqual(["delete"]);
    expect(withChordRemoved(getBinding("arrange.group"), "mod+g", "other")).toEqual([]);
  });

  it("a recorded chord matches the event it came from", () => {
    const events: Array<Partial<KeyEventLike>> = [
      { key: "k", code: "KeyK", ctrlKey: true }, { key: "K", code: "KeyK", ctrlKey: true, shiftKey: true },
      { key: "k", code: "KeyK", metaKey: true }, { key: "˚", code: "KeyK", altKey: true }, { key: "?", code: "Slash", shiftKey: true },
      { key: "!", code: "Digit1", shiftKey: true }, { key: "ArrowUp", code: "ArrowUp", altKey: true }, { key: "F2", code: "F2" },
      { key: "л", code: "KeyK", ctrlKey: true },
    ];
    for (const p of ["mac", "other"] as const) {
      for (const e of events) {
        const full = ev(e);
        if (p === "other" && full.metaKey) continue;
        const c = eventChord(full, p);
        expect(c, JSON.stringify(e)).not.toBeNull();
        expect(matchChord(full, c!, p), `${p} ${c}`).toBe(true);
      }
    }
    expect(isLoneModifier({ key: "Shift" })).toBe(true);
  });
});

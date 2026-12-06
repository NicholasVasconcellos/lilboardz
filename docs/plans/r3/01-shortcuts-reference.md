# R3 plan 01: shortcuts reference + keymap registry

Wave 1. Owner of `packages/schema/src/keymap.ts` and the single web key dispatcher. Every other R3 plan registers its shortcuts here (see §6.9 "How other plans add a shortcut").

Research: `docs/plans/r3/research/shortcuts-reference.md`. Code refs below were checked against the tree on 2026-12-05.

## 1. Goal

One list of every key and gesture, built from the same data the key handlers run on, so the list can't drift from what the app does. Shown in a searchable in-app panel, a static web page and an MCP tool.

### Key decisions for Nick

- The shortcuts list becomes a side panel that stays open while you work (today it is a pop-up that blocks the board). It has search, and a "press a key" button that tells you what any key combo does. It opens with `?`, `F1`, Ctrl/Cmd+`/`, or the Help menu.
- The list covers everything: about 30 working shortcuts that are missing today, plus mouse, trackpad and touch gestures. It shows Mac or Windows keys for your computer, with a switch to see the other.
- A public, printable page at lilboardz.com/shortcuts/ is made from the same list.
- Not in R3: changing keys to your own, highlighting shortcuts you've already used, and Alt+drag to duplicate. All three are possible later.
- Small behavior changes: Shift+S no longer opens the shapes panel (only S does). Ctrl+Z and friends now also work on non-Latin keyboard layouts. On Mac, Ctrl keeps working as a stand-in for Cmd for keys. This plan's core part should merge first in wave 1, because plans 02, 03 and 05 add their keys to it.

## 2. Scope

In:
- Keymap registry (pure data + formatting + search) in `packages/schema/src/keymap.ts`.
- One dispatcher in `apps/web/src/app/engine/keymap.ts`; all board-level key handling moves to it (editor.ts, commands.ts, App.tsx, Comments.tsx, Overlays.tsx, ContextBar.tsx, ContextMenu.tsx, textEditor.ts).
- Every shortcut label in the UI (Toolbar, TopBar, ContextMenu, CommonSection, CollabBar, toasts) reads from the registry. One Mac check.
- Pointer-modifier constants (`POINTER_MODS`) used by `tools.ts`, so gesture rows and code point at the same value.
- Non-modal shortcuts panel with search, platform switch, press-a-key mode, print.
- Static page `apps/web/shortcuts/index.html`, generated from the registry.
- MCP tool `list_shortcuts`.
- Fixes: 26 unlisted bindings listed; Esc and Delete rows corrected; mod+S moved to File; Shift+S bug.

Out (later):
- User rebinding. The registry allows it later (per-device override map in `prefs`).
- "Used shortcuts" highlight.
- Alt+drag duplicate (new behavior; belongs with plan 02's modifier matrix if wanted).
- Keys local to one open menu or dialog (Esc to close, arrow keys in menus, emoji grid). They stay local and are listed as generic rows.
- Changing any existing key.

## 3. UX spec

### 3.1 Panel

- `ShortcutsDialog` (modal, `Shortcuts.tsx:23`) becomes `ShortcutsPanel`: `<aside class="ob-island ob-kb-panel" aria-label="Keyboard shortcuts">`, same slot and size as `.ob-cmt-panel` (app.css:613: top 60px + inset, right 12px, bottom 72px, width 340px). No scrim, no `aria-modal`. The board stays fully usable.
- Open: `?` (key-matched), `F1`, `mod+/`, Help menu item (TopBar.tsx:309), Accessibility submenu item. The same keys toggle it closed.
- Only one right panel at a time: opening shortcuts calls `editor.setUpdatesOpen(false)`; when `ui.updatesOpen` turns true, the shortcuts panel closes.
- Focus: on open, the search field gets focus. Esc inside the panel: first clears a non-empty search, then closes the panel and calls `editor.focus()`. Esc on the canvas does not close the panel (the editor's Esc cascade keeps its meaning); the close button and the toggle keys do.
- Header: title "Keyboard shortcuts", platform switch (two-button segmented control "Mac" / "Windows & Linux", `aria-pressed`, defaults to detected platform, not saved), close button.
- Search row: `<input type="search" aria-label="Search shortcuts">` + "Press a key" toggle button + "Print" button.
- Body: one `<section>` per group, in `KEY_GROUPS` order, `<h3>` + `<dl>`. Row = `<dt>` label (+ muted `when` note) and `<dd>` with one `<kbd>` per chord (chords separated by "or"). Gesture rows show the gesture text in the same `<kbd>` style. Empty groups are hidden.
- Search: `searchKeymap(query, platform)` from the schema package. Matches label, tags, group name, `when`, and the formatted chord in both platform spellings, so "ctrl g", "cmd g" and "⌘G" all find Group. No results: "No shortcut matches. Try the action name, like 'align'."
- Press-a-key mode: button `aria-pressed=true`, hint "Press any key combo. Esc to stop." The next keydown anywhere is captured (never runs its action), and the list filters to the entries bound to that chord in any scope, or shows "Ctrl+K isn't used." Lone modifier presses are ignored. Esc leaves the mode. Leaving also happens on panel close.
- Print: `window.print()`. `@media print` hides everything except `.ob-kb-panel`, which prints full width, two columns, all groups, current platform.
- `openShortcuts({ group })`: scrolls that group's heading into view and focuses it (`tabIndex=-1`). Used by the tutorial (plan 11).
- All text via React children / `textContent`. Never `innerHTML`.

### 3.2 Labels elsewhere

- One format everywhere: Mac `⌘⇧Z` (glyphs, no separators), other `Ctrl+Shift+Z`. This fixes TopBar's "⌘Shift+Z".
- Toolbar tooltips stay "Sticky note · N" but read the key from the registry. Context menu, top bar menus, context bar "more" menu and CollabBar tooltips do the same.
- `aria-keyshortcuts` values come from `ariaKeyshortcuts()`.

### 3.3 Key behavior (unchanged unless listed)

- Every chord in §6.2's table behaves as today, including which ones need a selection and which pass through when they don't apply.
- Changes: Shift+S no longer toggles the shapes panel. Letter shortcuts fall back to the physical key when the layout types non-ASCII characters (Cyrillic, Greek...), for mod chords and tool keys.
- Mac: `mod` matches Cmd or Ctrl (as today). The panel shows `⌘` only.
- Auto-repeat: toggles (`repeat: false` entries) ignore held-key repeat; undo, nudge, zoom keep repeating.

### 3.4 Touch, reduced motion, a11y

- Touch: panel is reachable from the Help menu. Under 600px width it becomes full width (`left: 12px; width: auto`). A "Touch" group lists two-finger pan/pinch and double-tap. Press-a-key button is hidden when `matchMedia("(pointer: coarse)")` and no hardware key has been seen (simplest: hide on coarse pointers).
- Reduced motion: the panel has no animation of its own; nothing to do beyond existing `.ob-reduce-motion` rules.
- A11y: `<aside>` landmark with label; headings per group; `dl/dt/dd`; search results count announced in an `aria-live="polite"` visually hidden line ("12 shortcuts"); platform switch and press-a-key are real buttons with `aria-pressed`; focus returns to the board on close.
- High contrast: `<kbd>` uses `var(--ob-line)` border and `var(--ob-ink)` text; add `.ob-kb-panel` to the solid-popup selector lists (see §6.6).

## 4. Decisions on research open questions

1. Rebinding: no, not in R3.
2. Alt+drag duplicate: not in this plan. Noted for plan 02.
3. Modal or panel: non-modal right panel.
4. Mac Ctrl as Cmd for keys: keep (no regression). Pointer side is plan 02's: Mac Ctrl-click stays right-click.
5. Highlight used shortcuts: no.
6. F1 and `mod+/` as aliases for `?`: yes, dispatched but not shown as the primary key (`aliases`).
7. Connect key: settled in the brief (`L`, plan 03). Group stays `mod+G`.
- Fast-build keys in the research (mod+Arrow) are superseded by the brief: Alt/Opt+Arrow, Alt/Opt+Shift+Arrow, Tab. Plan 08 registers them.
- Text-command trigger is superseded by the brief: `/` or `#` on the focused canvas. Plan 09 registers them.
- Registry location: `packages/schema/src/keymap.ts` with **zero imports** (no zod, no yjs), exported both from the package index and from a new subpath `@open-board/schema/keymap`. The static page generator and anything outside the canvas bundle must use the subpath or a relative import, so the landing page never pulls zod.

## 5. Dependencies and conflict handling

- Depends on nothing. Plans 02, 03, 05 (W1) and 07, 08, 09, 10, 11 depend on this.
- **Merge order in W1:** split this plan into two PRs. PR-A = steps 6.1 to 6.5 (registry, dispatcher, migration, labels, pointer mods). PR-B = 6.6 to 6.8 (panel, static page, MCP). PR-A merges first; 02/03/05 branch from it or rebase onto it before adding keys. They must not add a `keydown` listener or a branch in `handleCommandKey` as a stopgap: the source-scan test (§9) fails on that.
- Parallel edits to `keymap.ts`: the file has one named section array per owner plan (§6.1), pre-created empty by this plan, so each plan edits its own lines and merges are clean.
- Toolbar customization (merged): `Toolbar.tsx` `TOOLS[].key` / `GEOS[].key` are replaced by registry lookups. Edit-mode keys (`onItemKey`, Toolbar.tsx:269-286; Esc at :119) stay local and get display-only rows.
- Audience engagement: presenting keys already exist in this tree (`ui/collab/Overlays.tsx:243-266`, `CollabBar.tsx:20-22`). This plan migrates them. If PR #56 lands more hotkeys before PR-A, migrate them in the rebase; if after, that thread registers them in the `COLLAB` section.
- Version history, default styles, elbow segment drag: no shared code. Any new shortcut or drag modifier goes into the registry (`mod+alt+h` is free today).
- Plan 02 owns the modifier matrix: it adds keys to `POINTER_MODS` (e.g. `toggleSelect: "mod"`) and changes `tools.ts`; this plan only introduces the constant with today's values.
- Plan 08 replaces the sticky-only `Tab` in `textEditor.ts:175`; this plan migrates it as `text.nextSticky` / `text.prevSticky` and 08 swaps those entries for its own.
- Plan 09 adds a generated "Text commands" section to the panel through `registerShortcutSection()` (§6.6).

## 6. Implementation, step by step

Small commits; one per numbered step unless noted.

### 6.1 `packages/schema/src/keymap.ts` (new, no imports)

```ts
export type KeyPlatform = "mac" | "other";

/** Where a binding is live. See dispatch rules in apps/web/src/app/engine/keymap.ts. */
export type KeyScope =
  | "app"      // anywhere in the app, even while typing. Must include mod.
  | "board"    // key aimed at the board (not typing; see target rules)
  | "text"     // the board text editor textarea has focus
  | "present"; // modal scope: live while presenting, checked before board
// Other plans add modal scopes here, e.g. "build" (08), "command" (09).

export const KEY_GROUPS = [
  "Tools", "Select & edit", "Arrange", "Text", "View", "File", "Collaborate",
  "Mouse & trackpad", "Touch", "Menus & panels",
] as const; // other plans append: "Fast build" (08), "Text commands" (09)
export type KeyGroup = (typeof KEY_GROUPS)[number];

export const POINTER_MODS = {
  addToSelection: "shift", // tools.ts:571, 773-791
  selectNotOpenLink: "shift", // tools.ts:761
  axisLock: "shift",       // tools.ts:137
  noSnap: "mod",           // tools.ts:142
  keepAspect: "shift",     // tools.ts:300
  square: "shift",         // tools.ts:658
  straightLine: "shift",   // tools.ts:498
  fineRotate: "shift",     // tools.ts:220
  noBind: "mod",           // tools.ts:390, 442, 455
} as const satisfies Record<string, "shift" | "alt" | "mod">;
export type PointerMod = keyof typeof POINTER_MODS;

export interface KeyBinding {
  /** Stable dotted id: "<area>.<action>[.<variant>]". Never reuse or rename a shipped id. */
  id: string;
  /** Sentence case, no trailing period, no em dash. Shown in panel, page, MCP. */
  label: string;
  group: KeyGroup;
  /** One scope or several (e.g. ["board", "text"] for bold). */
  scope: KeyScope | readonly KeyScope[];
  /** Chords that are dispatched and shown, in display order. */
  keys?: readonly string[];
  /** Mac replacement for `keys` (whole list). Omit when "mod" resolution is enough. */
  mac?: readonly string[];
  /** Chords that are dispatched but not shown (still found by search and press-a-key). */
  aliases?: readonly string[];
  /** "key" = by typed character, "code" = by physical key. Default: see matchChord. */
  match?: "key" | "code";
  /** Pointer gesture, shown only: "drag", "click", "double-click", "wheel", "pinch", "right-click",
   *  "middle-drag", "two-finger drag", "space+drag". Combined with pointerMod for display. */
  gesture?: string;
  /** The POINTER_MODS key this gesture uses; tools.ts must read the same key. */
  pointerMod?: PointerMod;
  /** Short condition, shown muted: "1 shape selected", "while editing text". */
  when?: string;
  /** Search synonyms. */
  tags?: readonly string[];
  /** false: listed but never dispatched (native clipboard, component-local keys, gestures). */
  dispatch?: false;
  /** false: dispatched but not listed (covered by a combined display row). */
  listed?: false;
  /** "ui": a React component registers the handler with useAction. Default: the engine. */
  host?: "ui";
  /** false: held-key auto-repeat is ignored. Default: repeats. */
  repeat?: false;
  /** false: the dispatcher doesn't call preventDefault when the handler runs. */
  preventDefault?: false;
  /** MCP tool that does the same thing for an agent, e.g. "add_next_shape". */
  mcpTool?: string;
}
```

Chord grammar (validated by `parseChord`, tested):
- Lowercase tokens joined by `+`: zero or more modifiers in the order `mod`, `ctrl`, `meta`, `alt`, `shift`, then exactly one key token.
- Key tokens: `a`-`z`, `0`-`9`, `enter`, `escape`, `backspace`, `delete`, `tab`, `space`, `left`, `right`, `up`, `down`, `pageup`, `pagedown`, `f1`-`f12`, `contextmenu`, and symbols `[`, `]`, `=`, `-`, `/`, `?`, `#`, `plus` (the "+" character).
- `mod` = Cmd on Mac, Ctrl elsewhere.

Sections (each `as const satisfies readonly KeyBinding[]`, in this order, with a banner comment naming the owner):

```ts
const TOOLS = [...]; const EDIT = [...]; const ARRANGE = [...]; const TEXT = [...];
const VIEW = [...]; const FILE = [...]; const COLLAB = [...];
const POINTER = [...]; const TOUCH = [...]; const LOCAL = [...];
// ---- R3 sections: owner plans fill these. Keep them in plan order. ----
const R3_MULTI_SELECT = [] as const satisfies readonly KeyBinding[];   // plan 02
const R3_CONNECT = [] as const satisfies readonly KeyBinding[];        // plan 03
const R3_THEME = [] as const satisfies readonly KeyBinding[];          // plan 04
const R3_AUTO_ALIGN = [] as const satisfies readonly KeyBinding[];     // plan 05
const R3_GIF = [] as const satisfies readonly KeyBinding[];            // plan 06
const R3_FLOW = [] as const satisfies readonly KeyBinding[];           // plan 07
const R3_FAST_BUILD = [] as const satisfies readonly KeyBinding[];     // plan 08
const R3_TEXT_COMMANDS = [] as const satisfies readonly KeyBinding[];  // plan 09
const R3_ARROW_ADD = [] as const satisfies readonly KeyBinding[];      // plan 10
const R3_TUTORIAL = [] as const satisfies readonly KeyBinding[];       // plan 11

export const KEYMAP = [...TOOLS, ...EDIT, /* ... */ ...R3_TUTORIAL] as const;
type Entry = (typeof KEYMAP)[number];
export type ActionId = Entry["id"];
/** Entries a React component must register. */
export type UiActionId = Extract<Entry, { host: "ui" }>["id"];
/** Entries the engine must handle: dispatched, not ui-hosted. */
export type EngineActionId = Exclude<Exclude<Entry, { dispatch: false }>, { host: "ui" }>["id"];
```

Exported functions (all pure):

```ts
export function parseChord(chord: string): { mod: boolean; ctrl: boolean; meta: boolean; alt: boolean; shift: boolean; key: string };
export function chordsOf(b: KeyBinding, p: KeyPlatform): readonly string[];      // (p === "mac" && b.mac) || b.keys || []
export function allChordsOf(b: KeyBinding, p: KeyPlatform): readonly string[];   // chordsOf + aliases
export function scopesOf(b: KeyBinding): readonly KeyScope[];
export function getBinding(id: ActionId): KeyBinding;
export function formatChord(chord: string, p: KeyPlatform): string;       // "⌘⇧Z" | "Ctrl+Shift+Z"
export function chordParts(chord: string, p: KeyPlatform): string[];      // ["⌘","⇧","Z"] for <kbd> pieces
export function formatGesture(b: KeyBinding, p: KeyPlatform): string;     // "Shift + drag"
export function shortcutFor(id: ActionId, p: KeyPlatform): string | undefined; // first shown chord, formatted
export function ariaKeyshortcuts(chord: string, p: KeyPlatform): string;  // "Meta+Shift+Z" | "Control+Shift+Z"
export function detectPlatform(nav?: { platform?: string; userAgent?: string }): KeyPlatform; // /Mac|iPhone|iPad/
/** Minimal event shape so schema needs no DOM types at call sites (KeyboardEvent satisfies it). */
export interface KeyEventLike { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }
export function matchChord(e: KeyEventLike, chord: string, p: KeyPlatform, match?: "key" | "code"): boolean;
export function eventChord(e: KeyEventLike, p: KeyPlatform): string | null; // normalized chord for press-a-key; null for lone modifiers
export function chordConflicts(map?: readonly KeyBinding[]): Array<[string, string, string]>; // [idA, idB, chord]
export interface ShortcutRow { id: string; label: string; group: KeyGroup; keys: string[]; gesture?: string; when?: string; mcpTool?: string }
export function listShortcuts(p: KeyPlatform, map?: readonly KeyBinding[]): ShortcutRow[]; // listed !== false, keys formatted
export function searchKeymap(query: string, p: KeyPlatform, opts?: { group?: KeyGroup }, map?: readonly KeyBinding[]): ShortcutRow[];
```

Rules to implement exactly:

- `formatChord`: modifier order as written in the chord (`mod`, `ctrl`, `meta`, `alt`, `shift`). Mac: `mod`/`meta` → `⌘`, `ctrl` → `⌃`, `alt` → `⌥`, `shift` → `⇧`, joined with no separator. Other: `Ctrl`, `Ctrl`, `Win`, `Alt`, `Shift`, joined with `+`. Key names: letters uppercase; `backspace` → `⌫` / `Backspace`; `delete` → `⌦` / `Del`; `escape` → `Esc`; `enter` → `Enter`; `space` → `Space`; `tab` → `Tab`; arrows → `←` `→` `↑` `↓`; `pageup` → `PgUp`; `pagedown` → `PgDn`; `plus` → `+`; `contextmenu` → `Menu`; `f1` → `F1`. Must keep `commands.test.ts:194-197` values: `mod+alt+shift+c` → `⌘⌥⇧C` / `Ctrl+Alt+Shift+C`, `mod+backspace` → `Ctrl+Backspace`.
- `matchChord` modifiers: exact set. `mod` is satisfied on "other" by `ctrlKey && !metaKey`, on "mac" by `metaKey || ctrlKey`. Any pressed modifier the chord doesn't name fails the match, with one exception: for a key-matched symbol token (`?`, `plus`, `/`, `#`, `=`, `-`, `[`, `]`) Shift is ignored, because Shift is part of typing the character on many layouts.
- `matchChord` key, when `match` is not given: use **code** if the chord has `alt`, or has `shift` with a digit token; otherwise **key**. Key mode compares `e.key.toLowerCase()` with the token's character (named tokens compare `e.key` names: `Enter`, `Escape`, `ArrowLeft`, `PageDown`, `ContextMenu`, `F1`...; `space` always compares `e.code === "Space"`). If `e.key` is one character with code point > 127, fall back to code mode. Code mode compares `e.code` to the token's code (`KeyA`, `Digit1`, `BracketRight`, `BracketLeft`, `Equal`, `Minus`, `Slash`, `Backspace`...).
- `chordConflicts`: two dispatched entries conflict when they share a scope, or one of them is `app`-scoped, and any chord of one equals any chord of the other on the same platform (check both platforms; compare normalized chords, and treat a key-matched symbol chord as equal with or without `shift`). Entries with `dispatch: false` are skipped. Modal scopes don't conflict with `board` (they take priority by design).
- `searchKeymap`: case-insensitive; query split on whitespace and `+`; every term must be found in the haystack = label + tags + group + when + formatted chords for both platforms + raw chord tokens + the words "cmd command ctrl control option alt shift" expanded from modifiers. Empty query returns `listShortcuts`.

Package wiring:
- `packages/schema/package.json` `exports`: add `"./keymap": "./src/keymap.ts"`.
- `packages/schema/src/index.ts`: add `export * from "./keymap";` next to the other re-exports (line 21 area). Check no name clashes (names above are unused in the package today).

### 6.2 Seed data: every existing binding

All ids below go into the sections named. `scope` is `board` and host is the engine unless noted. This table is the migration checklist; behavior must match the cited source.

| id | keys (aliases) | notes / source |
|---|---|---|
| **TOOLS** (group Tools) | | editor.ts:2445-2456 |
| `tool.select` `tool.hand` `tool.sticky` `tool.text` `tool.rectangle` `tool.ellipse` `tool.diamond` `tool.arrow` `tool.pen` `tool.eraser` `tool.frame` `tool.comment` | `v` `h` `n` `t` `r` `o` `d` `a` `p` `e` `f` `c` | `setTool(id, geo?)`; rectangle/ellipse/diamond call `setTool("geo", kind)` |
| `view.shapesPanel` | `s` | host ui, `repeat: false`; App.tsx:228-238. Exact match fixes Shift+S |
| **EDIT** (group Select & edit) | | |
| `edit.undo` | `mod+z` | editor.ts:2367 |
| `edit.redo` | `mod+shift+z` (`mod+y`) | editor.ts:2367-2374 |
| `edit.duplicate` | `mod+d` | |
| `edit.selectAll` | `mod+a` | |
| `edit.copy` `edit.cut` `edit.paste` | `mod+c` `mod+x` `mod+v` | `dispatch: false` (native clipboard events, editor.ts:2467+) |
| `edit.delete` | `delete`, `backspace` | editor.ts:2417 |
| `edit.editText` | `enter` | `when: "1 shape selected"`; handler returns false otherwise |
| `edit.escape` | `escape` | label "Cancel, then deselect, then Select tool"; `preventDefault: false`; editor.ts:2412 |
| `edit.nudge.left/right/up/down` | `left` `right` `up` `down` | `listed: false`; return false with no selection |
| `edit.nudgeBig.left/right/up/down` | `shift+left` ... | `listed: false` |
| `edit.nudge` | display row "Arrows" / label "Nudge 1 px (Shift: 10 px)" | `dispatch: false`, `keys: ["left"]` is not right for display: give it `gesture: "Arrow keys"` and no keys |
| `edit.clearText` | `mod+backspace` | commands.ts:546, needs selection |
| `edit.copyImage` | `mod+shift+c` | commands.ts:543, `match: "code"` |
| `edit.copyStyle` / `edit.pasteStyle` | `mod+alt+c` / `mod+alt+v` | commands.ts:540-541 |
| `edit.copyLink` | `mod+alt+shift+c` | commands.ts:539 |
| **ARRANGE** (group Arrange) | | |
| `arrange.front` / `arrange.back` | `]` / `[` | editor.ts:2441-2446; no preventDefault today: keep `preventDefault: false` |
| `arrange.forward` / `arrange.backward` | `mod+]` / `mod+[` | `match: "code"`; commands.ts:547-548 |
| `arrange.group` / `arrange.ungroup` | `mod+g` / `mod+shift+g` | `match: "code"`, `repeat: false` |
| `arrange.lock` | `mod+shift+l` | `match: "code"`, `repeat: false` |
| `arrange.rotateRight` / `arrange.rotateLeft` | `shift+r` / `alt+shift+r` | `match: "code"`; return false unless selection and `editor.turnable().length` |
| `arrange.flipH` / `arrange.flipV` | `shift+h` / `shift+v` | `match: "code"`; same guard |
| `arrange.align.left/center/right/top/middle/bottom` | `alt+a` `alt+h` `alt+d` `alt+w` `alt+v` `alt+s` | need selection; commands.ts:558-565 |
| `arrange.distribute.h` / `.v` | `alt+shift+h` / `alt+shift+v` | need selection |
| **TEXT** (group Text) | | |
| `text.bold` `text.italic` `text.underline` | `mod+b` `mod+i` `mod+u` | scope `["board","text"]`, host ui; ContextBar.tsx:201-220 guards stay in the handler (return false when they fail) |
| `text.finish` | `escape`, `mod+enter` | scope text; textEditor.ts:165 |
| `text.finishFrameName` | `enter` | scope text; `when: "editing a frame name"`; returns false for other shapes |
| `text.nextSticky` / `text.prevSticky` | `tab` / `shift+tab` | scope text; `when: "editing a sticky note"`; `mcpTool: "add_next_shape"`; plan 08 replaces |
| **VIEW** (group View) | | |
| `view.zoomIn` | `mod+=` (`mod+plus`) | key-matched |
| `view.zoomOut` | `mod+-` | |
| `view.zoom100` | `mod+0`, `shift+0` | |
| `view.zoomFit` | `shift+1` | |
| `view.shortcuts` | `?` (`f1`, `mod+/`) | host ui, `match: "key"`, `repeat: false` |
| `view.comments` | `shift+c` | host ui, `match: "code"`, `repeat: false`; Comments.tsx:421-441 |
| `view.contextMenu` | `shift+f10`, `contextmenu` | host ui; ContextMenu.tsx:333-347 |
| `view.pan.space` | gesture `space+drag` | `dispatch: false`; Space hold stays a special case in the editor |
| **FILE** | | |
| `file.save` | `mod+s` | scope `app`, host ui; App.tsx:297 |
| **COLLAB** (group Collaborate) | | |
| `present.toggle` | `mod+alt+p` | scope `app`, host ui, `repeat: false`; Overlays.tsx:249 |
| `present.next` | `right`, `down`, `pagedown`, `space` | scope `present`, host ui |
| `present.prev` | `left`, `up`, `pageup` | scope `present`, host ui |
| `present.stop` | `escape` | scope `present`, host ui; keeps the `!document.fullscreenElement` check |
| **POINTER** (group Mouse & trackpad, all `dispatch: false`) | | one row per line of the research doc's mouse table |
| `pointer.zoomWheel`, `pointer.panScroll`, `pointer.zoomPinch`, `pointer.panMiddle`, `pointer.editDblClick`, `pointer.newStickyDblClick`, `pointer.contextMenu` | gestures | prefs/wheel.ts, editor.ts |
| `pointer.addToSelection` (click and marquee), `pointer.selectNotOpenLink`, `pointer.axisLock`, `pointer.noSnap`, `pointer.keepAspect`, `pointer.square`, `pointer.straightLine`, `pointer.fineRotate`, `pointer.noBind` | gesture + matching `pointerMod` | tools.ts lines in `POINTER_MODS` comments |
| **TOUCH** (group Touch, `dispatch: false`) | `touch.pan`, `touch.pinch`, `touch.doubleTap` | editor.ts two-finger handling |
| **LOCAL** (group Menus & panels, `dispatch: false`) | | |
| `local.menuClose` (Esc), `local.menuMove` (arrow keys), `local.shapesPlace` (`mod+enter`, ShapesPanel.tsx:92), `local.eyedropperPick` (`enter`) / `local.eyedropperCancel` (`escape`), `local.toolbarMove` (`alt+left`, `alt+right`) / `local.toolbarHide` (`delete`) | | `when` says where: "in the shapes panel", "while customizing the toolbar" |

### 6.3 `apps/web/src/app/engine/keymap.ts` (new) + `platform.ts`

`apps/web/src/app/engine/platform.ts` (new, tiny, no engine imports):

```ts
import { detectPlatform, type KeyPlatform } from "@open-board/schema/keymap";
let forced: KeyPlatform | null = null;
export function setPlatformForTests(p: KeyPlatform | null): void;
export function platform(): KeyPlatform;   // forced ?? detectPlatform(navigator)
export function isMac(): boolean;
```

`apps/web/src/app/engine/keymap.ts`:

```ts
import { KEYMAP, type ActionId, type EngineActionId, type KeyScope, type KeyPlatform } from "@open-board/schema/keymap";

export interface KeyContext { editor: Editor; event: KeyboardEvent | null; id: ActionId; chord: string } // event is null for run(id): null-check before event.preventDefault()
/** Return false to say "not handled": no preventDefault, dispatch moves on. */
export type KeyHandler = (ctx: KeyContext) => boolean | void;
export type ModalScope = Exclude<KeyScope, "app" | "board" | "text">;

export class KeymapDispatcher {
  constructor(editor: Editor, getPlatform?: () => KeyPlatform);
  /** Add a handler for an action. Latest registration wins; returns an unregister function. */
  register(id: ActionId, handler: KeyHandler): () => void;
  registerAll(handlers: Partial<Record<ActionId, KeyHandler>>): () => void;
  /** Turn a modal scope on. Latest pushed is checked first. Returns a pop function. */
  pushScope(scope: ModalScope): () => void;
  hasScope(scope: ModalScope): boolean;
  /** Capture-phase entry: modal scopes, then "app". */
  dispatchCapture(e: KeyboardEvent): boolean;
  /** Bubble-phase entry: "board". Caller has already applied the target rules. */
  dispatchBoard(e: KeyboardEvent): boolean;
  /** Called by TextEditor.onKeyDown: "text". */
  dispatchText(e: KeyboardEvent): boolean;
  /** Ids bound to this event in any scope, ignoring handlers (press-a-key mode). */
  resolve(e: KeyboardEvent): ActionId[];
  /** While set, every keydown goes to fn and nothing is dispatched. Returns a release function. */
  intercept(fn: (e: KeyboardEvent) => void): () => void;
  /** Dispatched ids with no handler right now (tests). */
  unhandled(): ActionId[];
  /** Run an action's handler without a key event (menus, tutorial). */
  run(id: ActionId): boolean;
}
export function kbd(id: ActionId): string | undefined;        // shortcutFor(id, platform())
export function ariaKbd(id: ActionId): string | undefined;    // ariaKeyshortcuts of first chord
```

Dispatch algorithm (`dispatchIn(scopes, e)`):
1. If `intercept` is set: call it, `preventDefault()`, `stopImmediatePropagation()`, return true.
2. At construction, build an index per platform: for each dispatched entry, for each chord in `allChordsOf`, for each scope → list of `{ id, chord, match }` in `KEYMAP` order.
3. For each scope in the given order, for each candidate whose chord `matchChord`es: skip if `repeat === false && e.repeat` (but still `preventDefault` so the held key doesn't type or scroll); skip if no handler; call the handler; if it returns `false`, continue; otherwise `preventDefault()` unless `preventDefault === false`, and return true.
4. Return false.

Target rules (who calls what):
- **Capture listener** (new, `on(window, "keydown", this.onKeyDownCapture, true)` next to editor.ts:2124): calls `dispatchCapture`. For modal scopes it skips typing targets (`isTypingTarget`), like Overlays.tsx:245 does today. For `app` it runs for any target. When handled it also calls `e.stopImmediatePropagation()` (today's presenting behavior, Overlays.tsx:250/260).
- **Bubble listener** (existing `onKeyDown`, editor.ts:2345): keep lines 2346-2364 as they are (typing check, canvas-target check, mod-from-toolbar rule, Space hold), then `this.keymap.dispatchBoard(e)`. Everything from `handleCommandKey` down to the tool keys is deleted.
- **Text**: `TextEditor.onKeyDown` (textEditor.ts:160) keeps its `stopPropagation` line, then calls `this.editor.keymap.dispatchText(e)`.
- `ui`-hosted `["board","text"]` entries (bold/italic/underline) are reached through both paths.

Editor wiring (`editor.ts`):
- `readonly keymap = new KeymapDispatcher(this)`, created in the constructor before listeners are attached.
- New file `apps/web/src/app/engine/keymapHandlers.ts`: `export function engineHandlers(editor: Editor): Record<EngineActionId, KeyHandler>`. The `Record` type makes a missing handler a typecheck error. It contains the bodies moved from editor.ts:2365-2456 and commands.ts:525-566, and the text-scope bodies moved from textEditor.ts:165-188 (call small new public methods on `TextEditor`: `finish()`, `nextSticky(dir: 1 | -1)`). The constructor calls `this.keymap.registerAll(engineHandlers(this))`.
- `commands.ts`: delete `handleCommandKey`, `Key`, `modLabel`, `shortcutLabel`, `setMacForTests`, `isMacNow`. Toasts at :314 and :328 become `` `Press ${kbd("edit.paste")} to paste.` `` / `kbd("edit.copy")`.
- `editor.ts:159` `export const isMac` is deleted; importers switch to `isMac()` from `platform.ts`. `PointerInfo.mod` (editor.ts:2097) stays `ctrlKey || metaKey` (plan 02 owns changes there).

React hook, `apps/web/src/app/ui/useEditor.ts`:

```ts
/** Registers a handler for a ui-hosted action while the component is mounted. The latest fn is always called. */
export function useAction(editor: Editor | null, id: UiActionId, fn: KeyHandler): void;
/** Turns a modal scope on while `active` is true. */
export function useKeyScope(editor: Editor | null, scope: ModalScope, active: boolean): void;
```

`useAction` keeps `fn` in a ref and registers once per `[editor, id]`.

### 6.4 Migrate the React listeners (one commit per file)

- `App.tsx:228-238` → `useAction(editor, "view.shapesPanel", () => toggleShapesPanel())`.
- `App.tsx:288-304` → `useAction(editor, "view.shortcuts", toggle)` and `useAction(editor, "file.save", () => actions?.saveFile())`.
- `Comments.tsx:421-441` → `useAction(editor, "view.comments", ...)` (body unchanged).
- `collab/Overlays.tsx:243-266` `usePresentShortcut` → `useAction` for `present.toggle`, `present.next`, `present.prev`, `present.stop`, plus `useKeyScope(editor, "present", view.presenting)`.
- `contextbar/ContextBar.tsx:201-220` `useTextShortcuts` → three `useAction` calls sharing one helper; the guards return `false`. The "typing in some other input" guard (line 211) is now covered by the scope rules; keep the selection/lock guard.
- `ContextMenu.tsx:333-347` → `useAction(editor, "view.contextMenu", ...)`.
- Left alone (local): `Shortcuts.tsx` Esc (rewritten in 6.6), `Toolbar.tsx:119` and `onItemKey`, `Comments.tsx:551`, `Sidebar.tsx`, `ThemePicker.tsx`, `Collab.tsx`, `ContextMenu.tsx:319`, `MenuList.tsx`, `CollabBar.tsx:155`, `useSession.ts`, `eyedropper.ts`, `contextbar/parts.tsx`, `ShapesPanel.tsx:92`.

### 6.5 Labels and pointer mods

- `Toolbar.tsx:18-37`: drop `key` from `TOOLS`/`GEOS`; add `action: ActionId` (`"tool.select"`... ; geo tool → `"tool.rectangle"`; `GEOS` rectangle/ellipse/diamond get theirs). Titles at :300, :325, :400 use `kbd(action)`; add `aria-keyshortcuts={ariaKbd(action)}`.
- `TopBar.tsx:33` remove `mod`; every `kbd:` at :193-309 becomes `kbd("file.save")`, `kbd("edit.undo")`, `kbd("edit.redo")`, `kbd("edit.selectAll")`, `kbd("edit.duplicate")`, `kbd("edit.delete")`, `kbd("arrange.front")`, `kbd("arrange.back")`, `kbd("view.zoomIn")`, `kbd("view.zoomOut")`, `kbd("view.zoomFit")`, `kbd("view.zoom100")`, `kbd("view.shortcuts")`.
- `ContextMenu.tsx:35-140`: entry field `keys: cmd.Key[]` → `action?: ActionId`; render `kbd(it.action)` at :250 and `ariaKbd(it.action)` in place of `ariaKeys` (:288, delete it).
- `contextbar/sections/CommonSection.tsx:8,24-28`: `shortcut={kbd("arrange.front")}` etc.
- `collab/CollabBar.tsx:20-22`: `PRESENT_KEYS` becomes `export const presentKeys = () => kbd("present.toggle")`; update Overlays.tsx:179 and CollabBar.tsx:64.
- `Comments.tsx` `.ob-cmt-check kbd` (the Shift+C hint): use `kbd("view.comments")`.
- `tools.ts`: replace the nine modifier reads listed in `POINTER_MODS` with `e[POINTER_MODS.axisLock]` etc. (`PointerInfo` already has `shift`, `alt`, `mod` booleans, so the constant indexes it directly). No behavior change.

### 6.6 Panel

- `apps/web/src/app/ui/Shortcuts.tsx`: replace with `ShortcutsPanel({ editor, onClose, focusGroup? })` per §3.1. Uses `listShortcuts`/`searchKeymap`, `chordParts`, `editor.keymap.intercept` + `editor.keymap.resolve` for press-a-key.
- `apps/web/src/app/ui/shortcutSections.ts` (new): extra generated sections.
  ```ts
  export interface ShortcutSection { id: string; title: string; rows(): Array<{ label: string; keys: string; when?: string }> }
  export function registerShortcutSection(s: ShortcutSection): () => void;
  export function shortcutSections(): ShortcutSection[];
  ```
  Rendered after the registry groups; rows are included in search by label/keys.
- `App.tsx`: state becomes `shortcuts: false | { group?: KeyGroup }`; `actions.showShortcuts(opts?)`; mutual exclusion with `ui.updatesOpen` (§3.1); render `<ShortcutsPanel>` where the dialog was (:328). Export `openShortcuts(opts)` for plan 11 through the existing `actions` object.
- `app.css`: replace `.ob-kb-grid` rules (:702-712) with `.ob-kb-panel` rules (copy the `.ob-cmt-panel` geometry), `.ob-kb-list`, `.ob-kb-row`, `kbd` style, narrow-screen rule, `@media print` block. Add `.ob-kb-panel` to the selector lists at app.css:1049 and :1065, `themes/3d.css:103`, `themes/amorphous.css:37`, and to the arrays in `solidPopups.test.ts:10` and `layers.test.ts:57`.

### 6.7 Static page

- `apps/web/src/site/shortcutsPage.ts` (new): `export function renderShortcutsPage(): string`. Imports the registry by relative path (`../../../../packages/schema/src/keymap`), builds the full HTML: same `<head>` pattern, header, nav and footer as `apps/web/faq/index.html`, one `<h1>`, `<main id="main">`, one `<section>` + `<table>` per group with columns Action / Mac / Windows & Linux, gestures in a spanning cell. All registry text passes through a local `esc()` (escape `& < > "`). No `<script>`, no em dashes. Stylesheet `/src/site/site.css` plus a small `<style>`-free addition to `site.css` for the table and `@media print`.
- `apps/web/scripts/gen-shortcuts-page.ts` (new): writes `apps/web/shortcuts/index.html` from `renderShortcutsPage()`. Add script `"gen:shortcuts": "node --experimental-strip-types scripts/gen-shortcuts-page.ts"` to `apps/web/package.json` (Node >= 22 is required by the repo; if type stripping complains about an import, run it with `npx tsx`, already used by `packages/mcp`). The generated file is committed; a test fails when it is stale.
- `vite.config.ts:49` inputs: add `shortcuts: resolve(__dirname, "shortcuts/index.html")`.
- `apps/web/public/sitemap.xml`: add `https://lilboardz.com/shortcuts/`. Add a "Shortcuts" link in the footer nav of `index.html` and `faq/index.html` (plain `<a href="./shortcuts/">`).
- No CSP change (no new origins).

### 6.8 MCP

See §8.

### 6.9 How other plans add a shortcut (contract)

1. Add entries to your own `R3_*` section in `packages/schema/src/keymap.ts`. New group or modal scope: append to `KEY_GROUPS` / the `KeyScope` union.
2. Engine-handled entry: add its handler to `engineHandlers()` in `keymapHandlers.ts` (typecheck fails until you do). UI-handled entry: set `host: "ui"` and call `useAction(editor, id, fn)` in a mounted component.
3. A mode (fast build session, command palette): add a modal scope, give the mode's entries that scope, and call `editor.keymap.pushScope("build")` on enter and the returned function on exit (or `useKeyScope`). Modal scopes are checked before `board` and skip typing targets; a mode that must work while the text editor has focus gives its entries `scope: ["build", "text"]`.
4. Pointer modifiers: add a key to `POINTER_MODS`, read it in `tools.ts` as `e[POINTER_MODS.x]`, and add a `dispatch: false` entry with `gesture` + `pointerMod`.
5. Labels in UI: `kbd(id)` / `ariaKbd(id)`. Never write a key name in a string.
6. Handler returns `false` when the action doesn't apply (wrong selection, nothing to do), so the key falls through.
7. Run `npm run gen:shortcuts -w @open-board/web` and commit the regenerated page.
8. Chords already taken are in §6.2. `chordConflicts()` must stay empty. Chords reserved by the brief: `alt+arrows`, `alt+shift+arrows`, `tab` (08); `l` (03); `/`, `#` (09); `alt+shift+t`, `alt+shift+l`, `alt+shift+k` (05).

Also add one line to `CLAUDE.md`: "Shortcuts: every key or gesture is an entry in `packages/schema/src/keymap.ts`; handlers register with the dispatcher (`apps/web/src/app/engine/keymap.ts`). No new `keydown` listeners for board actions; labels via `kbd(id)`."

## 7. Schema / data changes

- No Y.Doc or record changes. No migration.
- `@open-board/schema` gains `keymap.ts` and the `./keymap` subpath export. Additive.
- No new prefs keys (platform switch is per-open, not stored).

## 8. MCP parity

- `packages/mcp/src/tools.ts`: add `list_shortcuts` right after `list_shape_kinds` (line 310), same `registerTool` + `guarded` pattern, `annotations: { readOnlyHint: true, openWorldHint: false }`, no scope challenge, no board access.
  - Input: `z.object({ query: z.string().max(200).optional(), group: z.enum(KEY_GROUPS).optional(), platform: z.enum(["mac", "windows", "linux"]).optional() })`. `windows`/`linux` map to `"other"`; default `"other"`.
  - Output: `ok({ platform, shortcuts: searchKeymap(query ?? "", p, { group }) })`: rows `{ id, label, group, keys, gesture?, when?, mcpTool? }`.
  - Description: "Keyboard shortcuts and mouse/touch gestures of the board app, for telling people how to do something by hand. Filter by search words or group. Rows with mcpTool name the tool that does the same for you."
- `INSTRUCTIONS` (tools.ts:32): add "list_shortcuts lists the app's keys and gestures for explaining manual steps."
- `packages/mcp/README.md` tool list: add the row.
- BoardApi and codemode typings: N/A. The data is static, not board state; a script has no use for it.
- MCP resource `shortcuts://all`: not in R3 (server registers no resources today).

## 9. Tests

`packages/schema/src/keymap.test.ts` (new):
- "ids are unique and dotted lowercase"
- "every chord parses" (keys, mac, aliases of every entry)
- "dispatched entries have keys; gesture entries have dispatch false"
- "app-scoped chords include mod"
- "no chord conflicts on mac or other" (`chordConflicts()` is `[]`)
- "chordConflicts reports a planted duplicate" (pass a custom map)
- "formatChord: mod+alt+shift+c is ⌘⌥⇧C on mac and Ctrl+Alt+Shift+C elsewhere"; "mod+backspace is Ctrl+Backspace / ⌘⌫"; arrows, escape, plus
- "ariaKeyshortcuts: mod+shift+z is Meta+Shift+Z / Control+Shift+Z"
- "matchChord needs the exact modifier set" (`s` doesn't match Shift+S; `mod+z` doesn't match Ctrl+Shift+Z)
- "matchChord: ? matches with Shift held; mod+/ matches a shifted slash"
- "matchChord: alt chords match by code" (Alt+A on Mac with `key: "å"`, `code: "KeyA"`)
- "matchChord: non-ASCII key falls back to code" (`key: "я"`, `code: "KeyZ"`, ctrl → `mod+z`)
- "matchChord: mod is Cmd or Ctrl on mac, Ctrl only elsewhere"
- "searchKeymap finds Group by 'ctrl g', 'cmd g', '⌘G' and 'group'"
- "searchKeymap group filter"
- "listShortcuts leaves out listed:false and formats per platform"
- "every pointerMod names a POINTER_MODS key"
- "labels have no em dash and no trailing period"
- "keymap.ts has no imports" (read the file, assert no `import ` line)

`apps/web/src/app/engine/keymap.test.ts` (new; jsdom Editor built like `editor.test.ts:14-39`):
- "every engine action has a handler" (`unhandled()` contains only `host: "ui"` ids)
- "dispatch table": for each dispatched engine entry and each platform, build a `KeyboardEvent` from its first chord, register a spy over it, dispatch through the matching entry point, expect the spy called once and `defaultPrevented` equal to `preventDefault !== false`
- "handler returning false falls through without preventDefault"
- "repeat:false entries ignore e.repeat"
- "modal scope beats board: Escape runs present.stop while the present scope is pushed, edit.escape after pop"
- "app scope fires from an input; board scope does not"
- "mod chords fire from a toolbar button but not inside role=menu"
- "intercept swallows keys and release restores dispatch"
- "resolve lists ids for a chord across scopes"
- Behavior regressions (real handlers): "mod+Z undoes, mod+Shift+Z and mod+Y redo"; "Shift+S does not toggle tools or panels"; "Alt+A aligns left only with a selection"; "Shift+R rotates only when something can turn"; "Enter edits text only with one shape selected"; "Escape cascade: interaction, selection, tool"; "Tab while editing a sticky makes the next sticky" (moved from wherever the textEditor Tab test lives, if any)
- "no stray key listeners": scan `apps/web/src/app/**/*.{ts,tsx}` (not tests) for `addEventListener("keydown"`; the file set must equal the allowlist: `engine/editor.ts`, `engine/textEditor.ts`, `ui/Shortcuts.tsx`, `ui/Toolbar.tsx`, `ui/Comments.tsx`, `ui/Sidebar.tsx`, `ui/ThemePicker.tsx`, `ui/Collab.tsx`, `ui/ContextMenu.tsx`, `ui/MenuList.tsx`, `ui/collab/CollabBar.tsx`, `ui/collab/useSession.ts`, `ui/contextbar/eyedropper.ts`, `ui/contextbar/parts.tsx`
- "every ui action is registered": each `UiActionId` appears as `useAction(editor, "<id>"` (or in a shared helper call) somewhere under `ui/`
- "pointer mods are read from the registry": `tools.ts` contains `POINTER_MODS.<key>` for every key, and no bare `e.shift` / `e.mod` / `start.shift` / `start.mod`
- "no hand-written key labels": no `"Ctrl+"`, `"⌘"` string literals under `ui/` and `engine/` outside `platform.ts`

`apps/web/src/app/engine/commands.test.ts`: remove the `shortcutLabel` case (:193-197, now in the schema test) and `setMacForTests` calls (:22); use `setPlatformForTests` where a test needs a platform.

`apps/web/src/app/ui/Shortcuts.test.tsx` (new; render with `react-dom/client` + `act`, jsdom):
- "renders one row per listed entry"
- "search filters rows and announces the count"
- "platform switch changes key labels"
- "press-a-key shows the matching action and does not run it"
- "Esc clears the search, then closes"
- "extra sections from registerShortcutSection are rendered"
- "is not modal: no aria-modal, no scrim"

`apps/web/src/site/pages.test.ts`: add `"shortcuts/index.html"` to `pages`; new cases "shortcuts page is up to date" (`readFileSync` equals `renderShortcutsPage()`) and "shortcuts page lists every listed entry".

`packages/mcp/test/http.test.ts:94`: insert `'list_shortcuts'` after `'list_shape_kinds'` in the expected tool list. New cases (same file or `packages/mcp/test/shortcuts.test.ts`):
- "list_shortcuts returns every listed entry"
- "platform mac returns glyph labels, default returns Ctrl labels"
- "query 'undo' returns edit.undo; group filter works"

## 10. Acceptance criteria

- [ ] `packages/schema/src/keymap.ts` exists with no imports; exported from the index and `@open-board/schema/keymap`.
- [ ] Every row of §6.2 is in `KEYMAP`; `chordConflicts()` is empty.
- [ ] `handleCommandKey`, `shortcutLabel`, `modLabel`, `setMacForTests`, `editor.ts` `isMac` const, `ariaKeys`, `PRESENT_KEYS` string building and the hard-coded `GROUPS` table are gone.
- [ ] Only allowlisted files add `keydown` listeners; all board-level keys go through `KeymapDispatcher`.
- [ ] Every shortcut in §6.2 behaves as before (manual pass on the list, Mac and Windows), except Shift+S.
- [ ] All menu, toolbar and tooltip key labels come from `kbd(id)` and use one format per platform.
- [ ] `tools.ts` reads pointer modifiers through `POINTER_MODS`.
- [ ] Panel: non-modal, search, platform switch, press-a-key, print, opens with `?`, F1, mod+/, Help menu; closes the Updates panel and vice versa.
- [ ] `/shortcuts/` page builds, has no script, is in the sitemap, and the staleness test passes.
- [ ] Landing page bundle does not include the canvas code or zod because of this change (check `dist/assets` for the `index` entry after build).
- [ ] MCP `list_shortcuts` works and is in the tool list test and README.
- [ ] `CLAUDE.md` has the shortcuts rule line.
- [ ] `npm run typecheck && npm test && npm run build` pass.

## 11. Risks

- **Regression in key handling** (largest risk: ~60 bindings move). Mitigation: handlers are moved, not rewritten; the dispatch-table test covers every entry on both platforms; behavior tests cover the guarded ones; manual pass with the §6.2 table.
- **Listener phase change for presenting and mod+S**: these now run in the editor's capture listener. Order against other capture listeners (eyedropper, `parts.tsx`, Comments.tsx:551) depends on registration order; those only act on Esc/Enter while their own UI is open. Check: Esc while presenting with a popover open still stops presenting, as today.
- **Exact modifier matching** may reveal chords that worked by accident (like Shift+S). Any found during the manual pass get an explicit alias or a note in the PR.
- **Key vs code defaults**: tool keys stay layout-following; the non-ASCII fallback is new. AZERTY/QWERTZ users see no change. Covered by unit tests.
- **`as const` unions across spread arrays**: if TypeScript widens `ActionId` to `string`, the typed-handler guarantee is lost silently. Add a type-level test: `// @ts-expect-error` on `getBinding("nope")`.
- **Parallel W1 plans** editing `keymap.ts` and `keymapHandlers.ts`: per-plan sections reduce conflicts; `keymapHandlers.ts` should keep one block per area in the same order.
- **Generated page drift**: a plan that adds an entry and forgets `gen:shortcuts` fails `pages.test.ts`, which is the intent; the failure message should say which command to run.
- **F1** opens browser help in some browsers if `preventDefault` comes too late; it is dispatched on keydown, which is early enough in Chrome, Firefox and Safari. It stays an alias, not the documented key.

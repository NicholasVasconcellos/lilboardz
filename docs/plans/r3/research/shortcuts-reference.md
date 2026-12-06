# R3 research: reference list of all controls and shortcuts

Goal: one complete, searchable list of every control that is always correct. It is built from the same data the key handlers use.

## 1. Current state

- `apps/web/src/app/ui/Shortcuts.tsx:6-21` holds a hard-coded `GROUPS` table, shown as a modal (`ob-dialog`, `aria-modal`). It has no search and no gestures.
- Keys are handled by **11 separate `keydown` listeners** for board shortcuts (listed below), plus about 20 local Esc/arrow listeners for menus and dialogs.
- **Four ways of writing labels:**
  - `Shortcuts.tsx:4` gives `"Ctrl Z"` (space-separated).
  - `TopBar.tsx:33` gives `"Ctrl+Z"`; on Mac it gives `"⌘Shift+Z"` (glyphs mixed with words).
  - `commands.ts:512` `shortcutLabel()` gives `"Ctrl+Z"` / `"⌘⇧Z"`. Only ContextMenu uses it.
  - `CommonSection.tsx:24-28` and `Toolbar.tsx:19-36` (`key: "V"`) each use their own.
- **Two ways of detecting a Mac:** `editor.ts:159` (`isMac`, fixed when the module loads) and `commands.ts:506` (`isMacNow`, can be overridden in tests).
- **Two ways of matching keys:** tool keys use `e.key` (follows the keyboard layout, `editor.ts:2449`). Commands use `e.code` (physical key, `commands.ts:529`). `e.code` is needed for Alt combos on Mac, where `e.key` becomes "å" and similar.

## 2. Inventory of real bindings

"mod" means Ctrl on Windows/Linux and Cmd on Mac. The handlers accept `ctrlKey || metaKey` everywhere, so on Mac Ctrl+Z also undoes. "Listed?" says whether the row is in `Shortcuts.tsx`.

| Binding | Action / condition | Source | Listed? |
|---|---|---|---|
| V H N T R O D A P E F | Tools: select, hand, sticky, text, rect, ellipse, diamond, arrow, pen, eraser, frame | editor.ts:2449 | yes |
| C | Comment tool | editor.ts:2451 | **no** |
| S | Toggle shapes panel (Shift+S also works: no shift check) | App.tsx:231 | yes |
| Space (hold) + drag | Pan | editor.ts:2356, 2174, 2461 | yes |
| mod Z / mod Shift Z | Undo / redo | editor.ts:2367 | yes |
| mod Y | Redo | editor.ts:2372 | **no** |
| mod D | Duplicate | editor.ts:2376 | yes |
| mod A | Select all | editor.ts:2380 | yes |
| mod 0, Shift 0 | Zoom to 100% | editor.ts:2384, 2406 | Shift 0 **no** |
| mod = / + / - | Zoom in / out | editor.ts:2388-2393 | yes |
| Shift 1 | Zoom to fit | editor.ts:2401 | yes |
| Esc | Cascade: cancel drag, then deselect, then back to Select tool | editor.ts:2412 | "Deselect" only (**partial**) |
| Delete / Backspace | Delete selection | editor.ts:2417 | Backspace **no** |
| Enter | Edit text (1 selected) | editor.ts:2422 | yes |
| Arrows / Shift+Arrows | Nudge 1 / 10 px | editor.ts:2430 | yes |
| ] / [ | Bring to front / send to back | editor.ts:2441-2444 | yes |
| mod ] / mod [ | Bring forward / send backward | commands.ts:547-548 | **no** |
| mod G / mod Shift G | Group / ungroup | commands.ts:544 | **no** |
| mod Shift L | Lock / unlock | commands.ts:545 | **no** |
| mod Backspace | Clear text content (selection has text) | commands.ts:546 | **no** |
| mod Shift C | Copy as PNG | commands.ts:543 | **no** |
| mod Alt C / mod Alt V | Copy / paste style | commands.ts:540-541 | **no** |
| mod Alt Shift C | Copy link to item | commands.ts:539 | **no** |
| mod C / X / V | Copy, cut, paste (native clipboard events) | editor.ts (onCopy/onPaste) | yes |
| Shift R / Alt Shift R | Rotate 90° right / left (only if something can turn) | commands.ts:553 | yes |
| Shift H / Shift V | Flip horizontal / vertical | commands.ts:554-555 | yes |
| Alt A/H/D/W/V/S | Align left/center/right/top/middle/bottom | commands.ts:558-563 | **no** |
| Alt Shift H / V | Distribute horizontally / vertically | commands.ts:561-562 | **no** |
| mod B / I / U | Bold / italic / underline on text shapes (also while typing) | ContextBar.tsx:202-216 | **no** |
| mod S | Save board file | App.tsx:297 | yes ("View" group) |
| ? | Open shortcuts list | App.tsx:292 | yes |
| Shift C | Show/hide comments | Comments.tsx:424 | **no** |
| mod Alt P | Start/stop presenting | collab/Overlays.tsx:247 | **no** |
| While presenting: Right/Down/PgDn/Space, Left/Up/PgUp, Esc | Next / previous / stop | Overlays.tsx:256 | **no** |
| Shift F10 / ContextMenu key | Open the context menu from the keyboard | ContextMenu.tsx:335 | **no** |
| While editing text: Esc or mod Enter | Finish editing | textEditor.ts:165 | **no** |
| While editing a frame name: Enter | Finish editing | textEditor.ts:170 | **no** |
| While editing a sticky: Tab / Shift Tab | New sticky to the right / left, then keep typing | textEditor.ts:175 | **no** |
| Shapes panel: mod Enter | Place the focused shape | ShapesPanel.tsx:92 | **no** |
| Eyedropper: Enter / Esc | Pick / cancel | eyedropper.ts:131-135 | **no** |
| Toolbar edit mode: Alt/mod Left/Right, Del | Move / hide a toolbar item | Toolbar.tsx:269-286 | **no** |

**Mouse, trackpad and touch** (none of these are listed except Space-drag):

| Input | Action | Source |
|---|---|---|
| Wheel (mouse) | Zoom at the cursor; Shift+wheel pans sideways | prefs/wheel.ts:50-59, editor.ts:2298 |
| Two-finger scroll (trackpad) | Pan; Shift makes it horizontal | prefs/wheel.ts |
| mod+wheel / trackpad pinch | Zoom | wheel.ts:51, editor.ts:2123 |
| Safari gesture pinch | Zoom | editor.ts:2120, 2315 |
| Two-finger touch | Pan and pinch zoom | editor.ts:2149-2153, 2202 |
| Middle-button drag, Hand tool | Pan | editor.ts:2174 |
| Double-click a shape / empty canvas | Edit text / create a sticky and edit it | editor.ts:2190, 2264 |
| Right-click | Context menu (switches to Select tool) | editor.ts:2279 |
| Shift+click, Shift+marquee | Add to / toggle in the selection | tools.ts:773-791, 571 |
| Shift+click on a link badge | Selects instead of opening the link | tools.ts:761 |
| Shift+drag (move) | Lock movement to one axis | tools.ts:137 |
| mod+drag (move) | Turn snapping off for this drag | tools.ts:142 |
| Shift+corner resize | Keep aspect ratio | tools.ts:300 |
| Shift+drag while creating a box | Square / circle | tools.ts:658 |
| Shift while drawing with the pen | Straight line | tools.ts:498 |
| Shift while free-rotating | 15° steps (default: snaps near 45°) | tools.ts:220, transform.ts:24 |
| mod while drawing or dragging an arrow end | Don't attach to shapes | tools.ts:390, 442, 455 |
| Alt+drag | **Nothing.** Miro and Figma both duplicate on Alt+drag; we don't have it. | n/a |

### Mismatches and bugs to fix along the way

1. 26 bindings that work are missing from the list (every row marked **no** above), including all of align, distribute, group, lock and z-order.
2. "Esc: Deselect" is only part of the truth (see the cascade above). "Delete" should say Delete/Backspace.
3. `mod S` is listed under "View" but it is a file action.
4. The labels disagree with each other (see §1). On Mac the TopBar shows "⌘Shift+Z" while the context menu shows "⌘⇧Z".
5. Shift+S also toggles the shapes panel (App.tsx:231 doesn't check Shift). This is harmless but not intended.
6. On Mac, the handlers treat Ctrl like Cmd (`ctrlKey || metaKey`). That is fine for keys, but **Ctrl+click on a Mac is right-click** (it fires `contextmenu`). This matters for R3 Ctrl-click multi-select: on Mac use Cmd only.
7. The Toolbar's `key` fields (Toolbar.tsx:19-36) repeat the tool keys from editor.ts:2449. Nothing keeps them the same.

## 3. Proposed single keymap registry

**Data lives in `packages/schema/src/keymap.ts`.** It is pure data with no DOM, so the web app, the static docs page and `packages/mcp` all import it. Behavior lives in the web app.

```ts
export type Platform = "mac" | "other";
export type Scope = "board" | "selection" | "editingText" | "presenting" | "toolbarEdit" | "panel" | "global";
export type Group = "Tools" | "Create" | "Select & edit" | "Arrange" | "Text" | "View" | "File" | "Collaborate" | "Mouse & trackpad" | "Fast build";
export interface KeyBinding {
  id: ActionId;                 // "edit.undo", "arrange.align.left", "tool.sticky", "build.next.right"
  label: string;                // "Align left"
  group: Group;
  scope: Scope;
  keys?: string[];              // ["mod+shift+z", "mod+y"]: first one is shown; "mod" is resolved per platform
  mac?: string[];               // optional Mac override (e.g. avoid Ctrl+Arrow, used by macOS Spaces)
  match?: "key" | "code";       // default "code" when alt is involved, otherwise "key"
  gesture?: string;             // pointer entries: "shift+drag (move)"; shown in the list, not dispatched
  tags?: string[];              // search synonyms: ["z-order", "layer"]
  when?: string;                // human note: "1 shape selected"
  hidden?: boolean;             // aliases that are dispatched but not shown
}
export const KEYMAP: readonly KeyBinding[] = [...];
export function formatChord(chord: string, p: Platform): string;  // replaces shortcutLabel/modLabel
export function chordConflicts(map = KEYMAP): Array<[ActionId, ActionId]>;
```

**Dispatch in `apps/web/src/app/engine/keymap.ts`:**

- `matchChord(e, chord, platform)` checks for an exact modifier set. Today some checks are loose, e.g. App's "S" check.
- `class Keymap { register(id, handler, enabled?) => unsubscribe; dispatch(e, ctx) }`.
- The editor owns one instance and runs it from its single window listener (`editor.ts:2345`). The typing-target check and the canvas-target check stay where they are now.
- React components register with `useAction(editor, "view.shortcuts", fn)`. This replaces the window listeners in App.tsx:231/292, Comments.tsx:424, Overlays.tsx:247, ContextBar.tsx:202 and ContextMenu.tsx:335.
- `ActionId` is a string-literal union taken from `KEYMAP` (`as const`). The editor's built-in handlers are typed `Record<EditorActionId, Handler>`, so a missing handler fails `npm run typecheck`.
- **Out of scope:** keys that belong to one open menu or dialog (Esc to close, arrow keys in menus, the emoji grid) stay local. They are listed once as generic "Esc closes menus and dialogs" and "Arrows move in menus" rows.
- Space-hold panning is a key-held state, not an action. It stays a special case but gets a display entry with `gesture`.
- **Pointer modifiers:** tools.ts reads a named constant, e.g. `MODS.axisLock = "shift"`, exported from the registry and used as `e[MODS.axisLock]`. Each `gesture` entry and the code then point at the same constant, and the test below can check it.
- **Every label comes from the registry:** Toolbar `key:`, TopBar `kbd:`, ContextMenu `keys:` and the CommonSection `shortcut=` props all become `kbd(id)`. The same applies to `aria-keyshortcuts` (ContextMenu.tsx:288 `ariaKeys`).
- **One `isMac()`**, kept in the keymap module, replaces editor.ts:159 and commands.ts:506.

**New R3 entries go here first** (proposed defaults; check them against the conflicts in §6):

- Fast build:
  - `build.next.{right,down,left,up}` = `mod+Arrow`, Mac `cmd+Arrow`.
  - `build.branch.*` = `mod+shift+Arrow`.
  - `build.exit` = Esc.
  - These replace and extend today's sticky-only `Tab` (textEditor.ts:175). Keep `Tab` as an alias.
- Multi-select: `select.toggle` gesture `mod+click`. This needs work on tools.ts:142, where mod+drag currently turns snapping off.
- Connect two selected shapes: `arrange.connect` (suggested `mod+L` or `C` with 2 selected; to be decided).
- Text commands: `text.command` = `#` at line start while editing, plus `Tab`/`Enter` to accept a suggestion and Esc to dismiss. Shown in their own "Text commands" section, generated from the command list (`#swimlane ...`).
- Duplicate on drag: `select.dupDrag` gesture `alt+drag`. This would be new; Miro and Figma both have it.

## 4. Research: how others do it

- **Figma (Design):**
  - "Keyboard shortcuts" is a **bottom panel, not a modal**, so you can keep working while it's open.
  - Opened with Ctrl+Shift+? (both platforms), from Help and resources (bottom right), or through the actions menu.
  - Category **tabs**, **highlights shortcuts you've already used**, and a **Layout** tab for keyboard layouts.
  - No search in the panel. Users ask for it ("Search gets you there so much quicker") and also want mouse+key combos (Alt while resizing) to be searchable. Their workaround is to type the action name in the quick-actions bar, which shows its shortcut.
  - Sources: [Figma help](https://help.figma.com/hc/en-us/articles/360040328653), [forum request](https://forum.figma.com/suggest-a-feature-11/search-keyboard-shortcuts-36153), [Norwegian-layout issue](https://forum.figma.com/ask-the-community-7/view-keyboard-shortcut-panel-on-norwegian-keyboard-38642).
- **Miro:**
  - The list opens from the "?" in the bottom-right canvas controls (Help and resources, then Keyboard shortcuts) or with **F1**.
  - Categories: Tools, General, Navigation, Text, Board navigation, Toolbar navigation. Desktop-only shortcuts are listed separately.
  - A public web page with the full list also exists.
  - Sources: [Miro help](https://help.miro.com/hc/articles/360017731033), [Miro shortcuts page](https://miro.com/shortcuts/), [community idea: show shortcuts on hover](https://community.miro.com/ideas/show-keyboard-shortcuts-on-hover-info-16613).
- **FigJam:** uses the same Help-menu entry as Figma. I couldn't confirm details beyond the Figma Design article.
- **Takeaways:**
  - A non-modal panel beats a modal, because people look up a key and use it right away.
  - Search is the most-requested missing feature.
  - Mouse and modifier gestures belong in the list.
  - Show keys in tooltips and menus, so discovery happens where people already look.
  - The "?" trigger and a Help-menu entry are standard. F1 is Miro's.

## 5. UI recommendation

- **Panel:**
  - Turn `ShortcutsDialog` into a **non-modal right-side panel**, using the same pattern as the Comments/Updates panel `ob-cmt-panel`. Keep `?` as the trigger and add `F1` and `mod+/` as registry aliases, because `?` needs Shift and doesn't exist on some layouts.
  - Esc closes the panel. The board stays usable while it's open.
- **Search:**
  - The search field gets focus when the panel opens. It matches the label, `tags`, the group, and **the chord itself**, so typing "ctrl g" or "⌘G" finds Group.
  - A **"press a key" mode** (a button next to the search) catches the next key combo and shows what it does, or "not used".
  - The search query is plain text compared against registry data. Never `innerHTML`.
- **Layout:**
  - Sections follow `group`. A Mac / Windows toggle defaults to the detected platform. Context rows show a muted `when` note ("while editing text").
  - Fast build and text commands get their own sections. The tutorial feature (R3) can link to a section: `openShortcuts({ group })`.
- **Print:** a "Print" button calls `window.print()` with an `@media print` sheet that prints every section expanded in two columns. There's no JS in the static page, which covers printing outside the app.
- **Help menu:** the TopBar item already exists (TopBar.tsx:309); switch its `kbd` to `kbd("view.shortcuts")`. Show shortcuts in Toolbar tooltips as "Sticky note (N)" via the registry.
- **Docs page:**
  - Add a static `apps/web/shortcuts/index.html` (no JS, like `faq/`), **generated at build** from `KEYMAP` by a small Vite plugin or prebuild script.
  - Add it to `rollupOptions.input` (vite.config.ts:49) and to `pages.test.ts`. It shows two columns (Mac / Windows) and is linkable from the landing page and the FAQ.
  - The landing page `/` must not import the canvas bundle. That's fine: the registry is in `packages/schema` with no engine imports.

## 6. Conflicts and risks

- **Ctrl+Arrow on Mac** is taken by macOS (Mission Control / Spaces). Use Cmd+Arrow on Mac via the `mac` override. On Windows, Ctrl+Alt+Arrow rotates the screen on some Intel drivers, so avoid it for branch. `mod+shift+Arrow` is free on the canvas.
- **Fast build vs nudge:** plain and Shift arrows nudge; mod arrows are free on the canvas. While a text box is focused, mod+Arrow means "jump word/line" in the textarea. Fast build must run **in** textEditor.ts's onKeyDown (like `Tab` today), or decide that mod+Arrow leaves the text. To be decided with the fast-build researcher.
- **Ctrl/Cmd-click multi-select vs mod+drag = no snapping** (tools.ts:142). Option: mod toggles only on a click without drag, and mod+drag still turns snapping off. On Mac, Ctrl+click is right-click (see §2 item 6).
- **Text commands `#`** conflict with typing a literal "#" at line start (hashtags on stickies). Trigger the autocomplete only on `#` followed by a known command prefix, and let Esc keep the literal text.
- **Alt combos on Mac** produce dead keys and special characters, so match with `e.code`, never `e.key`. The registry's `match` field makes this explicit.
- **"?" on non-US layouts:** `e.key === "?"` works wherever "?" can be typed. Figma had a Norwegian-layout bug with a code-based match, so keep `?` key-based and add `F1` as a fallback.
- **Overlap with in-flight work:**
  - Toolbar customization: Toolbar.tsx/toolbarLayout.ts `key` labels and the edit-mode arrows.
  - Audience engagement (PR #56): presenting keys and any voting/reaction hotkeys must be added to the registry.
  - Version history: a likely new shortcut such as `mod+alt+H` for the history panel; check it's free.
  - Elbow-arrow segment drag: new drag modifiers would be gesture entries.
  - Default styles: a possible "set as default" command shortcut.
  - The tutorial feature should read labels from the registry, not hard-code them.

## 7. MCP parity

- Add a read-only tool `list_shortcuts` in `packages/mcp/src/tools.ts`, next to `list_shape_kinds` / `list_themes`. It follows the same `registerTool` + `guarded` + `readOnlyHint` pattern.
  - Input: `{ query?: string, group?: Group, platform?: "mac" | "windows" }`.
  - Output: `[{ id, label, group, keys: string[] /*formatted*/, gesture?, when? }]`, filtered with the same search function the panel uses (export `searchKeymap()` from schema).
  - The description should say: "Use this to tell people how to do something in the board app by hand."
- Optional: an MCP **resource** `shortcuts://all` (markdown table) for clients that pre-load resources. The server registers no resources today, so a tool alone is enough for v1.
- MCP-only follow-up: once fast build exists, `add_next_shape` (tools.ts:371) is its agent counterpart. Cross-reference it in the registry with `mcpTool?: "add_next_shape"`, so `list_shortcuts` can say which tool an agent should use.

## 8. Tests (vitest)

**`packages/schema/src/keymap.test.ts`:**

- Ids are unique.
- `chordConflicts()` is empty, i.e. no two entries share a chord in overlapping scopes (board overlaps selection; editingText is separate).
- Every non-gesture entry has `keys`.
- `formatChord` snapshots for Mac and Windows: "mod+alt+shift+c" gives "⌘⌥⇧C" and "Ctrl+Alt+Shift+C". This moves over from commands.test.ts:194.
- `searchKeymap("ctrl g")` finds `arrange.group`.

**`apps/web/src/app/engine/keymap.test.ts`:**

- **Every registry entry has a handler:** build an Editor with jsdom (as editor.test.ts does) and mount the React registrations, then check that `keymap.unhandled()` is empty. The typed `Record<EditorActionId, Handler>` catches the editor half at compile time.
- **Every handler has an entry:** `register()` only accepts `ActionId`, which is enforced by types.
- A source-scan test makes sure no file outside an allowlist (menus/dialogs) calls `addEventListener("keydown"` or reads `e.key`/`e.code` for board actions, so new shortcuts can't skip the registry.
- Gesture entries: each `MODS.*` constant is referenced in tools.ts (string scan).
- Dispatch table test: for each entry, synthesize a `KeyboardEvent` from its chord, dispatch it on both platforms, and check that the right handler fires and that `preventDefault` was called. Also check exact modifiers: Shift+S must **not** toggle the panel once fixed.

**Other tests:**

- `Shortcuts` panel test: renders one row per non-hidden entry. Search filters work. Labels use `textContent` only.
- `pages.test.ts`: `shortcuts/index.html` exists, has no `<script>`, and lists every entry.
- MCP test: `list_shortcuts` returns `KEYMAP.filter(!hidden).length` rows, and `platform: "mac"` returns glyph labels.

## 9. Open questions

1. Should users be able to **rebind** keys? The registry makes it possible later (stored per device in `prefs`), but it adds conflict UI. I suggest not in R3.
2. Should we add **Alt+drag duplicate**? Figma and Miro users expect it, and it's cheap in TranslateInteraction.
3. Keep `?` modal behavior or go non-modal? Non-modal is recommended.
4. Should Mac drop Ctrl as a stand-in for Cmd for keys, to free Ctrl for future Mac-only bindings and avoid the Ctrl-click problem?
5. Should the panel highlight shortcuts the user has already used, as Figma does? This needs a local "used" set in prefs. Nice to have.
6. Should we keep F1 (Miro) and `mod+/` as aliases for `?`?
7. Which shortcut connects two selected shapes, and should "group" (mod+G) stay separate from it? To be coordinated with the connect/multi-select research.

# R3 research: Ctrl/Cmd-click multi-select and selection shortcuts

Scope: Ctrl-click (Cmd on Mac) adds to/removes from the selection, plus related shortcuts: marquee modifiers, deep select into groups, select inside a frame, select by type, select connected, invert.

## 1. Current behavior (code as of r3-features)

Pointer input. `PointerInfo` has `shift`, `alt` and `mod` (editor.ts:110-120). `pointerInfo()` sets `mod: e.ctrlKey || e.metaKey` (editor.ts:2097), so Ctrl and Cmd are one key on every OS. `isMac` is at editor.ts:159. `commands.ts:505` has a separate `isMacNow()` that tests can override.

Select tool, `startSelect` (tools.ts:740-793). Checks run in this order:
1. Quick-create dot: a click adds a linked copy, a drag draws a connector (`mod: false` is forced).
2. Resize or arrow handles.
3. Link or comment badge, only when Shift is up (tools.ts:761). It selects the shape; a click without a drag calls `openLink` (editor.ts:1670, `safeLinkHref` + `window.open`).
4. A hit shape. `expandGroups` makes the group the unit (commands.ts:28). **Shift**: pointerdown adds the unit if it is not selected; pointerup without a drag removes it if it was already selected. So Shift-click toggles. **No modifier**: selects the unit.
5. A locked shape: a click selects it (Shift adds it) and a drag starts a marquee.
6. Empty canvas: clears the selection unless Shift is held, then starts a marquee.

Today **Ctrl/Cmd-click on a shape does nothing special**: it acts like a plain click and replaces the selection. `mod` only matters later in a drag:
- `TranslateInteraction`: Mod turns snapping off while moving (tools.ts:142).
- Arrow create and arrow-handle drag: Mod stops the end from binding (tools.ts:390, 442, 455).

Marquee (`MarqueeInteraction`, tools.ts:568-588):
- Shift adds to the selection. It reads `start.shift` only, so pressing modifiers during the drag changes nothing.
- There is no subtract mode and no "fully enclosed only" mode.
- Groups expand. Frames are picked only when fully enclosed (shapes.ts:170).
- Locked and hidden shapes are skipped.

Frames are hit only on the label or the border (shapes.ts:156-159). Clicking or dragging inside a frame selects its children or starts a marquee, so you can already marquee inside a frame.

Deep select into a group: only by double-click (`onDoubleClick`, editor.ts:2264). It runs `setSelection([hit.id])`, but only on text shapes, and it also opens the text editor. You cannot select one shape inside a group without editing it.

Keyboard:
- `Mod+A` select all, skipping locked shapes (editor.ts:2380, `selectAll` editor.ts:1491). The switch matches `e.key`, so **Mod+Shift+A and Ctrl+Alt+A (Windows) also run select all today**.
- Esc deselects (editor.ts:2412).
- `Alt+A/H/D/W/V/S` align, `Alt+Shift+H/V` distribute (commands.ts:557-564).
- `Mod+Alt+C/V` copy and paste style, `Mod+Alt+Shift+C` copy link (commands.ts:539-541).
- Context menu has "Select all" (ContextMenu.tsx:126).
- Shortcuts dialog: `GROUPS` table (Shortcuts.tsx:6-21). It has no rows for selection modifiers.

Right click. `onContextMenu` (editor.ts:2279) returns early if an interaction is running. Otherwise it selects the hit unit (or clears) and opens the menu. `onPointerDown` ignores `button !== 0` (editor.ts:2179). The menu closes on any window `pointerdown` in capture phase (ContextMenu.tsx:318).

**Likely current bug on Mac, needs a check on hardware.** On macOS, Ctrl+click is the OS secondary click. Chrome and Safari send `pointerdown` with `button=0, ctrlKey=true` and also fire `contextmenu`. Firefox sent `button=2` before v77 and sends 0 now. A 2026 pointer-events issue reports `contextmenu` firing *before* `mousedown`, and `click` is not fired in Blink.

Here is what happens in our code:
- If `contextmenu` comes first, the menu opens and the capture listener closes it right away.
- If `pointerdown` comes first, `onContextMenu` sees `this.interaction` and returns.

Either way, a Mac Ctrl+click is probably a plain click with no menu.

Selection is local UI state (`editor.selection`). It is broadcast to peers through presence (`sync/presence.ts:150`, capped and id-validated) and is never written to the Y.Doc.

## 2. Competitor conventions

| Action | Miro | FigJam / Figma | Whimsical | tldraw | Excalidraw |
|---|---|---|---|---|---|
| Add/remove one shape | Shift-click **or Ctrl/Cmd-click** | Shift-click toggles | Shift-click | Shift-click toggles | Shift-click |
| Ctrl/Cmd-click | add to selection | deep select (into frame/group) | deep select into group | (Cmd on drag: clone) | deep select in group |
| Marquee + Shift | add | add/toggle | – | add | add |
| Marquee + Mod | – | select nested layers | – | Ctrl: only enclosed shapes ("wrap") | deep-select box, no drag |
| Marquee + Alt | – | – | – | scribble brush | – |
| Fully-enclosed marquee | long-press drag ("precise", over 90% covered) | – | – | Ctrl | – |
| Alt-drag a shape | – (Alt+arrows duplicate) | duplicate | duplicate | duplicate | duplicate |
| Mod-drag a shape | – | – | ignore snapping | – | – |
| Select all / invert | Mod+A / – | Mod+A / Mod+Shift+A | Mod+A (Mod+A+A takes locked too) | Mod+A | Mod+A |
| Select same type | context menu "Filter" by type | Mod+Alt+A "select matching" | – | – | – |
| Child / parent / sibling | – | Enter / Shift+Enter / Tab | – | – | – |

Sources: help.miro.com/hc/articles/360017730953, help.figma.com/hc/en-us/articles/360040449873, whimsical.com/learn/shortcuts/mac, tldraw.dev/features/composable-primitives/selection-and-transformation, Excalidraw shortcut list (joey5403.github.io/posts/excalidraw), bugzilla.mozilla.org 1615732, w3c pointerevents #581 (2026).

Takeaways:
- Miro, our reference product, treats Ctrl/Cmd-click as "add", which is what Nick asked for.
- The design tools use Mod-click for deep select. We should move deep select to another gesture rather than lose it.
- Alt-drag to duplicate is near universal, and Alt is unused in our select tool.

## 3. Recommended modifier matrix

Define the platform's selection modifier: **`toggleMod = isMac ? metaKey : ctrlKey`**. Add `PointerInfo.toggle` (or `selMod`) and keep `mod` (Ctrl||Meta) for snap-off and no-bind, so drags behave as they do today.

| Gesture (select tool) | Behavior | Status |
|---|---|---|
| Click shape | select the unit (group) | keep |
| Shift-click / **Mod-click** shape | toggle the unit: add on down, remove on up if it was selected and not dragged | Mod new |
| Mod/Shift-click on a badge | toggle, do not open the link (skip the `badgeAt` branch) | change tools.ts:761 |
| Alt-click shape | **deep select**: that one shape, ignoring its group | new |
| Alt+Shift / Alt+Mod-click | deep toggle | new |
| Mod/Shift-click empty canvas | keep the selection | Mod new |
| Drag shape + Shift | axis lock | keep |
| Drag shape + Mod | move without snapping | keep |
| Drag shape + Alt | duplicate and move (optional, follows convention) | new, optional |
| Marquee | replace | keep |
| Marquee + Shift or Mod | add | Mod new |
| Marquee + Alt | subtract from the starting selection | new |
| Marquee: modifiers read live during the drag | yes (tldraw/Figma feel) | change `move()` to use `e` |
| Mod+A | select all (unlocked) | keep, match on `code` |
| **Mod+Shift+A** | invert selection (unlocked, visible) | new; today this is select all |
| **Mod+Alt+A** | select all shapes of the selected type(s) (sticky/geo kind/text/arrow/frame) | new; match on `e.code` (Mac Opt+A gives "å") |
| Context menu "Select…" submenu | Same type · Same color · Connected (arrows + endpoints) · Downstream (follow arrow direction) · Frame contents · Invert | new |
| Frame selected + Enter | today edits the title. Keep it; frame contents via the menu or Alt-click | keep |
| Esc | deselect | keep |

**Mac Ctrl-click caveat (must ship with this feature):**
- On macOS, Ctrl+click must never mean multi-select; Cmd+click does.
- In `onPointerDown`, when `isMac && e.ctrlKey && e.button === 0 && !e.metaKey`, return early and do not start an interaction, so `onContextMenu` opens the menu as a right click would.
- In `onContextMenu`, ignore a `pointerdown` that lands within a few ms of that same click. Otherwise the menu's capture `pointerdown` closes it when the order is reversed (see §1).
- Labels must show ⌘ on Mac and Ctrl elsewhere (`shortcutLabel`, commands.ts:512).

Touch has no modifiers. Leave it as is for v1. A later option is a "multi-select" toggle in the ContextBar, or long-press to add (Miro uses long-press drag for precise select).

## 4. Integration points

- `engine/editor.ts:110-120` and `:2084-2103`: add `toggle: isMac ? e.metaKey : e.ctrlKey` to `PointerInfo`. Tests build `PointerInfo` by hand, so update their helpers.
- `engine/editor.ts:2135-2195` `onPointerDown`: Mac Ctrl early return. `isDouble` with a modifier should not open the editor (Shift/Mod/Alt+double-click: toggle twice = no-op, no text edit).
- `engine/editor.ts:2279` `onContextMenu`: handle the event-order guard.
- `engine/editor.ts:2380` `case "a"`: branch on shift/alt and use `e.code === "KeyA"`. Alternatively move the branch into `handleCommandKey` (commands.ts:538-549, the Mod block). That block now returns false for `mod && alt`, so place it before the `if (e.altKey) return false;` line.
- `engine/tools.ts:740-793` `startSelect`: replace the `e.shift` checks with `const add = e.shift || e.toggle`. Add a `deep = e.alt` path that skips `expandGroups`. The badge guard becomes `!add`.
- `engine/tools.ts:568-588` `MarqueeInteraction`: mode = replace/add/subtract, computed per `move(e)` from `e.shift || e.toggle` and `e.alt`. On cancel, restore `initial`.
- `engine/tools.ts:72` `TranslateInteraction`: Alt-duplicate on drag start (optional). Reuse the `duplicate` or `insertRecords` path (editor.ts:2029/2059) with a 0 offset inside the same undo step.
- New pure helpers in `engine/commands.ts` (or a new `engine/selectQuery.ts`) so they are testable without a DOM:
  - `invertSelection`
  - `sameType(editor, ids)`: for geo, match on `props.geo`
  - `connected(editor, ids, {direction:"both"|"down", depth})`: uses `bindingsOf` (editor.ts:563)
  - `frameContents(editor, frameId)`: `parentId` children
  - all filtered by `!isLocked && !isHidden`, results passed through `expandGroups` except for deep select
- `ui/ContextMenu.tsx:126`: add a "Select" submenu next to "Select all" (a pattern for submenus already exists for Rotate/Flip, ContextMenu.tsx:107-116).
- `ui/Shortcuts.tsx:6-21`: add a "Selection" group with Shift/⌘-click, Alt-click, Shift/⌘/Alt marquee, ⌘A, ⌘⇧A, ⌘⌥A. Mac rows: "Ctrl-click: context menu".

## 5. MCP parity

Selection is per-user UI state and is not in the doc, so there is no `select` tool. Agents work on ids. Expose the queries instead:

- `find_shapes` (mcp tools.ts:279, `FindQuery` api.ts:66, `find` api.ts:127). Add:
  - `groupId`: a group's members
  - `connectedTo: {id, direction?: "in"|"out"|"both", depth?: 1..10}`: walks bindings, see `connections()` api.ts:161
  - `sameAs: id`: same type, and same geo kind for geo
  - `excludeIds` (invert = everything minus these)
  - `parentId` already covers frame contents
- Add the same options to `BoardApi.find` and the `run_board_script` typings (the CLAUDE.md parity rule says BoardApi, tools and script typings), with tests.
- Share the traversal so the app and MCP agree. Put `connectedIds(records, bindings, ...)` and `invertIds` in `packages/schema` (pure, no DOM) and use them from both `apps/web` and `packages/mcp`.
- Optional: expose peers' presence selection in `get_session` (`selections: [{name, ids}]`) so an agent can act on "what I selected". Presence already validates ids (presence.ts:150). Mark the field untrusted and cap it. Ask before adding: it is a privacy and UX choice.

## 6. Tests to add

- `tools` (new `tools.test.ts`, or extend `editor.test.ts`, which already builds an `Editor` at line 35). Call `startInteraction` with handmade `PointerInfo`:
  - Mod-click adds, Mod-click on a selected shape removes, Mod-drag on a selected shape moves all
  - Shift behavior is unchanged
  - Alt-click selects one member of a group
  - Mod/Shift-click on a link badge does not call `openLink`
  - Mod-click on empty canvas keeps the selection
- Mac: with `isMac` true, `ctrlKey` alone does not toggle and `metaKey` does. Make `isMac` injectable the way `setMacForTests` is (commands.ts:502) or derive `toggle` in a pure helper.
- Marquee: add with Shift and with Mod, subtract with Alt, modifier changed mid-drag, cancel restores.
- Keys: Mod+Shift+A inverts and skips locked/hidden; Mod+Alt+A selects the same geo kind; plain Mod+A is unchanged.
- Pure helpers: connected (cycle-safe, depth cap, direction), invert, sameType, with group expansion.
- MCP: `find_shapes` with `connectedTo`/`groupId`/`sameAs`/`excludeIds`, paging and caps.

## 7. Conflicts and overlaps

- **Connect two selected nodes (R3)** and **auto-align (R3)** both rely on multi-select. Land this first, or together.
  - Connect-two should use the selection order. `Set` keeps insertion order, so Mod-click order is the order.
  - Auto-align keys are `Alt+letter`. Our Alt use is pointer only, so there is no key clash.
- **Fast build mode (Ctrl+arrows)**: keyboard only, so no pointer clash. On Mac it should probably be ⌘ or ⌥ too, since Ctrl+arrows switch Spaces in macOS. Flag this to that plan.
- **Shortcut reference list / tutorial (R3)**: they consume the new Shortcuts.tsx rows. Keep a single source of shortcut data, not a duplicate table.
- **Elbow arrow segment drag**: handles are checked before hits in `startSelect`, so it is unaffected. But the arrow-handle drag's Mod = no-bind must keep using `mod` and not `toggle`.
- **Audience engagement (PR #56)**: voting may use click on shapes in vote mode. That mode must take priority over toggle logic, or disable it.
- **Version history / default styles**: no overlap.

## 8. Open questions

1. Is Alt-click deep select acceptable instead of Figma's Mod-click? (Recommended, because Mod-click = add is what was asked for, as in Miro.)
2. Should Alt-drag duplicate ship in this feature, or later?
3. Should the marquee get a "fully enclosed only" mode (tldraw Ctrl / Miro long-press)? If so, which key? Alt is proposed for subtract.
4. Should Mod+A+A (Whimsical) also select locked shapes?
5. Should peers' selections be exposed to MCP agents (§5)?
6. Touch multi-select: a ContextBar toggle, or long-press?
7. The current Mac Ctrl-click behavior (§1) needs checking in Safari, Chrome and Firefox before the fix lands.

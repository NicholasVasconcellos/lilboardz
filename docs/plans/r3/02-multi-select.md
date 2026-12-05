# R3 plan 02: multi-select (Ctrl/Cmd-click, marquee modifiers, selection shortcuts)

Wave 1. Owner of: selection click-order tracking (`selectionOrdered`) and the pointer modifier matrix.
Research: `docs/plans/r3/research/multi-select.md`. Line numbers below were checked against `r3-features` on 2026-12-05.

## 1. Goal

Let people build a selection one shape at a time with Cmd-click (Mac) / Ctrl-click (Windows, Linux), the same as Shift-click, and add the selection shortcuts people expect (add/subtract marquee, pick one shape inside a group, invert, select same type).
Record the order shapes were clicked in, so plan 03 (connect selected) can draw arrows in that order.

### Key decisions for Nick

- Cmd-click (Mac) or Ctrl-click (Windows/Linux) adds a shape to the selection or takes it out, exactly like Shift-click does today. On Mac, Ctrl-click stays "right-click" and opens the menu (today it wrongly acts as a plain click).
- Alt-click selects one shape inside a group without ungrouping. Design tools use Cmd-click for this; we use Alt because Cmd-click is "add".
- Dragging a selection box: hold Shift or Cmd/Ctrl to add to what is selected, hold Alt to remove from it. You can press or release the key while dragging.
- Two new shortcuts: Cmd/Ctrl+Shift+A inverts the selection, Cmd/Ctrl+Alt+A selects everything of the same type as what is selected. Both are also in a new right-click "Select" submenu, with "Frame contents". "Select connected / downstream" is added right after the flow play-through plan (07) lands, because it shares that code.
- Not in this round: Alt-drag to duplicate, a touch multi-select mode, and letting AI agents see what a person has selected. Agents get the same queries (same type, group members, everything except) through `find_shapes`.

## 2. Scope

In (Phase A, wave 1):
- `PointerInfo.toggle` (platform selection modifier) and the click matrix in `startSelect`.
- Mac Ctrl-click = context menu, never a selection click.
- Alt-click deep select, Alt+Shift / Alt+Mod deep toggle.
- Marquee modes replace / add / subtract, read live during the drag.
- Click-order tracking: `Editor.pick()`, `Editor.selectionOrdered`, `Editor.orderedSelection()`.
- Keys: Mod+A (unchanged), Mod+Shift+A invert, Mod+Alt+A same type.
- Context menu "Select" submenu: Same type, Frame contents, Invert, Select all.
- Shortcut reference rows.
- MCP: `find_shapes` / `BoardApi.find` / script typings get `groupId`, `sameAs`, `excludeIds`.
- Pure helpers in `packages/schema/src/select.ts`.

In (Phase B, after plan 07 merges `packages/schema/src/graph.ts`):
- Menu items "Connected" and "Downstream".
- MCP `find_shapes.connectedTo`.

Out (later):
- Alt-drag duplicate. Alt+drag on a shape stays a plain move; do not bind anything else to it.
- "Fully enclosed only" marquee.
- "Same color" select, Mod+A+A (include locked).
- Touch multi-select toggle or long-press.
- Peers' selections in MCP `get_session`.

## 3. UX spec

Terms: **Mod** = Cmd or Ctrl (today's `PointerInfo.mod`, `ctrlKey || metaKey`; unchanged, still used for no-snap and no-bind). **Toggle** = Cmd on Mac, Ctrl elsewhere (new `PointerInfo.toggle`). **add** = `shift || toggle`. **unit** = the hit shape plus its group (`expandGroups`), or only the hit shape when Alt is held.

Select tool, pointer:

| Gesture | Result |
|---|---|
| Click shape | Select its unit. Order tracking: this is pick 1. |
| Shift-click or Toggle-click shape, not selected | Add the unit on pointer down (appended last in click order). |
| Shift-click or Toggle-click shape, already selected | Nothing on down. On up without a drag: remove the unit. With a drag: move the whole selection. |
| Alt-click shape | Select only that shape, ignoring its group. Dragging then moves only that shape. |
| Alt+Shift-click, Alt+Toggle-click | Same toggle rules with unit = that one shape. |
| Shift/Toggle/Alt-click a link or comment badge | Treated as a click on the shape. The link does not open. |
| Shift/Toggle-click a locked shape | Add on down; remove on up if it was already selected (new: today it only adds). No drag (starts a marquee, as today). |
| Click empty canvas | Clear. |
| Shift/Toggle/Alt-click empty canvas | Keep the selection. |
| Drag shape + Shift | Axis lock (unchanged). |
| Drag shape + Mod | No snapping (unchanged; on Mac both Cmd and Ctrl still do this during a drag already in progress). |
| Marquee, no key | Replace. |
| Marquee + Shift or Toggle | Add to the selection that existed at pointer down. |
| Marquee + Alt | Remove the boxed shapes from the selection that existed at pointer down. Alt wins over Shift/Toggle. |
| Marquee, key pressed or released mid-drag | Mode follows the keys on every pointer move (not on key events alone; the next move applies it). |
| Esc during marquee | Selection returns to what it was right after pointer down (cleared for a plain drag, kept for a modified drag). |
| Double-click with Shift, Toggle or Alt | Two toggles. Never opens the text editor, never creates a sticky on empty canvas. |
| Quick-create dot, resize/arrow handles | Checked first, unchanged, regardless of modifiers. |
| Mac: Ctrl+click (no Cmd) | Not a click. No selection change from pointer down; the browser's `contextmenu` opens our menu, which selects the hit unit as right-click does. |

Other tools: unchanged. `toggle` is only read by the select tool.

Keyboard (canvas focused, not typing):

| Keys | Action |
|---|---|
| Mod+A | Select all unlocked, visible shapes (unchanged). |
| Mod+Shift+A | Invert: select every unlocked, visible shape that is not selected. Empty board or nothing left: selection becomes empty. |
| Mod+Alt+A | Select all unlocked, visible shapes of the same kind as the selection. Kind = record type, and for `geo` also `props.geo` (rectangles pick rectangles). Several kinds selected: union. Nothing selected: no-op. |
| Esc | Deselect (unchanged). |

Context menu, selection open: new "Select" submenu placed before "Arrange":
Same type (Mod+Alt+A) · Frame contents (enabled only when a frame is selected; selects the frames' direct children, unlocked and visible, groups expanded) · Invert (Mod+Shift+A) · sep · Select all (Mod+A). Phase B adds Connected and Downstream above Invert.

Click order (for plan 03): the order of ids in `editor.selection` is the order they were picked. A group picked by one click is one step; its members are ordered by z. `editor.selectionOrdered` is true only when every selected id came from a click. Marquee, select all, invert, same type, frame contents, paste, duplicate and any programmatic `setSelection` add ids as "not picked", which makes it false. Removing ids never changes the status of the ids that stay.

States and feedback: no new visuals. The existing selection outline and the multi-selection box are the feedback. No animation, so nothing to do for reduced motion.

Touch: no modifiers exist, behavior unchanged. Tap selects, drag on empty canvas draws a marquee.

A11y: every new action has a keyboard path (two shortcuts, plus the context menu, which opens from the keyboard at ContextMenu.tsx:338). Submenu rows get `aria-keyshortcuts` from the existing `keys` field. Pointer-only gestures (Alt-click, marquee modifiers) are listed in the shortcut reference.

Labels: ⌘ / ⌥ / ⇧ on Mac, Ctrl / Alt / Shift elsewhere, through `shortcutLabel` (commands.ts:512) or plan 01's `kbd(id)` once it exists. The Mac reference shows one extra row: "Ctrl-click: open menu".

## 4. Decisions on research open questions

1. Alt-click for deep select: yes.
2. Alt-drag duplicate: not in R3 scope. Alt is left free on drag.
3. Fully-enclosed marquee: no. Alt on marquee means subtract.
4. Mod+A+A for locked shapes: no.
5. Peers' selections to MCP: no (privacy; ask Nick separately if wanted).
6. Touch multi-select: later.
7. Mac Ctrl-click check on hardware: the fix is written to work in both event orders (see step 3) and is covered by synthetic-event tests for both. Add a manual QA line to the PR: Safari, Chrome, Firefox on macOS, Ctrl-click a shape and empty canvas; the menu must open and stay open.

Extra decisions made while verifying the code:
- Key matching for "A": plain and Shift variants match `e.key.toLowerCase() === "a"` (keeps AZERTY working, where the A key has `code === "KeyQ"`); the Alt variant also accepts `e.code === "KeyA"` because Mac Option+A produces "å". Do not switch select-all to `code` only.
- Windows Ctrl+Alt+A with AltGr layouts (for example Polish "ą"): acceptable, because the handler only runs when the canvas is focused and not typing.
- Click order is stored as Set insertion order plus a private "picked" set, not as a second array, so there is one source of truth.
- "Select connected / downstream" waits for plan 07's `graph.ts`. This plan must not write its own traversal.

## 5. Dependencies and conflict handling

- **01 shortcuts-reference (keymap registry owner).** Both are wave 1. If `packages/schema/src/keymap.ts` exists when this plan runs: register `select.all`, `select.invert`, `select.sameType` (keys) and gesture entries `select.toggle`, `select.deep`, `marquee.add`, `marquee.subtract`, `mac.ctrlClickMenu`, wire handlers in 01's dispatcher, and skip the edits to `handleCommandKey` and `Shortcuts.tsx` in steps 6 and 8. If it does not exist: do steps 6 and 8 as written; the 01 executor then moves these entries into the registry (they are a short, isolated block). If 01 has replaced `isMac`/`isMacNow` with one `isMac()`, use that in `modifiers.ts`.
- **03 connect-or-group** consumes `editor.orderedSelection()` and `editor.selectionOrdered` (and `UiState.selectionOrdered` for its ContextBar label). It must not add its own flag or a `setSelection(ids, {ordered})` option. If 03 runs first, it creates the API in step 1 exactly as specified here and this plan skips that step.
- **07 flow-playthrough** owns `packages/schema/src/graph.ts`. Phase B here starts only after it merges.
- **05 auto-align**: keys Alt+Shift+T/L/K; no clash with Mod+Shift+A / Mod+Alt+A. Existing Alt+A (align left) is a different chord from Mod+Alt+A.
- **08 fast-build** (Alt+Arrow keys): keyboard only; no clash with Alt pointer gestures.
- **Elbow arrow segment drag (in flight)**: handles are tested before shape hits in `startSelect`; untouched. Arrow no-bind keeps reading `mod`, never `toggle`.
- **Audience engagement (PR #56)**: if vote mode handles clicks on shapes, it must run before `startSelect`. Nothing to do here; note it in the PR description.
- **Default styles, version history, toolbar customization**: no overlap.
- Merge hot spots: `tools.ts` `startSelect` (also touched by 03 for nothing, by 10 for arrow buttons near the quick-dot branch) and `editor.ts` `onKeyDown`. Keep diffs local to the branches named below.

## 6. Implementation steps (one commit each)

All paths are under `/home/claude/lilboardz`. `W = apps/web/src/app`.

### Step 1. Click-order tracking in the editor

File `W/engine/editor.ts`.

- Next to `selection = new Set<string>()` (line 168) add `private picked = new Set<string>();`.
- Rewrite `setSelection` (line 1480). Signature unchanged: `setSelection(ids: Iterable<string>): void`. New rules:
  - `valid` = ids that exist and are not hidden (as today).
  - New order = ids already selected, in their current order, followed by new ids in the given order. (Today the caller's order wins; nothing depends on it.)
  - `picked` = `picked ∩ next`. New ids are not picked.
  - Early return only if the id list is identical in order and `selectionOrdered` did not change. Otherwise assign, `requestRender(false)`, `emitUi()`.
- Add:
  ```ts
  /** Click path: select ids as one pick. "replace" drops the rest; "add" appends ids not yet selected. */
  pick(ids: readonly string[], mode: "replace" | "add"): void
  /** True when every selected shape was added by a click, so the order of `selection` is click order. */
  get selectionOrdered(): boolean   // selection.size > 0 && every id in picked
  /** Selected ids in click order, or null when the order is not known (marquee, select all, ...). */
  orderedSelection(): string[] | null
  ```
  `pick`: filter like `setSelection`; sort the incoming ids with `sortByZ` so a group has a stable inner order; "replace" sets `selection = new Set(ids)`, `picked = new Set(ids)`; "add" appends ids not present and adds them to `picked` (ids already present keep position and status). Emit when the set or the flag changed.
- Line 623 (`this.selection.delete(id)` on record removal): also `this.picked.delete(id)`.
- `UiState` (interface near line 100, built near line 403): add `selectionOrdered: boolean` next to `selectionCount`. Check the UI-state equality/emit path so a flag-only change re-emits.
- Do not change `selectedShapes()` (z-sorted). Doc comment on `selection`: "Insertion order is pick order; see `orderedSelection()`".

### Step 2. `toggle` modifier

- New file `W/engine/modifiers.ts` (pure, no DOM types beyond the two flags):
  ```ts
  type ModKeys = { ctrlKey: boolean; metaKey: boolean; button?: number };
  /** Platform key that adds to / removes from the selection: Cmd on Mac, Ctrl elsewhere. */
  export function toggleMod(e: ModKeys, mac: boolean): boolean   // mac ? e.metaKey : e.ctrlKey
  /** macOS Ctrl+click is the system secondary click. */
  export function isMacSecondaryClick(e: ModKeys, mac: boolean): boolean // mac && e.ctrlKey && !e.metaKey && (e.button ?? 0) === 0
  ```
- `W/engine/editor.ts`: add `toggle: boolean` to `PointerInfo` (line 110-120) with a doc comment that `mod` stays "Ctrl or Cmd" for snapping/binding. In `pointerInfo()` (line 2084) set `toggle: toggleMod(e, isMac)`.
- Fix every hand-built `PointerInfo`: `editor.test.ts:45`, `transform.test.ts:39`, the spread at `tools.ts:748` is fine. Run `npm run typecheck` to find the rest.

### Step 3. Mac Ctrl-click opens the menu

- `W/engine/editor.ts` `onPointerDown` (line 2135): after `if (this.interaction) this.cancelInteraction();` and before the `isDouble` computation add
  `if (isMacSecondaryClick(e, isMac)) return;` so it is not counted as a click or double-click and starts no interaction. (Pointer bookkeeping above it stays; `onPointerUp` clears the pointer as for a right button.)
- `onContextMenu` (line 2279): no logic change needed; with the early return there is never an interaction blocking it. Add a comment naming the Mac case.
- `W/ui/ContextMenu.tsx` (effect at lines 311-318): keep `openedAt = useRef(0)`, set it where the request is stored. In `down`, ignore the event when `isMacSecondaryClick(e, isMac) && performance.now() - openedAt.current < 400`. This covers browsers that fire `contextmenu` before `pointerdown`.
- To test with a fake platform, let `Editor` read Mac-ness through a small overridable function. If plan 01's single `isMac()` exists use it; otherwise reuse the pattern at commands.ts:502 (`setMacForTests`) by exporting `isMacNow` from `commands.ts` and using it in `pointerInfo`, `onPointerDown` and `ContextMenu.tsx` for these two checks only.

### Step 4. Click matrix in `startSelect`

File `W/engine/tools.ts`, `startSelect` (lines 740-793). Quick-dot and handle branches unchanged.

```ts
const add = e.shift || e.toggle;
const deep = e.alt;
const before = [...editor.selection];           // for the marquee
const badge = !add && !deep ? editor.badgeAt(e.page) : null;
```
- Badge branch: `editor.pick([badge.shape.id], "replace")`, rest unchanged.
- Hit branch:
  ```ts
  const unit = deep ? [hit.id] : expandGroups(editor, [hit.id]);
  const wasSelected = unit.every((id) => editor.selection.has(id));
  if (add) { if (!wasSelected) editor.pick(unit, "add"); }
  else if (!wasSelected) editor.pick(unit, "replace");
  // onClick:
  if (add && wasSelected) editor.setSelection([...editor.selection].filter((id) => !unit.includes(id)));
  else if (!add) editor.pick(unit, "replace");
  ```
  Note the `wasSelected` change from `has(hit.id)` to "whole unit selected": after an Alt-click on one member, a plain or Shift click on the same shape now selects/adds the whole group instead of being a no-op or removing it.
- Locked branch: `add ? editor.pick([locked.id], "add") : editor.pick([locked.id], "replace")`; onClick removes it when `add` and it was selected before pointer down.
- Empty canvas: `if (!add && !deep) editor.setSelection([]);` then `new MarqueeInteraction(editor, start, before)` in both the locked and the empty branch.
- `W/engine/editor.ts` `onPointerDown`: change the double-click guard to
  `if (isDouble && this.tool === "select" && !info.shift && !info.toggle && !info.alt)`.

### Step 5. Marquee modes

File `W/engine/tools.ts`, `MarqueeInteraction` (lines 568-588).

```ts
constructor(private editor: Editor, private start: PointerInfo, private before: string[] = [...editor.selection])
private atDown: string[]   // selection right after pointer down, restored on cancel
```
- `move(e)`: compute the box as today, `hits = expandGroups(editor, editor.shapesInBox(box))`, then
  - `e.alt` → `before.filter((id) => !hitSet.has(id))`
  - `e.shift || e.toggle` → `[...before, ...hits]`
  - else → `hits`
  and call `editor.setSelection(...)`.
- `up()`: unchanged. `cancel()`: `marquee = null; setSelection(atDown)`.
- Export a pure helper for tests: `marqueeResult(before: string[], hits: string[], mode: "replace" | "add" | "subtract"): string[]`.

### Step 6. Pure helpers and commands

- New file `packages/schema/src/select.ts`, exported from `packages/schema/src/index.ts`:
  ```ts
  /** "geo:rectangle" for geo shapes, otherwise the record type. */
  export function kindKey(s: { type: string; props?: unknown }): string
  /** Ids of shapes with the same kind as any seed. Seeds included. */
  export function sameKindIds(shapes: Iterable<{ id: string; type: string; props?: unknown }>, seedIds: Iterable<string>): string[]
  /** Ids in `all` that are not in `selected`, in `all` order. */
  export function invertIds(all: Iterable<string>, selected: Iterable<string>): string[]
  ```
  No DOM, no engine imports. Only shape records count (not bindings).
- `W/engine/commands.ts`, new section "Selection queries" after the groups section (line ~67):
  ```ts
  const selectable = (editor: Editor) => editor.store.shapes().filter((s) => !s.isLocked && !editor.isHidden(s));
  export function invertSelection(editor: Editor): void
  export function selectSameType(editor: Editor): void          // no-op when nothing selected
  export function selectFrameContents(editor: Editor): void     // children (parentId) of selected frames, expandGroups
  export function hasFrameSelected(editor: Editor): boolean
  ```
  Each calls `editor.setTool("select")` then `editor.setSelection(...)` (so the result is "not ordered"). `selectSameType` passes the result through `expandGroups`; `invertSelection` uses the literal complement.
- Keys (skip if plan 01's registry has landed; register there instead). In `handleCommandKey` (commands.ts:538), inside `if (mod)`, **before** the existing alt lines:
  ```ts
  const isA = e.key.toLowerCase() === "a" || (e.altKey && code === "KeyA");
  if (isA && !(e.altKey && e.shiftKey)) {
    if (e.altKey) return run(() => selectSameType(editor));
    if (e.shiftKey) return run(() => invertSelection(editor));
    return run(() => editor.selectAll());
  }
  ```
  Then delete `case "a"` from the `switch` in `editor.ts` (line 2380-2383).

### Step 7. Context menu

File `W/ui/ContextMenu.tsx`, `selectionEntries` (line 29). Before the "Arrange" item push:
```ts
{ label: "Select", submenu: [
  { label: "Same type", keys: ["mod", "alt", "A"], run: () => cmd.selectSameType(editor) },
  { label: "Frame contents", disabled: !cmd.hasFrameSelected(editor), run: () => cmd.selectFrameContents(editor) },
  { label: "Invert", keys: ["mod", "shift", "A"], run: () => cmd.invertSelection(editor) },
  "sep",
  { label: "Select all", keys: ["mod", "A"], run: () => editor.selectAll() },
] },
```
Follow the `rotateMenu` pattern (lines 98-116). Labels are static strings; no board data is rendered.

### Step 8. Shortcut reference

Skip if plan 01 has landed (the registry entries from section 5 feed the panel). Otherwise `W/ui/Shortcuts.tsx` `GROUPS` (line 6): add a "Selection" group after "Edit":
`Shift / ${mod} click` Add or remove · `Alt click` Select inside a group · `Shift / ${mod} drag` Add with selection box · `Alt drag (empty area)` Remove with selection box · `${mod} A` Select all (move from Edit) · `${mod} Shift A` Invert selection · `${mod} Alt A` Select same type · Mac only: `Ctrl click` Open menu. Use "⌥" for Alt on Mac.

### Step 9. MCP parity (Phase A)

See section 8.

### Step 10 (Phase B, after plan 07 merges)

- `W/engine/commands.ts`: `selectConnected(editor, direction: "both" | "down")` built on 07's `graph.ts` exports (connected / downstream from binding records), filtered by `selectable`, including the arrows between selected nodes, passed through `expandGroups`. Add menu rows "Connected" and "Downstream" above "Invert". No keys.
- MCP `connectedTo` (section 8).
- Tests listed in section 9 under Phase B.

## 7. Schema / data changes

None. Selection and click order are local editor state; nothing is written to the Y.Doc. Presence already publishes `[...editor.selection]` (`sync/bind.ts:27`); the array order now follows click order, which peers ignore. No migration.

`packages/schema` gains `select.ts` (pure functions, additive export).

## 8. MCP parity

Selection is per-user UI state, so there is no `select` tool. Agents work on ids; they get the same queries.

- `packages/mcp/src/board/api.ts` `FindQuery` (line 66) add:
  ```ts
  /** Members of this group (meta.groupId, as returned in rows). */
  groupId?: string;
  /** Shapes of the same kind as this shape id (same type; for geo, same props.geo). */
  sameAs?: string;
  /** Leave these ids out ("everything except"). */
  excludeIds?: string[];
  ```
  In `find` (line 127): `groupId` compares with the existing `groupOf(s)` helper; `sameAs` looks the seed up with `this.store.get` (throw `BoardError('not_found', ...)` when missing) and filters with `kindKey` from `@open-board/schema`; `excludeIds` is a `Set` filter. All combine with the existing filters (AND) and with paging.
- `packages/mcp/src/tools.ts` `find_shapes` (line 279): add `groupId: z.string().max(300).optional()`, `sameAs: z.string().max(300).optional()`, `excludeIds: z.array(z.string()).max(500).optional()` with one-line descriptions; extend the tool description ("…by type, frame, group, text or area").
- `packages/mcp/src/codemode/typings.ts:34`: add the three fields to the `find` signature. `codemode/host.ts:8` already passes the query through.
- Phase B: `connectedTo?: { id: string; direction?: 'in' | 'out' | 'both'; depth?: number /* 1..10, default 1 */ }` in the same three places, implemented with plan 07's `graph.ts` (cycle-safe), result still capped by `limits.maxFind` paging.
- Click order has no MCP form here. Plan 03's `connect_sequence` takes ids in the given order, which is the agent equivalent.

## 9. Tests

`packages/schema/src/select.test.ts`
- `kindKey: geo uses props.geo, others use type`
- `sameKindIds: rectangles do not match ellipses`
- `sameKindIds: several seed kinds give the union`
- `invertIds: keeps input order, empty selection returns all`

`apps/web/src/app/engine/modifiers.test.ts`
- `toggleMod: Mac uses Cmd only`, `toggleMod: Windows uses Ctrl only`
- `isMacSecondaryClick: Ctrl+left on Mac only, false with Cmd held, false off Mac`

`apps/web/src/app/engine/select.test.ts` (new; same jsdom setup as `editor.test.ts:13-48`, interactions driven through `tools.startInteraction(ed, ptr)` then `.up()` / `.move()`; extend `ptr` with `shift`, `alt`, `toggle`, `mod` options)
- `toggle-click adds a shape`
- `toggle-click on a selected shape removes it on up`
- `toggle-drag on a selected shape moves the whole selection and keeps it selected`
- `shift-click still toggles` (regression)
- `click a grouped shape selects the group; alt-click selects only that shape`
- `alt+shift-click toggles one group member`
- `after alt-click, a plain click on the same shape selects the whole group`
- `toggle-click on a link badge does not call openLink` (spy) and `plain click on a badge still does`
- `toggle-click on empty canvas keeps the selection; plain click clears`
- `shift-click a locked shape toggles it`
- `modifier double-click does not start the text editor`
- `order: three toggle-clicks give orderedSelection in click order and selectionOrdered true`
- `order: removing the middle pick keeps the rest in order and ordered`
- `order: marquee add makes selectionOrdered false and orderedSelection null`
- `order: select all is not ordered; a plain click afterwards is ordered again`
- `order: a clicked group is one pick with z-ordered members`
- `order: deleting a selected shape keeps the flag for the rest`
- `order: UiState.selectionOrdered updates when only the flag changes`
- `marquee: replace, add with shift, add with toggle, subtract with alt`
- `marquee: switching from add to subtract mid-drag recomputes from the pointer-down selection`
- `marquee: cancel restores the selection as of pointer down`
- `marqueeResult` pure cases
- `mac ctrl-click: pointerdown starts no interaction and does not change the selection` (Mac forced on; dispatch real `PointerEvent`s on `overlayCanvas`)
- `mac ctrl-click: contextmenu after pointerdown opens the menu request` and `contextmenu before pointerdown opens it too`
- `non-mac ctrl-click toggles` (Mac forced off)

`apps/web/src/app/engine/commands.test.ts`
- `Mod+Shift+A inverts and skips locked and hidden shapes`
- `Mod+Alt+A selects the same geo kind only` (event with `key: "å"`, `code: "KeyA"`)
- `Mod+A still selects all; key "a" with code "KeyQ" (AZERTY) works`
- `Mod+Alt+Shift+A does nothing`
- `selectFrameContents picks direct children, expands groups, skips locked`

`apps/web/src/app/ui/ContextMenu` (add to the existing test file if there is one, else a small new `ContextMenu.test.tsx`)
- `Select submenu lists Same type, Frame contents (disabled without a frame), Invert, Select all`
- `a Mac ctrl pointerdown right after opening does not close the menu`

`packages/mcp/test/shapes.test.ts`
- `find groupId returns the group's members`
- `find sameAs matches type and geo kind; unknown id is not_found`
- `find excludeIds removes ids and keeps paging totals right`
- `find_shapes tool accepts the new fields` (through the tool layer, as the existing find tests do)
- `run_board_script: board.find({ sameAs })` in `packages/mcp/test/script.test.ts`

Phase B: `selectConnected both / down, cycle-safe, skips locked`; MCP `find connectedTo with direction and depth cap`.

## 10. Acceptance criteria

- [ ] Ctrl-click (Win/Linux) and Cmd-click (Mac) add and remove shapes exactly like Shift-click.
- [ ] Mac Ctrl-click opens the context menu and the menu stays open; it never changes the selection as a left click.
- [ ] Mod-drag still moves without snapping; arrow ends still skip binding with Mod.
- [ ] Alt-click selects one shape inside a group; dragging it moves only that shape.
- [ ] Modified click on a link badge never opens the link.
- [ ] Marquee: Shift/Toggle adds, Alt subtracts, mode follows keys during the drag, Esc restores.
- [ ] Mod+Shift+A inverts, Mod+Alt+A selects same type, Mod+A unchanged (also on AZERTY); all three in the "Select" submenu with "Frame contents".
- [ ] `editor.orderedSelection()` returns click order after click / Shift-click / Toggle-click picks and `null` after marquee or select all; `UiState.selectionOrdered` matches.
- [ ] Shortcut reference lists the new rows with the right glyphs per platform.
- [ ] `find_shapes`, `BoardApi.find` and script typings accept `groupId`, `sameAs`, `excludeIds`.
- [ ] No Y.Doc or schema record changes; no new dependencies; no `innerHTML`.
- [ ] All tests in section 9 exist and pass.
- [ ] `npm run typecheck && npm test && npm run build` pass.
- [ ] PR notes: manual Mac check (Safari, Chrome, Firefox) and the Phase B follow-up after plan 07.

## 11. Risks

- **Mac Ctrl-click event order differs per browser and cannot be reproduced in jsdom.** Mitigation: the code handles both orders and tests both; manual hardware check listed in the PR. Worst case if a browser sends no `contextmenu`: Ctrl-click does nothing, which is still better than a wrong plain click.
- **Mod+Shift+A is Chrome's "search tabs" key.** Pages receive it first and we `preventDefault`, as other canvas tools do. If a browser keeps it, the menu item is the fallback.
- **`setSelection` now keeps existing order instead of the caller's order.** No current caller depends on order (checked: `bind.ts:27`, `App.tsx:190,281`, `ContextMenu.tsx:343`, `tools.ts` handle code using `[...selection][0]` with a single selection). The order tests guard it.
- **`wasSelected` now means "whole unit selected".** Changes one edge case (partial group selected, then Shift-click a member: adds the rest instead of removing). Covered by a test; matches what the user sees.
- **Parallel wave-1 edits** in `tools.ts`/`editor.ts`/`commands.ts` by 01 and 03. Mitigation: the ownership rules in section 5 and small, branch-local commits.
- **Alt on Linux window managers** can grab Alt+drag to move the window. Only the subtract marquee is affected; the "Select" submenu and Shift-click toggling cover it.
- **Vote mode (PR #56)** may want plain clicks on shapes. Flagged for that branch; no code here.

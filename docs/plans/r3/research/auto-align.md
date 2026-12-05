# R3 research: auto-align on a selection

Scope: align, distribute, tidy up (grid), and auto-layout of connected nodes (tree/flow) for a multi-selection, in the app and in MCP.

**Key finding: align (6 kinds) and distribute (x/y) already ship.** You can reach them from the right-click menu, keyboard shortcuts and MCP `organize_shapes`. They are missing from the floating ContextBar and the shortcuts dialog. They also have a few correctness gaps (arrows, frames, MCP parity). Nothing exists yet for tidy up or graph auto-layout, except an MCP code-mode-only `arrange()` grid.

## 1. Competitor summary

| Product | Align / distribute | Tidy / grid | Graph auto-layout | Where | Notes |
|---|---|---|---|---|---|
| Miro | 6 aligns plus distribute H/V. Shortcuts Alt+A/D/W/S (left/right/top/bottom), Alt+H/V (centers), Alt+Shift+H/V (distribute). | "Auto layout" icon at the top-right of a multi-selection: drag it horizontally to re-flow the items into rows with even spacing. No one-click grid. | No general flowchart layout. Mind maps lay themselves out. Users keep asking for it in community ideas. | Context toolbar "Align" button. Not available on grouped objects or table cells. | Our existing key map already matches Miro's. |
| FigJam | 6 aligns. | **Tidy up** (Ctrl+Alt+T / ⌃⌥T) needs 3 or more objects. It snaps them into an evenly spaced grid of rows and columns. Pink gap handles change the spacing and pink dots reorder items (Cmd/Ctrl-drag swaps). Ignores connectors. | None built in (plugins only). | Selection toolbar. | The gap handles come from Figma's "smart selection". |
| Whimsical | 6 aligns, distribute H/V (3 or more), and grid distribute (stickies only). | Grid distribute. | **Auto-layout vertical/horizontal**: needs 2 or more non-connector objects. Connectors between the selected objects reroute automatically. | Context bar and command menu. Each option has a shortcut. | Closest to Nick's "tree/flow" ask. |
| tldraw (SDK, reference only, no deps) | `alignShapes` (left/right/top/bottom/center-h/center-v), `distributeShapes` (3 or more clusters), `stackShapes` (consistent gap; gap 0 detects the most common spacing), `packShapes` (potpack, compact grid centered on the old center), `stretchShapes`. | pack/stack | none | Context menu "Arrange" and the actions menu. | **Shapes joined by arrows are treated as one cluster**. Moves are computed in page space. Shapes can opt out per transform. |
| Excalidraw | Align: Ctrl/Cmd+Shift+Arrow (up/down/left/right edges). Distribute: Alt+H / Alt+V. | none | none | Left properties panel ("Align" row) when 2 or more are selected. | |

Sources: help.miro.com "Structuring board content", the Miro community "auto layout" changelog, help.figma.com 1500004292221, whimsical.com/learn/boards/tidy-boards, tldraw.dev/sdk-features/shape-transforms, and the Excalidraw source (`actionAlign.tsx`, `actionDistribute.tsx`).

## 2. Recommended set

**MVP (R3)**
1. Align ×6 and distribute ×2. These already exist; the work is fixes and surfacing them (section 4).
2. **Tidy up (grid)**, FigJam-style. Needs 2 or more units. Steps:
   - Detect rows and columns from the current layout.
   - Snap the items into a grid with uniform gaps.
   - Keep the reading order.
   - Keep the top-left corner of the union box fixed.
3. **Auto-layout connected nodes**, direction right or down (Whimsical-style). Steps:
   - Lay out the selected nodes in layers along the arrows between them.
   - Bound arrows follow on their own (see section 3).
   - Reset the arrows' `bend` so routes are clean.

**Later**
- Smart-selection gap handles (drag to change spacing, drag dots to reorder). This needs a new interaction in `tools.ts`.
- Stack with a fixed gap ("close gaps"), which is tldraw's `stack`.
- Match width/height (tldraw's "stretch").
- Layout directions left and up.
- "Layout from this node": with one node selected, lay out its downstream component. This pairs with the R3 fast-build mode.
- Mind-map / radial layout.
- An alignment reference choice: selection bounds vs. the first-selected object vs. a key object (Figma/Illustrator).
- An animated transition (we can reuse the transient render path in `editor.transient`).

## 3. How the current code works (facts, with file:line)

**Align and distribute**
- `apps/web/src/app/engine/commands.ts:149-210`:
  - `AlignKind` (`:151`)
  - `movable()` (`:154`): selected, unlocked, and not inside a selected frame
  - `moveBy()` (`:159`): moves each unit together with `withDescendants`, so frame children move with their frame
  - `align()` (`:171`)
  - `distribute()` (`:189`): outermost units stay put, equal gaps
- Keys: `handleCommandKey` (`commands.ts:557-565`), Alt+A/H/D/W/V/S and Alt+Shift+H/V.
- Menu: `apps/web/src/app/ui/ContextMenu.tsx:60-78`, the "Arrange" submenu. Items are disabled below 2 (align) or 3 (distribute).
- Test: `apps/web/src/app/engine/commands.test.ts:99-110`.

**Undo is one step.** `store.updateMany` wraps all patches in a single `transact` (`apps/web/src/app/store/store.ts:175-189` and `:322`). Every new command should build all its patches, arrow resets included, and call `updateMany` once. To combine writes, use `store.beginStep()` plus `{ merge: step }` (`store.ts:198`), as `TranslateInteraction` does (`tools.ts:84`, `:158`).

**Arrows follow automatically.** `resolveArrowEnds` (`apps/web/src/app/engine/arrows.ts:156`) recomputes bound ends from the target's geometry at render time, so moving shapes is enough.

**Rotated shapes.** `editor.geom(s).bounds` is the axis-aligned box of the rotated outline plus the stroke pad (`apps/web/src/app/engine/shapes.ts:28`, `:136-137`). Align uses it and translates `x/y` only, keeping the rotation. That's correct and matches Figma/Miro.

**Gaps in the app**
1. **Arrows count as units.** `movable()` keeps selected arrows, so a marquee over a flowchart picks up its arrows. Two effects:
   - Their bounds widen the union box.
   - In distribute they become items.

   A bound arrow's `x/y` then moves for nothing; a free arrow end does move. Fix: skip `type === "arrow"` whenever at least one of its ends is bound (`editor.bindingsOf`, `editor.ts:563`). Miro, FigJam and Whimsical all ignore connectors here. tldraw instead clusters connected shapes, which defeats aligning flowchart nodes, so we should not copy it.
2. **No frame reparenting.** Align can move a shape into or out of a frame and leave `parentId` stale. Fix: pull the reparent pass out of `TranslateInteraction.up()` (`apps/web/src/app/engine/tools.ts:170-181`) into a helper, for example `editor.reparentToFrames(ids, exclude)`. Then call it from align, distribute, tidy and layout, inside the same undo step.
3. **No groups handling.** If only part of a group is selected, align moves only those members. Selection probably already expands groups on click; confirm this in the tests.

**UI gaps**
- The ContextBar has no align control. Sections are assembled in `apps/web/src/app/ui/contextbar/ContextBar.tsx:157-166`. The "More" popover is in `sections/CommonSection.tsx:22-29`, and it has no "Arrange" items.
- The shortcuts dialog (`apps/web/src/app/ui/Shortcuts.tsx:6-21`) doesn't list the Alt align and distribute keys.

**MCP today**
- `organize_shapes` (`packages/mcp/src/tools.ts:387-430`) supports `action: align|distribute`, backed by `BoardApi.align`/`distribute` (`packages/mcp/src/board/api.ts:495-530`).
- `arrange()` (`api.ts:455-464`) is a grid tidy reachable only through code mode (`packages/mcp/src/codemode/typings.ts:44`, "tidy grid").
- Test: `packages/mcp/test/organize.test.ts:39-47`.

**MCP parity drift: the same names give different results**
- MCP `bounds()` (`packages/mcp/src/board/store.ts:418-434`) ignores rotation and stroke; the app uses the rotated axis-aligned box.
- MCP align does not move frame children. `store.update` sets only `x/y` (`store.ts:221-250`).
- MCP throws `locked`; the app skips locked shapes.
- MCP doesn't skip bound arrows or reparent to frames.

**Shared code path.** `packages/schema` already hosts pure geometry used by both the app and MCP: `elbow.ts` (`elbowLayout`) and `room.ts`. That makes it the right home for a shared layout module.

## 4. UI placement

- **ContextBar.** Add an "Arrange" popover button (align icon). Show it when 2 or more units are selected and the selection isn't all locked. Insert it before `CommonSection` (`ContextBar.tsx:165`). Contents:
  - a 3×2 grid of align icons
  - distribute H/V (disabled below 3)
  - Tidy up
  - Auto-layout → / ↓ (disabled when the selection has no arrows between selected nodes)

  Each item shows its shortcut, using `MenuItem` from `contextbar/parts`. New icons go in `contextbar/icons.tsx` (`align-start/middle/end` exist only for text). They must be original, not Miro's.
- **Right-click menu.** Extend `ContextMenu.tsx:68-77` with "Tidy up" and "Auto-layout right/down".
- **Shortcuts dialog.** Add an "Arrange" group to `Shortcuts.tsx`. This overlaps the R3 "reference list of all controls" feature, so coordinate a single source of truth for key labels.
- **Proposed new keys.** Both are free in `handleCommandKey` and don't clash with Shift+R/H/V rotate/flip at `commands.ts:549-553`:
  - Tidy up: **Alt+Shift+T**. FigJam uses Ctrl+Alt+T, which opens a terminal on Ubuntu/GNOME.
  - Auto-layout: **Alt+Shift+L** (right) and **Alt+Shift+K** (down).

  See open question 1.
- After a command runs, keep the selection and show a toast, e.g. "Tidied 12 items", using `editor.toast`.

## 5. Algorithms

All of these should be pure functions in **`packages/schema/src/layout.ts`**, with tests in `layout.test.ts`. They take `{ id, box }[]` (and edges) and return `{ id, dx, dy }[]`. The app and MCP each convert those deltas into their own patches. This fixes the parity drift by construction. Move the existing `align`/`distribute` math there too.

**Units.** A unit is a selected top-level shape: not inside a selected frame, not locked, and not an arrow with a bound end. A frame is one unit that carries its children. Grouped shapes: MVP treats each member as its own unit, matching the current behavior. Treating a group as one unit is an option (open question 3).

**Tidy up (grid)**
1. Sort the units by center y. Cluster them into rows: a new row starts when a unit's center y is below the current row's max bottom − 25% of its height.
2. Within each row, sort by x. `cols` = the largest row length. If the rows look ragged (max/min > 2), fall back to `cols = ceil(sqrt(n))` and reading order.
3. Cell width per column = the max width in that column; row height = the max height in that row. This gives aligned columns without forcing every cell to the global max (unlike `api.arrange`, which uses the global max).
4. Gap = the median positive gap between neighbors in the original layout, clamped to [16, 120], default 40. Wide boards then stay wide and tight ones stay tight, similar to tldraw's stack gap detection.
5. Within its cell, each unit is aligned top-left (stickies are uniform anyway). Anchor the top-left of the original union box.
6. Cost is O(n log n). Cap at `MAX_RECORDS`; in practice, at the existing ~500-id MCP cap.

**Auto-layout (layered, Sugiyama-lite, about 150 LOC, no dependency)**
- **Graph.** Nodes are the units. Edges come from arrow bindings where both the start and end target are selected units (`store.bindings()`, `store.ts:128`; `editor.bindingsOf`). Arrows without a direction (`arrowheadEnd: none`) still use start → end. Nodes without edges go in a final row/column after the graph.
- **Cycle removal.** DFS from the sources in reading order; reverse back edges for the layering step only. The arrows themselves are not changed.
- **Layering.** Longest path from the sources, then one pass that pulls each node down to `min(rank(child)) − 1` to shorten long edges. Good enough for brainstorm flows.
- **Ordering.** Initial order within each layer comes from the current position, perpendicular to the flow, so the user's arrangement is respected. Then 4 alternating barycenter sweeps to reduce crossings.
- **Coordinates.** Layer thickness = the max node extent along the flow. Rank gap = 80 (reuse `QUICK_GAP = 80`, `editor.ts:130`, the same value as MCP `NEXT_GAP`, `api.ts:81`). Node gap = 40. Center each node on its layer's axis. Then one pass that places each node at the median of its parents, resolving overlaps left to right. This gives tree-like output where the graph is a tree.
- **Anchor.** The first source keeps its current position. Otherwise the union box's top-left stays fixed.
- **Arrows.** Reset `props.bend = 0` for elbow and curved arrows between laid-out nodes. For precise bindings anchored on a side that no longer faces the flow, optionally re-anchor to the facing side midpoint (`SIDE_ANCHORS`). See open question 2 about the in-flight "keep connection points fixed" work.
- **Weak components.** Each one is laid out on its own and the results are stacked with the node gap.

**Libraries (if the in-house version proves weak)**

| Library | License | Notes |
|---|---|---|
| `@dagrejs/dagre` 3.1.4 | MIT | Depends on `@dagrejs/graphlib` 4.0.8 (MIT). Ships ESM. About 1.4 MB unpacked, roughly 30 KB gzipped. Acceptable fallback. |
| `d3-hierarchy` | ISC | Trees only. |
| `d3-dag` | MIT | Also usable. |
| `elkjs` | EPL-2.0 OR GPL-3.0-or-later, 8 MB | Avoid. EPL is weak copyleft; don't take it. |
| `webcola` | MIT | Force/constraint layout, not layered. |

The canvas bundle only: the landing page must not import any of these. Recommend in-house first. The output is small and deterministic, and it is shared with MCP without adding a dependency to `packages/schema`.

## 6. MCP parity

- **Extend `organize_shapes`** (`tools.ts:387`) rather than adding a new tool, since it already covers align and distribute:
  - `action: 'tidy'` with optional `gap`, `cols`
  - `action: 'layout'` with `direction: 'right'|'down'` (later `'left'|'up'`), optional `rankGap`, `nodeGap`
  - Update the description text accordingly.
- **Shared math.** Switch `BoardApi.align`/`distribute` to the shared `packages/schema/src/layout.ts`, and add `BoardApi.tidy`/`layout`. Make `arrange()` an alias of `tidy` (keep its name in the code-mode typings, `codemode/typings.ts:44`, `codemode/host.ts`). Add `layout(ids,o)` to the typings and host.
- **MCP fixes needed for parity**
  - Rotated bounds: use the same outline math as the app. A helper may need to move into schema, next to `pivotOf` at `api.ts:700`.
  - Move frame children with their frame.
  - Skip locked shapes and bound arrows, and report them as `{ skipped: [...] }` instead of throwing.
  - Reparent to frames by center, like the app.
- **Return value:** `{ updated: string[], skipped?: string[] }`.

## 7. Tests

**`packages/schema/src/layout.test.ts` (pure)**
- Align/distribute golden outputs, including rotated boxes.
- Tidy:
  - a messy 3×3 becomes an exact grid
  - ragged input falls back to a sqrt grid
  - reading order is preserved
  - the anchor stays fixed
  - gap detection (median, clamps)
- Layout:
  - chain A→B→C (right/down)
  - tree (parent centered over its children)
  - diamond, A→B, A→C, B→D, C→D (no overlap; D on rank 2)
  - cycle A→B→A terminates and stays deterministic
  - disconnected nodes go after the graph
  - no edges at all gives a no-op or a row
  - 500 nodes finish in under 50 ms
  - output has no overlapping boxes (property-style test)

**`apps/web/src/app/engine/commands.test.ts`**
- Each new command is one undo step: undo restores everything, including arrow bends.
- Bound arrows in the selection are ignored and stay bound.
- A frame moves its children.
- A shape aligned out of its frame gets `parentId` reset.
- Locked shapes are skipped.
- Group behavior.
- The keymap: Alt+Shift+T, L and K run the commands; Shift+H still flips.

**UI tests**
- ContextBar shows the Arrange button only at 2 or more units (`ContextBar.test.ts`).
- The Shortcuts dialog lists the arrange keys.

**`packages/mcp/test/organize.test.ts`**
- `tidy` and `layout` through `organize_shapes`.
- The same fixture gives the same deltas as the app, via the shared module.
- `skipped` is reported for locked shapes and arrows.
- Frame children follow their frame.

## 8. Conflicts with in-flight work

- **Elbow segment drag / "keep arrow connection points fixed"** (`arrows.ts`, `packages/schema/src/elbow.ts`):
  - Layout resets `bend`. If that work adds per-segment offsets, layout must clear those too.
  - Re-anchoring bindings conflicts with "keep connection points fixed": respect that flag/preference and never re-anchor pinned ends.
  - Both touch `arrows.ts` and the schema; land layout after it, or agree on a "reset route" helper.
- **R3 fast-build mode (next/branch)** shares the direction vocabulary (right/down/left/up) and the spacing constants (`QUICK_GAP` and MCP `NEXT_GAP`, both 80). Export one constant from schema. "Layout from this node" (later) naturally follows a fast-build session.
- **R3 "reference list of all controls and shortcuts"** and the tutorial overlap with `Shortcuts.tsx`: both want one shortcut registry. Add the arrange keys there, not to an ad-hoc list.
- **R3 "select two nodes to connect"** sits in the same ContextBar slot as the new Arrange button when 2 are selected; coordinate the bar layout.
- **Default styles:** no overlap. Layout doesn't create shapes.
- **Version history:** no conflict. One `updateMany` gives one transaction, which makes a clean history entry.
- **Bottom toolbar customization:** no overlap. Arrange lives in the ContextBar, not the toolbar.
- **Audience engagement (PR #56):** no direct overlap. If there is a facilitator lock or private mode, check that arrange respects `isLocked` and hidden shapes (`editor.hidden`).

## 9. Open questions

1. Key choices: Alt+Shift+T / L / K, or follow FigJam's Ctrl+Alt+T, which clashes with the GNOME terminal shortcut?
2. Should auto-layout re-anchor arrow ends to the sides facing the flow? It looks cleaner, but it overrides user-chosen anchors and touches the elbow in-flight work.
3. Should a group count as one unit for align/tidy (Miro refuses to align grouped objects; tldraw moves groups as units)?
4. Should the align reference be the selection bounds only (today), or also a "key object" (Figma/Illustrator)?
5. Does auto-layout on one selected node lay out its downstream component in MVP, or later with fast-build?
6. Do we also want Whimsical's "auto-layout without arrows" (a plain vertical/horizontal stack)? It's cheap if tidy is in place, since it's tldraw's `stack`.

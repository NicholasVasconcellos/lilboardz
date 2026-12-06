# 05 — Auto-align on a selection (align, distribute, tidy up, auto-layout)

Wave 1. Owns `packages/schema/src/layout.ts` (shared layout math for the app and MCP).
Research: `docs/plans/r3/research/auto-align.md`. Code refs below were checked against the repo on 2026-12-05.

## 1. Goal

Give a multi-selection four ways to clean itself up: align (6), distribute (2), **Tidy up** (snap into a grid) and **Auto-layout** (arrange connected shapes along their arrows, right or down).
Align and distribute already ship; this plan fixes their gaps, adds tidy and auto-layout, puts all of them in the floating bar, and makes the app and MCP give the same result from one shared module.

### Key decisions for Nick

- **Two new one-click cleanups.** "Tidy up" snaps the selected items into a neat grid, keeping their rough order and spacing. "Auto-layout" arranges shapes that are joined by arrows into a left-to-right or top-to-bottom flow. Keys: Alt+Shift+T (tidy), Alt+Shift+L (flow right), Alt+Shift+K (flow down). Each is one undo step, with no animation in this round.
- **New "Arrange" button on the floating bar** when 2 or more items are selected. It holds the six aligns, the two distributes, Tidy up and Auto-layout. The right-click menu gets the same new entries.
- **Arrows are no longer treated as items.** Connected arrows in the selection are ignored by align, distribute and tidy, and simply follow their shapes. Today they skew the result.
- **Auto-layout re-attaches arrows to the sides that face the flow** (out of the right side, into the left side, for a rightward flow) and straightens their bends. Arrow ends you placed by hand somewhere other than the middle of a side are left alone.
- **A group moves as one block** when you arrange it together with other things. If the selection is just one group, its members are arranged individually. Today members always move individually, which can tear a group apart.

## 2. Scope

**In**
- Shared pure math in `packages/schema/src/layout.ts`: units, align, distribute, tidy, layered layout.
- App: `align`/`distribute` moved onto the shared math, new `tidy` and `autoLayout` commands, frame reparenting after any arrange command, keys, ContextBar "Arrange" popover, context-menu entries, shortcuts list entries, toasts.
- MCP: `organize_shapes` gains `tidy` and `layout`; `align`/`distribute` use the shared math; skipped ids are reported; code-mode typings and host.
- Tests in schema, web and MCP.

**Out (later)**
- Animated transition (so there is nothing for reduced motion to switch off in this round).
- Gap handles and drag-to-reorder on a tidied selection.
- Stack with fixed gap, match width/height.
- Layout directions left and up; radial / mind-map layout.
- "Layout from this node" with one node selected (pairs with 08 fast-build).
- Align to a key object instead of the selection bounds.
- Dummy nodes for long edges (edges that skip a layer may cross a node; acceptable for brainstorm flows).
- Changing MCP `arrange()` (code mode). It stays as is: it places ids in the order given, at an optional origin, which `tidy` does not do.

## 3. UX spec

### Units (what counts as one item)

Built from the selection by one shared function (`collectUnits`, step 6.1), in this order:

1. Drop locked shapes (skipped).
2. Drop shapes whose `parentId` is a selected frame (they travel with the frame).
3. Drop arrows that have at least one bound end (skipped; they follow their shapes). An arrow with two free ends is a normal unit.
4. Groups: collect remaining shapes by `meta.groupId`. If, after collapsing each group to one unit, there are 2 or more units, groups are units (box = union of member boxes; all members get the group's move). If the whole selection collapses to a single group, its members are individual units.
5. A frame is one unit; its children move with it (locked children stay put, as `moveBy` does today).

Unit box: the axis-aligned box of the shape's own box after rotation, **without** stroke padding (`rotatedAabb(box, rotation)`). The app used `geom.bounds` (with stroke pad) until now; dropping the pad makes edges of shapes with different border widths line up exactly and lets MCP compute the identical box.

### Commands

| Command | Min units | Key | Behavior |
|---|---|---|---|
| Align left/center/right/top/middle/bottom | 2 | Alt+A / H / D / W / V / S (unchanged) | To the union box of the units. |
| Distribute horizontally / vertically | 3 | Alt+Shift+H / V (unchanged) | Equal gaps; outermost two stay. |
| Tidy up | 2 | Alt+Shift+T | Grid, see below. |
| Auto-layout right / down | 2 units and at least 1 arrow joining two of them | Alt+Shift+L / Alt+Shift+K | Layered flow, see below. |

Keys match on `e.code` (`KeyT`, `KeyL`, `KeyK`), so Option on Mac works although it types a symbol. They never fire with Ctrl/Cmd held, while editing text, or with nothing selected.

**Tidy up**
- Rows and columns are detected from where things are now; reading order (top to bottom, left to right) is kept.
- Columns are as wide as their widest item, rows as tall as their tallest; items sit top-left in their cell.
- Gap = the typical gap already present (median), clamped to 16–120 px, 40 px when nothing can be measured. The same gap is used across and down.
- The top-left corner of the selection's union box stays where it is.
- Very uneven rows (longest row more than twice the shortest), or a pile where everything overlaps (one detected row, more than 3 items, no positive gap), fall back to a square-ish grid: `ceil(sqrt(n))` columns in reading order.
- Arrows are not rerouted or reset.
- Toast: `Tidied 12 items`.

**Auto-layout**
- Nodes: the units. Edges: every arrow on the board (selected or not, hidden ones excluded) whose start and end are both bound to a unit, or to a member/frame child of a unit, of two different units. Direction is start to end, whatever the arrowheads show.
- Result: sources in the first layer; each node one layer after its furthest parent; layers 80 px apart; siblings 40 px apart; a parent is centered on its children where there is room. The existing top-to-bottom (flow right) or left-to-right (flow down) order inside a layer is the starting order, so the user's arrangement is respected, then crossings are reduced.
- Loops are fine: one arrow of the loop is treated as pointing backwards for placement only.
- Separate connected clusters are laid out one after another across the flow, 80 px apart. Units with no arrows go in one line after the last cluster, 40 px apart.
- The first source (in reading order) stays exactly where it is; everything else is placed relative to it.
- Arrows between laid-out units (not locked): `bend` reset to 0. For forward edges (target in a later layer), an end whose binding is `isPrecise` and sits on a side midpoint is re-anchored: start to the flow-facing side, end to the opposite side (`right`/`left` for flow right, `bottom`/`top` for flow down). Non-precise (legacy) ends and hand-placed anchors are untouched.
- Toast: `Laid out 9 items`.

### After any arrange command
- One undo step restores positions, parents, bends and anchors.
- Selection is unchanged.
- Shapes whose center lands in (or leaves) a frame are reparented, exactly like after a drag.

### Disabled / empty states
- ContextBar and context menu items are disabled when under the minimum unit count; Auto-layout items are disabled when no arrow joins two units.
- A key press under the minimum does nothing, except Auto-layout with 2+ units and no joining arrow: toast `Connect the shapes with arrows to auto-layout them`.
- If locked shapes were skipped and something still moved, no extra message (matches today).

### Surfaces
- **ContextBar**: an "Arrange" button (own `BarGroup`, before the lock/more group). Shown when the tool is select, the selection has 2 or more shapes and is not all locked. Popover (width 232): a 3×2 grid of align icon buttons with labels as tooltips/`aria-label`, then menu rows: Distribute horizontally, Distribute vertically, rule, Tidy up, Auto-layout right, Auto-layout down. Rows show their shortcut. The popover closes after a choice.
- **Right-click menu**: the existing "Arrange" submenu gains, after the distribute rows: rule, Tidy up, Auto-layout right, Auto-layout down.
- **Shortcuts list**: an "Arrange" group with all eleven keys (through plan 01's registry; fallback in step 6.8).

### Touch, a11y, motion
- Touch: everything is reachable from the ContextBar popover by tap; no hover-only affordance.
- A11y: popover content is `role="menu"`; align grid buttons are `role="menuitem"` with `aria-label` ("Align left", ...); disabled rows use the `disabled` attribute; results are announced through the existing toast live region (`App.tsx:369`, `role="status"`).
- Reduced motion: no animation is added, so nothing to gate. If animation is added later it must use `apps/web/src/app/prefs/motion.ts` (owner 04).

## 4. Decisions on research open questions

1. **Keys**: Alt+Shift+T / L / K (binding in the brief). Not Ctrl+Alt+T (opens a terminal on GNOME).
2. **Re-anchor arrow ends on auto-layout**: yes, but only precise ends that sit on a side midpoint, and only on forward edges. Hand-placed anchors and legacy ends are kept. If the in-flight "keep arrow connection points fixed" work adds a pin flag, pinned ends are never re-anchored (section 5).
3. **Groups**: one unit when arranged with other things; members individually when the selection is a single group (section 3).
4. **Align reference**: selection bounds only. Key object is later.
5. **Auto-layout on one selected node**: later, with fast-build.
6. **Auto-layout without arrows (plain stack)**: later. With no joining arrows the command is disabled and Tidy up is the answer.

Also decided here:
- Unit boxes drop the stroke pad (section 3) for exact app/MCP parity.
- MCP stops throwing on locked shapes for align/distribute/tidy/layout; it skips them and reports `skipped`.
- In-house layout, no dependency (dagre stays a fallback idea only).

## 5. Dependencies and conflict handling

- **01 shortcuts-reference (keymap registry, owner)**. If `packages/schema/src/keymap.ts` exists when this plan runs, register the three new keys and the eight existing align/distribute keys there and let 01's dispatcher call the commands; do not add branches to `handleCommandKey`. If it has not landed, follow the fallback in step 6.8 (add to `handleCommandKey` and to `GROUPS` in `Shortcuts.tsx`); 01 then migrates them with everything else. Leave a `// R3-05: move to keymap registry` comment on the fallback lines.
- **02 multi-select**: no code dependency. Units are built from `editor.selection` whatever way it was made. `selectionOrdered` is not used.
- **03 connect-or-group**: both add a section to `ContextBar.tsx` `sections` (line 157–166). Each pushes its own keyed section; this plan's goes immediately before `CommonSection`. If 03 already added one there, keep both, Arrange last before Common. `facingSide`/`newArrowProps` are not needed here.
- **04 theme-hover**: no overlap (no motion added).
- **07 flow-playthrough (`graph.ts`, W2)**: layout builds its own edge list from bindings inside the callers and passes plain `{ from, to }` pairs to `layout.ts`, so there is no dependency. Do not create `graph.ts`. 07 may later replace the app's edge-collection loop with its helper.
- **08 fast-build (`placement.ts`, W2)**: this plan exports `LAYOUT_RANK_GAP = 80` and `LAYOUT_NODE_GAP = 40` from `layout.ts` and does not touch `QUICK_GAP` (`editor.ts:130`) or `NEXT_GAP` (`api.ts:81`). 08 may alias its gap to `LAYOUT_RANK_GAP`.
- **Elbow segment drag / keep connection points fixed (in flight)**: all arrow route resets go through one helper per side (`resetRoutePatch` in the app, the same-named private function in MCP). If that work adds per-segment offsets or a pin flag, the fix is local: clear the new props in `resetRoutePatch`, and skip pinned ends in the re-anchor loop. Add a comment at both helpers naming this.
- **Default styles, version history, toolbar customization**: no overlap (no shapes created; one transaction per command).
- **Audience engagement (private mode)**: hidden shapes cannot be selected; arrows for which `editor.isHidden` is true are excluded from layout edges and never patched.
- `parts.tsx` `MenuItem` gains an optional `disabled` prop (additive; other plans can use it).

## 6. Implementation, step by step

Small commits, in this order. Run `npm run typecheck && npm test` after each.

### 6.1 `packages/schema/src/layout.ts` (new) — commit "schema: shared layout math"

No imports from `./index` (avoids a cycle; `index.ts` re-exports this file like `elbow.ts`). Pure, deterministic, no `Math.random`, no Date.

```ts
export interface LayoutBox { x: number; y: number; w: number; h: number }
export interface LayoutUnit { id: string; box: LayoutBox }
export interface LayoutMove { id: string; dx: number; dy: number }
export type AlignKind = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type LayoutAxis = "x" | "y";
export type LayoutDirection = "right" | "down";
export type LayoutSide = "top" | "right" | "bottom" | "left";

export const LAYOUT_RANK_GAP = 80;
export const LAYOUT_NODE_GAP = 40;
export const TIDY_GAP = { min: 16, max: 120, fallback: 40 } as const;

/** Axis-aligned box of `box` rotated by `rotation` (radians) around its center. */
export function rotatedAabb(box: LayoutBox, rotation: number): LayoutBox;

export interface LayoutItem {
  id: string;
  /** Already rotated: pass rotatedAabb(box, rotation). */
  box: LayoutBox;
  parentId: string;
  locked: boolean;
  groupId: string | null;
  /** Arrow with at least one bound end. */
  boundArrow: boolean;
}
export interface UnitSet {
  units: LayoutUnit[];
  /** Unit id -> ids that take the unit's move (the unit itself, or the group's members). */
  members: Map<string, string[]>;
  /** Input ids that are not part of any unit because they are locked or bound arrows. */
  skipped: string[];
}
/** Rules 1-4 of "Units" in the plan. Unit id = first member id (input order). Units keep input order. */
export function collectUnits(items: readonly LayoutItem[]): UnitSet;

export function alignMoves(units: readonly LayoutUnit[], kind: AlignKind): LayoutMove[];
export function distributeMoves(units: readonly LayoutUnit[], axis: LayoutAxis): LayoutMove[];
export function tidyMoves(units: readonly LayoutUnit[], opts?: { gap?: number; cols?: number }): LayoutMove[];

export interface LayoutEdge { from: string; to: string }
export interface FlowLayout {
  moves: LayoutMove[];
  /** Layer of every unit that has at least one edge. Units without edges are absent. */
  ranks: Map<string, number>;
}
export function layoutMoves(
  units: readonly LayoutUnit[], edges: readonly LayoutEdge[],
  opts: { direction: LayoutDirection; rankGap?: number; nodeGap?: number },
): FlowLayout;
/** Sides arrows should use for a flow: right -> { out: "right", in: "left" }, down -> { out: "bottom", in: "top" }. */
export function flowSides(direction: LayoutDirection): { out: LayoutSide; in: LayoutSide };
```

All `*Moves` functions return one entry per unit (zero moves included), in input order. Results are rounded to 2 decimals (`Math.round(v * 100) / 100`) so app and MCP write identical numbers.

Details:

- `rotatedAabb`: `rotation === 0` returns the box unchanged; else `w' = |w cos| + |h sin|`, `h' = |w sin| + |h cos|`, same center.
- `collectUnits`: `sel = new Set(items.map(id))`. Skip `locked` (to `skipped`), skip `sel.has(parentId)` (not reported as skipped), skip `boundArrow` (to `skipped`). Group the rest by `groupId` (null = own unit). If the number of resulting units is 1 and that unit is a group with 2+ members, return each member as its own unit instead.
- `alignMoves`: port of `commands.ts:171-187`. Fewer than 2 units returns `[]`.
- `distributeMoves`: port of `commands.ts:189-209` (sort by center on the axis; ties broken by input order). Fewer than 3 returns `[]`.
- `tidyMoves` (fewer than 2 returns `[]`):
  1. Sort by center y, ties by x, then input order. Walk the list: start a new row when `centerY > rowBottom - 0.25 * unit.h`, where `rowBottom` is the max bottom in the current row.
  2. Sort each row by `box.x` (ties: input order).
  3. Gap, unless `opts.gap` is given: collect positive horizontal gaps between row neighbours and positive vertical gaps between consecutive rows (`min top of next row - max bottom of this row`); median (lower-middle for even counts); none -> `TIDY_GAP.fallback`; clamp to `[min, max]`; `Math.round`. `opts.gap` is clamped to `[0, 1000]`.
  4. Grid shape: if `opts.cols` (clamped 1..100) is given, or rows are ragged (`rows.length > 1 && maxLen / minLen > 2`), or it is a pile (`rows.length === 1 && n > 3 && no positive horizontal gap`): flatten in reading order and re-chunk with `cols = opts.cols ?? Math.ceil(Math.sqrt(n))`. Otherwise keep the detected rows; column index = position in the row.
  5. `colW[j]` = max width in column j; `rowH[i]` = max height in row i. Cell origin = union top-left of the input + cumulative sizes + gaps. Unit goes to the cell's top-left.
- `layoutMoves` (fewer than 2 units returns `{ moves: [], ranks: new Map() }`). Work in (main, cross) coordinates: for `right`, main = x and cross = y; for `down`, main = y and cross = x. Implement once with accessor helpers.
  1. Reading index: units sorted by `(box.y, box.x, input order)`.
  2. Clean edges: drop unknown ids and self-edges; dedupe `from>to`.
  3. Weak components with union-find; component order = smallest reading index of its nodes. Nodes with no edges are "loose".
  4. Per component, cycle removal: iterative DFS (no recursion; 20k nodes must not overflow the stack). Start nodes: in-degree 0 in reading order, then any unvisited in reading order. Out-edges visited in reading order of the target. An edge to a node currently on the DFS stack is reversed for the next steps.
  5. Ranks: Kahn topological order, `rank[v] = max(rank[parent] + 1)`, sources 0. Then, for sources only: `rank = min(rank[child]) - 1` (shortens long edges out of a source).
  6. Ordering: per layer, initial order by current cross center (ties: reading index). Four sweeps (down, up, down, up): reorder a layer by the mean order index of its neighbours in the adjacent layer just processed; nodes with no such neighbours keep their current index as the key; stable sort.
  7. Main coordinate: layer thickness = max main extent in the layer; layer start = sum of earlier thicknesses + `rankGap` each; node centered in the layer.
  8. Cross coordinate: pack every layer in order from 0 with `nodeGap`. Then two rounds of: (a) top-down, layers 1..n: desired center = median of the centers of the node's parents in earlier layers (none: keep); (b) bottom-up, layers n-1..0: desired center = midpoint between the lowest and highest center of the node's children in later layers (none: keep). After each layer's desired centers are set, resolve overlaps in layer order: `start = max(desired - size / 2, prevEnd + nodeGap)`. The final pass is bottom-up, so a parent is centered on its children when nothing blocks it.
  9. Components: normalize each to cross-min 0 and stack along the cross axis with `rankGap` between them. Loose units: one line along the main axis starting at main 0, cross = after the last component + `rankGap` (or 0 when there are no components, which cannot happen with 1+ edge), spaced `nodeGap`, in reading order.
  10. Anchor: translate everything so the first source of the first component (smallest reading index among rank-0 nodes) keeps its current top-left.
  11. `ranks` holds the final rank of every non-loose unit.
  Complexity must stay near O((V+E) log V); no O(V²) scans (use index maps).
- Export from `packages/schema/src/index.ts`: add `export * from "./layout";` after the `./elbow` line (line 21).

### 6.2 `packages/schema/src/layout.test.ts` (new) — same commit

Cases in section 9.

### 6.3 App: frame reparent helper — commit "web: reparent helper shared by drag and arrange"

`apps/web/src/app/engine/editor.ts`, next to `frameAt` (line 817):

```ts
/**
 * Parent patches for shapes that now sit in (or outside) a frame. `topLevel` are the moved units;
 * `moved` is everything that moved with them (frame children) and is never a drop target.
 */
reparentPatches(topLevel: Iterable<string>, moved: Set<string>): Array<[string, RecordPatch]>
```

Body = the loop from `TranslateInteraction.up()` (`tools.ts:170-180`): skip missing, frames, and shapes whose `parentId` is in `moved`; `frameAt(boxCenter(geom.box), moved)`; push `{ parentId }` when it changed. Replace the loop in `tools.ts` with `const patches = editor.reparentPatches(this.topLevel, this.ids)`; behavior of drags must not change (existing tools/editor tests cover it).

### 6.4 App: commands on shared math — commit "web: align/distribute on shared layout, skip bound arrows, reparent"

`apps/web/src/app/engine/commands.ts`:

- Import `alignMoves, collectUnits, distributeMoves, layoutMoves, tidyMoves, flowSides, rotatedAabb, SIDE_ANCHORS, type AlignKind, type LayoutDirection, type LayoutMove, type UnitSet` from `@open-board/schema`. Keep `export type { AlignKind }` re-exported from commands (ContextMenu and tests import it from there). Delete the local `AlignKind`, `movable`, and the math in `align`/`distribute`.
- `function selectionUnits(editor: Editor): UnitSet` — maps `editor.selectedShapes()` to `LayoutItem`: `box: rotatedAabb(g.box, g.rotation)` with `g = editor.geom(s)`; `groupId` from `s.meta.groupId` (string or null, same read as the groups code at the top of the file); `boundArrow: s.type === "arrow" && editor.bindingsOf(s.id).length > 0`.
- `function applyMoves(editor, set: UnitSet, moves: LayoutMove[], extra: Array<[string, RecordPatch]> = []): number` — replaces `moveBy`:
  1. Build position patches: for each non-zero move, for each member id, for each id in `editor.withDescendants([member])`: skip locked; patch `{ x: r.x + dx, y: r.y + dy }`. Track `topLevel` (member ids) and `moved` (all patched ids).
  2. If there are no position patches and no `extra`, return 0.
  3. `const step = editor.store.beginStep(); editor.store.updateMany([...patches, ...extra], { merge: step });`
  4. `const re = editor.reparentPatches(topLevel, moved); if (re.length) editor.store.updateMany(re, { merge: step });`
  5. Return the number of units with a non-zero move.
  (Same two-write, one-step pattern as `TranslateInteraction`, `tools.ts:84`, `:158`, `:181`.)
- `align(editor, kind)`: `const set = selectionUnits(editor); if (set.units.length < 2) return; applyMoves(editor, set, alignMoves(set.units, kind));`
- `distribute(editor, axis)`: same with 3 and `distributeMoves`.
- `export function arrangeInfo(editor: Editor): { units: number; canLayout: boolean }` — `units = selectionUnits(editor).units.length`; `canLayout = units >= 2 && layoutEdges(editor, set).edges.length > 0`. Used by the UI for disabled states.

### 6.5 App: tidy and auto-layout — commit "web: tidy up and auto-layout commands"

`commands.ts`:

```ts
export function tidy(editor: Editor): void
export function autoLayout(editor: Editor, direction: LayoutDirection): void
```

- `tidy`: units < 2 return; `const n = applyMoves(editor, set, tidyMoves(set.units)); editor.toast(`Tidied ${set.units.length} items`)` (toast even when `n === 0`, so the key gives feedback).
- `function layoutEdges(editor, set): { edges: LayoutEdge[]; arrows: Array<{ arrow: ShapeOf<"arrow">; from: string; to: string; start: BindingRecord; end: BindingRecord }> }`:
  - `owner: Map<shapeId, unitId>` from `set.members`, plus every id in `editor.withDescendants([member])` (frame children map to the frame's unit).
  - Group `editor.store.bindings()` by `fromId`. For each arrow id with both a `start` and an `end` binding: arrow record must exist, be type `arrow`, and not `editor.isHidden`; `from = owner.get(start.toId)`, `to = owner.get(end.toId)`; keep when both exist and differ.
- `function resetRoutePatch(arrow: ShapeOf<"arrow">): RecordPatch | null` — returns `{ props: { bend: 0 } }` when `arrow.props.bend !== 0`, else null. Comment: "Single place that clears an arrow's manual route. If elbow segment offsets land (in-flight elbow work), clear them here."
- `autoLayout`:
  1. `set = selectionUnits(editor)`; units < 2 return.
  2. `{ edges, arrows } = layoutEdges(editor, set)`; if no edges: `editor.toast("Connect the shapes with arrows to auto-layout them")`; return.
  3. `const { moves, ranks } = layoutMoves(set.units, edges, { direction });`
  4. `extra` patches: for each entry in `arrows` whose arrow is not locked: push `resetRoutePatch` if non-null. If `ranks.get(to)! > ranks.get(from)!`: `const sides = flowSides(direction)`; for `start` with `SIDE_ANCHORS[sides.out]`, for `end` with `SIDE_ANCHORS[sides.in]`: when the binding `isPrecise` and its `normalizedAnchor` is within 1e-6 of any `SIDE_ANCHORS` value and differs from the wanted one, push `[binding.id, { normalizedAnchor: { ...wanted } }]`. (Bindings are ordinary records; `store.updateMany` validates them with `parseRecord`, `store.ts:322-345`.) Comment: "Skip pinned ends here if the keep-connection-points work adds a flag."
  5. `applyMoves(editor, set, moves, extra); editor.toast(`Laid out ${set.units.length} items`);`

### 6.6 App: ContextBar — commit "web: Arrange popover on the context bar"

- `apps/web/src/app/ui/contextbar/parts.tsx` `MenuItem` (line 322): add `disabled?: boolean`; pass `disabled={disabled}` and `aria-disabled={disabled}` to the button. Check `app.css` for an `.ob-cb-item:disabled` style; add `opacity: .45; cursor: default;` if missing.
- `apps/web/src/app/ui/contextbar/icons.tsx`: add original 24×24 stroke icons to `P` (line 4). Suggested paths (adjust by eye, keep them simple and our own):
  - `arrange`: `M4 4v16M8 7h8v4H8zM8 14h12v4H8z`
  - `al-left`: same as `arrange`
  - `al-center`: `M12 4v16M8 7h8v4H8zM6 14h12v4H6z`
  - `al-right`: `M20 4v16M8 7h8v4H8zM4 14h12v4H4z`
  - `al-top`: `M4 4h16M7 8h4v8H7zM14 8h4v12h-4z`
  - `al-middle`: `M4 12h16M7 8h4v8H7zM14 6h4v12h-4z`
  - `al-bottom`: `M4 20h16M7 8h4v8H7zM14 4h4v12h-4z`
  - `dist-h`: `M4 4v16M20 4v16M10 8h4v8h-4z`
  - `dist-v`: `M4 4h16M4 20h16M8 10h8v4H8z`
  - `tidy`: `M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z`
  - `flow-right`: `M3 9h6v6H3zM15 9h6v6h-6zM9 12h6M13 10l2 2-2 2`
  - `flow-down`: `M9 3h6v6H9zM9 15h6v6H9zM12 9v6M10 13l2 2 2-2`
- New `apps/web/src/app/ui/contextbar/sections/ArrangeSection.tsx`:
  - `export function ArrangeSection({ editor }: SectionProps)`; `const pop = usePopover("arrange")`; `run = (fn) => () => { fn(); pop.close(); }` (same shape as `CommonSection.tsx:11-15`).
  - `<BarGroup label="Arrange"><Popover id="arrange" label="Arrange" button={<CbIcon name="arrange" />} width={232}>` with content rendered by an inner component so `cmd.arrangeInfo(editor)` runs only while the popover is open.
  - Inside `<div role="menu" aria-label="Arrange">`: `<div className="ob-cb-arrange-grid">` with six `<button type="button" role="menuitem" className="ob-cb-arrange-btn" aria-label=… title="Align left · Alt+A" disabled={info.units < 2} onMouseDown={keepCanvasFocus}>` (export `keepCanvasFocus` from `parts.tsx` if it is not exported, or reuse `BarButton` if it fits a grid). Order: left, center, right / top, middle, bottom. Then `<hr className="ob-cb-hr" />`, `MenuItem`s: Distribute horizontally (`Alt+Shift+H`, disabled `< 3`), Distribute vertically (`Alt+Shift+V`), `<hr>`, Tidy up (`Alt+Shift+T`, disabled `< 2`), Auto-layout right (`Alt+Shift+L`, disabled `!info.canLayout`), Auto-layout down (`Alt+Shift+K`).
  - Shortcut labels: on Mac show `⌥A`, `⌥⇧H` etc. Use `cmd.keyLabel`/the existing key-label helper in `commands.ts` (the function ending at line ~523 that the context menu uses for `keys: ["alt", "shift", "H"]`) so labels match the right-click menu; if plan 01's registry is in, take labels from it.
- `apps/web/src/app/ui/app.css`: `.ob-cb-arrange-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 4px; }` and `.ob-cb-arrange-btn` styled like `.ob-cb-item` icon-only (reuse existing variables; themed chrome must apply; check a dark theme).
- `apps/web/src/app/ui/contextbar/ContextBar.tsx` before the `CommonSection` push (line 166): `if (!sel.locked && ui.selectionCount >= 2) sections.push(<ArrangeSection key="arrange" editor={editor} sel={sel} />);` (`ui.selectionCount` is already used at line 55; `sel.locked` means the whole selection is locked.)

### 6.7 App: right-click menu — commit "web: tidy and auto-layout in the Arrange menu"

`apps/web/src/app/ui/ContextMenu.tsx` lines 60-78:
- Compute `const info = cmd.arrangeInfo(editor)` once where `n` is computed; switch the align/distribute `disabled` checks from `n` to `info.units` (`< 2`, `< 3`).
- After the distribute rows add: `"sep"`, `{ label: "Tidy up", keys: ["alt", "shift", "T"], disabled: info.units < 2, run: () => cmd.tidy(editor) }`, `{ label: "Auto-layout right", keys: ["alt", "shift", "L"], disabled: !info.canLayout, run: () => cmd.autoLayout(editor, "right") }`, `{ label: "Auto-layout down", keys: ["alt", "shift", "K"], disabled: !info.canLayout, run: () => cmd.autoLayout(editor, "down") }`.

### 6.8 App: keys and shortcuts list — commit "web: arrange shortcuts"

- **If plan 01's registry exists**: register ids `arrange.align.left|center|right|top|middle|bottom`, `arrange.distribute.x|y`, `arrange.tidy`, `arrange.layout.right|down` in group "Arrange" with the chords from section 3, wired to the commands; remove the align/distribute branch from `handleCommandKey` only if 01's dispatcher has taken over that function.
- **Fallback (01 not landed)**: in `handleCommandKey` inside `if (e.altKey && has)` (`commands.ts:557`), before the `alignKeys` lookup:
  ```ts
  if (e.shiftKey && code === "KeyT") return run(() => tidy(editor));
  if (e.shiftKey && code === "KeyL") return run(() => autoLayout(editor, "right"));
  if (e.shiftKey && code === "KeyK") return run(() => autoLayout(editor, "down"));
  ```
  The earlier Shift block (`:551-556`) only handles R/H/V, and Ctrl/Cmd combos return at `:549`, so nothing else claims these. And in `apps/web/src/app/ui/Shortcuts.tsx` `GROUPS` (line 6) add after "Edit":
  ```ts
  ["Arrange", [
    ["Alt A / D", "Align left / right"], ["Alt W / S", "Align top / bottom"], ["Alt H / V", "Align center / middle"],
    ["Alt Shift H / V", "Distribute horizontally / vertically"], ["Alt Shift T", "Tidy up into a grid"],
    ["Alt Shift L / K", "Auto-layout right / down"],
  ]],
  ```
  (use `⌥` for Alt when `isMac`, like `mod` at line 4).

### 6.9 MCP — commit "mcp: tidy and layout in organize_shapes, shared layout math"

`packages/mcp/src/board/api.ts`:
- Import from `@open-board/schema` (line 10): `alignMoves, collectUnits, distributeMoves, flowSides, layoutMoves, rotatedAabb, tidyMoves, SIDE_ANCHORS, type LayoutDirection, type LayoutMove, type UnitSet`. Replace the local `AlignKind` (line 64) with `export type { AlignKind } from '@open-board/schema'` (keep the export name; `tools.ts`/host may import it).
- `export interface OrganizeResult { updated: string[]; skipped: string[] }`
- `export type LayoutOp = { op: 'align'; kind: AlignKind } | { op: 'distribute'; axis: 'x' | 'y' } | { op: 'tidy'; gap?: number; cols?: number } | { op: 'layout'; direction: LayoutDirection; rankGap?: number; nodeGap?: number }`
- `organize(ids: string[], o: LayoutOp): OrganizeResult` (public):
  1. Validate the op fields (throw `invalid_input` for an unknown `kind`, `axis`, `direction`; clamp `rankGap`/`nodeGap` to 0..1000).
  2. `list = this.uniqueIds(ids, 1).map(get)`; items: `box: rotatedAabb(bounds(s), s.type === 'arrow' || s.type === 'frame' ? 0 : s.rotation)` (same rule as the app, `shapes.ts:92`), `locked: s.isLocked`, `groupId: groupOf(s)`, `boundArrow: s.type === 'arrow' && bindings.some((b) => b.fromId === s.id)` (index `this.store.bindings()` by `fromId` once).
  3. `set = collectUnits(items)`; minimum units: align 2, distribute 3, tidy 2, layout 2. Under the minimum: `throw new BoardError('invalid_input', 'needs at least N movable shapes (locked shapes and connected arrows are skipped)')`. Keep the existing "needs at least 2/3 shapes" wording from `uniqueIds` for too-few ids (test at `organize.test.ts:46` expects `/at least 3/`), by calling `this.uniqueIds(ids, min)` first.
  4. Moves: the matching `*Moves` function. For `layout`: edges from bindings exactly like the app's `layoutEdges` (owner map includes frame descendants via `this.store.children(id)`; frames do not nest, one level is enough — confirm in `checkParent`). No edges: `throw new BoardError('invalid_input', 'layout needs at least one arrow connecting two of the shapes; use tidy for unconnected shapes')`.
  5. Apply: patches `{ id, x, y }` for each member and, for frames, each unlocked child (`this.store.children(frameId)`); locked children are left. Then for `layout`: unlocked joining arrows with `bend !== 0` get `{ id, props: { bend: 0 } }` via a private `resetRoutePatch` (same comment as the app's); re-anchor with `this.store.setAnchor(binding.id, SIDE_ANCHORS[side])` under the same rule as the app (precise, on a side midpoint, forward edge) and add the arrow id to `this.changed`.
  6. Reparent like the app: for each moved top-level member that is not a frame and whose parent did not move with it, find the topmost frame (highest `index` among `this.store.shapes()` of type `frame`, not itself moved-with) containing the center of `bounds(s)` after the move; patch `parentId` to it or to the page id when it changed (`store.update` handles `parentId` and re-indexing, `store.ts:233-234`).
  7. All writes go through `this.update([...])` so `spend` and `changed` stay right. Return `{ updated: <ids written, unique>, skipped: set.skipped }`.
- Rewrite `align(ids, kind)` as `return this.organize(ids, { op: 'align', kind }).updated;` and `distribute` likewise (return types unchanged for scripts). Add `tidy(ids, opts = {}): OrganizeResult` and `layout(ids, opts: { direction?: LayoutDirection; rankGap?: number; nodeGap?: number } = {}): OrganizeResult` (direction default `'right'`). Leave `arrange()` (line 455) untouched.

`packages/mcp/src/tools.ts` `organize_shapes` (line 387):
- Description: change the align/distribute line to
  `align (with align: left|center|right|top|middle|bottom; >=2 ids) | distribute (with axis: x|y; >=3 ids, equal gaps) | tidy (>=2 ids; snaps them into a grid keeping their order; optional gap, cols) | layout (>=2 ids joined by arrows; arranges them along the arrows; direction: right|down, optional rankGap, nodeGap; resets arrow bends and attaches arrows to the facing sides) |`
  and append: `align, distribute, tidy and layout skip locked shapes and connected arrows (returned as skipped), move frames with their children and groups as one block.`
- `action` enum: add `'tidy', 'layout'`.
- Input: `direction: z.enum(['right', 'down']).optional().describe('Flow direction (action layout; default right)')`, `gap: z.number().min(0).max(1000).optional().describe('Gap in px (action tidy; default: keeps the current spacing)')`, `cols: z.number().int().min(1).max(100).optional().describe('Columns (action tidy; default: detected)')`, `rankGap`, `nodeGap` (`z.number().min(0).max(1000).optional()`, action layout; defaults 80 / 40).
- Handler: `align` -> `api.organize(ids, { op: 'align', kind: align })`, `distribute` likewise, `tidy` -> `api.tidy(ids, { gap, cols })`, `layout` -> `api.layout(ids, { direction, rankGap, nodeGap })`. All four return `{ updated, skipped }`.

`packages/mcp/src/codemode/typings.ts` (after line 52):
```
  tidy(ids:string[],o?:{gap?,cols?}): {updated:string[],skipped:string[]};   // snap into a grid, keeps order and spacing
  layout(ids:string[],o?:{direction?:'right'|'down',rankGap?,nodeGap?}): {updated:string[],skipped:string[]}; // flow along arrows
```
Change the `arrange` comment (line 44) to `// grid in the order given (see tidy for existing layouts)`.

`packages/mcp/src/codemode/host.ts` (near line 38): `tidy: (ids, o) => api.tidy(ids as string[], (o ?? {}) as Parameters<BoardApi['tidy']>[1]),` and `layout: …` the same way. Check whether the worker/sandbox keeps an allow-list of method names (`worker.ts`, `sandbox.ts`) and add both there if so.

`packages/mcp/README.md`: if the tool list describes `organize_shapes` actions, add tidy and layout. Tool count stays 44.

### 6.10 Final pass — commit "docs/tests: arrange"

- `CLAUDE.md`: no new rule needed. Optionally one line: "Layout math (align, distribute, tidy, flow layout) lives in `packages/schema/src/layout.ts`; the app and MCP both call it."
- Run `npm run typecheck && npm test && npm run build`. Check the landing bundle did not grow (layout code is only imported by the canvas app and MCP; `packages/schema` index is already in both bundles, so confirm with the build output that `/` still does not load the canvas chunk).

## 7. Schema / data changes

None. No new record fields, no `SCHEMA_VERSION` bump, no migration. Commands write existing fields only: `x`, `y`, `parentId`, arrow `props.bend`, binding `normalizedAnchor`. Old clients see ordinary moves.

New exports from `@open-board/schema`: everything in `layout.ts` (additive).

## 8. MCP parity

| App | MCP tool | BoardApi | Code mode |
|---|---|---|---|
| Align ×6 | `organize_shapes` `action: align` (exists; now skips instead of throwing, returns `skipped`) | `align()` / `organize()` | `align` (unchanged signature) |
| Distribute ×2 | `action: distribute` (same) | `distribute()` / `organize()` | `distribute` (unchanged) |
| Tidy up | `action: tidy`, `gap?`, `cols?` | `tidy()` | `tidy` (new) |
| Auto-layout | `action: layout`, `direction?`, `rankGap?`, `nodeGap?` | `layout()` | `layout` (new) |

Behavior changes for existing MCP callers (note in the PR description):
- `align`/`distribute` on a locked shape no longer throw `locked`; the shape is skipped and listed in `skipped`.
- Rotated shapes are measured by their rotated box; frames carry their children; groups among the ids move as blocks; shapes moved into or out of a frame are reparented; bound arrows in `ids` are skipped.
- Tool result for these actions gains `skipped: string[]` (always present, may be empty).

No new tool, no new scope (`SCOPES.write` as today), ids cap stays 500.

## 9. Tests

### `packages/schema/src/layout.test.ts`
- `rotatedAabb`: "returns the box for rotation 0"; "a 100x50 box at 90° becomes 50x100 around the same center"; "45° grows both sides".
- `collectUnits`: "skips locked shapes and reports them"; "skips bound arrows and reports them, keeps free arrows"; "drops children of a selected frame without reporting them"; "a group among other shapes is one unit with the union box and all members"; "a selection that is one group yields its members as units"; "two groups are two units".
- `alignMoves`: "left/center/right/top/middle/bottom golden deltas"; "fewer than 2 units gives no moves"; "returns one move per unit in input order".
- `distributeMoves`: "equal gaps, outermost stay (0, 150, 500 -> 0, 250, 500)"; "fewer than 3 gives no moves"; "y axis".
- `tidyMoves`: "messy 3x3 becomes an exact grid with aligned columns"; "keeps reading order"; "keeps the union top-left"; "gap is the median existing gap"; "gap clamps to 16 and 120"; "falls back to 40 when everything overlaps"; "ragged rows (5,1,1) fall back to a sqrt grid"; "a pile of 9 overlapping items becomes 3x3"; "a single clean row stays one row"; "column width follows the widest item in that column"; "cols option forces the column count"; "gap option overrides detection".
- `layoutMoves`: "chain A>B>C flows right with 80 between layers"; "chain flows down"; "tree: parent is centered on its two children"; "diamond: D lands on rank 2 and nothing overlaps"; "cycle A>B>A terminates, is deterministic and gives two ranks"; "self-edges and duplicate edges are ignored"; "edges to unknown ids are ignored"; "a source feeding a deep node is pulled next to it"; "keeps the first source in place"; "two components are stacked across the flow"; "loose units line up after the graph"; "respects the current order inside a layer"; "rankGap and nodeGap options"; "no boxes overlap" (loop over 20 seeded pseudo-random graphs, simple LCG in the test); "same input gives the same output twice"; "500 nodes / 800 edges finish within 200 ms" (generous bound to avoid CI flakes); "2,000-node chain does not overflow the stack".
- `flowSides`: "right is right/left, down is bottom/top".

### `apps/web/src/app/engine/commands.test.ts` (extend `describe("arrange")`, reuse `mk`, `sticky`, `id`)
Add small local builders for a frame, an arrow and a binding record.
- "aligns and distributes" (existing, must still pass unchanged).
- "align ignores a bound arrow in the selection and leaves it bound".
- "align treats a free arrow as an item".
- "align skips locked shapes".
- "align moves a frame with its children".
- "align moves a group as one block next to another shape".
- "align inside a single selected group moves members individually".
- "aligning a shape out of its frame resets parentId; aligning one in sets it".
- "align uses the rotated box of a rotated shape".
- "tidy snaps a messy selection into a grid and is one undo step".
- "tidy toasts the item count".
- "autoLayout right lays a chain out left to right".
- "autoLayout down lays a chain out top to bottom".
- "autoLayout uses arrows that are not selected".
- "autoLayout resets bends and re-anchors side-midpoint ends to the facing sides".
- "autoLayout keeps a hand-placed anchor and a non-precise end".
- "autoLayout does not patch locked arrows".
- "autoLayout is one undo step (positions, bends, anchors, parents all restored)".
- "autoLayout with no joining arrows toasts and changes nothing".
- "arrangeInfo counts units and reports canLayout".
- "Alt+Shift+T / L / K run tidy and auto-layout" (dispatch `new KeyboardEvent("keydown", { code, altKey: true, shiftKey: true })` through `handleCommandKey`, or through plan 01's dispatcher if that is where the keys live).
- "Shift+H still flips and Alt+Shift+H still distributes".

### `apps/web/src/app/engine` drag regression
- Existing drag/reparent tests must pass after 6.3. Add "dragging a shape into a frame still reparents it" to `editor.test.ts` if no such test exists.

### UI
- `apps/web/src/app/ui/contextbar/ArrangeSection.test.tsx` (pattern: `Stepper.test.tsx`): "shows align, distribute, tidy and auto-layout entries"; "distribute is disabled with 2 units"; "auto-layout is disabled without joining arrows"; "choosing Tidy up runs the command and closes the popover".
- If the fallback path of 6.8 is used: `Shortcuts` test "lists the Arrange group" (or the equivalent registry test owned by 01).

### `packages/mcp/test/organize.test.ts`
- "aligns and distributes" (existing; must pass unchanged, including `/at least 3/`).
- "align skips locked shapes and reports them as skipped".
- "align skips bound arrows".
- "align moves a frame's children with it".
- "align measures a rotated shape by its rotated box".
- "align reparents a shape that leaves its frame".
- "tidy snaps shapes into a grid".
- "tidy honors cols and gap".
- "layout arranges a connected chain right and down".
- "layout resets bends and re-anchors arrow ends".
- "layout without arrows is invalid_input".
- "tidy and layout through organize_shapes return updated and skipped" (MCP client, same setup as the existing tool test in this file).
- "tidy and layout are reachable from scripts" (extend the existing script case).
- Parity: "app fixture parity" — a fixed fixture (5 stickies, one rotated geo, one frame with a child, 4 arrows) whose expected coordinates after `tidy` and after `layout right` are written as constants in **both** `commands.test.ts` and `organize.test.ts` (same numbers, comment pointing at each other).

## 10. Acceptance criteria

- [ ] `packages/schema/src/layout.ts` exists, is exported from the schema index, has no imports from `./index`, and has no dependencies.
- [ ] Align, distribute, tidy and auto-layout in the app and in MCP all take their numbers from `layout.ts`; no align/distribute math is left in `commands.ts` or `api.ts`.
- [ ] Selecting a flowchart with a marquee (arrows included) and aligning ignores the arrows; arrows stay bound.
- [ ] Tidy up on 2+ items produces a grid; the selection's top-left corner does not move; one undo restores everything.
- [ ] Auto-layout right/down on shapes joined by arrows produces non-overlapping layers; bends are 0; side-midpoint ends face the flow; one undo restores positions, bends, anchors and parents.
- [ ] Auto-layout with no joining arrows is disabled in menus and toasts on the key.
- [ ] Groups move as one block next to other items; a single selected group arranges its members.
- [ ] Shapes arranged into or out of a frame get the right `parentId`; dragging still reparents as before.
- [ ] ContextBar shows "Arrange" for 2+ selected shapes (not when all are locked); every entry works by mouse, touch and keyboard; disabled states are correct.
- [ ] Right-click "Arrange" submenu has Tidy up and Auto-layout right/down with shortcuts.
- [ ] Alt+Shift+T / L / K work; existing Alt and Shift shortcuts are unchanged; the shortcuts list shows an Arrange group.
- [ ] `organize_shapes` accepts `tidy` and `layout`; results include `skipped`; code mode has `board.tidy` and `board.layout`; `board.arrange`, `board.align`, `board.distribute` keep their signatures.
- [ ] The parity fixture gives the same coordinates in the web and MCP tests.
- [ ] No new dependency; no "miro" in names; icons are original.
- [ ] Landing page still does not load the canvas bundle.
- [ ] `npm run typecheck && npm test && npm run build` passes.

## 11. Risks

- **Layout quality on dense graphs.** No dummy nodes, so long edges can pass through nodes, and four barycenter sweeps will not remove every crossing. Mitigation: the no-overlap property test guards the hard failure; dagre (MIT) remains a drop-in fallback behind the same `layoutMoves` signature.
- **Behavior changes to shipped align/distribute**: stroke pad dropped from boxes, bound arrows ignored, groups as blocks, MCP skip-instead-of-throw. All are intended; the existing web and MCP tests pass unchanged, and the changes are listed in section 8 for the PR description.
- **Re-anchoring overrides a side the user chose** when it was a side midpoint. Limited to forward edges of an explicit Auto-layout, undoable in one step; collides with the in-flight "keep connection points fixed" work, handled by the single re-anchor loop and `resetRoutePatch` (section 5).
- **Keymap ownership race with plan 01** (both in W1). The fallback in 6.8 keeps this plan shippable alone; the marker comment tells 01 what to migrate.
- **ContextBar width**: one more button on an already full bar on small screens. Check at 360 px width; the bar already clamps to the viewport (`clampToView`), and the button can move into the "More" popover as a submenu row if it does not fit.
- **Large selections**: `arrangeInfo` scans all bindings; it runs only when the Arrange popover or context menu is open. `layoutMoves` is near-linear and iterative; `MAX_RECORDS` (20,000) bounds the input.
- **Two writes in one undo step** (`beginStep` + `merge`): relies on the same mechanism drags use; the one-undo tests cover it, including a remote write arriving between the two (not expected, both are synchronous).
- **Float drift between app and MCP**: both round moves to 2 decimals in `layout.ts`, and both build boxes from the same record fields; the parity fixture catches regressions. Shapes whose app box depends on text measurement (auto-size text) can still differ from MCP's stored `w`/`h` by design of those shapes.

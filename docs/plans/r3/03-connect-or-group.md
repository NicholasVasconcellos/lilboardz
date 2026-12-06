# R3 plan 03: Connect selected shapes (auto direction) + surface Group

Wave 1. Owner of: `facingSide` in `packages/schema`, the shared `newArrowProps` helper, the pure connect planner.
Research: `docs/plans/r3/research/connect-or-group.md`. Code refs below were checked against the repo on 2026-12-05 (line numbers drift; search by name).

## 1. Goal

Select two or more shapes and press `L` (or a Connect button) to join them with arrows that attach to the facing sides and point the right way, in one undo step.
Make the existing Group command visible next to it (context bar button, shortcut list). Same capability for agents through MCP.

### Key decisions for Nick

- Press `L`, or the new Connect button, with 2 or more shapes selected to join them with arrows. Nothing else changes about drawing arrows by hand.
- Direction follows the order you clicked the shapes (first to second). If you selected them by dragging a box, it goes left to right, or top to bottom when they are stacked. One click on "Reverse direction" flips it.
- With 3 or more shapes you get a chain (1 to 2 to 3), not a star from the first shape. A star can come later if you want it.
- Connecting two shapes that already have an arrow between them adds nothing; it selects the existing arrow and says "Already connected".
- Group is not rebuilt. It already works with Ctrl/Cmd+G; it now also has a button beside Connect and appears in the shortcut list.

## 2. Scope

In:
- `packages/schema/src/connect.ts`: `facingSide` (moved from MCP), `facingSides`, `orderNodes`, `planConnections`, `MAX_CONNECT_NODES`.
- Web: `connectShapes` / `canConnect` commands, `L` key, context bar "Connect" + "Group/Ungroup" buttons, right-click "Connect", shortcut list entries, toast.
- Web: `newArrowProps` helper; `quickCreate` and `ArrowCreateInteraction` switched to it (fixes the hard-coded black quick-create arrow).
- MCP: `connect_sequence` tool, `connectSequence` in BoardApi + codemode, `skipExisting` on `connect_shapes`; MCP `facingSide` replaced by the schema one.

Out (later):
- Star / fan-out connect (Shift+L).
- Making a reverse duplicate two-headed.
- "Floating" bindings that re-pick the side as shapes move (belongs to the elbow / fixed-connection-points thread).
- Any change to group semantics (nested groups, group includes arrows).
- Touch-specific gesture; touch uses the context bar button.

## 3. UX spec

### Eligibility

- A "node" is a selected shape whose type is not `arrow` and not `draw` (same rule as `Editor.bindableAt`, `editor.ts` ~l.2504). Selected arrows and pen strokes are ignored, not an error.
- Locked shapes can be connected (matches MCP; only a new arrow is written).
- Hidden shapes never reach the selection (`setSelection` filters `isHidden`).
- Groups: every `meta.groupId` among the selected nodes counts as ONE node, so "group then connect" does not wire a group's own members.
  - Exception: if collapsing leaves fewer than 2 nodes (the whole selection is one group), each member is its own node. `L` on a single group connects its members.
  - The group's position for ordering = center of the union box of its selected bindable members.
  - The arrow attaches to the group member whose center is nearest the center of the node at the other end of that arrow (tie: lower z).
- Frames: a frame is dropped from the node list when another selected node has `parentId === frame.id` (select-all inside a frame must not wire the frame to its children). A frame with no selected children is a normal node.
- Command is available when node count is 2..`MAX_CONNECT_NODES` (100) and `editor.tool === "select"` and no text is being edited.
- More than 100 nodes: do nothing, toast "Select up to 100 shapes to connect."

### Order (arrow direction)

1. `editor.selectionOrdered === true` (every unit was added by a click; owned by plan 02): click order = insertion order of `[...editor.selection]`; a group takes the position of its first member in that order.
2. Otherwise geometric reading order via `orderNodes`:
   - `spreadX = (maxCx - minCx) / avgW`, `spreadY = (maxCy - minCy) / avgH` over node centers and average node size (0 size counts as 1).
   - `spreadX >= spreadY`: sort by center x ascending, ties by center y, then id. Else sort by center y, ties by x, then id.
3. Pairs: consecutive nodes, `1→2, 2→3, …` (N-1 arrows).
4. Arrowheads come from `editor.styles.arrowheadStart/End` (default none / arrow), so the default points along the order.

### Sides

- For pair A→B: `start = facingSide(A.box, A.rotation, center(B))`, `end = facingSide(B.box, B.rotation, center(A))`.
- If both come out the same side (concentric or rotated overlap), `end = opposite(start)`.
- Both bindings: `isPrecise: true`, `normalizedAnchor = SIDE_ANCHORS[side]` (same as quick-create and MCP).

### Arrow style

- `kind`, `color`, `dash`, `size`, `arrowheadStart`, `arrowheadEnd` from `editor.styles` (what `ArrowCreateInteraction` uses today); `bend: 0`, `text: ""`.
- Arrow `x,y` = center of the start shape; `props.start = {0,0}`, `props.end = centerB - centerA` (as `quickCreate`).
- z-order: above everything (`indexAbove(n)`), one index per new arrow.
- `parentId`: default from `baseShape` (page). Do not parent connectors to frames.

### Duplicates

- A pair is "already connected" when some arrow has one binding on a shape of node A and the other on a shape of node B, in either direction (precise or legacy binding).
- Existing pairs are skipped. Never toggled, never reversed.
- Pairs inside the same run cannot duplicate (a chain visits each consecutive pair once).

### Result states

| Case | Board | Selection after | Toast |
|---|---|---|---|
| 2 nodes, new | 1 arrow + 2 bindings | the new arrow | none |
| N>2, all new | N-1 arrows | the new arrows | "Connected N shapes" |
| N>2, some existed | the missing arrows | the new arrows | "Connected N shapes" |
| nothing created (all existed) | unchanged, no undo step | the existing arrow(s) | "Already connected" |
| would pass `MAX_RECORDS` | unchanged | unchanged | "This board is full." |
| fewer than 2 nodes | unchanged | unchanged | none; `L` is not consumed |

- One undo step removes every arrow and binding from the run; redo restores them. Selection after undo is whatever the editor's undo already does.
- Selecting the arrows makes the arrow context bar appear (line kind, Reverse direction) so a wrong direction costs one click.

### Controls

- Key: plain `L` (no Ctrl/Cmd/Alt/Shift), matched on `e.key.toLowerCase() === "l"`, ignores `e.repeat`. Only consumed (`preventDefault`) when the command is available; otherwise it falls through (no tool uses `l` today). `Mod+Shift+L` stays Lock.
- Not active while typing: `onKeyDown` already returns for typing targets (`isTypingTarget`, `editor.ts` ~l.2346) and plain keys only fire on the canvas target; also guard `editor.textEditor.editingId`.
- Context bar: new group labelled "Connect and group", placed just before `CommonSection`:
  - "Connect · L" (label "Connect in order · L" when node count > 2). Shown only when the command is available.
  - "Group · ⌘G" / "Ctrl+G" when `selection.size >= 2` and not `isSingleGroup`; "Ungroup · ⌘⇧G" when `isSingleGroup`.
  - The group renders nothing when neither button applies. It shows for locked selections too (both actions are allowed on locked shapes).
- Right-click menu: "Connect" with keys `["L"]`, disabled when not available, directly above the Group entry (`ContextMenu.tsx` ~l.83).
- Shortcut list: "L — Connect selected shapes", "⌘G / ⌘⇧G — Group / ungroup" (via plan 01's keymap; see §5).

### Motion, touch, a11y

- No animation is added, so nothing to gate on reduced motion.
- Touch: the context bar button is the path (multi-select on touch is whatever plan 02 ships). Buttons use the existing `BarButton` size.
- A11y: buttons are `BarButton`s (aria-label = label, tooltip). The toast region already is `role="status" aria-live="polite"` (`App.tsx` ~l.369), so "Already connected" / "Connected N shapes" are announced. Keyboard users reach the buttons through the toolbar's existing roving focus.
- Focus stays on the canvas after the button click (`keepCanvasFocus` already on the bar).

## 4. Decisions on research open questions

1. Click order vs geometry: click order wins when known (`selectionOrdered`), else geometry. Recommended default taken.
2. N shapes: chain. Star is out of scope.
3. Key: `L`, fixed by the brief's cross-plan decisions. No "line" tool is planned on `L`.
4. Selection after connecting: the arrow(s). Group-after-connect is still one marquee away; reverse-after-connect is the more common follow-up.
5. Existing B→A: no-op (select it + toast). No two-headed toggle.
6. (New) Group handling: one node per group, attach to the nearest member; a lone group connects its members.
7. (New) `facingSide` signature in schema is geometry-only (`box, rotation, point`), so schema does not need MCP's `bounds()`; each caller supplies its own box.
8. (New) `newArrowProps` lives in the web engine (`engine/arrows.ts`), not in schema: it reads the editor's style state. MCP keeps theme defaults through its own `withThemeDefaults`.

## 5. Dependencies and conflict handling

- **01 shortcuts-reference (keymap owner).** Register action `arrange.connect` (`label: "Connect selected shapes"`, `group: "Arrange"`, `scope: "selection"`, `keys: ["l"]`, `when: "2 or more shapes selected"`) in `packages/schema/src/keymap.ts`, and make sure `arrange.group` / `arrange.ungroup` are listed.
  - If 01 has landed: add the entry and the handler in the editor's handler table; do NOT add a branch to `handleCommandKey`.
  - If 01 has not landed: add the branch to `handleCommandKey` (step 6.4) and the rows to `ui/Shortcuts.tsx` `GROUPS` "Edit" (`["L", "Connect selected shapes"]`, [`${mod} G`, "Group"], [`${mod} Shift G`, "Ungroup"]). Plan 01 then migrates them like every other key. Leave a `// R3-01: move to keymap` comment.
- **02 multi-select (owns `selectionOrdered`).** This plan only READS `editor.selectionOrdered: boolean`.
  - If 02 has not landed when this executes: add the minimal contract and nothing more, exactly:
    - `Editor.selectionOrdered = true` field next to `selection` (`editor.ts` ~l.168).
    - `setSelection(ids: Iterable<string>, opts?: { ordered?: boolean })`: set `this.selectionOrdered = opts?.ordered ?? false` BEFORE the equal-set early return; an empty or single-unit selection always sets `true`.
    - Click paths in `tools.ts` (~l.771-791: plain click on unit, shift-click append, shift-click toggle-off, locked click) pass `{ ordered: true }` for a plain click and `{ ordered: this/editor.selectionOrdered }` for append/remove (appending to an unordered selection stays unordered).
    - Marquee, `selectAll`, paste, duplicate, programmatic calls keep the default `false`.
  - If 02 landed with a different shape, adapt the single read in `connectShapes` and delete nothing of theirs.
- **08 fast-build / 10 arrow-add-shape** depend on this plan: they must import `newArrowProps` (web) and `facingSides` / `planConnections` (schema) and not re-implement them. 08 replaces `quickBox`; this plan does not touch it.
- **07 flow-playthrough** (`packages/schema/src/graph.ts`): no shared code needed now. The duplicate check here is a 10-line local scan inside `planConnections`; if 07's `connected()` exists at execution time, do not refactor to it.
- **Default styles (in flight) / 04 theme defaults.** `newArrowProps(styles, end)` is the single place new-arrow style is resolved in the web app. Whoever lands second rebases onto it: the resolver feeds `editor.styles` (or replaces the `styles` argument); no other call site builds arrow props.
- **Elbow segment drag / fixed connection points (in flight).** Touches `arrows.ts` and `elbow.ts`. This plan adds one exported function at the end of `arrows.ts` and does not edit routing. If that thread adds arrow props (e.g. `segments`) or a binding mode, its defaults go into `newArrowProps` / the binding built in `connectShapes`. If it adds its own "facing side" helper, it must use `facingSide` from schema.
- **Version history, audience features, toolbar customization:** no overlap (plain store writes; no toolbar button).

## 6. Implementation, step by step

Commit after each numbered step; each must pass `npm run typecheck && npm test`.

### 6.1 schema: `packages/schema/src/connect.ts` (new) + re-export

Pure, no DOM, no zod. Imports only `ConnectionSide`, `SIDE_ANCHORS` types/values from `./index` (if that creates an import cycle problem, move nothing: `index.ts` re-exports with `export * from "./connect";` at the bottom like the other modules, and `connect.ts` uses `import type` for the type and a local `OPPOSITE` map; it needs no runtime import from index).

```ts
export interface Pt { x: number; y: number }
export interface BoxLike { x: number; y: number; w: number; h: number }
/** One connectable thing: a shape, or a group collapsed to its union box. */
export interface ConnectNode { id: string; box: BoxLike; rotation?: number }
export interface ExistingLink { arrowId: string; from: string; to: string } // node ids
export interface PlannedLink { from: string; to: string; fromSide: ConnectionSide; toSide: ConnectionSide }
export interface ConnectPlan { create: PlannedLink[]; skipped: Array<{ from: string; to: string; existing: string }> }

export const MAX_CONNECT_NODES = 100;
export const OPPOSITE_SIDE: Readonly<Record<ConnectionSide, ConnectionSide>>;

/** The side of a box (rotated by `rotation` around its center) that faces page point `p`. */
export function facingSide(box: BoxLike, rotation: number, p: Pt): ConnectionSide;
/** Facing sides for a link a -> b; never the same side on both ends. */
export function facingSides(a: ConnectNode, b: ConnectNode): { from: ConnectionSide; to: ConnectionSide };
/** Reading order: left-to-right when the nodes spread wider than tall (relative to their size), else top-to-bottom. */
export function orderNodes<T extends ConnectNode>(nodes: readonly T[]): T[];
/** Chain nodes in the given order, skipping pairs already linked in either direction. */
export function planConnections(ordered: readonly ConnectNode[], existing: readonly ExistingLink[]): ConnectPlan;
```

- `facingSide` body = the current MCP one (`packages/mcp/src/board/store.ts` ~l.387-398) with `center` computed as `box.x + box.w/2, box.y + box.h/2` and `bounds(s)` replaced by `box`. Keep the aspect normalisation, the `>=` tie rule (`|nx| >= |ny|` → horizontal; `nx >= 0` → right; `ny >= 0` → bottom) and the comment.
- `facingSides`: `from = facingSide(a.box, a.rotation ?? 0, center(b.box))`, `to = facingSide(b.box, b.rotation ?? 0, center(a.box))`; `if (to === from) to = OPPOSITE_SIDE[from]`.
- `orderNodes`: as §3 "Order"; returns a new array; stable for equal keys (final tie on `id` string compare).
- `planConnections`: for `i in 0..n-2`: `a = ordered[i]`, `b = ordered[i+1]`; skip when `a.id === b.id`; look up `existing` where `{from,to}` is `{a,b}` or `{b,a}` → push to `skipped` with that `arrowId`; else push `{from: a.id, to: b.id, ...facingSides(a,b)}`. Build a `Map<string, string>` keyed by `min(id)|max(id)` once.
- `packages/schema/src/index.ts`: add `export * from "./connect";` (place it with the other module re-exports; check how `elbow.ts` is re-exported and copy that).

### 6.2 MCP: use the schema `facingSide`

`packages/mcp/src/board/store.ts`:
- Delete the local `facingSide` (l.386-398). Import `facingSide` from `@open-board/schema` (extend the import at l.8).
- In `resolveAnchor` (l.381): `const target = 'type' in other ? center(other as ShapeRecord) : other; return { ...SIDE_ANCHORS[facingSide(bounds(s), s.rotation || 0, target)] };`
- Grep `packages/mcp` for other `facingSide` users (none found today besides store.ts) and for re-exports in `src/schema.ts` / `src/index.ts`.
- Existing `test/connections.test.ts` must pass unchanged (behaviour identical; the only numeric difference is that the box center is no longer clamped to `WORLD_LIMIT`, which cannot change a side).

### 6.3 web: `newArrowProps` + adopt it

`apps/web/src/app/engine/arrows.ts` (append; no routing code touched):

```ts
/** Style a new arrow takes from the session's current styles. One place, so defaults plug in here. */
export type ArrowStyleSource = Pick<ArrowProps, "color" | "dash" | "size" | "kind" | "arrowheadStart" | "arrowheadEnd">;
/** Props for a new arrow from its own origin to `end` (relative to the arrow's x,y). */
export function newArrowProps(styles: ArrowStyleSource, end: Vec): ShapeOf<"arrow">["props"] {
  return {
    start: { x: 0, y: 0 }, end: { x: end.x, y: end.y }, bend: 0,
    color: styles.color, dash: styles.dash, size: styles.size, kind: styles.kind,
    arrowheadStart: styles.arrowheadStart, arrowheadEnd: styles.arrowheadEnd, text: "",
  };
}
```

- Type it structurally so `arrows.ts` does not import from `editor.ts`. `Editor.styles` (`Styles`, `editor.ts` l.54) is assignable. If the `Pick` on the zod type is awkward, declare the six fields by hand using the schema's exported `ArrowKind` / `Arrowhead` and the color/dash/size types.
- `engine/tools.ts` `ArrowCreateInteraction.create` (~l.429-441): replace the inline props with `props: newArrowProps(styles, { x: endPage.x - p.x, y: endPage.y - p.y })`. No behaviour change.
- `engine/editor.ts` `quickCreate` (~l.1004-1011): replace the hard-coded props with `props: newArrowProps(this.styles, { x: b.x - a.x, y: b.y - a.y })`. This is the fix: quick-create arrows now follow the current line kind, color, dash, size and heads. Import `newArrowProps` in the existing `./arrows` import (l.17).
- Check `editor.test.ts` quick-create tests: default `styles` is black/solid/m/straight/none/arrow, so existing assertions hold; the arrow now also carries `kind: "straight"` (update any strict `toEqual` on arrow props).

### 6.4 web: connect command

`apps/web/src/app/engine/commands.ts`, new section "Connect" right after the Groups section (after `ungroup`, ~l.67).

```ts
/** Selected shapes an arrow can attach to, with groups collapsed to one node. */
export function connectNodes(editor: Editor): Array<ConnectNode & { members: ShapeRecord[] }>;
export function canConnect(editor: Editor): boolean; // tool === "select", not editing text, 2..MAX_CONNECT_NODES nodes
/** Join the selected shapes with arrows. Returns the ids of the arrows created. */
export function connectShapes(editor: Editor): string[];
```

`connectNodes`:
1. `ids = [...editor.selection]` (insertion order; do NOT use `selectedShapes()`, it sorts by z).
2. Map to records; keep `s.type !== "arrow" && s.type !== "draw"`.
3. Drop frames that are the `parentId` of another kept shape.
4. Bucket by `groupIdOf(s)`; ungrouped shapes are their own bucket, keyed by shape id; group buckets keyed by `group:<groupId>`; bucket order = first appearance.
5. If there is exactly 1 bucket and it is a group with >= 2 members: return one node per member instead.
6. Node `box`: single member → `editor.geom(s).box`, `rotation: editor.geom(s).rotation`; group → `unionBoxes(member boxes)`, `rotation: 0`.

`connectShapes`:
1. `if (!canConnect(editor))`: if node count > `MAX_CONNECT_NODES` toast "Select up to 100 shapes to connect."; return `[]`.
2. `nodes = connectNodes(editor)`; `ordered = editor.selectionOrdered ? nodes : orderNodes(nodes)`.
3. `existing`: build `shapeId → nodeId` map from `members`; group `editor.store.bindings()` by `fromId`; for each arrow with both a `start` and an `end` binding whose targets map to two different nodes, push `{ arrowId, from, to }`.
4. `plan = planConnections(ordered, existing)`.
5. If `plan.create.length === 0`: `editor.setSelection(plan.skipped.map((s) => s.existing))`; `editor.toast("Already connected")`; return `[]`. (No `beginStep`, so no empty undo entry.)
6. Cap check: `editor.store.size + plan.create.length * 3 > MAX_RECORDS` → `editor.toast("This board is full.")`; return `[]`. (`store.size` exists, `store.ts` l.133; `MAX_RECORDS` from `@open-board/schema`.)
7. For each planned link pick the attach shapes: for a single-member node, that member; for a group node, the member whose box center is nearest the other node's box center (tie: lower z via `editor.sortByZ` order). Recompute sides for the chosen members with `facingSides({id, box: geom.box, rotation: geom.rotation}, …)` when either end is a group (the plan's sides were for union boxes); for plain nodes use the plan's sides.
8. `indexes = editor.indexAbove(plan.create.length)`. For link `i`: `a = boxCenter(geom(from).box)`, `b = boxCenter(geom(to).box)`; arrow = `{ ...editor.baseShape(a.x, a.y, indexes[i]), type: "arrow", props: newArrowProps(editor.styles, { x: b.x - a.x, y: b.y - a.y }) }`; bindings = `editor.makeBinding(arrow.id, "start", from.id, SIDE_ANCHORS[fromSide])` and `("end", to.id, SIDE_ANCHORS[toSide])`.
9. Write once: `const step = editor.store.beginStep(); editor.store.transact(() => { editor.store.put(arrows); editor.store.put(bindings); }, { merge: step });` (same pattern as `quickCreate`, `editor.ts` ~l.1012-1020: arrows before bindings).
10. `editor.setSelection(arrows.map((a) => a.id))`; if `ordered.length > 2` toast `Connected ${ordered.length} shapes`; `editor.emitUi()`; return ids.

Key (only if plan 01's keymap is not in the tree, see §5): in `handleCommandKey`, right after the `if (mod) { … }` block (~l.553):

```ts
// R3-01: move to keymap
if (!e.altKey && !e.shiftKey && !e.repeat && e.key.toLowerCase() === "l") return canConnect(editor) ? run(() => connectShapes(editor)) : false;
```

With the keymap: handler `"arrange.connect": () => connectShapes(editor)` with `enabled: () => canConnect(editor)`.

Check that `makeBinding`, `baseShape`, `indexAbove`, `geom`, `sortByZ`, `toast` are public on `Editor` (makeBinding, baseShape, toast, geom are; if `indexAbove`/`sortByZ` are private, drop the modifier rather than duplicating them).

### 6.5 web UI

- `ui/contextbar/icons.tsx`: add to `P` (24-box, stroke icons, original glyphs; tune by eye):
  - `connect`: `<><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="5.5" r="2.5" /><path d="M7.5 16.5l8-8M11 8.5h4.5V13" /></>`
  - `group`: `<><path d="M4 4h16v16H4z" strokeDasharray="2 3" /><path d="M7.5 7.5h5v5h-5zM11.5 11.5h5v5h-5z" /></>`
  - `ungroup`: `<path d="M4 4h7v7H4zM13 13h7v7h-7z" />`
- `ui/contextbar/sections/ConnectSection.tsx` (new), modelled on `CommonSection.tsx`:

```tsx
export function ConnectSection({ editor }: SectionProps) {
  const nodes = cmd.connectNodes(editor).length;
  const connect = cmd.canConnect(editor);
  const single = cmd.isSingleGroup(editor);
  const groupable = editor.selection.size >= 2;
  if (!connect && !groupable) return null;
  return (
    <BarGroup label="Connect and group">
      {connect && <BarButton label={nodes > 2 ? "Connect in order · L" : "Connect · L"} onClick={() => cmd.connectShapes(editor)}><CbIcon name="connect" /></BarButton>}
      {groupable && (single
        ? <BarButton label={`Ungroup · ${mod}${shift}G`} onClick={() => cmd.ungroup(editor)}><CbIcon name="ungroup" /></BarButton>
        : <BarButton label={`Group · ${mod}G`} onClick={() => cmd.group(editor)}><CbIcon name="group" /></BarButton>)}
    </BarGroup>
  );
}
```
  Use `cmd.shortcutLabel(["mod","G"])` (the label helper at `commands.ts` ~l.505-523; check its exported name) or plan 01's `formatChord` instead of hand-built strings.
- `ui/contextbar/ContextBar.tsx` (~l.167): `if (editor.selection.size >= 2) sections.push(<ConnectSection key="connect" editor={editor} sel={sel} />);` immediately before the `CommonSection` push. Not gated by `has()` (works for locked). If `ContextBar` separates sections with dividers based on array entries, guard the push with `cmd.canConnect(editor) || editor.selection.size >= 2` so no empty section is pushed.
- `ui/ContextMenu.tsx` (~l.83): before the `isSingleGroup` branch: `entries.push({ label: "Connect", keys: ["L"], disabled: !cmd.canConnect(editor), run: () => cmd.connectShapes(editor) });`
- `ui/Shortcuts.tsx`: rows per §5 if plan 01 has not replaced this file.

### 6.6 MCP: `connectSequence` + `connect_sequence` + `skipExisting`

`packages/mcp/src/board/api.ts` (next to `connect`, ~l.385):

```ts
/** Chain shapes with bound arrows: ids[0] -> ids[1] -> …; pairs already linked (either way) are skipped. */
connectSequence(ids: string[], opts: { order?: 'given' | 'auto'; skipExisting?: boolean; props?: Record<string, unknown> } = {}):
  { arrows: string[]; skipped: Array<{ from: string; to: string; existing: string }> }
```
- `list = this.uniqueIds(ids, 2)`; more than `MAX_CONNECT_NODES` → `invalid_input` ("at most 100 shapes"). Any id whose type is `arrow` or `draw` → `invalid_input` ("<id> is a <type>; arrows attach to shapes"). No group collapsing in MCP: the agent passes explicit ids.
- `nodes = list.map((id) => { const s = this.get(id); return { id, box: bounds(s), rotation: s.rotation || 0 }; })`; `ordered = opts.order === 'auto' ? orderNodes(nodes) : nodes`; bad `order` value → `invalid_input`.
- `existing` = from `this.connections()`-style scan of `this.store.bindings()` (do not call `connections()`, it is capped at `maxFind`): arrows with both ends on ids in the list. When `opts.skipExisting === false`, pass `[]`.
- `plan = planConnections(ordered, existing)`.
- Before writing: `this.spend(plan.create.length)`; capacity check for `plan.create.length * 3` records up front so the call is all-or-nothing. `store.connect` only checks `+3` per call (`store.ts` l.291); add `BoardStore.assertRoom(n: number)` (throws the same `limit_exceeded` message) and call it once.
- For each link: `this.store.connect(from, to, opts.props ?? {}, { from: fromSide, to: toSide })`; add ids to `this.changed`. Check how `api.connect`/`api.create` apply `withThemeDefaults` to arrows and do the same so sequence arrows look like `connect` arrows.
- `connect(fromId, toId, props, ends, opts?: { skipExisting?: boolean })`: when `skipExisting` and an arrow already links the two (either direction), return the existing id without spending. Keep the return type `string`; the tool reports `existing: true`.

`packages/mcp/src/tools.ts`:
- New tool after `connect_shapes` (~l.358):
  - name `connect_sequence`, title "Connect shapes in sequence".
  - description: "Chain 2-100 shapes with bound connector arrows: ids[0] -> ids[1] -> … Each end attaches at the side midpoint facing the next shape. order: given (default) or auto (reading order: left-to-right, or top-to-bottom when stacked). Pairs that already have a connector in either direction are skipped unless skipExisting is false. Optional props apply to every arrow (same as connect_shapes). Returns the new arrow ids and the skipped pairs."
  - `inputSchema: z.object({ boardId, ids: z.array(z.string()).min(2).max(100), order: z.enum(['given','auto']).optional(), skipExisting: z.boolean().optional(), props: z.record(z.string(), z.unknown()).optional() })`
  - same `scopeChallenge` / annotations as `connect_shapes`; handler `svc.write(p, boardId, (api) => api.connectSequence(ids, { order, skipExisting, props }))` → `ok(result)`.
- `connect_shapes`: add `skipExisting: z.boolean().optional()` to the schema and one sentence to the description ("skipExisting: true returns the existing connector instead of adding a second one"); result `ok({ id, existing })` where `existing` is only present when true.
- `packages/mcp/src/codemode/host.ts` (~l.35): add `connectSequence: (ids, o) => api.connectSequence(ids as string[], o as never)`; follow the existing arg-validation style there. Update `connect` passthrough for the 5th arg.
- `packages/mcp/src/codemode/typings.ts` (after `connect`, ~l.40):
  `connectSequence(ids:string[],o?:{order?:'given'|'auto',skipExisting?:boolean,props?:object}): {arrows:string[],skipped:{from,to,existing}[]}; // chain a->b->c; 'auto' = reading order; already-linked pairs skipped`
  and extend `connect(...)`'s signature comment with `o?:{skipExisting?:boolean}`.
- `packages/mcp/README.md`: add `connect_sequence` to the tool list. Grep tests for hard-coded tool counts / tool-name lists (`http.test.ts`, `collab.test.ts`, `service.test.ts`) and update.

## 7. Schema / data changes

- No record schema change. New arrows and bindings use existing `ArrowProps` / `BindingRecord` fields only. No `SCHEMA_VERSION` bump, no migration.
- New pure exports from `@open-board/schema`: `facingSide`, `facingSides`, `orderNodes`, `planConnections`, `OPPOSITE_SIDE`, `MAX_CONNECT_NODES`, and the `ConnectNode` / `ExistingLink` / `PlannedLink` / `ConnectPlan` / `BoxLike` types.
- Back-compat: old clients render the new arrows like any quick-create arrow. `facingSide` moves packages with a new signature; the only caller was MCP `resolveAnchor`.
- Caps: writes stay within `MAX_RECORDS` (pre-check); the doc itself is unaffected by the caps as per CLAUDE.md.

## 8. MCP parity

| App | MCP |
|---|---|
| Connect 2 selected | `connect_shapes` (exists) + new `skipExisting` |
| Connect N in order / auto order | new `connect_sequence` (`order: given | auto`), `board.connectSequence` in codemode |
| Skip duplicates | `skipExisting` (default true on sequence, false on `connect_shapes` for back-compat) |
| Reverse | `reverse` (exists) |
| Group / ungroup | `arrange_shapes` group/ungroup, `board.group/ungroup/groupMembers` (exist; no change) |
| Selection, click order, toast, context bar | N/A for agents: ids are passed explicitly in the order wanted |

Shared code: MCP and app both call `facingSide`/`facingSides`, `orderNodes`, `planConnections` from schema, so sides, order and duplicate rules cannot drift.

## 9. Tests

`packages/schema/src/connect.test.ts` (new):
- `facingSide: point right of a square faces right; left, top, bottom likewise`
- `facingSide: wide box only faces sideways when the point is really to its side` (aspect normalisation)
- `facingSide: follows the shape's rotation` (90° rotated box, point to the right → `top` or `bottom` per the sign convention; pin the current MCP result)
- `facingSide: zero-size box does not divide by zero`
- `facingSides: side-by-side gives right/left; stacked gives bottom/top; diagonal gives a perpendicular pair`
- `facingSides: concentric boxes never return the same side twice`
- `orderNodes: a row sorts left to right; a column top to bottom`
- `orderNodes: diagonal uses the wider spread relative to node size; ties break on the other axis then id`
- `orderNodes: does not mutate its input`
- `planConnections: 3 nodes make 2 links in order`
- `planConnections: skips a pair linked in either direction and reports the existing arrow`
- `planConnections: fewer than 2 nodes gives an empty plan`

`apps/web/src/app/engine/arrows.test.ts`:
- `newArrowProps: takes kind, color, dash, size and heads from styles; bend 0, empty text, start at origin`
- `facing-side bindings on an elbow resolve to a route with no backtracking` (side-by-side → right/left; assert `resolveArrowEnds` `da/db` are opposite and the elbow route has 2 or 4 points)

`apps/web/src/app/engine/editor.test.ts`:
- `quickCreate arrow follows the current styles` (set `styles.kind = "elbow"`, `styles.color` non-black → arrow props match)

`apps/web/src/app/engine/commands.test.ts`, `describe("connect")` (reuse `mk()` / `sticky()`):
- `two shapes side by side: one arrow, bindings right -> left, both precise`
- `two stacked shapes: bindings bottom -> top`
- `click order wins when selectionOrdered is true (right shape clicked first points right-to-left)`
- `unordered selection uses reading order`
- `three shapes make a chain of two arrows, each with two bindings`
- `existing A->B is skipped: nothing written, existing arrow selected, toast "Already connected"`
- `existing B->A is skipped the same way`
- `chain with one existing pair creates only the missing arrow`
- `arrows and draw shapes in the selection are ignored`
- `a group counts as one node and attaches at its nearest member`
- `a single selected group connects its members`
- `a frame is skipped when its children are selected`
- `locked shapes can be connected`
- `one undo removes all arrows and bindings; redo restores them`
- `arrow uses editor.styles (kind elbow, dashed, color)`
- `new arrows are selected afterwards`
- `canConnect is false with one shape, with tool != select, while editing text, and above MAX_CONNECT_NODES`
- `L runs connect with 2 shapes; L is not handled with 1 shape; Mod+Shift+L still locks; Shift+L and Alt+L are not connect` (dispatch `KeyboardEvent`s through `cmd.handleCommandKey`, or through the keymap dispatcher if plan 01 landed)
- `refuses and toasts when the board would pass MAX_RECORDS` (stub `store.size` or fill near the cap)

`apps/web/src/app/ui/contextbar/ConnectSection.test.tsx` (new; harness copied from `Stepper.test.tsx`: `createRoot` + `act`, real `Editor` via the `mk()` pattern):
- `shows Connect and Group for two shapes`
- `label reads "Connect in order" for three`
- `shows Ungroup instead of Group when the selection is one group`
- `hides Connect when only arrows plus one shape are selected; still shows Group`
- `clicking Connect creates an arrow`

`packages/mcp/test/connections.test.ts`:
- `connect() still picks facing sides (schema facingSide)` (existing test, unchanged, must pass)
- `connectSequence chains ids in the given order`
- `connectSequence order:auto uses reading order`
- `connectSequence skips pairs already connected either way and reports them`
- `connectSequence with skipExisting:false adds a second connector`
- `connectSequence rejects fewer than 2 ids, unknown ids, more than 100, arrows and draw shapes`
- `connectSequence is all-or-nothing at the record limit (limit_exceeded, nothing written)`
- `connect with skipExisting returns the existing id`
- `connect_sequence tool round-trip over the MCP client` (pattern: existing tool tests using `buildServer` + `InMemoryTransport`)

`packages/mcp/test/sandbox.test.ts`:
- `board.connectSequence is callable from code mode`

## 10. Acceptance criteria

- [ ] Selecting 2 shapes and pressing `L` adds one arrow attached at the facing side midpoints, pointing first-clicked → second-clicked; the arrow is selected.
- [ ] Marquee-selected shapes connect left→right (or top→bottom when stacked).
- [ ] 3+ shapes produce a chain; one undo removes it all.
- [ ] Pressing `L` again on the same pair adds nothing, selects the existing arrow and announces "Already connected".
- [ ] `L` does nothing (and is not swallowed) with fewer than 2 connectable shapes, while typing, or with another tool active. `Mod+Shift+L` still locks.
- [ ] Context bar shows Connect and Group/Ungroup for multi-selections; right-click menu has Connect; shortcut list shows `L` and Group/Ungroup.
- [ ] Quick-create (the dot on a shape) arrows now use the current line style instead of always black/straight.
- [ ] `facingSide` exists only in `packages/schema`; MCP imports it; `grep -rn "function facingSide" packages apps` shows one hit.
- [ ] Arrow props for new arrows are built only by `newArrowProps` in the web app (`grep -n "arrowheadEnd: \"arrow\"" apps/web/src/app/engine` shows no hard-coded creator).
- [ ] MCP: `connect_sequence` works with given and auto order, skips duplicates, is atomic at the cap; `connect_shapes` accepts `skipExisting`; codemode typings and README updated.
- [ ] No new dependency, no `innerHTML`, no new origin, name "miro" nowhere.
- [ ] `npm run typecheck && npm test && npm run build` pass.

## 11. Risks

- **Plan 02 not landed / different `selectionOrdered` shape.** Mitigated by the exact fallback contract in §5; the read is one line.
- **Plan 01 not landed.** The key goes in `handleCommandKey` with a marker comment; 01 migrates it. Risk of a double handler if both land carelessly: acceptance grep for `"l"` handlers after merge.
- **Wrong direction guess for marquee selections** (e.g. right-to-left flows). Accepted: arrows end up selected with Reverse one click away; click order is exact.
- **Group attach choice** (nearest member) may surprise when a group has a visible container shape. Accepted for R3; revisit if groups get a real container.
- **Large chains** write up to 99 arrows + 198 bindings in one transaction. Bounded by `MAX_CONNECT_NODES` and the `MAX_RECORDS` pre-check.
- **`L` on non-QWERTY layouts** is matched by `e.key`, so it follows the printed letter; consistent with the tool keys.
- **Elbow thread merge conflicts** in `arrows.ts`: limited to an appended function. If that thread adds required arrow props, `newArrowProps` must be updated in the same merge or new arrows fail `parseRecord`.
- **Quick-create style change is user-visible** (arrows stop being always black). Intended and called out in the cross-plan decisions; mention in release notes.
- **MCP `facingSide` signature change** breaks any out-of-tree importer of `packages/mcp/src/board/store.ts`. None in the repo.

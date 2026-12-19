# R3 research: Connect selected shapes (auto direction) + Group

Ask (Nick): "Selecting/clicking two nodes lets you connect them (figures out arrow direction); could also group."

## 1. Competitors

| Product | Connect existing selected shapes? | Direction |
|---|---|---|
| Miro | No command. You drag from a connection dot. "Bulk connect" is an open idea with no staff reply ([idea 1051](https://community.miro.com/ideas/quickly-connect-many-connection-lines-between-shapes-1051)). | n/a |
| Lucidchart | No. Support says auto-connecting multiple shapes "is not currently supported" ([thread 2658](https://community.lucid.co/product-questions-3/auto-connect-multiple-shapes-2658)). | n/a |
| draw.io | No command for an existing pair. Its hover arrows and Alt+Shift+Arrow clone the shape and connect the clone. Clicking a blue arrow when a shape already sits in that direction connects the two ([docs](https://www.drawio.com/docs/manual/connectors/connect-shapes/)). | From the arrow you click or the key you press |
| Visio | Yes. The "Connect Shapes" command chains shapes **in the order you selected them** ([MS support](https://support.microsoft.com/en-us/visio/add-connectors-between-visio-shapes)). | Selection order |
| Apple Freeform / Keynote | Yes. Select 2 items, then right-click "Add Connection Line" or Insert > Connection Line. Keynote also has an optional "Connect" toolbar button ([Freeform](https://support.apple.com/en-ae/guide/freeform/frfm1e6c3d3e/mac), [Keynote](https://support.apple.com/en-gw/guide/keynote/tan411206157/mac)). | Not documented. Only 2 items. |
| Whimsical / FigJam / Excalidraw | Found nothing documented. Connections are drawn by dragging. | n/a |

Takeaway: of the whiteboard tools checked, none connects a selection of existing shapes. Office-style apps do: Visio chains N shapes in selection order, and Apple's apps connect exactly 2. This is a cheap way to stand out. Grouping already exists everywhere as Mod+G.

## 2. What the repo has today

- **Group already exists.** `group`/`ungroup` live at `apps/web/src/app/engine/commands.ts:56-67` and are stored as `meta.groupId`. Mod+G / Mod+Shift+G are at `commands.ts:544`. The right-click menu has them at `ui/ContextMenu.tsx:83-86`. Click expansion is in `engine/tools.ts:771`. Tests are at `commands.test.ts:42`. **The context bar has no Group button**, and `ui/Shortcuts.tsx:11-16` doesn't list Group. So "or group" means making the existing command visible, not building one.
- **Creating a bound arrow.** `Editor.quickCreate` (`engine/editor.ts:988-1027`) builds an arrow plus two `makeBinding` records (`editor.ts:2509`, `isPrecise: true`) at `EDGE_MIDPOINTS[dir]` and the opposite side, in one undo step (`beginStep` + `transact({merge})`). Its arrow style is **hard-coded** (black/solid/m). `ArrowCreateInteraction.create` (`engine/tools.ts:429-447`) uses `editor.styles` (`kind`, color, dash, size, heads), and that is the right source.
- **Side and anchor geometry.** `SIDE_ANCHORS` / `CONNECTION_SIDES` are in `packages/schema/src/index.ts:221-227`. `contactWithNormal` and `resolveArrowEnds` (`engine/arrows.ts:59,158`) turn anchors into contact points plus a cardinal `da`/`db`. `elbowLayout` (`packages/schema/src/elbow.ts`) routes from those: opposite sides give a Z route, perpendicular sides an L, and same-facing sides a U. `midpointAnchorNear` (`arrows.ts:107`) picks the side nearest a point.
- **The "auto side" heuristic already exists, but only in MCP:** `facingSide(s, p)` at `packages/mcp/src/board/store.ts:387` is aspect-normalized and rotation-aware. It is used by `resolveAnchor(..., 'auto')` (`store.ts:373`) and `store.connect` (`store.ts:285-303`).
- **Which shapes can be bound:** anything except `arrow` and `draw` (`editor.ts:2504`).
- **Selection order.** `editor.selection` is a `Set` (`editor.ts:168`), so it keeps insertion order. Shift-click appends (`tools.ts:774`), which makes click order recoverable today. A marquee adds shapes in spatial-index order (`tools.ts:578`), and select-all uses store order, so neither order means anything. `selectedShapes()` sorts by z (`editor.ts:830`), so use `[...editor.selection]` when you need click order. `setSelection` returns early when the set is equal but reordered (`editor.ts:1485`), which is harmless here.
- **Reverse already exists:** `editor.reverseArrows()` (`editor.ts:1550`) is the "Reverse direction" button (`contextbar/sections/ArrowSection.tsx:75`).
- **Context bar** sections are chosen at `ui/contextbar/ContextBar.tsx:159-168`, and `CommonSection` is always last.
- **Keys.** The plain single-letter tool keys at `editor.ts:2449-2452` are v h n t r o d a p e f c, plus S (shapes panel). Shift+C is a comment (`Comments.tsx:424`) and Mod+Shift+L is lock. **Plain `L` is free.**

## 3. Proposed behaviour

**Eligible:** the selection has at least 2 shapes that can be bound (not arrow or draw). Arrows in the selection are ignored. Each group counts as one node, its top-left member by z or position, so that grouping and then connecting doesn't wire up a group's own members. Locked shapes can be connected, the same as with MCP.

**Order (direction):**
1. If every selected node was added by a click (shift-click, or Ctrl-click from the multi-select thread), use **click order**, as Visio does. Two shapes: first → second. N shapes: a chain 1→2→…→N.
2. Otherwise (marquee, select-all, mixed) use **geometric reading order**. Look at the selection's bounding box. If it is wider than tall (normalized by the average node size), sort by center x (left→right). If not, sort by center y (top→bottom). Break ties on the other axis.
3. Arrowheads are `styles.arrowheadStart/End`, so the default "→" points along that order. If the result is wrong, the user presses Reverse (it already exists), which costs one click.

Tracking click order needs a small editor flag: `selectionOrdered: boolean`. It is set true by click and toggle paths (`tools.ts:774,788`) and false by marquee, select-all, paste and duplicate. This could be a `setSelection(ids, { ordered })` option. The Ctrl-click multi-select thread will touch the same code, so build it once and share it.

**Sides:** move `facingSide` into `packages/schema` (e.g. `src/connect.ts`, exported next to `SIDE_ANCHORS`) and call it from both the app and MCP. For A→B: `start = facingSide(A, center(B))` and `end = facingSide(B, center(A))`. Both bindings use `isPrecise: true` at side midpoints, the same as quickCreate and MCP. Aligned shapes then get opposite sides (a clean straight line or Z elbow), and diagonal ones get an L. One fix to include: if the two sides come out the same (shapes overlapping), use the opposite of the start side for the end.

**Arrow style:** `kind`, color, dash, size and heads come from `editor.styles`, exactly as in `ArrowCreateInteraction`. Put this in a shared `editor.newArrowProps(start, end)` and switch quickCreate to it as well. That fixes the hard-coded style and gives the default-styles thread a single place to hook into. The arrow's x/y is A's center and its points are box centers, like quickCreate, with `bend: 0`.

**Duplicates:** before creating A→B, scan `store.bindings()` for an arrow whose start is on A and end is on B, either way round.
- A→B exists: no-op for that pair.
- B→A exists: also a no-op. Don't toggle; Reverse is the explicit action.
- With 2 shapes and nothing created: select the existing arrow and show the toast "Already connected", so Reverse is one click away.
- With a chain: skip existing pairs and still create the rest.

**After running:** one undo step. Select the created arrow(s) so the arrow bar appears, with kind and Reverse right there.

**Group:** no change to the semantics. Surface it in the UI (see §4). Optional extra: "Connect" leaves the shapes ungrouped, and Group never includes the connecting arrows. Bound arrows follow anyway.

## 4. UI

- **Context bar:** add a new `ConnectSection` (or put it in CommonSection) shown when 2 or more shapes are eligible and the tool is select.
  - Button "Connect · L", with a new `connect` CbIcon (an original glyph: two dots with an arrow). For more than 2 nodes the label is "Connect in order · L".
  - Button "Group · Mod+G", or "Ungroup" when `isSingleGroup`.
  - Insert at `ContextBar.tsx:167`, just before CommonSection.
- **Right-click menu:** add "Connect" (keys `["L"]`, disabled when fewer than 2 are eligible) next to Group at `ContextMenu.tsx:84`.
- **Shortcut:** plain **L** ("line"). It does nothing unless 2 or more are eligible, so it never switches tools. Mod+L is the browser address bar, so avoid it. Add L and Mod+G / Mod+Shift+G to `Shortcuts.tsx` under "Edit". The controls reference and tutorial threads should list both.
- **Accessibility:** the buttons use the existing `BarButton` labels. The toast goes through the existing live region, if there is one.

## 5. Integration points

| What | Where |
|---|---|
| `connectShapes(editor, ids?)` command + `connectPairs` pure planner (order, sides, dedupe) | new section in `engine/commands.ts` (next to groups, l.20-67); key in `handleCommandKey` l.529+ (plain `KeyL` path needs `!mod && !alt && !shift`) |
| Shared arrow props / binding creation | `editor.ts:988-1027` (refactor quickCreate), `editor.ts:2509` makeBinding, `tools.ts:429-439` |
| `facingSide`, `orderNodes` (geometric) | `packages/schema/src/connect.ts` (new), re-export in `index.ts`; delete copy at `mcp/src/board/store.ts:387` |
| Click-order flag | `editor.ts:168,1480`; `tools.ts:774,780,788` |
| UI | `ContextBar.tsx:159-168`, `contextbar/icons.tsx`, `ContextMenu.tsx:83-86`, `Shortcuts.tsx:11-16` |

## 6. MCP parity

- `connect_shapes(fromId, toId, fromSide/toSide = auto)` already exists (`mcp/src/tools.ts:349-358`, `board/api.ts:385`, `store.ts:285`), with tests in `mcp/test/connections.test.ts:14-34`. It has **no duplicate check**, and it uses MCP's own default style (theme defaults via `withThemeDefaults`, `api.ts:22`).
- Grouping is already there: `arrange_shapes` action `group`/`ungroup` (`tools.ts:390-411`, `api.ts:469`).
- **Add a new tool `connect_sequence`:** `{ boardId, ids: string[] (2..100), order?: 'given'|'auto' (default 'given'), skipExisting?: boolean (default true), props? }`. It returns `{ arrows: string[], skipped: [{from,to,existing}] }`. `'auto'` uses the same `orderNodes` from schema as the app. It builds on `api.connect` per pair, inside one write or transaction.
- **Optionally add `skipExisting` to `connect_shapes`.** Default false for back-compat. When true it returns the existing id.
- **Codemode:** add `connectSequence(ids, opts)` to `mcp/src/codemode/typings.ts:40`.

## 7. Tests

- **schema `connect.test.ts`:**
  - `facingSide`: wide and tall boxes, rotation.
  - `orderNodes`: horizontal row, vertical column, diagonal, ties.
  - The same-side fallback for overlapping shapes.
- **`commands.test.ts` (connect):**
  - Two shapes side by side give a right→left binding pair; stacked shapes give bottom→top.
  - Click order is respected; with a marquee the geometric order wins.
  - Three shapes make 2 arrows in a chain.
  - An existing A→B or B→A is skipped, and the existing arrow is selected.
  - Arrows and draw shapes are filtered out.
  - Grouped members collapse to one node.
  - One undo removes everything.
  - The arrow uses `styles.kind` (e.g. elbow).
  - The L key is ignored when fewer than 2 are eligible and when typing.
- **`arrows.test.ts`:** an elbow between facing-side bindings resolves to a 2- or 4-point route with no backtracking.
- **`ContextBar.test.ts`:** Connect and Group are visible only when 2 or more are eligible; Ungroup shows when the selection is a single group.
- **MCP `connections.test.ts`:**
  - `connect_sequence` with given and auto order.
  - `skipExisting`, the limits (ids < 2, unknown id, self), and `limit_exceeded`.

## 8. Conflicts and overlaps

- **Elbow segment drag / "keep connection points fixed":** both touch `arrows.ts` and `elbow.ts`.
  - Connect only *creates* arrows: precise side-midpoint bindings with `bend: 0`. If that thread adds per-segment props (e.g. a `segments` array) or a new binding mode, `newArrowProps` must emit its defaults.
  - If it introduces "floating/auto" bindings (side re-picked as shapes move), Connect should probably default to that mode. That's an open question.
  - Moving `facingSide` into schema may collide with a similar helper in that thread, so agree on one name.
- **Default styles (in flight):** it already flags that quickCreate ignores styles (default-styles research l.7). `newArrowProps` is the shared place to fix it. Land whichever is first and have the other rebase.
- **Ctrl-click multi-select (R3):** it shares the click-order and `selectionOrdered` tracking at `tools.ts:771-791`. Build it once.
- **Fast build mode (R3, Ctrl+arrows):** it creates and connects nodes and should reuse `connectShapes` / `newArrowProps` and the duplicate check. Its keys are Ctrl+arrows, not L, so there's no key clash.
- **Shape-after-arrow button / shortcut reference / tutorial (R3):** they list L and Mod+G and include a "connect two shapes" step.
- **Version history and audience features:** no overlap. Connect is a normal store write.

## 9. Open questions

1. Should click order win over geometry (Visio-style), or should geometry always decide for 2 shapes (the most "figures it out" reading)? The recommendation is click order when it is known. Confirm with Nick.
2. For N shapes, should the default be a chain, or a "star" (first or primary → all others, Miro idea 1051)? One option is Shift+L for a star.
3. Is `L` acceptable as the key, given the tutorial and reference threads? Is there any plan to use L for a "line" tool?
4. After connecting, should the selection be the arrow (proposed) or stay on the shapes (so Group can follow straight away)?
5. Should a duplicate B→A with Connect become bidirectional (both heads) instead of a no-op?

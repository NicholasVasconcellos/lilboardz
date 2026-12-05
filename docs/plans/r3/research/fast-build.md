# R3 research: Fast build mode (keyboard flow building)

Ask (Nick): with a modifier, create the next node right/down/up/left of the current one, joined by an
arrow, and land in inline text edit; "branch" forks from a node, and later nodes keep connecting from
the fork origin until Esc or click away.

**Main finding:** most of the engine is already there. `Editor.quickCreate(id, dir)`
(`apps/web/src/app/engine/editor.ts:990`) copies a geo or sticky shape (style and size, no text),
places it with `quickBox` (`:973`, gap `QUICK_GAP = 80` at `:130`, skips occupied spots), adds a
bound arrow, and starts text edit in the same undo step. Today only the hover dots call it
(`tools.ts:749`). MCP already has `add_next_shape` → `BoardApi.next()`
(`packages/mcp/src/board/api.ts:420`, `tools.ts:371`). The new work is the keymap, a small session
state machine (chain vs. fork), and a fork-aware placement function shared by web and MCP.

## 1. Competitor keymaps

| Product | Create connected node | Notes and conflicts |
|---|---|---|
| Miro (mind map) | `Tab` = child, `Return` = sibling (starts editing), `Shift+Return` = line break, arrows move between nodes, `Esc` exits | Mind-map widget only, not plain shapes. Board-wide: `Cmd/Ctrl+Arrow` moves selection between objects, `Cmd/Ctrl+Shift+Arrow` moves into or out of a frame, `Opt/Alt+Arrow` duplicates horizontally or vertically (no connector), `Tab`/`Shift+Tab` cycles objects |
| FigJam | `Cmd+Return` / `Ctrl+Enter` = connected shape to the **right** with its text active. Other directions only from the hover dot plus the quick-create button | No directional key. Mind maps have no keyboard creation (open forum request, "you have to use the mouse") |
| Whimsical | Flowchart: `Opt/Alt+Arrow` = quick add a connected shape in that direction; `Shift`+hover changes the quick-add direction; `Q` hides quick add. Mind map: `Tab` child, `Enter` sibling, `Cmd+Enter` sibling above, `Opt+Enter` parent | Closest to this ask |
| Lucidchart | `Opt/Alt+Arrow` = duplicate and connect (per Lucid support). Older: `Ctrl/Cmd+Shift+Arrow` = place a copy, not connected | Same as Whimsical |
| draw.io | `Alt+Shift+Arrow` (mac `Opt+Shift+Arrow`) = clone and connect. If a shape already sits in that direction, it connects to it and creates nothing | The "connect to existing" rule is worth copying (open question 2) |
| tldraw (reference only, no packages) | While editing a note: `Tab` → right, `Shift+Tab` → left, `Cmd/Ctrl+Enter` → below, `Shift+Cmd/Ctrl+Enter` → above. Each moves to the neighbour note, or creates it if there is none. No arrow. Shapes: "+" buttons only | Our sticky `Tab`/`Shift+Tab` (textEditor.ts:175) already copies this, also without an arrow |

Consensus: **Option/Alt + Arrow** (Whimsical, Lucid; draw.io adds Shift) for directional
create-and-connect; `Tab`/`Enter` for mind-map child and sibling.

## 2. OS and browser conflicts

| Combo | macOS | Windows | Linux | Inside the label textarea |
|---|---|---|---|---|
| `Ctrl+Arrow` | **Mission Control / Spaces** (left/right, up/down; the OS eats it) | — | Some DEs switch workspace | Win/Linux: jump by word |
| `Cmd+Arrow` | Chrome/Safari: `Cmd+Left/Right` = Back/Forward on non-text targets | n/a | n/a | Jump to line start or end, doc top or bottom |
| `Alt/Opt+Arrow` | Free on the canvas | Chrome: `Alt+Left/Right` = **Back/Forward** (page can cancel it with `preventDefault` on keydown) | Same as Windows | mac: jump by word; Win: nothing in a textarea |
| `Alt+Shift+Arrow` | Free | Free | Free | mac: select by word |
| `Ctrl/Cmd+Alt+Arrow` | Chrome: `Cmd+Opt+Left/Right` = switch tab | Some Intel drivers rotate the screen | GNOME (older) switches workspace | — |
| `Tab` / `Shift+Tab` | Focus traversal (a11y) | Same | Same | Inserts nothing (textarea), but leaving focus is expected |
| `Cmd/Ctrl+Enter` | Ours: commit the edit (textEditor.ts:165) | Same | Same | — |

`Ctrl/Cmd+Arrow` is out: macOS takes `Ctrl+Arrow`, `Cmd+Arrow` is browser Back on macOS, and both
are caret keys in text. Reserve `Cmd/Ctrl+Arrow` for future "select the neighbour" navigation, as in
Miro.

## 3. Recommended keymap

| Context | Key | Action |
|---|---|---|
| One quick-eligible node selected (geo or sticky), not editing | `Alt/Opt+Arrow` | **Next**: create a node in that direction, connect it, edit it. Starts a session |
| Same | `Alt/Opt+Shift+Arrow` | **Branch**: fork from the selected node in that direction. Starts a session with fork = selected |
| Editing a node (label textarea) | `Alt/Opt+Arrow` | Next from the session's origin (see §4) |
| Editing | `Alt/Opt+Shift+Arrow` | Branch: fork origin = the node being edited |
| Editing | `Tab` / `Shift+Tab` | Next in the session's last direction (default right) / its opposite. This generalizes the sticky `Tab` to geo, and adds the arrow only while a session is active, so the sticky-grid habit stays arrow-free |
| Editing | `Esc` | Commit the text and end the session (the node stays selected). An empty node created by the session is rolled back (open question 1) |
| Any | Click on canvas or UI, tool change, selection change from outside | End the session |

Trade-offs:
- `Opt+Arrow` inside the textarea gives up word-jump on macOS, but only while editing a quick-eligible
  node. Node labels are short; `Opt+Shift+Arrow` (select by word) is taken by Branch.
  Alternative: only act on Alt+Arrow in the textarea while the caret is at the start or end of the
  text. That is weird; not recommended.
- Windows `Alt+Left/Right` = Back: the canvas handler must `preventDefault` only when it acts (a node
  is selected). When nothing is selected, the browser goes Back as today; that is a known footgun,
  since `if (e.altKey) return;` at editor.ts:2393 currently lets it through.
- Don't use `Tab` on the canvas (not editing) for creation: that keeps Tab free for a11y traversal.
- Show all of it in `ui/Shortcuts.tsx:12-14` (there is a separate R3 ask for a full shortcut reference).

## 4. State machine

```
Idle ──Alt+Arrow / Alt+Shift+Arrow on selected node──▶ Session
Session { origin: id,      // the node "Next" connects from
          fork: id | null, // set by Branch; while set, Next connects from fork
          current: id,     // node in text edit (last created)
          lastDir: Dir,
          created: Map<id, UndoStep> }   // for empty-rollback
```
Transitions (`from` is where the new arrow starts):
- **Next(dir)**: `from = fork ?? current`. Create N in `dir` from `from`. `current = N`, `lastDir = dir`.
  With no fork, this chains: A→B→C. With a fork F, it fans out: F→B, F→C, F→D.
- **Branch(dir)**: `fork = current`, then Next(dir). Branch on a fork child nests: the fork moves to
  that child. To leave fork mode and keep chaining, press Esc and then Alt+Arrow on the selected node,
  which starts a fresh chain from it.
- **Esc** (textarea) / **pointerdown** anywhere / `setTool` / `textEditor.stop()` caused by anything
  other than our own create → back to **Idle**.
- Remote deletion of `fork`, `origin` or `current` → Idle (check in the store listener next to the
  `editingId` check, editor.ts:643).
- A locked origin (`quickEligible` false) → no-op, toast "Can't add from a locked shape".

Where it lives: a small `FlowSession` on `Editor` (`editor.flow: {...} | null`), set by
`quickCreate` callers. `TextEditor.stop()` clears it unless a `keepFlow` flag is set during the
create (quickCreate calls `textEditor.start`, which calls `stop()` on the previous node first,
textEditor.ts:98).

## 5. Placement algorithm (shared, pure)

New `placeNext(src: Box, dir, occupied: Box[], opts: { mode: "chain"|"fork", siblings: Box[], gap = 80 }) → Box`
in `packages/schema/src/flow.ts`. Web and MCP both depend on schema. Today the logic is duplicated in
`editor.quickBox` and `api.next`, and both diverge in the same way.
1. Size = `src` (copies `props.w/h`, as today).
2. **Chain**: candidate at `src` + `dir·(size + gap)`, aligned on the cross axis (centre to centre).
   If it overlaps a non-arrow, non-frame shape, step further along `dir` (existing behaviour, max 10).
3. **Fork**: the first child goes as in Chain. Later children: take the existing children in that
   direction (boxes of nodes bound as arrow ends from `fork` whose side faces `dir`), and put the next
   one at the same main-axis offset, stacked on the cross axis after the last child (`+h+gap/2` for
   left/right, `+w+gap/2` for up/down). Alternate +/− around the fork's centre so the fan stays
   balanced (open question 3), skipping occupied slots (max 20 tries; fall back to the step-further
   result).
4. Overlap test: `spatial.query(box)` in the web (editor.ts:979). In MCP, `bounds()` over
   `store.shapes()`. Pass an `occupied` array so the function stays pure and testable.
5. Bindings: start at `EDGE_MIDPOINTS[dir]` on `from`, end at the opposite side (editor.ts:1013).
   Fork children placed on the cross axis still use the `dir` side; elbow arrows look best here, so
   use `styles.kind` (below).
6. Parent frame: `frameAt(centre)` (editor.ts:1001). MCP copies `src.parentId`; unify on frameAt.
7. Camera: after create, pan only if N is off screen (there is a helper for zoom-to-selection; add
   `ensureVisible(box)`).

Style: copy `src.props` minus `text` (already done). **Arrow style is hard-coded** (`color: "black"`,
no `kind`; editor.ts:1004-1010). It should use the board's current arrow style:
`this.styles.kind`, which the theme sets at editor.ts:503. This overlaps the in-flight
**Default styles** work: take the arrow defaults from there when it lands.

## 6. Integration points

| File:line | Change |
|---|---|
| `apps/web/src/app/engine/editor.ts:2345` `onKeyDown` | Before `if (e.altKey) return;` (:2393), or in `handleCommandKey` (`commands.ts:529`; the Alt branch at :557 only uses KeyA/H/D/W/V/S, so arrows are free): `Alt[+Shift]+Arrow` with one selected eligible node → `flowNext`/`flowBranch` |
| `editor.ts:2430-2439` | Plain/Shift arrows stay nudge. No change, but make sure the Alt check comes first |
| `editor.ts:917` `quickEligible`, `:973` `quickBox`, `:990` `quickCreate` | `quickCreate(id, dir, { from?, mode })`: placement via `placeNext`, arrow style from `styles`, returns `{id, arrow, step}` |
| `engine/textEditor.ts:159-186` `onKeyDown` | Alt+Arrow, Alt+Shift+Arrow and session Tab are handled here: the textarea stops propagation of non-mod keys (:162), so editor.onKeyDown never sees them. The sticky `Tab` block (:175) is where the generalization goes. The Esc branch (:165) ends the session and rolls back an empty new node |
| `textEditor.ts:118` `stop()` | Today it rolls back only an empty **text**-type new shape. Add: the session's empty geo/sticky → `store.rollbackStep(step)` (removes node and arrow in one go) |
| `textEditor.ts:78` blur → stop | Click-away ends the session through this path |
| `apps/web/src/app/store/store.ts:178/198/205` | `transact`, `beginStep`, `rollbackStep`: one undo step per created node (shape + arrow + bindings + typed text). Ctrl+Z after a 5-node burst removes the nodes one by one, which is the expected behaviour |
| `engine/tools.ts:749` | The hover-dot click keeps calling `quickCreate`. Optionally Shift+click on a dot = branch |
| `engine/snapping.ts:23` `snapBox` | Not needed. Placement is aligned by construction |
| `ui/Shortcuts.tsx:12-14` | Add rows: "Alt/Opt + Arrows: add connected node", "+ Shift: branch", "Tab (while editing a flow): next" |
| `render.ts` / overlay | Optional: tint the fork origin's outline while a fork is active (a cue that new nodes come from it) |
| `packages/mcp/src/board/api.ts:420` `next()` | Use `placeNext`. Add `branch` |
| `packages/mcp/src/tools.ts:371` | Extend `add_next_shape` and add `build_flow` (below) |

## 7. MCP parity

- `add_next_shape` (exists): add an optional `mode: 'chain' | 'fork'` (default chain). With `fork`, the
  placement fans out from `fromId`, matching the app's Branch. The existing `text`, `props` and `arrow`
  options stay.
- New `build_flow` tool → `api.flow(fromId, steps)`: one call creates many nodes in one write (one
  `svc.write`, so one undo step for the agent's `undo_last_change`):
  ```ts
  steps: Array<{ dir: 'top'|'right'|'bottom'|'left'; text?: string; branch?: boolean; from?: 'origin'|'fork'|string }>
  → { nodes: string[]; arrows: string[] }
  ```
  It runs the same state machine as the app (§4), so "agent typed it" and "human typed it" give the
  same layout. Cap the steps (e.g. 200) and check `MAX_RECORDS`.
- Also expose it in the code-mode typings (`packages/mcp/src/codemode/typings.ts`) as `board.flow(...)`
  and `board.next(..., { mode })`.

## 8. Tests

Schema (`packages/schema/src/flow.test.ts`):
- `placeNext` chain: adjacent, aligned; blocked → steps further; 10-try cap.
- Fork: the 2nd/3rd children stack on the cross axis, alternating, and skip occupied slots; all four directions.

Web (`engine/editor.test.ts`, next to the existing quickCreate tests at :138/:158/:376):
- Alt+ArrowRight on a selected geo → new shape to the right, arrow bound start/end on the right/left sides, text editor open on the new node.
- Chain A→B→C via repeated Alt+Arrow keydowns dispatched on `textEditor.el`; the arrows go A→B and B→C.
- Branch: Alt+Shift+Down on B, then Alt+Right twice → three arrows all from B, children don't overlap.
- Esc on an empty new node → node and arrow gone, no undo entry. Esc with text → kept, session cleared.
- Pointerdown on the canvas ends the session (the next Alt+Arrow chains from the selected node, not the old fork).
- Undo after 3 creates → 3 undo steps, each removes shape + arrow + bindings.
- Alt+Arrow with nothing selected → no `preventDefault` (browser Back untouched). Locked or arrow/draw selection → no-op.
- New arrow uses `styles.kind` and the theme arrow colour, not a hard-coded black.
- Plain/Shift arrows still nudge (regression).

MCP (`packages/mcp/test/connections.test.ts`):
- `next(..., {mode:'fork'})` ×3 fans out without overlap; `flow()` builds a chain plus a branch in one write with the expected bindings; same boxes as `placeNext` (parity).
- `build_flow` validation: bad dir, unknown `from`, step cap.

## 9. Conflicts and overlaps

- **Default styles** (in flight): new node and arrow styles. Fast build copies the *source* node's
  style (by design) but should take arrow style from defaults. Coordinate on the `styles` source of truth.
- **"Button on arrow to create a shape after it"** (R3): same placement problem with the arrow end
  as the anchor. Reuse `placeNext` with `src` = the bound end's box, or a synthetic box at the arrow tip.
- **"Select two nodes to connect"** (R3): the same arrow-creation code path. Factor
  `connect(fromId, toId, sides)` out of `quickCreate`.
- **Ctrl/Cmd-click multi-select** (R3): no key overlap. Keep `Cmd/Ctrl+Arrow` free for future
  neighbour navigation (Miro a11y parity).
- **Elbow segment drag / fixed connection points** (in flight, arrows.ts, schema/elbow.ts): the new
  bindings are `isPrecise` side midpoints, which match the "fixed point" model. No conflict, but the
  kind choice (elbow) depends on that work.
- **Text shortcuts `#swimlane`** (R3): both act in `TextEditor.onKeyDown`. Agree on the order (the
  autocomplete popup owns Tab/Enter while it is open).
- **Guided tutorial** (R3): a natural "build a flow" lesson.
- Existing sticky `Tab`/`Shift+Tab` (no arrow) stays when no session is active.

## 10. Open questions

1. Esc on an empty new node: roll back (recommended, makes "oops" cheap) or keep an empty shape, as the hover dots do today?
2. Copy draw.io: if a shape already sits in the target slot, connect to it instead of creating? (Recommend: yes for Chain when the slot holds exactly one eligible node; never for Fork.)
3. Fork fan-out: balanced (±) around the origin, or one-sided (down/right only)? Balanced looks like a mind map but moves earlier siblings' visual order; one-sided is more predictable. Recommend one-sided.
4. Extend eligibility past geo/sticky (`text`, pack icons)? Today `quickEligible` is geo/sticky only.
5. Should Branch be a toggle (`Alt+Shift+Arrow` once, then plain Alt+Arrow) instead of a modifier on each press? The proposal above: Branch sets the fork, and later Alt+Arrow presses fan out from it.
6. Mobile/touch: there is no keyboard; Shift+tap on a hover dot = branch? Out of scope for R3?

Sources: miro.com/shortcuts; help.miro.com/hc/articles/360017730753 (mind map);
community.miro.com/ideas/shortcut-key-for-adding-new-child-and-sibling-nodes-3081;
figma-signup.helpjuice.com/work-on-boards/build-faster-with-quick-create-in-figjam;
forum.figma.com/t/mindmap-shortcuts-in-figjam/60175; whimsical.com/learn/shortcuts/mac;
community.lucid.co/product-questions-3/keyboard-shortcut-for-duplicate-and-connect-4778;
drawio.com/docs/reference/shortcuts/shortcut-clone-connect/; tldraw.dev/sdk-features/note-shape;
tldraw.dev/examples/add-connected-shape.

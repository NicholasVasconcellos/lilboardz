# R3 plan 08: Fast build mode (keyboard flow building)

Wave 2. Needs 01 (keymap registry) and 03 (`newArrowProps`). Owns `packages/schema/src/placement.ts` (`placeNext`), which 10 arrow-add-shape uses.
Research: `docs/plans/r3/research/fast-build.md`. Line numbers below were checked against the tree on 2026-12-05 and will drift once W1 lands; grep the symbol names.

## 1. Goal

Build a flow from the keyboard: with one shape selected, a key adds the next connected shape in a direction and puts the caret in it; a "branch" key forks several shapes off one node. It keeps going until Esc or a click away.
The same placement and the same chain/fork rules are available to agents through MCP.

### Key decisions for Nick

- **Alt (Option on Mac) + arrow keys, not Ctrl.** You asked for a Ctrl-style modifier. Ctrl+arrows is taken by macOS (it switches desktops before the browser ever sees it), Cmd+arrows is Back/Forward in Mac browsers, and on Windows Ctrl+arrows is "jump a word" while typing, which people need inside a shape. Alt/Option+arrows is free everywhere, is the same key on every computer, and is what Whimsical, Lucidchart and draw.io use for this.
- **Branch is Alt/Option+Shift+arrow.** It marks the shape you are on as the fork point. Every Alt+arrow (or Tab) after that adds another shape from that same fork point, stacked neatly, until you press Esc.
- **Tab repeats the last direction** while you are fast-building (Shift+Tab goes the opposite way). Outside fast build, Tab on a sticky note still makes a plain neighbour note with no arrow, as today.
- **If a shape already sits in the next spot, Alt+arrow connects to it and moves you into it** instead of making a new shape past it. Branch always makes a new shape.
- **Esc on a new shape you left empty removes it (and its arrow)** and puts you back on the shape before it. While typing in a shape outside fast build, Option+arrows keeps its normal "jump a word" meaning; fast build keys only take over once a fast build run has started.

## 2. Scope

In:
- Pure placement module `packages/schema/src/placement.ts` (`placeNext`, `placeReach`, `slotNeighbor`), replacing the duplicated logic in `Editor.quickBox` (web) and `BoardApi.next` (MCP).
- Web: fast build session on `Editor` (chain and fork), keys on the canvas and inside the label textarea, Tab repeat, Esc rollback, connect-to-neighbour, camera follow, fork outline, hint pill, Shift+click on a hover dot = branch.
- New arrows take the board's current arrow style through plan 03's `newArrowProps(styles)` (no more hard-coded black).
- MCP: `add_next_shape` gets `mode`; new `build_flow` tool and `board.flow()` in code mode.
- Shortcut rows registered in plan 01's keymap registry.

Out (later):
- `Cmd/Ctrl+Arrow` "select the neighbour" navigation (keep those keys free for it).
- Eligibility beyond geo and sticky (text boxes, icons).
- Balanced (both sides) fork fan-out; re-flowing existing children when one is added.
- Hover dots connecting to an existing neighbour (dots keep today's "skip past it" behaviour, and the ghost preview stays as is).
- Touch-only way to branch (no keyboard on touch; dot taps work as today).
- A tutorial lesson (plan 11 writes it).

## 3. UX spec

Terms: **eligible** = unlocked geo shape or sticky note (`Editor.quickEligible`). **Session** = a fast build run. **Anchor** = the shape the next arrow starts from.

### Keys

| Where | Key | Action |
|---|---|---|
| Canvas, exactly one eligible shape selected, not editing | `Alt/Opt+Arrow` | **Next**: add a connected shape in that direction (or connect to the neighbour, see below), start editing it. Starts a session in chain mode. |
| Same | `Alt/Opt+Shift+Arrow` | **Branch**: fork point = the selected shape; add a shape in that direction. Starts a session in fork mode. |
| Editing, session active | `Alt/Opt+Arrow` | Next from the anchor. |
| Editing, session active | `Alt/Opt+Shift+Arrow` | Branch: fork point = the shape being edited, then add a shape in that direction. |
| Editing, session active | `Tab` / `Shift+Tab` | Next in the session's last direction / the opposite direction. |
| Editing, session active | `Esc` | End the session. If the shape being edited was created by this session and its text is empty or whitespace, remove it and its arrow (no undo entry) and select the shape it came from. Otherwise keep it selected. |
| Editing, session active | `Cmd/Ctrl+Enter` | Commit the text and end the session (never removes anything). |
| Editing, **no** session | all of the above | Unchanged from today: Option+Arrow is the OS word jump, Tab on a sticky makes a plain neighbour note, Esc commits. |
| Hover dot | click | As today (adds a connected copy), and now starts a chain session so Alt+Arrow/Tab continue from it. |
| Hover dot | `Shift`+click | Branch from that shape (starts a fork session). |

Arrow key to direction: Right → `right`, Left → `left`, Up → `top`, Down → `bottom`.
Modifier test: `e.altKey && !e.ctrlKey && !e.metaKey`, key from `e.key` (`ArrowLeft|ArrowRight|ArrowUp|ArrowDown`); `e.shiftKey` picks Branch. Ignore while `e.isComposing` or the text editor's `composing` flag is set.

### Session rules

State: `{ fork: id | null, current: id, prev: id | null, lastDir, step: UndoStep | null }`.
Invariant: a session exists only while `current` is in text edit. Anything that stops the edit ends the session.

- Anchor for **Next** = `fork ?? current`. No fork → chain (A→B→C). Fork F set → fan (F→B, F→C, F→D).
- **Branch(dir)**: `fork = current` (or the selected shape when starting from the canvas), then Next(dir). Branching again on a fork child moves the fork point to that child.
- Leaving fork mode: Esc, then Alt+Arrow on the selected shape starts a fresh chain.
- After each create: `prev = anchor`, `current = new shape`, `lastDir = dir`, `step` = that shape's undo step. Selection = the new shape. Text edit opens on it (caret, nothing selected).
- Empty shapes skipped past with Alt+Arrow/Tab are kept (you can lay out a skeleton, then fill it in). Only Esc on the current empty new shape removes it.
- Ends: Esc, Cmd/Ctrl+Enter, any pointer down on the canvas, context menu, focus leaving the textarea (UI click), tool change, the current shape being deleted remotely. If the fork shape is deleted remotely the session ends but the text edit continues.
- Undo: one undo step per created shape (shape + arrow + two bindings + its typed text). Undo after three creates removes them one at a time.

### Placement (see §6.1 for the exact math)

- New shape = copy of the anchor (same type, size and style, empty text). Gap 80.
- Chain: directly beside the anchor in the direction, centred on it. If that spot is taken, step further in the same direction (up to 10 steps), as the hover dots do today.
- Fork: first child goes in the chain spot. Further children keep the same distance from the fork and stack one way (downwards for left/right forks, rightwards for up/down forks), half a gap (40) apart, into the first free slot (20 slots). All full → fall back to the chain result.
- Arrow: from the anchor's side midpoint facing `dir` to the new shape's opposite side midpoint (precise bindings, same as today). Style from `newArrowProps(this.styles)` (theme/default arrow kind and colour).
- Parent frame: the frame under the new shape's centre (as today).
- Camera: if the new shape is not fully on screen, pan just enough to show it with a 48 px margin. No zoom change, no animation (nothing for reduced motion to switch off).

### Connect to the neighbour (chain Next from the keyboard only)

If the chain spot (first candidate, before any stepping) overlaps exactly one shape (arrows and frames don't count) and that shape is eligible:
- If no arrow already joins the anchor and that shape (either direction), add one (anchor's `dir` side → neighbour's opposite side) in one undo step.
- Select the neighbour, open text edit on it (caret at the end), `current = neighbour`, `step = null` (Esc never removes it).
Otherwise (zero, several, or an ineligible shape in the spot) create a new shape with the step-further rule. Branch and fork-mode Next never reuse; hover dots never reuse.
Consequence: in a left-to-right chain, Shift+Tab walks back to the previous shape without adding anything.

### Edge cases

- Nothing selected: do nothing and do **not** `preventDefault` (browser Alt+Left = Back keeps working on Windows/Linux).
- Selection not empty but not a single eligible shape (several shapes, an arrow, text, a drawing): no-op, but `preventDefault` so Alt+Left does not navigate away from a board the user is working on.
- Locked shape selected: no-op, `preventDefault`, toast "Can't add from a locked shape".
- Tool is not Select: switch to Select first (`setTool("select")` keeps the selection when going to Select), then act.
- A drag or other interaction in progress: ignore.
- Board full (`MAX_RECORDS`): the store rejects the write and shows its existing "board is full" toast; if the new shape is not in the store afterwards, end the session and leave the selection alone.
- Shape too small on screen, zoomed far out: still works (the keyboard path does not depend on the dots being visible).
- Read-only/hidden shapes: `setSelection` already filters hidden shapes; nothing extra.

### Feedback, a11y, touch

- Fork cue: while a fork is active, a dashed outline (selection accent colour, 2 px, 4 px outside the bounds) on the fork shape in the overlay canvas.
- Hint pill (bottom centre, above the toolbar) while a session is active, `role="status"` `aria-live="polite"`:
  chain: "Fast build · {Alt}+arrows add · {Alt}+Shift+arrows branch · Tab repeat · Esc done"; fork: "Branching · {Alt}+arrows add from the outlined shape · Esc done". `{Alt}` = "⌥" on Mac, "Alt" elsewhere (`isMac`). It is plain text, not a button (clicking UI ends the session anyway).
- Canvas Tab is not used for creation, so keyboard focus traversal out of the canvas is unchanged. Tab is only captured inside the textarea during a session; Esc always gets out.
- Touch: no change besides dot taps starting a (harmless) session. The pill is hidden on coarse pointers (`@media (pointer: coarse)`).
- Reduced motion: no animation is added. If the pill gets a fade-in, gate it with `motionOff()` from `apps/web/src/app/prefs/motion.ts` (owner 04).

## 4. Decisions on the research open questions

1. Esc on an empty new shape: **roll back** (shape + arrow, no undo entry), select the shape it came from. Click-away keeps the empty shape, as the dots do today.
2. Connect to an existing shape in the slot: **yes for chain Next from the keyboard**, exactly-one-eligible rule above; never for fork/branch or dots.
3. Fork fan-out: **one-sided** (down / right), first-free-slot. Predictable, never reorders earlier children.
4. Eligibility: **stays geo + sticky** for R3.
5. Branch as a toggle: **no**. Alt+Shift+Arrow sets the fork and creates the first child in one press; later plain Alt+Arrow/Tab fan out from it.
6. Touch: **out of scope**, except Shift+click on a dot for mouse users.

Extra decisions made here:
- Module name is `placement.ts` (BRIEF), not `flow.ts` (research).
- `placeNext` takes no `siblings` argument. Existing children are already in `occupied`, so "first free slot" gives the same result with less state, and fills a hole left by a deleted child.
- Inside the textarea, fast build keys act only during a session (protects macOS Option+Arrow word jump for people editing ordinary text).
- MCP never auto-connects to a neighbour (agents know ids and have `connect_shapes`); `add_next_shape` default behaviour is unchanged.

## 5. Dependencies and conflict handling

| Dependency | What this plan uses | If it has not landed |
|---|---|---|
| 01 shortcuts-reference (`packages/schema/src/keymap.ts`, web dispatcher, Shortcuts panel) | Register the entries in §6.6; let the dispatcher call `editor.flowKey`. | W2 requires it. If the registry API differs from what §6.6 assumes, adapt to it. If truly absent: call `flowKey` directly in `Editor.onKeyDown` (as §6.4 describes) and add the three rows to `GROUPS` "Edit" in `ui/Shortcuts.tsx:11`. |
| 03 connect-or-group (`newArrowProps(styles)`, `facingSide` in schema) | `newArrowProps` for the arrow in `flowCreate` and for the connect-to-neighbour arrow. If 03 also exposes a web "connect two shapes" method, use it for the neighbour arrow instead of hand-building it. | Grep `newArrowProps`. If absent, create it where plan 03 says and note it in the PR; do not leave `color: "black"`. |
| 02 multi-select | None. Shift+click on a hover dot is resolved in `startSelect` before any selection logic (`tools.ts:741`), so the modifier matrix is unaffected. Mention it in 02's matrix doc if one exists. | n/a |
| 04 theme-hover (default resolver, `prefs/motion.ts`) | New shapes copy the anchor, so the resolver is not involved. `motionOff()` only if a pill animation is added. | n/a |
| 05 auto-align | Keys `Alt+Shift+T/L/K` do not overlap arrows. | n/a |
| 09 text-commands | Its popup opens on the canvas, not in note text, so it never competes for Tab inside the textarea. If 09 ends up adding keys to `TextEditor.onKeyDown`, its open popup gets Tab/Enter first; put the flow check after it. | n/a |
| 10 arrow-add-shape | Consumer of `placeNext` (`opts.size` + a synthetic `src` box at the arrow tip are there for it). Do not change the signature without updating 10. | n/a |
| 11 tutorial | "Build a flow" lesson uses these keys. | n/a |
| In-flight default styles | Arrow style source of truth is `editor.styles` via `newArrowProps`; when default styles lands it feeds `styles`, nothing here changes. | n/a |
| In-flight elbow segment drag / fixed points | New bindings are precise side midpoints, which is that model. No shared lines except `quickCreate`'s arrow props. | Rebase; keep `newArrowProps`. |
| Version history, toolbar customization, audience features | No overlap. | n/a |

Shared files most likely to conflict: `engine/editor.ts` (`onKeyDown`, `quickCreate`), `engine/textEditor.ts` (`onKeyDown`, `stop`), `packages/mcp/src/tools.ts`, `packages/mcp/src/codemode/typings.ts`. Keep edits small and local; rebase on W1 before starting.

## 6. Implementation, step by step

Each numbered step is one commit. Run `npm run typecheck && npm test` after each.

### 6.1 `packages/schema/src/placement.ts` (new) + export

```ts
import type { ConnectionSide } from "./index";   // type-only (index re-exports this file)

export interface PlaceBox { x: number; y: number; w: number; h: number }
export type PlaceMode = "chain" | "fork";
export interface PlaceOptions {
  mode?: PlaceMode;                 // default "chain"
  gap?: number;                     // default PLACE_GAP
  size?: { w: number; h: number };  // default: src's size (plan 10 passes a size with a synthetic src)
}
export const PLACE_GAP = 80;
export const PLACE_CHAIN_STEPS = 10;
export const PLACE_FORK_SLOTS = 20;
export const OPPOSITE_SIDE: Readonly<Record<ConnectionSide, ConnectionSide>>;  // top<->bottom, left<->right

/** Strict overlap: boxes that only touch do not overlap. */
export function boxesOverlap(a: PlaceBox, b: PlaceBox): boolean;
/** First candidate slot: beside src in dir, centred on the cross axis. */
export function placeBase(src: PlaceBox, dir: ConnectionSide, opts?: PlaceOptions): PlaceBox;
/** Where the next shape goes. `occupied` = boxes that block (caller leaves out src, arrows, frames). */
export function placeNext(src: PlaceBox, dir: ConnectionSide, occupied: readonly PlaceBox[], opts?: PlaceOptions): PlaceBox;
/** Bounding box of every slot placeNext can return, for one spatial query. */
export function placeReach(src: PlaceBox, dir: ConnectionSide, opts?: PlaceOptions): PlaceBox;
/** The single candidate overlapping the base slot, or null if there are zero or several. */
export function slotNeighbor<T extends PlaceBox>(src: PlaceBox, dir: ConnectionSide, candidates: readonly T[], opts?: PlaceOptions): T | null;
```

Math (w, h = `opts.size ?? src`; g = gap; unit vector u: top (0,-1), right (1,0), bottom (0,1), left (-1,0)):
- `placeBase`: right `{ x: src.x + src.w + g, y: src.y + (src.h - h) / 2 }`; left `{ x: src.x - g - w, y: same }`; bottom `{ x: src.x + (src.w - w) / 2, y: src.y + src.h + g }`; top `{ x: same, y: src.y - g - h }`. With the default size this equals today's `src + u·(size + g)`.
- Chain: `box = base`; repeat up to `PLACE_CHAIN_STEPS` times: if nothing in `occupied` overlaps `box`, stop; else `box += u·(w + g, h + g)` (only the axis of `u` moves). After 10 moves return the box even if blocked (today's behaviour, keep it).
- Fork: for `k = 0 .. PLACE_FORK_SLOTS-1`: `slot = base` shifted on the cross axis by `k·(h + g/2)` in +y for left/right, or `k·(w + g/2)` in +x for top/bottom; return the first slot nothing overlaps. None free → return the chain result.
- `placeReach`: union of `base` and `base + 10·step` (chain), and for fork also slot 19.
- `slotNeighbor`: `hits = candidates.filter(c => boxesOverlap(c, placeBase(...)))`; return `hits[0]` only when `hits.length === 1`.
- Reject nothing, throw nothing: non-finite input is the caller's problem (records are already validated with `parseRecord`). No dependency on yjs/zod at runtime.

`packages/schema/src/index.ts`: add `export * from "./placement";` next to `export * from "./elbow";` (line 21).

### 6.2 Web: `quickBox` on top of `placeNext` (no behaviour change)

`apps/web/src/app/engine/editor.ts`:
- Import `placeNext, placeReach, slotNeighbor, placeBase, PLACE_GAP, OPPOSITE_SIDE, type PlaceMode` from `@open-board/schema`.
- `export const QUICK_GAP = PLACE_GAP;` (line 130; keep the export, tests/other code may import it).
- New private helper:
  ```ts
  /** Boxes that block placement around `src` (not src, arrows or frames). */
  private placeBlockers(src: ShapeRecord, dir: QuickDir, mode: PlaceMode): Array<Box & { id: string }>
  ```
  = `this.spatial.query(placeReach(this.geom(src).box, dir, { mode }))` → shapes that exist, `id !== src.id`, type not `arrow`/`frame` → `{ ...this.geom(o).bounds, id: o.id }`.
- `quickBox(s, dir, mode: PlaceMode = "chain"): Box` (line 973) becomes `placeNext(this.geom(s).box, dir, this.placeBlockers(s, dir, mode), { mode })`. `renderQuick` (line ~1377) keeps calling it with the default.
- Existing tests at `editor.test.ts:138/158/376` must pass unchanged (x = 180, 360; top = `{0,-140,100,60}`).

### 6.3 Web: session state, `flowCreate`, arrow style, `ensureVisible`

`editor.ts`:
```ts
export interface FlowSession {
  fork: string | null;      // set by Branch; Next anchors here while set
  current: string;          // shape in text edit
  prev: string | null;      // shape `current` was added from
  lastDir: QuickDir;
  step: UndoStep | null;    // undo step that created `current` (null if it existed before)
}
flow: FlowSession | null = null;
private flowHold = 0;       // >0 while we swap the text editor between shapes ourselves
```
- `UiState` (line ~95): add `flow: "chain" | "fork" | null;` filled in the `ui` builder near line 402 (`this.flow ? (this.flow.fork ? "fork" : "chain") : null`).
- Extract the body of `quickCreate` (lines 990-1026) into
  ```ts
  private flowCreate(from: ShapeOf<"geo"> | ShapeOf<"sticky">, dir: QuickDir, mode: PlaceMode): { id: string; step: UndoStep } | null
  ```
  Same as today except: box from `this.quickBox(from, dir, mode)`; arrow props = `{ ...newArrowProps(this.styles), start: {x:0,y:0}, end: {b - a}, text: "" }` (shape of the helper per plan 03; keep `bend: 0`); `opposite` from `OPPOSITE_SIDE`; after the transact, `if (!this.store.getShape(shape.id)) return null;` (board full); wrap `setSelection` + `textEditor.start(shape.id, false, step)` in `this.flowHold++ … finally this.flowHold--`; call `this.ensureVisible(box)` before `textEditor.start`.
- `quickCreate(id, dir, opts: { mode?: PlaceMode } = {}): string | null` (public, used by `tools.ts:749` and tests): validates `quickEligible`, calls `flowCreate`, then sets `this.flow = { fork: opts.mode === "fork" ? id : null, current: r.id, prev: id, lastDir: dir, step: r.step }`, `emitUi()`, returns `r.id`. Return type and default behaviour unchanged.
- ```ts
  /** Next/Branch from the session anchor, or from the single selected shape. True if it acted. */
  flowNext(dir: QuickDir, opts: { branch?: boolean } = {}): boolean
  ```
  1. `base = this.flow?.current ?? (selection.size === 1 ? only id : null)`; none → `false`.
  2. `fork = opts.branch ? base : this.flow?.fork ?? null`; `anchorId = fork ?? base`; `anchor = store.getShape(anchorId)`.
  3. Not eligible → if `anchor?.isLocked` toast "Can't add from a locked shape"; return `false` (session, if any, is left as is).
  4. If no session and `this.tool !== "select"` → `this.setTool("select")`. If `this.interaction` → return `false`.
  5. Chain only (`!fork`): `n = slotNeighbor(geom(anchor).box, dir, this.placeBlockers(anchor, dir, "chain"))`; if `n` and `quickEligible(store.getShape(n.id))` → `this.flowReuse(anchor, n.id, dir)`; return `true`.
  6. `r = this.flowCreate(anchor, dir, fork ? "fork" : "chain")`; null → `this.endFlow()`; return `true`.
  7. `this.flow = { fork, current: r.id, prev: anchorId, lastDir: dir, step: r.step }`; `emitUi()`; `requestRender(false)`; return `true`.
- ```ts
  private flowReuse(anchor: ShapeRecord, targetId: string, dir: QuickDir): void
  ```
  If no arrow has bindings to both `anchor.id` and `targetId` (scan `this.bindingsOf`/store bindings: group by `fromId`, check the two `toId`s), create one in a single `beginStep()`/`transact` exactly like `flowCreate`'s arrow (or call plan 03's connect method if there is one). Then, under `flowHold`, `setSelection([targetId])`, `ensureVisible(target bounds)`, `textEditor.start(targetId)` (no `createdIn`), and set `this.flow = { fork: null, current: targetId, prev: anchor.id, lastDir: dir, step: null }`.
- ```ts
  /** Called by TextEditor.stop(). Ends the session unless we are switching shapes ourselves. */
  flowEditStopped(): void { if (!this.flowHold) this.endFlow(); }
  endFlow(): void          // flow = null; emitUi(); requestRender(false) — no-op when already null
  /** Esc in the textarea. True if it rolled back an empty new shape (caller must not stop again). */
  flowEscape(): boolean
  ```
  `flowEscape`: needs `flow`, `flow.step`, the current shape present, and `String(props.text ?? "").trim() === ""`. Then: copy `{ prev, step }`, `this.flow = null`, `this.textEditor.stop()`, `this.store.rollbackStep(step)`, `this.setSelection(prev && store.getShape(prev) ? [prev] : [])`, `emitUi()`, return `true`. Otherwise `false`.
- ```ts
  /** Pan (no zoom) so a page box is on screen with a margin. No-op if it already is. */
  ensureVisible(box: Box, margin = 48): void
  ```
  Screen rect of the box via `pageToScreen`; `dx = left < margin ? margin - left : right > width - margin ? width - margin - right : 0` (same for y; if the box is larger than the viewport, align its top-left to the margin); if `dx || dy` → `this.setCamera(panBy(this.camera, dx, dy))` (check `panBy`'s sign convention against its use at line 2308).
- Store listener (near line 643, where `editingId` is checked): `if (this.flow && (!this.store.getShape(this.flow.current) || (this.flow.fork && !this.store.getShape(this.flow.fork)))) this.endFlow();`

`apps/web/src/app/engine/textEditor.ts`:
- `stop()` (line 118): after the existing empty-text-box block, call `this.editor.flowEditStopped();`.

### 6.4 Web: keys

`editor.ts`:
```ts
/** Fast build keys. `where`: the canvas, or the label textarea. True if the key was consumed. */
flowKey(e: KeyboardEvent, where: "canvas" | "edit"): boolean
```
- Arrow keys: require `e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing` and `e.key` in the four arrows; `dir` from the map in §3.
  - `where === "edit"`: only when `this.flow` is set; `e.preventDefault(); this.flowNext(dir, { branch: e.shiftKey }); return true`. No session → `false` (word jump untouched).
  - `where === "canvas"`: `this.selection.size === 0` → `false` without `preventDefault`. Otherwise `e.preventDefault()`, `this.flowNext(dir, { branch: e.shiftKey })`, return `true` (also when it no-ops on an ineligible selection).
- Tab (`where === "edit"` only): when `this.flow` and no ctrl/meta/alt and not composing → `preventDefault`, `this.flowNext(e.shiftKey ? OPPOSITE_SIDE[flow.lastDir] : flow.lastDir)`, `true`.
- Wiring on the canvas: through plan 01's dispatcher (binding handlers call `flowKey(e, "canvas")`). If the dispatcher is not there, in `Editor.onKeyDown` (line 2345) add `if (this.flowKey(e, "canvas")) return;` immediately before `if (handleCommandKey(this, e)) return;`. Either way it must run before `if (e.altKey) return;` (line 2400) and before the nudge case (lines 2437-2446). Plain and Shift arrows still nudge.

`textEditor.ts` `onKeyDown` (line 159), right after the `stopPropagation` line (the textarea swallows non-Ctrl/Cmd keys, so the window listener never sees these):
```ts
if (this.composing || e.isComposing) { /* fall through to existing handling */ }
else if (this.editor.flowKey(e, "edit")) return;
```
and in the Escape/Cmd+Enter branch: `if (e.key === "Escape" && this.editor.flowEscape()) { e.preventDefault(); return; }` before `this.stop()`. The sticky Tab block (line 175) stays as is; it is only reached when `flowKey` returned false (no session).

`apps/web/src/app/engine/tools.ts:749`: `() => editor.quickCreate(dot.id, dot.dir, { mode: e.shift ? "fork" : "chain" })` (`PointerInfo.shift` exists, editor.ts:2095).

### 6.5 Web: fork outline and hint pill

- `editor.ts`: `private renderFlow(ctx)` called next to `renderQuick` in the overlay pass: when `this.flow?.fork` resolves to a shape, stroke its `geom().bounds` in screen space, expanded 4 px, `setLineDash([6, 4])`, 2 px, using the same accent colour the selection outline uses (reuse that constant; do not add a theme token). `requestRender(false)` whenever `flow` changes (already in `flowNext`/`endFlow`).
- `apps/web/src/app/ui/FlowHint.tsx` (new): `export function FlowHint({ mode }: { mode: "chain" | "fork" | null })`; returns `null` for `null`; otherwise `<div className="ob-flow-hint" role="status" aria-live="polite">` with the §3 text (`isMac` from `../engine/editor`). Text nodes only.
- `ui/App.tsx`: render `<FlowHint mode={ui.flow} />` beside the toast.
- `ui/app.css`: `.ob-flow-hint` (fixed, bottom centre above the toolbar, same surface/border/radius tokens as the toast, `pointer-events: none`), `@media (pointer: coarse) { .ob-flow-hint { display: none; } }`. No animation.

### 6.6 Keymap registry entries (plan 01)

Register in `packages/schema/src/keymap.ts` (adapt field names to 01's actual shape):

| id | keys | context | label |
|---|---|---|---|
| `flow.next` | `Alt+ArrowRight/Left/Up/Down` | canvas with one shape or sticky selected; text edit during fast build | "Add a connected shape in that direction" |
| `flow.branch` | `Alt+Shift+Arrow…` | same | "Branch: add shapes from this one" |
| `flow.repeat` | `Tab` / `Shift+Tab` | text edit during fast build | "Add another in the same / opposite direction" |
| `flow.end` | `Esc` | text edit during fast build | "Finish (removes an empty new shape)" |

Group: "Fast build". Mark `Cmd/Ctrl+Arrow` as reserved (comment) for future neighbour navigation. The text-edit entries are display-only in the registry unless 01's dispatcher has a text-edit context; the real handling is `TextEditor.onKeyDown` → `flowKey`.

### 6.7 MCP: `next` on `placeNext`, `mode`, `flow`, `build_flow`

`packages/mcp/src/board/api.ts`:
- Import `placeNext, OPPOSITE_SIDE, type PlaceMode` from `@open-board/schema`. Delete `NEXT_STEP`, `NEXT_GAP` (lines 79-81) and `overlaps` (line 82) if nothing else uses them.
- `next(fromId, dir, opts: { text?; props?; arrow?; mode?: PlaceMode } = {})` (line 420): validate `dir` against `CONNECTION_SIDES` and `mode` (`undefined | 'chain' | 'fork'`, else `invalid_input`); `occupied = this.store.shapes().filter(o => o.id !== src.id && o.type !== 'arrow' && o.type !== 'frame').map(bounds)`; `box = placeNext(bounds(src), dir, occupied, { mode })`. Rest unchanged except the parent:
  `parentId` = `src.parentId` if it is a frame whose `bounds` contain the new box's centre; else the smallest-area frame containing the centre; else none (page). (Matches the app's "frame under the centre".) Private helper `frameAtPoint(p, prefer?: string): string | undefined`.
- New:
  ```ts
  export interface FlowStep { dir: NextDir; text?: string; branch?: boolean; from?: number | 'start'; props?: Record<string, unknown> }
  export const MAX_FLOW_STEPS = 200;
  /** Run the app's fast build: chain by default, `branch` forks from the current node, `from` jumps back (clears the fork). */
  flow(fromId: string, steps: FlowStep[], opts: { arrow?: Record<string, unknown> } = {}): { nodes: string[]; arrows: string[] }
  ```
  `steps` must be an array of 1..200 (`invalid_input` otherwise). State `current = fromId`, `fork: string | null = null`. Per step `i`: if `from !== undefined` → `'start'` → `current = fromId`; integer `0 <= from < i` → `current = nodes[from]`; anything else `invalid_input` (`step ${i}: from must be 'start' or an earlier step index`); then `fork = null`. If `branch` → `fork = current`. `r = this.next(fork ?? current, step.dir, { text: step.text, props: step.props, arrow: opts.arrow, mode: fork ? 'fork' : 'chain' })`; push `r.id`, `r.arrow`; `current = r.id`. Write budget and the record cap are enforced by the existing `spend()` in `create`/`connect` and the cap check in `store.connect` (store.ts:291); `svc.write` commits all or nothing.

`packages/mcp/src/tools.ts`:
- `add_next_shape` (line 371): add `mode: z.enum(['chain', 'fork']).optional()` and pass it; description gains: "mode 'fork': further shapes from the same fromId stack beside the first instead of stepping past it (the app's Branch)."
- New tool right after it:
  ```ts
  server.registerTool('build_flow', {
    title: 'Build flow',
    description: "Add a run of connected shapes from one sticky or geo shape in one change (the app's fast build). Each step: dir (top|right|bottom|left), optional text, props. By default each step continues from the shape the previous step made (a chain). branch: true makes the current shape a fork point: this and later steps all attach to it, stacked. from: 'start' or an earlier step index jumps back to that shape and clears the fork. Returns { nodes, arrows } in step order.",
    inputSchema: z.object({
      boardId, fromId: z.string(),
      steps: z.array(z.object({
        dir: z.enum(['top', 'right', 'bottom', 'left']),
        text: z.string().max(10_000).optional(),
        branch: z.boolean().optional(),
        from: z.union([z.literal('start'), z.number().int().min(0)]).optional(),
        props: z.record(z.string(), z.unknown()).optional(),
      })).min(1).max(200),
      arrow: z.record(z.string(), z.unknown()).optional(),
    }),
    scopeChallenge: needs(SCOPES.write),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, guarded('build_flow', async ({ boardId, fromId, steps, arrow }) => {
    const { result } = await svc.write(p, boardId, (api) => api.flow(fromId, steps, { arrow }));
    return ok(result);
  }));
  ```
- `packages/mcp/src/codemode/host.ts:19`: add `flow: (id, steps, o) => api.flow(String(id), steps as FlowStep[], (o ?? {}) as { arrow?: Record<string, unknown> }),`.
- `packages/mcp/src/codemode/typings.ts:46`: `next(fromId,dir,o?:{text?,props?,arrow?:object,mode?:'chain'|'fork'})` and a new line `flow(fromId:string,steps:{dir:'top'|'right'|'bottom'|'left',text?,branch?:boolean,from?:number|'start',props?}[],o?:{arrow?:object}):{nodes:string[],arrows:string[]}; // fast build: chain, branch forks, from jumps back`.
- `packages/mcp/README.md`: tool table row for `build_flow`, `mode` on `add_next_shape`.
- `packages/mcp/test/http.test.ts`: it lists tool names; add `build_flow`.

### 6.8 Docs

- `README`/user docs that list shortcuts (grep "Nudge" / "hover dots"): add the fast build keys. No CLAUDE.md change needed.

## 7. Schema and data changes

None. No new record types or props; the session is local UI state and is never written to the Y.Doc. New pure exports from `@open-board/schema` (`placement.ts`) only. Boards made with fast build open in older clients as ordinary shapes, arrows and bindings.

## 8. MCP parity

- `add_next_shape` + `board.next()`: new optional `mode: 'chain' | 'fork'` (default chain; existing calls unchanged). Placement now comes from the shared `placeNext`, so app and agent produce the same boxes.
- `build_flow` + `board.flow()`: the session state machine as one call and one undo step (`undo_last_change` removes the whole run). `branch` = Alt+Shift+Arrow, `from` = "Esc, select another shape, continue".
- Not exposed: connect-to-neighbour (agents use `connect_shapes` with ids), Esc rollback, Tab, hint pill, camera — UI-only.

## 9. Tests

`packages/schema/src/placement.test.ts` (new):
- "placeBase puts the slot beside src, centred, for all four sides"
- "chain: free slot is src + size + gap" (`{0,0,100,60}` right → `{180,0,100,60}`; top → `{0,-140,100,60}`)
- "chain: steps past blockers in the same direction" (blocker at x=180 → x=360)
- "chain: boxes that only touch do not block"
- "chain: gives up after 10 steps and returns the 11th slot"
- "fork: first child takes the chain slot"
- "fork: later children stack on the cross axis half a gap apart" (right: y = 0, 100, 200; bottom: x = 0, 140, 280 for a 100×60 src)
- "fork: skips an occupied slot and fills a hole left by a removed child"
- "fork: falls back to the chain result when all 20 slots are taken"
- "size option places a different-sized box centred on src"
- "placeReach contains every slot placeNext can return (chain and fork, four sides)"
- "slotNeighbor returns the only box in the base slot, null for none or several"

`apps/web/src/app/engine/editor.test.ts` (extend `describe("quick-create")`, add `describe("fast build")`; dispatch `new KeyboardEvent("keydown", { key, altKey, shiftKey, bubbles: true, cancelable: true })` on `ed.overlayCanvas` for canvas keys and on `ed.textEditor.el` for edit keys):
- "Alt+ArrowRight on a selected shape adds a connected shape and opens text edit" (x=180, bindings right→left midpoints, `editingId` = new id, `getUi().flow === "chain"`, event `defaultPrevented`)
- "repeated Alt+Arrow in the textarea chains A→B→C"
- "Alt+Shift+ArrowDown then Alt+ArrowRight twice fans three arrows out of the fork shape without overlap" (`getUi().flow === "fork"`)
- "Tab repeats the last direction and Shift+Tab goes the opposite way during a session"
- "Tab on a sticky outside a session still adds a plain note with no arrow" (regression)
- "Option+Arrow in the textarea outside a session is left alone" (not `defaultPrevented`, no new shapes)
- "Esc on an empty new shape removes shape, arrow and bindings, adds no undo entry and selects the previous shape"
- "Esc with text keeps the shape and ends the session"
- "Alt+Arrow past an empty new shape keeps it"
- "pointer down on the canvas ends the session" (next Alt+Arrow chains from the selection, not the old fork)
- "three creates make three undo steps"
- "Alt+Arrow with nothing selected does nothing and does not preventDefault"
- "Alt+Arrow on a locked shape toasts and creates nothing"; "…on an arrow or multi-selection creates nothing but prevents default"
- "Alt+Arrow connects to the single eligible shape already in the slot instead of creating" (one new arrow, no new shape, editing the neighbour); "…does not add a second arrow when they are already joined"; "…creates past the slot when two shapes sit in it"
- "new arrows use the current arrow style, not hard-coded black" (set `ed.styles.kind = "elbow"`, theme colour)
- "Shift+click on a hover dot starts a fork session" (call `quickCreate(id, dir, { mode: "fork" })`, then `flowNext`)
- "remote deletion of the fork shape ends the session"
- "ensureVisible pans only when the box is off screen"
- "plain and Shift arrows still nudge" (regression)

`packages/mcp/test/store.test.ts` / `connections.test.ts`:
- existing `next()` tests pass unchanged (store.test.ts:114-125, connections.test.ts:39)
- "next() with mode 'fork' fans three shapes out without overlap, all bound from the same shape"
- "next() matches placeNext for chain and fork" (parity with the schema function)
- "next() rejects an unknown mode"
- "next() parents the new shape to the frame under its centre"
- "flow() builds a chain, a branch and a jump back in one call" (bindings: 0→1 chain, branch children share the fork, `from: 0` continues from step 0's node)
- "flow() rejects empty steps, more than 200 steps, a bad dir, and a from that is not an earlier step"
- "build_flow tool writes once and undo_last_change removes the whole run" (via `buildServer` + `InMemoryTransport`, as the other tool tests do)
- `script.test.ts`: "board.flow() is available in code mode"

## 10. Acceptance criteria

- [ ] `packages/schema/src/placement.ts` exists, is exported from the package index, and is the only placement logic: no stepping loop left in `editor.ts` or `api.ts`.
- [ ] Alt/Opt+Arrow and Alt/Opt+Shift+Arrow behave as §3 on the canvas and during a session in the textarea; Tab/Shift+Tab repeat; Esc rolls back an empty new shape.
- [ ] Outside a session, textarea keys (Option+Arrow word jump, sticky Tab, Esc) behave exactly as before.
- [ ] Hover dots still work; their click starts a session; Shift+click branches.
- [ ] New arrows follow the board's arrow style (kind and colour).
- [ ] Fork outline and hint pill show only during a session; pill is announced politely and hidden on touch.
- [ ] Browser Back (Alt+Left) still works with nothing selected; never fires while a selection exists.
- [ ] Keys are registered in plan 01's keymap and appear in the shortcuts panel.
- [ ] MCP: `add_next_shape` accepts `mode`; `build_flow` and `board.flow()` work; README and typings updated.
- [ ] All tests in §9 exist and pass.
- [ ] No new dependencies; nothing named after other products; no `innerHTML`.
- [ ] `npm run typecheck && npm test && npm run build` passes.

## 11. Risks

- **Option+Arrow word jump on macOS** is lost during a session (not outside one). Labels are short; Esc restores it. If users complain, the fallback is to act only when the caret is at the text's start/end.
- **Windows/Linux Alt quirks**: Alt+Left/Right is browser Back/Forward (handled with `preventDefault` when a selection exists; with nothing selected it still navigates, as today). Alt alone can focus the browser menu bar and Alt+Shift can switch keyboard layout on release; both normally do nothing once another key was pressed in the combo, but test on Windows Chrome and Firefox.
- **Connect-to-neighbour surprises**: someone expecting a new shape gets moved into the existing one. Mitigated by the strict "exactly one eligible shape in the first slot" rule and by Branch always creating. It is isolated in `flowNext` step 5 / `flowReuse` and can be removed without touching the rest.
- **Session leaks**: a path that stops text edit without `TextEditor.stop()` would leave `flow` set. All known paths go through `stop()`; the store-listener check and the invariant test ("pointer down ends the session") cover it.
- **`rollbackStep` on Esc** pops everything above the step's base. Safe because the session's last create is always the top local undo entry while its textarea has focus (any other local write goes through UI that blurs the textarea first), the same assumption the empty text-box rollback already makes.
- **Rotated anchors**: placement uses the unrotated `geom().box` for the anchor (as today) and AABB `bounds` for blockers; a rotated anchor can give a slightly uneven gap. Unchanged from the hover dots.
- **Large boards**: web does one spatial query over `placeReach` per create; MCP scans all shapes per step (up to 200 × `MAX_RECORDS` box tests for `build_flow`), which is fine at current caps but should not be made per-slot.
- **Merge conflicts** in `editor.ts`/`textEditor.ts` with W1 plans (01 dispatcher, 02 selection, 03 arrows). Rebase first, keep the diffs in the listed spots.
- **Plan 01/03 API drift**: this plan assumes a keymap registry with id/keys/context/label and a `newArrowProps(styles)` helper. Read both landed implementations before step 6.3 and adapt names, not behaviour.

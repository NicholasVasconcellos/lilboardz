# 10 — "+" on a loose arrow end: add a shape after the arrow

Wave 3. Depends on 08 (`placeNext`) and 03 (shared connect helpers). Research: `research/arrow-add-shape.md`.
Line numbers below were checked against `r3-features` before W1/W2 landed; they will drift. Search by symbol name.

## 1. Goal

An arrow end that is not attached to anything shows a small "+". Clicking it adds a shape exactly at that end and
attaches the arrow to it, ready for typing. Mirror of the shape hover dots; same feature for agents through MCP.

### Key decisions for Nick

- A "+" appears just past any arrow end that isn't attached to a shape. It shows when the arrow is selected (which it is right after you draw it) or when you hover the arrow with a mouse.
- Clicking the "+" adds a shape at the arrow tip, attaches the arrow, and puts you straight into typing. One undo removes it. Dragging the "+" just moves the arrow end as before.
- The new shape is a copy (same kind, size and style, no text) of the shape at the arrow's other end. If the other end is loose too, you get your current default shape.
- Keyboard: with such an arrow selected, Ctrl+Enter (Cmd+Enter on Mac) does the same. There is also an "Add shape" button in the arrow's toolbar.
- Not in this round: a menu to pick a different shape kind from the "+", and inserting a shape in the middle of an attached arrow. Both are follow-ups.

## 2. Scope

In:
- Canvas "+" affordance on unbound arrow terminals (start and/or end), hover ghost, click = create + bind, drag = move the end.
- Shape choice: copy of the other end's geo/sticky, else default geo from `editor.styles`.
- Placement on the tip, skip occupied spots via 08's `placeNext`.
- `Mod+Enter` shortcut (registered in 01's keymap) and an "Add shape" button in `ArrowSection`.
- MCP: `BoardApi.addShapeAtArrowEnd`, store `bindTerminal`, tool `add_shape_at_arrow_end`, codemode `board.addAtArrowEnd`.
- Shared pure geometry in `packages/schema/src/arrowEnd.ts` so web and MCP pick the same side and box.

Out (later):
- Shape-kind picker on right-click / long-press of the "+".
- "Insert shape" in the middle of a bound arrow (split).
- Clamping the copy's size when the source is huge (keeps parity with hover dots and `api.next`, which copy the size as is).
- Replacing `renderQuick`'s dashed ghost with a true ghost (this plan adds the helper; hover dots can adopt it later).
- Tutorial lesson (plan 11 owns it; see section 5).

## 3. UX spec

Terms: *terminal* = `"start" | "end"`. *Tip* = resolved page point of that terminal (`geom(arrow).outline[0|1]`).
*Free* terminal = no binding record with that `terminal` in `editor.bindingsOf(arrowId)`.

### When the "+" shows

All must hold (same guards as `quickTarget`, `editor.ts` ~923):
- `tool === "select"`, `!textEditor.editingId`, and no interaction (or a `PointingInteraction` with `!inner`).
- Target arrow is unlocked, not hidden (`!this.hidden?.(s)`), and is either
  - the single selected shape (`selection.size === 1`), mouse and touch, or
  - the hovered arrow (`arrowAddId`, mouse only; see hover below).
  Selected wins over hovered when both exist and differ.
- Arrow tip-to-tip distance `* camera.z >= 40` screen px (same threshold the `mid` handle uses, `handles()` ~862).
- Per terminal: it is free. Both bound: none. Both free: one "+" on each end.
- Per terminal: the "+" centre is at least 16 screen px from every point in `handles()` (lets current and future
  elbow segment handles win).

### Where

`p = tip + u * (22 / camera.z)`, `u = unit(tip - aim)`, where `aim` is the point the route approaches the tip from
(`arrowEndAim`, section 6.1). If `aim` equals the tip, `u = (1,0)` for `end`, `(-1,0)` for `start`.
22 px puts it outside the end handle (r 5.5, hit r 10 / 20 touch).

### Look (canvas only, no DOM)

Same as quick dots (`renderQuick` ~1411): circle r 5, `HANDLE_FILL` fill, `ACCENT` 1.5 px stroke; hovered: r 7, `ACCENT`
fill. Plus a "+" glyph: two 1.5 px strokes of half-length 2.5 (3.5 hovered), `ACCENT` when idle, `HANDLE_FILL` when
hovered. No animation, so nothing to gate for reduced motion; do not add transitions.

### Hover (mouse only)

- Pointer on the "+" (hit r 11): cursor `pointer`, `hoverId` suppressed (like quick dots, `onPointerMove` ~2219), ghost
  shown.
- Hovering an unlocked arrow with a free terminal sets `arrowAddId`. It stays set while the pointer is within
  `(22 + 14) / z` page units of that arrow's bounds (same keep-alive idea as `updateQuickHover` ~1042), so the pointer
  can travel from the line to the "+". Cleared otherwise.
- Ghost: the exact record a click would create, drawn with `drawShape` at `PREVIEW_OPACITY` (model:
  `renderPlacePreview` ~1331), id `tools.PLACE_PREVIEW_ID`, never written to the store. If the shape was pushed along
  the arrow's direction because the tip spot is occupied, also draw a 1.5 px `ACCENT` dashed line from the tip to the
  ghost's facing-side midpoint. The ghost is not a store shape, so theme hover effects (04) do not apply to it.

### Click vs drag

In `startSelect` (`tools.ts` ~740): check order is quick dot, then arrow "+", then `handleAt`.
- Click (no movement past `dragThreshold`): `editor.arrowAddShape(arrowId, terminal)`.
- Drag: `new ArrowHandleInteraction(editor, arrowId, terminal)`. The "+" is a bigger grab target for the end. If the
  arrow was only hovered, select it first (`setSelection([arrowId])`) in the `onDrag` callback.
- Touch: hit r 18. No hover, so the "+" only shows for the selected arrow. No long-press behaviour in v1.
- Right-click on the "+": no special handling (falls through to the normal context menu).

### What is created

1. Other terminal bound to an unlocked-or-locked geo or sticky (locked sources may be copied; only the arrow must be
   unlocked): same `type`, `props: { ...src.props, text: "" }`, `rotation: 0`.
2. Otherwise: `tools.buildBoxShape(editor, "geo", box, false, base)` with size from `tools.defaultBox(editor, "geo", p)`
   (`tools.ts` ~595, ~613). This reads `editor.styles`, so 04's default resolver and the default-styles thread apply
   with no extra code here.

### Placement

- `side = arrowEndSide(aim, tip)`: the side the arrow travels toward (`right` if it points right). Dominant axis via
  `cardinal`; ties go horizontal.
- Facing side of the new shape = `opposite[side]`. First candidate box: that side's midpoint sits exactly on the tip
  (`boxAtArrowEnd`). `ARROW_GAP` is 0, so the arrow keeps its length and look.
- Occupied: step further along `side` with `placeNext` (chain mode, gap 80, 08's cap). The bound end then follows the
  shape, so the arrow gets longer.
- Parent: `frameAt(boxCenter(box), new Set())`, as in `quickCreate`. Z: `indexAbove(1)`.
- Binding: `makeBinding(arrowId, terminal, newId, EDGE_MIDPOINTS[opposite[side]])` (precise).
- Arrow record: patch `props[terminal]` to the facing-side midpoint minus `arrow.x/y` only if it differs from the
  stored value (keeps stored geometry sane if the binding is later removed).

### After create

- One undo step: `beginStep()`, one `transact(..., { merge: step })` with shape, binding and arrow patch.
- `setSelection([newId])`, `arrowAddId = null`, `arrowAddHover = null`, `quickId = newId`, then
  `textEditor.start(newId, false, step)` so typing joins the same undo step. Hover dots of the new shape appear for the
  next hop.
- Announce for screen readers through whatever live-region helper 01/02 land (if none exists, skip; do not add one here).

### Keyboard and toolbar

- `Mod+Enter`, select tool, not editing text, exactly one arrow selected with a free terminal: acts on `end` if free,
  else `start`. Otherwise the key does what it did before. Plain `Enter` keeps editing the arrow label
  (`editor.ts` ~2422), so the `Mod` branch must be tested first.
- `ArrowSection` gets a `BarButton` "Add shape at end" (label "Add shape at start" when only start is free), shown only
  when the selection is one unlocked arrow with a free terminal. Keyboard and screen-reader reachable.

### Edge cases

- Arrow in a group or with a label: unchanged; label stays on the arrow.
- Curved arrows: `aim` is the curve's control point, so the side follows the tangent at the tip.
- Elbow arrows: `aim` is the previous route corner; the last segment is axis-aligned so the side is exact. Binding the
  end gives the elbow a `db`, so the route may re-flow; acceptable, covered by a test that the tip stays on the shape.
- Non-rectangular geos (diamond, ellipse): side midpoints lie on the outline; for kinds whose outline is inset at the
  midpoint the tip moves by that inset. Accepted.
- Board at `MAX_RECORDS`: the store refuses the put as for any create; no special UI.
- Private mode / hidden shapes: no "+" on hidden arrows.
- Peers: nothing shared; the "+" is local UI.

## 4. Decisions on research open questions

1. Hover vs selected: both on mouse; selected only on touch.
2. Default for a fully loose arrow: current default geo from `editor.styles` (so theme/board defaults apply). Not
   "last created kind".
3. Picker: phase 2, out of this plan.
4. "Insert shape" mid-arrow: separate follow-up.
5. Size clamp: none in v1; copy the source size exactly, same as hover dots and `api.next`.
6. Key: `Mod+Enter`. It is free outside text editing (the text editor's own `Mod+Enter` = commit only applies while
   editing) and matches FigJam's "add next" habit. 08 uses Alt+Arrow/Tab and does not act on a selected arrow.
7. Helper home: research suggested `place.ts`/`nextBox`; the brief fixes `placeNext` in `packages/schema/src/placement.ts`
   (owner 08). This plan adds only arrow-end geometry in its own file, `arrowEnd.ts`.

## 5. Dependencies and conflict handling

- **08 fast-build (hard):** `placeNext` in `packages/schema/src/placement.ts`. Expected shape from research:
  `placeNext(src: Box, dir, occupied: Box[], opts: { mode: "chain" | "fork", siblings?: Box[], gap?: number }): Box`,
  first candidate = `src` shifted by `size + gap` along `dir`. Read the landed file first and adapt the call. Do not
  re-implement the step loop. Use a **synthetic source box**: the first candidate shifted back by `size + gap` against
  `dir`; then `placeNext`'s first candidate is the tip-anchored box and later ones step by `size + gap`. If 08 exports
  the gap constant, use it; else pass `80`. If the landed `placeNext` cannot express this (e.g. it takes shape ids),
  stop and add an optional `first?: Box` to it in a separate commit with a test, rather than copying the loop.
  08 also rewrites `quickCreate`/`quickBox`; this plan only adds code next to them.
- **03 connect-or-group (soft):** this feature creates no arrow, so `newArrowProps` is not called. What matters from 03:
  it edits the same `quickCreate` region and moves `facingSide`/side helpers into schema. Reuse 03's exported
  `opposite`-side map if one exists in schema; otherwise add `OPPOSITE_SIDE` to `arrowEnd.ts`. Do not duplicate one
  that 03 or 08 already exports.
- **01 shortcuts-reference:** register `Mod+Enter` ("Add shape at arrow end", context: one arrow with a loose end
  selected) in `packages/schema/src/keymap.ts` and handle it through 01's dispatcher, not a new `keydown` branch. The
  reference list picks it up from the registry; add a mouse-controls row ("Click + on a loose arrow end") wherever 01
  keeps non-key controls.
- **02 multi-select:** `startSelect` gets a modifier matrix. Our branch sits before `handleAt` and ignores modifiers,
  like the quick-dot branch. Rebase on 02's version of the function.
- **04 theme-hover:** default node type flows in through `editor.styles`/`buildBoxShape`. No animation here, so
  `prefs/motion.ts` is not needed.
- **07 flow-playthrough:** none. Binding a loose end makes the arrow part of the graph automatically.
- **11 tutorial:** add a bullet to plan 11's "connecting arrows" lesson notes if that file has such a list; no code here.
- **In-flight, elbow segment drag / fixed connection points:** new handles may sit near an elbow end. The 16 px
  handle-overlap rule hides the "+" there. Bindings go through `makeBinding` (precise) only. If that thread changes
  `resolveArrowEnds`/`elbowLayout` signatures, only `arrowEndAim` needs updating.
- **In-flight, default styles:** no direct touch; the fallback shape reads `editor.styles`.
- Version history, audience features, toolbar customization: no overlap.

## 6. Implementation steps (one commit each)

### 6.1 Schema: pure arrow-end geometry

New `packages/schema/src/arrowEnd.ts`, exported from `packages/schema/src/index.ts`. Imports `cardinal`, `elbowLayout`,
`Pt`, `ElbowBoxes` from `./elbow`, `ConnectionSide`, `SIDE_ANCHORS` from the index (watch for an import cycle: if
`index.ts` re-exports `arrowEnd.ts`, import the types with `import type` and take `SIDE_ANCHORS` as needed, as
`elbow.ts` does).

```ts
export interface EndBox { x: number; y: number; w: number; h: number }
export const OPPOSITE_SIDE: Readonly<Record<ConnectionSide, ConnectionSide>>; // only if 03/08 did not export one

/** Point the route reaches `terminal`'s tip from. a/b are the resolved page ends. */
export function arrowEndAim(
  kind: "straight" | "elbow" | "curved" | undefined, a: Pt, b: Pt, bend: number,
  terminal: "start" | "end", da?: Pt, db?: Pt, boxes?: ElbowBoxes,
): Pt;
/** Side the arrow travels toward at the tip. Degenerate (aim == tip): "right" for end, "left" for start. */
export function arrowEndSide(aim: Pt, tip: Pt, terminal?: "start" | "end"): ConnectionSide;
/** Box of `size` whose side facing the arrow (opposite of `side`) has its midpoint on `tip`. */
export function boxAtArrowEnd(tip: Pt, side: ConnectionSide, size: { w: number; h: number }): EndBox;
/** Source box to hand to placeNext so its first candidate is `first`. */
export function sourceBoxFor(first: EndBox, side: ConnectionSide, gap: number): EndBox;
```

Rules:
- `arrowEndAim`: straight = the other end. Elbow = `elbowLayout(a, b, bend, da, db, boxes).route`, the nearest route
  point more than `1e-6` from the tip (same rule as web `headFrom`, `arrows.ts` ~222). Curved = control point
  `c = mid(a,b) + perp * off * 2`, `off = bend !== 0 ? bend : len * 0.25`, `perp = (-dy/len, dx/len)`; `len < 1` falls
  back to the other end (same math as `arrowRoute`, `arrows.ts` ~207-210; keep them in sync, add a comment in both).
- `arrowEndSide`: `d = cardinal(tip - aim)` mapped to a side.
- `boxAtArrowEnd`: right: `{ x: tip.x, y: tip.y - h/2 }`; left: `{ x: tip.x - w, y: tip.y - h/2 }`; bottom:
  `{ x: tip.x - w/2, y: tip.y }`; top: `{ x: tip.x - w/2, y: tip.y - h }`.
- `sourceBoxFor`: `first` shifted by `-(size + gap)` along `side` (w for left/right, h for top/bottom).

Tests: `packages/schema/src/arrowEnd.test.ts` (section 9).

### 6.2 Web engine: target, dots, hit test, box, create

`apps/web/src/app/engine/editor.ts`, new section right after `updateQuickHover` (~1049):

```ts
/** Arrow under the mouse whose loose ends show a "+". */
arrowAddId: string | null = null;
/** "+" under the pointer: its ghost is previewed. */
arrowAddHover: { id: string; terminal: "start" | "end" } | null = null;

arrowAddTarget(): { arrow: ShapeOf<"arrow">; terminals: Array<"start" | "end"> } | null;
arrowAddDots(): Array<{ id: string; terminal: "start" | "end"; p: Vec }>;
arrowAddAt(screen: Vec, touch?: boolean): { id: string; terminal: "start" | "end" } | null;
/** Record a click would create, positioned; null if not possible. Does not write. */
arrowAddPlan(arrowId: string, terminal: "start" | "end"):
  { shape: ShapeRecord; side: QuickDir; contact: Vec; stepped: boolean } | null;
arrowAddShape(arrowId: string, terminal?: "start" | "end"): string | null;
private updateArrowAddHover(info: PointerInfo, hoverShape: string | null): boolean;
private renderArrowAdd(ctx: CanvasRenderingContext2D): void;
```

- `arrowAddTarget`: guards from section 3. Candidate = single selected arrow, else `arrowAddId`. Returns free
  terminals; null when none.
- `arrowAddDots`: for each free terminal, `g = this.geom(arrow)`, `[a, b] = g.outline`, `aim = arrowEndAim(kind, a, b,
  props.bend, terminal, g.ends?.da, g.ends?.db, g.ends?.boxes)`, position per section 3; drop dots within 16 px of any
  `this.handles()` point.
- `arrowAddAt`: r 11 mouse / 18 touch over `arrowAddDots()`.
- `arrowAddPlan`:
  1. Validate: arrow exists, type arrow, unlocked, terminal free.
  2. Template: other terminal's binding → `store.getShape(toId)`; geo/sticky → copy (`w/h` from its props); else
     default geo size from `tools.defaultBox(this, "geo", {x:0,y:0})`.
  3. `side`, `first = boxAtArrowEnd(tip, side, size)`.
  4. `occupied`: `this.spatial.query(sweep)` where `sweep` is the union of `first` and `first` shifted 10 steps along
     `side`; keep shapes that are not arrows/frames (same filter as `quickBox` ~979), map to `this.geom(o).box`. If 08
     added an editor helper for this, use it.
  5. `box = placeNext(sourceBoxFor(first, side, gap), side, occupied, { mode: "chain", gap })`.
  6. Build the record: copy → `{ ...this.baseShape(box.x, box.y), type, props: { ...src.props, text: "" } }`; default
     → `tools.buildBoxShape(this, "geo", box, false, this.baseShape(box.x, box.y))`. Set `parentId` from `frameAt`.
  7. `contact` = facing-side midpoint of `box`; `stepped = box.x !== first.x || box.y !== first.y`.
- `arrowAddShape(arrowId, terminal?)`: default terminal = `end` if free else `start`. Uses `arrowAddPlan`, then the
  single-step write and follow-up from "After create". Returns the new id or null.
- `updateArrowAddHover`: sets `arrowAddHover` from `arrowAddAt(info.screen)`; else sets/clears `arrowAddId` from
  `hoverShape` (unlocked arrow with a free terminal) with the keep-alive box; `requestRender(false)` on change; returns
  true when on a "+".
- `onPointerMove` (~2216-2226): after `updateQuickHover`, call `updateArrowAddHover` unless `onDot`. Treat its `true`
  like `onDot` (suppress `hoverId`, cursor `pointer`).
- Reset both fields wherever `quickId`/`quickHover` are reset (~1500) and when the target arrow is deleted (cheap
  check in `arrowAddTarget`: missing shape → clear).
- `renderArrowAdd`: called right after `this.renderQuick(ctx)` (~1303). Ghost through a small private
  `renderGhost(ctx, record)` extracted from `renderPlacePreview` (same `setTransform` + `drawShape` call; set
  `id: tools.PLACE_PREVIEW_ID`, `opacity: tools.PREVIEW_OPACITY` on the record). Then dashed connector if `stepped`,
  then the dots and glyphs in screen space.

`apps/web/src/app/engine/tools.ts`, `startSelect`: insert between the quick-dot block and `handleAt`:

```ts
const plus = editor.arrowAddAt(e.screen, e.pointerType === "touch");
if (plus) {
  return new PointingInteraction(
    editor, e,
    () => { editor.setSelection([plus.id]); return new ArrowHandleInteraction(editor, plus.id, plus.terminal); },
    () => { editor.arrowAddShape(plus.id, plus.terminal); },
  );
}
```

### 6.3 Keyboard + toolbar + reference

- `packages/schema/src/keymap.ts` (01): entry `arrow.addShape`, `Mod+Enter`. Web dispatcher handler calls
  `editor.arrowAddShape(onlySelectedId)` and reports "handled" only when it returned an id, so other `Mod+Enter`
  meanings stay intact.
- `apps/web/src/app/ui/contextbar/sections/ArrowSection.tsx`: add the `BarButton` described in section 3 in a new
  `BarGroup label="Add"`. It needs "is there a free terminal": add `editor.arrowFreeEnd(id): "start" | "end" | null`
  (public, unlocked arrow only) and call it with the single selected id; `onClick={() => editor.arrowAddShape(id)}`.
  Icon: existing plus icon in `ui/icons.tsx` if there is one, else text "+".
- `apps/web/src/app/ui/Shortcuts.tsx`: nothing by hand if 01 renders from the registry; otherwise add the row.

### 6.4 MCP store + API

`packages/mcp/src/board/store.ts`, next to `setConnectionAnchor` (~314):

```ts
/** Attach a loose arrow end to a shape at a fixed anchor (0..1 of its box). Returns the binding id. */
bindTerminal(arrowId: string, terminal: 'start' | 'end', shapeId: string, anchor: { x: number; y: number }): string;
```

Errors: bad terminal → `invalid_input`; arrow/shape missing → `not_found`; not an arrow → `invalid_input`; locked
arrow → `locked` (same message style as `setConnectionAnchor`); target is an arrow or the arrow itself →
`invalid_input`; terminal already bound → `invalid_input` ("the end of X is already connected"); record cap
(`records.size + 1 > MAX_SHAPES_PER_BOARD`) → `limit_exceeded`. Writes a `BindingRecord.parse({... isPrecise: true })`
Y.Map exactly like `connect` (~296-301). Factor the binding write shared with `connect` into a private
`putBinding(...)`.

`packages/mcp/src/board/api.ts`:

- Refactor the `end()` closure inside private `elbowAxis` (~357) into
  `private arrowEnds(arrow): { a: Pt; b: Pt; da?: Pt; db?: Pt; boxes: ElbowBoxes; bound: { start?: string; end?: string } }`
  and make `elbowAxis` use it (no behaviour change; existing flip tests cover it).
- New method after `next()` (~420):

```ts
addShapeAtArrowEnd(arrowId: string, opts: {
  terminal?: 'start' | 'end';          // default: 'end' if loose, else 'start'
  type?: 'geo' | 'sticky'; geo?: string; text?: string; props?: Record<string, unknown>;
} = {}): { id: string; terminal: 'start' | 'end' }
```

  1. `arrow = this.get(arrowId)`; must be an arrow, unlocked; pick/validate terminal (bound → `invalid_input`; both
     bound and none given → `invalid_input`). Check the record cap for 2 new records before any write.
  2. Template: other end bound to geo/sticky and no `opts.type` → `{ type: src.type, props: { ...src.props } }`; else
     `{ type: opts.type ?? 'geo', props: {} }`. Then `props = { ...props, ...(opts.geo ? { geo: opts.geo } : {}),
     ...(opts.props ?? {}), text: opts.text ?? '' }`.
  3. Size: for a copy, the source `w/h`. Otherwise resolve defaults the same way `create` does: apply
     `withThemeDefaults` when `themedDefaults()` is set, run `parseProps(type, props)` (`packages/mcp/src/schema.ts`
     ~119) and read `w/h`.
  4. `ends = this.arrowEnds(arrow)`; `tip = terminal === 'end' ? ends.b : ends.a`;
     `aim = arrowEndAim(kind, ends.a, ends.b, bend, terminal, ends.da, ends.db, ends.boxes)`; `side`, `first`,
     `box = placeNext(sourceBoxFor(first, side, gap), side, occupied, { mode: 'chain', gap })` with `occupied` built
     the way 08's `next()` builds it (non-arrow, non-frame `bounds()`).
  5. Parent: the smallest frame whose `bounds()` contains the box centre if 08's `next()`/another API method already
     has such a lookup; otherwise page (do not write a new frame search here).
  6. `[id] = this.create({ type, x: box.x, y: box.y, parentId, props })`;
     `this.spend(1); this.store.bindTerminal(arrow.id, terminal, id, SIDE_ANCHORS[OPPOSITE_SIDE[side]])`; if stepped,
     `this.update({ id: arrow.id, props: { [terminal]: contact - arrow.xy } })`. Add ids to `this.changed`.
  7. Return `{ id, terminal }`.

Runs inside `svc.write`, so it is one MCP undo unit like other tools.

### 6.5 MCP tool, codemode, docs

- `packages/mcp/src/tools.ts`, after `add_next_shape` (~371): `add_shape_at_arrow_end`, title "Add shape at arrow end".
  Description: "Add a shape at a loose (unattached) end of an arrow and attach the arrow to it, like the app's + on an
  arrow end. Copies the shape at the other end (sticky or geo) unless type/geo is given; otherwise the default shape.
  terminal: start|end (default: the loose end, end first). Optional text, props. Skips occupied spots. Returns { id,
  terminal }." Input: `{ boardId, arrowId: z.string(), terminal: z.enum(['start','end']).optional(), type:
  z.enum(['geo','sticky']).optional(), geo: z.string().max(64).optional(), text: z.string().max(10_000).optional(),
  props: z.record(z.string(), z.unknown()).optional() }`. Same `scopeChallenge` and annotations as `add_next_shape`.
- `packages/mcp/src/codemode/host.ts` (~19): `addAtArrowEnd: (id, o) => api.addShapeAtArrowEnd(String(id), (o ?? {}) as ...)`.
- `packages/mcp/src/codemode/typings.ts` (~46):
  `addAtArrowEnd(arrowId:string,o?:{terminal?:'start'|'end',type?:'geo'|'sticky',geo?,text?,props?}): {id,terminal}; // shape at a loose arrow end, bound`
- `packages/mcp/README.md` line 6: add the tool name and bump the count (44 → current + 1).
- `packages/mcp/test/http.test.ts` ~94: add the name to the expected tool list, right after `add_next_shape`.

## 7. Schema / data changes

None to the stored format. New records are ordinary shape + `BindingRecord` (precise). New schema exports are pure
functions only. No migration; old clients render the result correctly.

## 8. MCP parity

Covered in 6.4 / 6.5: `BoardApi.addShapeAtArrowEnd`, `BoardStore.bindTerminal`, tool `add_shape_at_arrow_end`,
codemode `board.addAtArrowEnd`. Side and box come from the same schema functions the app uses, so results match for
unrotated targets. Known difference: MCP resolves a bound other end from box-normalized anchors (as `elbowAxis` does
today), the app from the themed outline; the difference is sub-pixel to a few px and only affects the aim point.

## 9. Tests

`packages/schema/src/arrowEnd.test.ts`
- `arrowEndAim: straight returns the other end for each terminal`
- `arrowEndAim: elbow returns the last corner before the tip`
- `arrowEndAim: curved aims from the control point (default and explicit bend)`
- `arrowEndSide: right/left/top/bottom, diagonal picks the dominant axis, tie is horizontal`
- `arrowEndSide: degenerate defaults to right for end and left for start`
- `boxAtArrowEnd: facing-side midpoint equals the tip for all four sides`
- `sourceBoxFor + placeNext: first candidate is the tip box; a blocker steps it by size + gap`

`apps/web/src/app/engine/editor.test.ts`, new `describe("arrow end add")` after "quick-create" (~128). Helper: put a
loose straight arrow `(0,0) → (200,0)`, `setTool("select")`, select it.
- `shows a + on each loose end of a selected arrow`
- `no + when both ends are bound, the arrow is locked, the tool is not select, or text is being edited`
- `no + when the arrow is shorter than 40 screen px`
- `the + sits 22 screen px past the tip at any zoom`
- `click creates the default geo with its left-side midpoint on the tip, bound at EDGE_MIDPOINTS.left`
- `start terminal creates the shape before the arrow, bound at the side facing it`
- `up, down and left arrows pick bottom, top and right sides`
- `elbow and curved arrows pick the side of their last segment / tangent`
- `copies the other end's sticky/geo type and props with text cleared`
- `falls back to styles.geo when the other end is loose or bound to an image/text`
- `steps past an occupied spot and the arrow end follows the shape`
- `parents the new shape into the frame under it`
- `one undo removes the shape and binding and restores the arrow props` (pattern: `textEditor.stop()` then
  `undoStack.length === before + 1`, as in the quick-create test ~145)
- `selects the new shape and starts text editing`
- `pointer: click on the + creates; drag on the + moves the end without creating` (drive `tools` via
  `PointingInteraction` with `ptr()`, as existing interaction tests do)
- `hovering an unselected loose arrow sets arrowAddId; leaving the keep-alive area clears it`
- `Mod+Enter adds at the loose end; plain Enter still edits the label` (through 01's dispatcher)
- `arrowAddPlan writes nothing to the store` (ghost safety)

`packages/mcp/test/store.test.ts`
- `bindTerminal attaches a loose end with a precise anchor`
- `bindTerminal rejects a bound terminal, a locked arrow, a non-arrow, an arrow target and a missing shape`

`packages/mcp/test/connections.test.ts`
- `addShapeAtArrowEnd puts a default geo on the tip of a loose arrow and binds it`
- `addShapeAtArrowEnd copies the shape at the other end`
- `addShapeAtArrowEnd honours terminal, type, geo, text and props`
- `addShapeAtArrowEnd defaults to the start when only the start is loose`
- `addShapeAtArrowEnd skips occupied spots`
- `addShapeAtArrowEnd errors: both ends bound, locked arrow, not an arrow`
- `tool add_shape_at_arrow_end returns { id, terminal }` (via `buildServer`/`setup`, like the other tool tests there)

`packages/mcp/test/script.test.ts`
- `board.addAtArrowEnd works from a script` (create arrow, call, assert connections).

Parity (in `connections.test.ts`): `addShapeAtArrowEnd box equals boxAtArrowEnd/placeNext for the same inputs`.

## 10. Acceptance criteria

- [ ] Drawing an arrow into empty space leaves it selected with a "+" past its loose end(s); bound ends show none.
- [ ] Clicking the "+" creates the right shape on the tip, bound, selected, in text edit; a single undo reverts all.
- [ ] Dragging the "+" moves the arrow end and can bind it to an existing shape; nothing is created.
- [ ] Hovering the "+" shows a true translucent ghost; no store writes on hover.
- [ ] Works for straight, curved and elbow arrows, at zoom 0.25–4, mouse and touch.
- [ ] `Mod+Enter` and the `ArrowSection` button do the same; both appear in the shortcuts/controls reference.
- [ ] End handle, bend handle and quick dots still work when near the "+".
- [ ] MCP `add_shape_at_arrow_end` and `board.addAtArrowEnd` produce the same placement as the app.
- [ ] No second copy of the step/skip loop anywhere (`placeNext` only).
- [ ] No `innerHTML`, no new deps, no new origins.
- [ ] `npm run typecheck && npm test && npm run build` passes.

## 11. Risks

- **08's `placeNext` signature differs from the research sketch.** Mitigation in section 5 (synthetic source box, or a
  small optional parameter added to 08's function with a test).
- **Hit-target crowding** on short arrows or near shapes with quick dots. Order (dot, "+", handle), the 40 px length
  rule and the 16 px handle rule bound it; tests cover each.
- **Hover flicker** between `hoverId`, quick dots and `arrowAddId`. Keep one code path in `onPointerMove` and the
  keep-alive box; test the transitions.
- **Elbow re-route after binding** (the end gains a side direction). Tip stays on the shape; shape position is computed
  before binding, so the result is stable. If the elbow thread stores segments, re-test.
- **Curved aim duplicated** in `arrowRoute` and `arrowEndAim`. Cross-referenced comments plus a test comparing
  `arrowEndSide` against `headFrom(arrowRoute(...))` for a few curves.
- **MCP vs app tip difference** for a bound other end on themed outlines (few px). Documented in section 8.
- **`Mod+Enter` clash** if another W1/W2 plan claimed it for a selected arrow. 01's registry will flag duplicates;
  fall back to toolbar button only and report.
- **Merge friction** in `editor.ts`/`tools.ts` with 02, 03, 08. All changes here are additive blocks beside
  `quick*`; rebase after W2.

# Research: "+" on an arrow end to create a shape after it

Mirror of the shape hover dots (round-1 `hover-dots-*.png`): a loose arrow end gets a "+"; click it to add a shape bound to that end.

## 1. Current hover-dot mechanics (what to mirror)

All in `apps/web/src/app/engine/editor.ts` unless noted.

- Constants: `QuickDir` (125-126), `QUICK_DOT_OFFSET = 22` screen px (128), `QUICK_GAP = 80` page units (130). The MCP copy is `NEXT_STEP`/`NEXT_GAP` (`packages/mcp/src/board/api.ts:79-81`), a duplicate of the web code.
- State: `quickId` (shape whose dots show) and `quickHover` (dot under the pointer) (887-889).
- `quickEligible` (918): an unlocked `geo` or `sticky`. `quickTarget` (923): only with the select tool, no text edit, no active interaction (a `PointingInteraction` with no inner drag is fine). Uses the hovered shape, or else a single selected shape. Hidden when the shape is under 24 screen px.
- `quickDots` (942): side midpoints of the bounds, pushed out 22px/zoom. `quickDotAt` (964): hit radius 11px for mouse, 18px for touch.
- `quickBox` (973): same size as the source, offset by size + gap. If the spot is blocked it steps again, up to 10 times, using a `spatial.query` that ignores arrows and frames.
- `quickCreate` (990): copies `props` with `text: ""` and gives the shape the frame parent from `frameAt`. It makes an arrow with **hardcoded** black/solid/m (~1004-1011; it ignores `editor.styles`) and two precise bindings via `makeBinding` (2509) at `EDGE_MIDPOINTS[dir]` and the opposite side. The whole create is one undo step (`beginStep` plus `transact` with `merge`). It then selects the shape and calls `textEditor.start(id, false, step)`, so typing goes into the same undo step.
- Hover: `updateQuickHover` (1029). It keeps the dots while the pointer travels out to them, inside the bounds expanded by `(OFFSET+14)/z`. It runs from `onPointerMove` for mouse + select tool only (2214-2226). There is no hover on touch.
- Click vs drag: `tools.ts` `startSelect` (740-750) checks the dot **before** `handleAt` (751). It uses a `PointingInteraction` (`tools.ts:46`): a click calls `quickCreate`, and a drag starts an `ArrowCreateInteraction` from `quickEdgePoint`.
- Ghost: `renderQuick` (1371), called at 1303, draws a dashed rounded-rect ghost plus a preview arrow and the dots. It is a generic box, not the real shape. Separately, `renderPlacePreview` (1330) draws a true translucent record (`tools.placePreview`, `tools.ts:640`, `PREVIEW_OPACITY`) through `drawShape`, which is a better model for this feature's ghost.
- Arrow geometry: `handles()` (848) gives an arrow `start`/`end` handles at the outline ends, plus `mid` when it is bendable. The end handle is drawn at 1286ff (r=5.5) with a hit radius of 10/20. Ends come from `resolveArrowEnds` (`arrows.ts:156`), which sets `da`/`db` only for bound ends. The route comes from `arrowRoute` (`arrows.ts:200`, elbow via `elbowLayout`, `packages/schema/src/elbow.ts:66`). `headFrom(route, "end")` (`arrows.ts:222`) gives the point the tip aims from, so it yields the end direction for straight, curved and elbow arrows alike.
- End binding while dragging: `setArrowTerminal` (`tools.ts:354`). New targets get `midpointAnchorNear`. `ArrowCreateInteraction.up` (`tools.ts:~455`) selects the new arrow, so after drawing a loose arrow it is already selected. That is the moment the "+" should appear.

## 2. Competitors

| Product | Behavior |
|---|---|
| Miro | Blue dots on a selected shape: click makes a linked copy, or a line to a nearby object; drag draws a line. There is **"Insert shape"** in a selected connector's context menu (inserts between two shapes). Help docs describe no picker on a loose connector end. [help](https://help.miro.com/hc/articles/360017730733) |
| FigJam | Quick create: a hover icon on each side of a selected sticky or shape. A sticky makes a copy. A shape opens a **shape picker**, then the new shape is created with a connector. You can drag the preview anywhere, and clicking the same side again stacks shapes. Cmd/Ctrl+Enter adds the next item to the right. Text edit is active after create. Not on locked items. Loose connector ends stay unattached, with no menu. [quick create](https://figma-signup.helpjuice.com/work-on-boards/build-faster-with-quick-create-in-figjam), [connectors](https://help.figma.com/hc/en-us/articles/1500004414542) |
| Lucidchart | Releasing a line on blank canvas opens a **"shape auto-prompt"** menu: add a new object, or connect back. It is dismissed by clicking away, and there is a setting to turn it off ("After drawing lines: do nothing"). [help](https://help.lucid.co/hc/en-us/articles/16157138194836) |
| draw.io | Hover arrows on a shape: click, then pick the shape. **"Copy on Connect"** means a connector dropped on blank canvas creates a copy of the source shape. Holding Ctrl/Cmd while dropping places the connector only. [copy-on-connect](https://www.drawio.com/docs/manual/shapes/copy-on-connect/) |
| Whimsical | I could not confirm a current doc page. I remember that dragging a connector into empty space creates a new shape, but this is not verified. |

The common pattern: **copy the source shape by default**, with a picker as the secondary path. Nobody shows a persistent "+" on a loose end. Lucidchart and draw.io act on release instead. Our "+" is more explicit and doesn't hijack plain arrow drawing.

## 3. Recommended UX

**When the "+" shows** (`arrowAddTarget()`, modeled on `quickTarget`):
- Select tool, no text edit, no active drag (same guard as `quickTarget`).
- The arrow is unlocked and is either the **single selected shape** or (mouse only) **hovered**, with the pointer within ~40px of a free end. Selected is the main path: right after drawing a loose arrow it is already selected.
- Only on ends with **no binding** (`bindingsOf(id)`, `editor.ts:563`). Both ends bound: no "+". Both ends loose: a "+" on each end. The `start` end creates a shape "before" (the arrow points into the new shape's facing side either way).
- Hidden when the arrow is under ~40 screen px long. Also hidden when the end handle and the "+" would overlap.

**Where:** 22px/zoom beyond the tip, along the unit vector from `headFrom(route, terminal)` to the tip. That puts it outside the end handle (r=5.5, hit 10), so dragging the handle still works. Same look as the dots: r=5 → 7 on hover, ACCENT ring, with a small "+" glyph drawn on canvas (no DOM, no innerHTML).

**Click vs drag:** in `startSelect`, check the "+" before `handleAt`. A **click** creates the shape. A **drag** falls back to `ArrowHandleInteraction(arrowId, terminal)`, so the "+" acts as a bigger grab target for the end and never blocks re-targeting.

**What gets created:**
1. If the other end is bound to a `quickEligible` shape (geo or sticky): a copy of it with `text: ""`. Same type and props, like `quickCreate`, `api.next` and draw.io's copy-on-connect.
2. Otherwise (loose arrow, or the source is an image, text, frame or icon): the current default shape, `tools.buildBoxShape(editor, "geo", defaultBox(...))` (`tools.ts:595/613`). It follows `editor.styles.geo`, so the default-styles and theme "default node type" threads plug in here for free.
3. Picker (phase 2): right-click or long-press (touch, ~450ms) on the "+" opens a mini picker. Reuse `ShapePicker` (`ui/contextbar/sections/ShapeSection.tsx:128`) with sticky plus the 5-6 most-used geo kinds. Choosing one creates that kind. This matches the FigJam and Lucid secondary path without slowing down the default click.

**Placement orientation:** `dir = cardinal(tip - headFrom)`, the dominant axis (`cardinal` in `schema/elbow.ts:41`). Elbow end segments are already axis-aligned. The new shape's facing side is `opposite[dir]`. Place the box so that side's midpoint sits exactly on the tip (`ARROW_GAP = 0`), which keeps the arrow's length and look unchanged. If the spot is blocked, step along `dir` by size + `QUICK_GAP`, using the same skip loop as `quickBox`. The bound end follows the shape. Parent: `frameAt(boxCenter)`, as in `quickCreate`.

**Binding:** `makeBinding(arrowId, terminal, newId, EDGE_MIDPOINTS[opposite[dir]])`, a precise fixed contact. Also rewrite the arrow's `props[terminal]` to the contact point so the stored geometry matches.

**After create:** one undo step (shape + binding + arrow patch). Select the new shape, and for a geo or sticky start `textEditor.start(id, false, step)`, the same as hover dots. Its own hover dots then appear for the next hop, so the chain is arrow → "+" → type → dot → ...

**Ghost on hover:** a true translucent record drawn with `drawShape` and `PREVIEW_OPACITY` (as in `renderPlacePreview`), at the computed box. This is better than the generic dashed box in `renderQuick`, and the same helper could later replace that box.

**Keyboard (optional):** with a loose-ended arrow selected, Ctrl/Cmd+Enter does the same as clicking the "+". Coordinate with fast build mode before claiming the key.

## 4. Integration points

- `editor.ts` ~1049 (after `updateQuickHover`), new section:
  - `arrowAddTarget()` returns `{arrowId, terminal}[]`.
  - `arrowAddDots()`, `arrowAddAt(screen, touch)`, `arrowAddBox(arrowId, terminal)` (calls the shared placement helper).
  - `arrowAddShape(arrowId, terminal, kind?)` returns the new id.
  - `arrowAddHover` state.
  - Extend `updateQuickHover` (or a sibling called at 2219) and set the cursor to pointer on the "+".
- `editor.ts:1303`: render call `renderArrowAdd(ctx)` next to `renderQuick`.
- `tools.ts:740`: the `startSelect` branch, before `handleAt`.
- **Shared placement helper** (recommended): pull the step/skip loop out of `quickBox` (`editor.ts:973`) and `api.next` (`api.ts:420`) into `packages/schema/src/place.ts`: `nextBox(anchor: Box | {point, side}, dir, size, gap, isBlocked)`. Move `QUICK_GAP`/`NEXT_GAP` there too. The web app, MCP, this feature and fast build mode then all share one copy.
- UI: `ui/contextbar/sections/ArrowSection.tsx` could add an "Add shape" button when an end is loose, which is accessible without precise pointing. `Shortcuts.tsx` and the controls reference list get an entry.

## 5. MCP parity

- `BoardApi.addShapeAtArrowEnd(arrowId, opts?: { terminal?: 'end'|'start' /* default: the free end, preferring end */, type?: 'geo'|'sticky', geo?: string, text?: string, props?: Record<string, unknown> })` returns `{ id }`.
  - Errors: not an arrow, locked, or that terminal already bound (`invalid_input`).
  - The source shape is copied if the other end is bound to a geo or sticky. Otherwise it defaults to geo rectangle with the board defaults.
- Store (`packages/mcp/src/board/store.ts`): new `bindTerminal(arrowId, terminal, shapeId, anchor)`, next to `connect` (285) and `setConnectionAnchor` (314). Today there is no way to bind an existing arrow's end.
- Direction: computed from the arrow's own `props.start/end`, or from `elbowLayout(...).route` for elbows. The math lives in schema so MCP and web agree.
- Tool `add_shape_at_arrow_end` in `packages/mcp/src/tools.ts`, next to `add_next_shape` (371), with the same scope and annotations. The codemode typing goes in `codemode/typings.ts:46`, next to `next(...)`.

## 6. Tests

- Web `editor.test.ts`: a new `describe("arrow end add")` next to "quick-create" (128):
  - The "+" shows for a selected loose arrow, and not when both ends are bound, the arrow is locked, the tool is not select, or the arrow is tiny.
  - Click creates a shape whose facing-side midpoint equals the tip, bound with `EDGE_MIDPOINTS[opposite]`.
  - Right/left/up/down and elbow arrows pick the correct side.
  - It copies the source's type and props with text cleared, and falls back to `styles.geo` for a fully loose arrow.
  - It skips occupied spots, and the end follows. It parents into a frame.
  - A single undo removes the shape and binding and restores the arrow.
  - A drag on the "+" moves the end (`ArrowHandleInteraction`). Text editing starts afterwards.
- Shared helper unit tests in `packages/schema` (placement plus skip).
- MCP `test/connections.test.ts` (near 39) and `store.test.ts` (near 114):
  - Loose arrow → shape bound at the end.
  - Source copy, the `start` terminal, and explicit `type`/`geo`/`text`.
  - Errors for a bound end, a locked arrow, and a non-arrow.
- A `script.test.ts` case through codemode.

## 7. Conflicts / overlaps

- **Elbow segment drag / fixed connection points** (`arrows.ts`, `schema/elbow.ts`):
  - The "+" sits beyond the tip, while segment handles sit mid-route, but on short elbows the first segment handle can sit near the end. Hide the "+" when it overlaps any handle, and let handles win.
  - The new binding must use that thread's precise-anchor model (`makeBinding`, `isPrecise: true`). If that thread changes how elbow `bend`/segments are stored, binding the end will re-route the elbow; test that the route stays stable.
- **Fast build mode** (Ctrl+arrow next/branch): it has the same placement need (box beside a node, skip occupied, bind facing sides). Ship the shared `nextBox` helper first, or in whichever PR lands first. Also agree on Ctrl/Cmd+Enter.
- **Default styles / theme default node type:** the fallback shape kind and style come from `editor.styles`, so it should read from that thread's resolved defaults. Note that `quickCreate`'s arrow ignores styles (hardcoded black), a likely bug for that thread too.
- **Themes hover effects:** the "+" ghost should not trigger node hover effects.
- **Controls reference / tutorial:** add an entry and a tutorial step under "connecting arrows".
- Audience features and version history: no overlap.

## 8. Open questions

1. Show the "+" on hover over a loose end even when the arrow isn't selected, or only when selected? Recommendation: both on mouse, selected only on touch.
2. Should the default for a fully loose arrow be the board/theme default geo, or the last-created kind?
3. Is the picker in v1, or phase 2? Recommendation: phase 2.
4. Should the "+" also appear on bound arrows as a Miro-style "Insert shape" in the middle (split the arrow)? That is a separate, follow-up feature.
5. Should the new shape be same size as the source, or the default size when the source is huge (frame-sized geo)? Suggest clamping to 2x the default.

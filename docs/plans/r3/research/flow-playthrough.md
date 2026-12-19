# R3 research: Flow play-through animation

Ask (Nick): "Animation for edges to do a play-through of the flow (highlights edges and nodes sequentially downstream)."

## 1. Competitors

| Tool | What exists | Takeaway |
|---|---|---|
| draw.io | Per-connector **Flow Animation** style (marching dashes; duration default 500 ms, easing, direction normal/reverse/alternate). Separately, **custom link actions**: scripted sequences (`show`, `fadeIn`, `highlight` = coloured pulse, `flow` toggles a connector's animation, `wait N`), sequential by default, `immediate` for parallel. Effects are transient unless `transient:false`. | Closest analogue, but authored by hand (cell ids in a script). Confirms vocabulary: "flow", "highlight pulse", per-step wait, parallel steps, transient by default. |
| Miro | No animated connectors / flow playback. Open wish-list idea ("animated connector lines", cites draw.io). Has presentation mode + "bring everyone to me" / follow. | Gap in the market: a differentiator. |
| Lucidchart | No auto step-through of a flowchart; PM says "researching". Workaround: layers/slides revealed manually. | Same gap. |
| FigJam | No connector animation. **Spotlight**: presenter's viewport is followed by everyone; leaving spotlight is a click. | Model for multiplayer: presenter drives, viewers follow, can detach. |
| Whimsical, tldraw, Excalidraw | No flow playback. Excalidraw/tldraw only have frame-based presentation (plugins/examples). | Nothing to copy. |
| React Flow (lib) | `animated: true` edge = marching dashes; "animated SVG edge" example moves a dot along the path. | Visual idiom users know: a dot/dash travelling source -> target. |

Sources: drawio.com/docs/manual/styles/connector-animation-styles, drawio.com/docs/manual/links-tooltips-tags/animations-custom-actions, community.miro.com/ideas/animated-connector-lines-between-objects-27418, community.lucid.co/product-questions-3/automatic-flow-chart-presentation-11129, help.figma.com/hc/en-us/articles/360040322673 (spotlight), reactflow.dev/examples/edges/animating-edges.

## 2. Recommended UX

- **Start**: select exactly one shape (non-arrow) -> ContextMenu "Play flow from here" and a play button in the ContextBar. Selecting one arrow starts at that arrow's source. No default shortcut in v1 (Ctrl+Alt+P is taken in `ui/collab/Overlays.tsx:247`); add to shortcut reference list if one is picked later.
- **What plays** (BFS "waves", deterministic):
  1. Start node pulses (accent glow around its outline).
  2. Every outgoing arrow of the current frontier animates in parallel: a bright head travels along the route a -> b, leaving the arrow highlighted (stroke in accent, wider), ~600 ms at 1x.
  3. Their target nodes pulse/highlight (~300 ms dwell).
  4. Repeat with the new frontier. Branches run in parallel (wave = BFS depth), so a fork reads as a fork.
- **Cycles**: a node is expanded once. An arrow into an already-visited node still animates (shows the loop-back) in a dashed/dimmer variant, but does not re-expand. Optional "loop" toggle restarts from the start node after the end.
- **Direction**: start terminal -> end terminal. If only `arrowheadStart` is set (user drew it backwards) treat as reversed. No heads or both heads -> traverse both ways (undirected), never back into a visited node. Arrows with one unbound end are drawn as a dead-end wave step (highlight the arrow, no node).
- **Untouched content** is dimmed (~0.35 alpha) while playing so the path stands out; visited stays full colour. Toggle "Dim rest" in the bar (default on).
- **Controls**: a small floating player bar (bottom-centre, above toolbar): Play/Pause, Step back, Step forward, speed (0.5x / 1x / 2x), Loop, Stop. Keys while playing: Space = play/pause, Left/Right = step, Esc = stop. Clicking empty canvas or starting an edit stops. Pan/zoom does NOT stop.
- **Camera**: "Follow" toggle (off by default; on when presenting): smoothly `showBox` the union of current wave's nodes if they leave the viewport.
- **End**: hold final state ~1.5 s with everything visited lit, then fade overlays out (unless paused / loop).
- **Reduced motion** (`prefs.reducedMotion`, `prefs/prefs.ts:21`): no travelling dot / pulse; each step is an instant highlight with longer dwell (1 s). Manual stepping always available.
- **Exports**: never included (overlay-only, see below).

## 3. Code integration points

Graph (pure, shared with MCP):
- New `packages/schema/src/flow.ts` (exported from index): `flowEdges(records)` builds `{arrowId, from?, to?, directed}` from `BindingRecord` (`packages/schema/src/index.ts:208-216`, `terminal` start/end, `toId`) plus arrow `arrowheadStart/End` (`index.ts:128-129`). `flowOrder(startId, edges, opts?) -> { steps: Array<{ arrows: string[]; nodes: string[]; backArrows: string[] }>, truncated }`. Sibling order sorted by target position (top-to-bottom, left-to-right) or id for determinism. Cap steps/visited by `MAX_RECORDS`.
- Editor already indexes bindings: `rebuildBindings()` `apps/web/src/app/engine/editor.ts:550`, `bindingsOf(arrowId)` `:563`, `arrowsBoundTo(shapeId)` `:566`. Use these for live adjacency (cheaper than rescanning) or feed `store.bindings()` into `flowEdges`. Arrows bound to arrows don't exist (`resolveArrow` `:578` returns null for arrow targets).

Geometry for animation:
- Arrow route in page space: `editor.geom(arrow).path` (computed in `apps/web/src/app/engine/shapes.ts:109-121` via `arrowRoute`/`elbowLayout`); straight=2 pts, elbow=route, curved=33 pts. Need a new helper `polylineAt(route, t)` / `polylinePrefix(route, t)` next to `polylineMid` (`apps/web/src/app/engine/arrows.ts:233`) for the travelling head and partial stroke. `headFrom` (`arrows.ts:222`) for drawing a highlighted arrowhead.
- Node outline: `editor.geom(s)` / `contactGeom(s)` (`editor.ts:~588`), same as hover hint drawing in `renderOverlay` (`editor.ts:1221`, hover/bind-hint block right after).

Rendering:
- Draw the play-through on the **overlay canvas** in `renderOverlay()` (`editor.ts:1221`): screen space via `toS`, already redrawn independent of the scene (`requestRender(false)` only dirties overlay, `editor.ts:1135-1150`). Cheap per frame, never in PNG/SVG export (export uses `drawShape` only, `engine/export.ts`).
- Animation clock: while playing, schedule overlay-only frames each rAF (pattern: `schedule()` `editor.ts:1141`; GIF timer at `:1213` is the existing "keep animating" precedent). Stop scheduling when paused/stopped.
- Dimming: `RenderEnv.faded` (`render.ts:24-25`, applied `render.ts:474`, 0.3 alpha) is the eraser preview set (`tools.ts:541-558`). Don't reuse that Set (eraser clears it); add `RenderEnv.dimmed?: (id) => boolean` or a second set `flowDim`, passed in `renderEnv()` `editor.ts:1182`. Dimming requires scene re-render once per step, not per frame.
- Put state + stepping in a new module `apps/web/src/app/engine/flowPlay.ts` (class `FlowPlayer`: steps, clock, speed, `progress(now)` -> what to draw), owned by Editor (`editor.flow`), with `editor.playFlow(startId)` / `stopFlow()`. Keep drawing code in a function `drawFlowOverlay(ctx, player, editor, toS)` so editor.ts (2.5k lines) grows little.
- Keys: `onKeyDown` `editor.ts:2345` (Escape case `:2412`) — when `flow` is active, Esc/Space/arrows go to the player first.
- Store changes mid-play: subscribe; ids that vanish are skipped at draw time (geom null). Recompute order only on explicit restart (snapshot order at start; simpler and predictable).
- UI: ContextMenu entry in `apps/web/src/app/ui/ContextMenu.tsx` (near "Line type"/"Reverse direction" `:49-56`), ContextBar play button, new `ui/FlowPlayerBar.tsx` subscribed via `emitUi`/`UiState` (`editor.ts:~400 computeUi`, add `flow: {playing, step, total, speed} | null`).
- Camera follow: `editor.showBox(box)` `editor.ts:1085` (passes `{follow:true}` so it doesn't count as a user camera move).

## 4. Local vs synced

Recommend: **v1 local-only** (pure overlay, nothing written to the doc, no undo entries). It's a viewing aid; most use is one person explaining their own flow, or on a screen share.

**v2 "Play for everyone"** (only while presenting, matches FigJam spotlight / our presentation follow):
- Add `flow: FlowPlay | null` to the collab map (`packages/schema/src/collab.ts`, `COLLAB_MAP` `:23`, state `:226`), zod: `{ id, by: Author, startId: ShapeIdRef, step: int 0..MAX, playing: bool, speed: 0.5|1|2, startedAt }`. Presenter writes start/step/pause; viewers compute `flowOrder` locally from the same doc and render step N (no clock sync needed: presenter publishes step index; viewers animate the step locally on change). Validate with zod like `Presentation` (`collab.ts:82`).
- Viewer detaches the same way as presentation (`BoardSession` user-camera detach, `apps/web/src/sync/session.ts:64-72`); reuse "rejoin".
- Don't use awareness for this: awareness is per-client untrusted presence (`sync/presence.ts`); collab map already has the presenter model and MCP tooling.

## 5. MCP parity

- New read-only tool `get_flow` (`packages/mcp/src/tools.ts`, near `connect_shapes` `:349`): input `{ boardId, startId, maxSteps? }` -> `{ steps: [{ step, arrows:[{id,label?}], nodes:[{id,type,text}], loopBacks:[...] }], unreachable?: count, truncated }`. Backed by `BoardApi.flowOrder(startId)` in `packages/mcp/src/board/api.ts` reusing `connections()` (`api.ts:161`) data shape or calling the shared `flowOrder` from `@open-board/schema`. Agents use it to narrate a process, verify a generated flowchart ("is every node reachable from Start?"), or find dead ends. Annotations: readOnlyHint true.
- Per CLAUDE.md, parity = BoardApi + tool + **script typings** (`packages/mcp/src/codemode`): expose `api.flowOrder(startId)` to `run_board_script` too.
- v2: extend the `presentation` tool (`tools.ts:798`) with actions `flow_start {startId}`, `flow_step {dir}`, `flow_stop`, or a separate `play_flow` tool, so an agent presenter can walk people through a flow.

## 6. Tests to add

- `packages/schema/src/flow.test.ts`: linear chain; fork (parallel wave); merge (node visited once); cycle (back-edge reported, terminates); reversed head direction; undirected (no heads / both heads); dangling end; self-loop arrow (same shape both ends); unknown start id; cap/truncation on large graph; deterministic sibling order.
- `apps/web/src/app/engine/arrows.test.ts`: `polylineAt`/`polylinePrefix` at t=0, 0.5, 1 on straight/elbow/curved, zero-length route.
- `apps/web/src/app/engine/flowPlay.test.ts`: player timing (`progress(now)` per speed), step fwd/back clamps, pause/resume, loop, reduced-motion mode, shape deleted mid-play is skipped.
- `editor.test.ts`: `playFlow` sets dimmed set, Esc stops, starting a text edit stops, nothing written to store / no undo entry.
- `packages/mcp/test/connections.test.ts` (or new `flow.test.ts`): `get_flow` output for a fork+cycle board; not_found on bad start id.
- v2: `collab.test.ts` FlowPlay zod validation (bad step, bad id rejected) + start/step/stop.

## 7. Risks / conflicts with in-flight work

- **Elbow arrow segment drag / fixed connection points** (arrows.ts, `packages/schema/src/elbow.ts`): we only read `geom().path`; adding `polylineAt` to arrows.ts may textually collide. Low risk; put helpers in a separate `engine/polyline.ts` if the elbow branch is open.
- **Audience engagement (PR #56)** edits `collab.ts` / `session.ts` (voting, reactions, join flow) — the v2 `flow` collab key collides textually there. Do v2 after #56 lands.
- **Theme hover effects (R3)** also draw on hover in `renderOverlay` / RenderEnv; coordinate a single "per-shape overlay effect" hook (highlight/glow) so flow highlight and theme hover share code and don't fight (flow wins while playing).
- **Fast build mode / connect-two-nodes (R3)** need the same adjacency helpers (successors of a node by side) — put the graph code in `packages/schema/src/flow.ts` once and reuse.
- **Default styles / version history**: no overlap (no doc writes in v1). Version-history preview mode should disable playing (or just works since overlay-only).
- Perf: per-frame overlay redraw is cheap, but dimming needs scene redraws per step; with >300 visible shapes keep dimming to step boundaries only. Cap highlighted elements (e.g. 500 per wave) for huge boards; board caps (`MAX_RECORDS`) bound the graph.
- Private mode: skip shapes `editor.isHidden(s)` so play doesn't reveal hidden items' positions; for MCP, `get_flow` must apply the same private-mode filtering the other read tools use.
- Accessibility: announce "Step 3 of 7: <node text>" via an aria-live region in the player bar (uses textContent, never innerHTML).

## 8. Open questions

1. Branch semantics: parallel waves (recommended) vs depth-first one path at a time (more "story"-like for decision trees)? Could be a toggle later.
2. Start from multiple selected nodes (all as wave 0)? Easy with BFS; recommend allowing it.
3. Should "Play" also be offered on frames (play from nodes with no incoming arrows inside the frame)? Nice auto-start: "sources" = in-degree 0.
4. Highlight colour: theme accent (`ACCENT`) or per-theme token in `packages/schema/src/themes` (ties into R3 theme hover effects)?
5. Persisted per-arrow "always animate" (draw.io Flow Animation style, marching dashes) — separate feature with schema change (`props.animated`); out of scope here unless Nick wants it.
6. v2 sync: needed in R3, or local-only is enough for now?

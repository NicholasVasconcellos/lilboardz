# 07 — Flow play-through

Wave 2. Owns `packages/schema/src/graph.ts`. Research: `docs/plans/r3/research/flow-playthrough.md`.
Line numbers below were checked against `r3-features` before Wave 1 landed; re-locate by symbol name if they moved.

## 1. Goal

Pick a shape and press Play: the board walks the flow downstream, lighting each arrow and the shapes it reaches, one wave at a time, with play/pause/step controls.
v1 plays only on your own screen and writes nothing to the board. "Play for everyone" while presenting is a separate later phase (Phase B).

### Key decisions for Nick

- **Only you see it in v1.** Playing a flow is a viewing aid on your screen (works fine over a screen share). "Play for everyone while presenting" is designed here but ships later, after the audience-engagement work lands.
- **Forks play side by side.** When a shape has several arrows out, all branches advance together, one hop per step. A one-path-at-a-time "story" mode is left for later.
- **How to start:** select a shape (or an arrow, or a frame) and use the Play button in the floating bar, right-click "Play flow from here", or press Shift+P. Right-click on empty canvas offers "Play flow from the start" (begins at every shape that has no arrow coming in).
- **Look:** arrows and shapes light up in the theme's selection colour and everything not yet reached is dimmed. With "Reduce motion" on there is no moving dot or pulse, just one highlight per step.
- **Not included:** arrows that animate all the time (marching dashes saved on the arrow). That is a different feature with a data change; say if you want it.

## 2. Scope

In (Phase A, this plan's deliverable):
- `packages/schema/src/graph.ts`: pure graph helpers (edges from bindings, outgoing/incoming, downstream, connected, sources, flow order). Shared with 02 (select connected/downstream), 05 (layout), 08/10 if they need adjacency.
- Local play-through: overlay animation, dimming, floating player bar, keys, camera follow toggle, reduced motion, aria-live step announcements.
- MCP: read-only `get_flow` tool, `BoardApi.flow()`, script typing `board.flow()`.

Out (later):
- Phase B presenter sync (specified in section 6B; do not execute in R3 unless Nick asks, and only after PR #56 lands).
- Depth-first "one path at a time" mode; per-theme highlight token; persisted per-arrow "always animate"; a smooth camera tween; playing inside version-history preview (works by accident since nothing is written; not tested).

## 3. UX spec

**Start**
- Selection of 1+ non-arrow shapes: all selected shapes that have at least one arrow leaving them are wave 0. Shapes with nothing leaving are ignored; if none qualify the entry points are hidden/disabled.
- Selection of exactly one arrow: starts at the shape the arrow leaves from (its `from` end).
- Selection of exactly one frame: starts at the sources inside it (children with no incoming arrow and at least one outgoing). Traversal is not limited to the frame.
- Nothing selected: canvas context menu "Play flow from the start" = all sources on the board. Disabled when there are none (empty board or pure cycles).
- Entry points: ContextBar button "Play flow" (only shown when playable), selection ContextMenu "Play flow from here" (keys Shift+P), canvas ContextMenu "Play flow from the start", shortcut Shift+P (same rule as the button; no-op with a toast "Nothing flows out of this shape." when a selection exists but is not playable).
- Starting while already playing restarts from the new start.

**What plays** (breadth-first waves; the order is computed once at start and not recomputed)
- Step 1: start shapes pulse (400 ms at 1x).
- Each next step (900 ms at 1x): every arrow leaving the previous wave fills in from tail to head with a travelling dot (600 ms), then the shapes it reaches pulse (300 ms). Arrows stay lit, reached shapes stay outlined.
- A shape is expanded once. An arrow into an already-reached shape still plays, drawn dashed and fainter (loop-back or merge), and does not re-pulse the shape.
- An arrow whose far end is not attached plays and ends in a small ring (dead end).
- Direction: the end with the stronger head wins (`arrow` > `dot` > `none`). Equal heads on both ends (none/none, arrow/arrow, dot/dot) = two-way: it can be walked from either side, once.
- End: hold the lit result 1.5 s, fade 300 ms, then the player closes. With Loop on, restart at step 1 after the hold. Paused players never auto-close.
- Hidden items (private mode) are never traversed or highlighted. Shapes deleted mid-play are skipped; moved shapes are followed (geometry is read live).

**Dimming**: "Dim rest" on by default. Shapes not yet reached draw at 0.35 opacity; frames are never dimmed. Reached shapes and the current step's arrows and targets are at full opacity from the start of their step.

**Player bar** (`role="toolbar"`, `aria-label="Flow playback"`, bottom centre above the main toolbar): Step back, Play/Pause, Step forward, "3 / 7", speed (0.5x / 1x / 2x cycle button), Loop (toggle), Dim rest (toggle), Follow (toggle), Stop. All are real buttons with `aria-label`, `aria-pressed` on toggles, visible focus. A visually hidden `aria-live="polite"` line announces "Step 3 of 7: Review, Approve" (up to 3 shape texts, each cut to 40 chars; React text nodes only, never `innerHTML`).

**Keys while a flow is active** (canvas focused, not typing): Space = play/pause, Right = step forward, Left = step back, Up/Down = swallowed (no nudge), Esc = stop. Stepping pauses and shows the step fully drawn. Play at the end restarts. All other keys behave as usual.

**Stops when**: Esc, Stop button, a tap/click on empty canvas (not a drag, not a pan, not a pinch), text editing starts, the tool changes to anything but Select or Hand, the editor is destroyed. Pan, zoom, selecting or dragging shapes do not stop it.

**Follow** (off by default): on each step, if the union of the step's shapes is not fully inside the viewport, centre it keeping the zoom, or zoom out just enough to fit with 96 px padding. Uses `setCamera(..., { follow: true })` so it does not count as a user camera move.

**Reduced motion** (`motionOff()`): no travelling dot, no pulse, no fade; each step appears at once and lasts 1000 ms at 1x. Manual stepping is unchanged.

**Touch**: start from the ContextBar button; bar buttons are 36 px min targets; tap on empty canvas stops; two-finger pan/zoom does not.

**While presenting** (v1): the flow is still local; flow keys take priority over the presenter's slide keys while a flow is active.

**Exports / recording**: nothing of the play-through is in PNG/SVG export or copy-as-image (overlay canvas, and `dim` is not part of `renderEnv()`).

## 4. Decisions on research open questions

1. Branch semantics: parallel waves. Depth-first mode is later.
2. Multiple start shapes: yes, all are wave 0.
3. Frames: yes, a single selected frame starts from its sources; empty selection has "from the start".
4. Highlight colour: `ACCENT` (`theme.canvasUi.selection`). No new theme token.
5. Persisted "always animate" arrows: out of scope.
6. Sync: local-only in R3; Phase B specified below, not executed.

Extra decisions: shortcut Shift+P (free today: `handleCommandKey` uses Shift+R/H/V only, plain P is Pen); graph code lives in `graph.ts` per the brief (not `flow.ts` as the research suggested); polyline helpers go in a new `engine/polyline.ts` to stay out of `arrows.ts` (elbow thread).

## 5. Dependencies and conflicts

- **01 shortcuts-reference (keymap owner)**: register `flow.play` (Shift+P, scope `selection`), `flow.toggle` (Space), `flow.next` (ArrowRight), `flow.prev` (ArrowLeft), `flow.stop` (Escape) in `packages/schema/src/keymap.ts`, the last four in a new scope `"flow"` that outranks `board`, `selection` and `presenting`. Adding the scope value is a one-line edit to 01's file; `chordConflicts()` must treat `flow` as non-overlapping with the others (it is modal). If 01 has not landed, use the fallback intercept in step A7 and add the rows to `ui/Shortcuts.tsx` `GROUPS` ("View": "Shift P — Play flow from selection").
- **04 theme-hover (motion owner)**: import `motionOff` from `apps/web/src/app/prefs/motion.ts`. If the file does not exist yet, create it by moving `motionOff()` from `ui/toolbarDrag.ts:29` verbatim and re-exporting it from `toolbarDrag.ts`. 04's hover drawing and this overlay both live in `renderOverlay`; the flow block is added as one call after the selection outlines, so the two do not share code. Hover keeps working during play.
- **02 multi-select**: consumes `downstream()` / `connected()` from `graph.ts`. No dependency in the other direction.
- **05 auto-align**: may consume `graphEdges()` (it wants start->end even when undirected: use `reversed`/`directed` to recover raw terminals). No dependency in the other direction.
- **03, 08, 10**: none. Do not touch `facingSide`, `newArrowProps`, `placeNext`.
- **Elbow segment drag thread**: we only read `editor.geom(arrow).path`. No edits to `arrows.ts` or `packages/schema/src/elbow.ts`.
- **Audience engagement (PR #56)**: Phase A touches no collab files. Phase B edits `collab.ts` / `session.ts` and must wait for #56.
- **Default styles, version history, toolbar customization**: no overlap (no doc writes; the bar is its own island, not a toolbar item).

## 6. Implementation

### 6A. Phase A — local play-through (small commits, in order)

**A1. `packages/schema/src/graph.ts` + export** (commit: "schema: pure graph helpers")

Types only from `./index` (`import type`, to avoid a runtime cycle; do not import `MAX_RECORDS` as a value).

```ts
export interface GraphSource {
  bindings: Iterable<Pick<BindingRecord, "id" | "fromId" | "toId" | "terminal">>;
  /** Head styles of an arrow. undefined = not an arrow, missing or hidden: the edge is dropped. */
  arrow(id: string): { arrowheadStart: Arrowhead; arrowheadEnd: Arrowhead } | undefined;
  /** false = not a usable node (missing, an arrow, hidden): that end counts as unattached. Default: always true. */
  node?(id: string): boolean;
}
export interface GraphEdge {
  arrowId: string;
  /** Tail node (where the flow leaves). For undirected edges: the start terminal. */
  from?: string;
  /** Head node. For undirected edges: the end terminal. */
  to?: string;
  directed: boolean;
  /** true when `from` is the arrow's end terminal (drawn backwards). */
  reversed: boolean;
}
export interface Graph { edges: GraphEdge[]; byNode: Map<string, GraphEdge[]>; byArrow: Map<string, GraphEdge> }
export interface Hop { arrow: string; from: string; to?: string }
export interface FlowStep { nodes: string[]; arrows: Hop[]; backArrows: Hop[]; deadEnds: Hop[] }
export interface FlowOrder { start: string[]; steps: FlowStep[]; truncated: boolean }
export interface FlowOptions {
  /** Sort key for siblings; default id order. */
  pos?: (id: string) => { x: number; y: number } | undefined;
  maxSteps?: number;   // default FLOW_MAX_STEPS
  maxItems?: number;   // default FLOW_MAX_ITEMS (nodes + arrows visited)
}
export const FLOW_MAX_STEPS = 2000;
export const FLOW_MAX_ITEMS = 20_000; // keep equal to MAX_RECORDS (asserted in the test)

export function edgeDirection(a: { arrowheadStart: Arrowhead; arrowheadEnd: Arrowhead }): "forward" | "reverse" | "none";
export function edgeOf(arrowId: string, bindings: Iterable<…>, src: Pick<GraphSource, "arrow" | "node">): GraphEdge | null;
export function graphEdges(src: GraphSource): GraphEdge[];
export function buildGraph(edges: readonly GraphEdge[]): Graph;
export function outgoing(g: Graph, nodeId: string): Hop[];   // directed edges leaving nodeId + undirected edges touching it (far side as `to`)
export function incoming(g: Graph, nodeId: string): Hop[];   // mirror of outgoing
export function sources(g: Graph, within?: (id: string) => boolean): string[]; // nodes with >=1 outgoing directed/undirected hop and no incoming directed edge; undirected-only nodes are not sources
export function downstream(g: Graph, startIds: readonly string[]): { nodes: string[]; arrows: string[] }; // follows direction, includes the start ids
export function connected(g: Graph, startIds: readonly string[]): { nodes: string[]; arrows: string[] }; // ignores direction
export function flowOrder(g: Graph, startIds: readonly string[], opts?: FlowOptions): FlowOrder;
```

Rules:
- `edgeDirection`: rank `arrow`=2, `dot`=1, `none`=0. end > start -> forward; start > end -> reverse; equal -> none.
- `graphEdges`: sort bindings by `id`, group by `fromId`; per arrow keep the first binding for each terminal (malformed docs can hold duplicates). Skip arrows where `src.arrow()` is undefined. An end whose `toId` fails `src.node` is undefined. Drop edges with neither end. Output sorted by `arrowId`.
- Self-loop (`from === to`) is one edge; `outgoing` returns it once.
- `flowOrder`: `start` = unique start ids that exist in `g.byNode`, sorted. `steps[0] = { nodes: start, arrows: [], backArrows: [], deadEnds: [] }`. For each next step, for every node of the previous step's `nodes` (in order) take `outgoing()` hops whose arrow is not yet used; mark the arrow used; classify: no `to` -> `deadEnds`; `to` already visited (including a self-loop) -> `backArrows`; else -> `arrows` and add `to` to this step's `nodes` (once; a second hop into the same new node in the same step is also in `arrows`). Stop when a step would be empty. `truncated = true` and stop when `maxSteps` or `maxItems` is hit. Sort `nodes` by `pos` (y, then x, then id) or id; sort hop lists by (`to` rank, arrow id).
- Unknown start id: ignored; all unknown -> `{ start: [], steps: [], truncated: false }`.
- No DOM, no Yjs, no zod at runtime.

`packages/schema/src/index.ts`: add `export * from "./graph";` after `export * from "./elbow";` (line 21).

**A2. `apps/web/src/app/engine/polyline.ts`** (commit: "engine: polyline helpers")

```ts
export function polylineLength(pts: readonly Vec[]): number;
export function polylineAt(pts: readonly Vec[], t: number): Vec;        // t clamped 0..1 by length; [] -> {0,0}; zero length -> pts[0]
export function polylinePrefix(pts: readonly Vec[], t: number): Vec[];  // points from start up to polylineAt(t); t<=0 -> [pts[0]]
```
Uses `dist` from `./geom`. Leave `polylineMid` in `arrows.ts` alone.

**A3. `apps/web/src/app/prefs/motion.ts`**: only if 04 has not created it (see section 5).

**A4. `apps/web/src/app/engine/flowPlay.ts`** (commit: "engine: FlowPlayer") — pure, no DOM, time passed in.

```ts
export type FlowSpeed = 0.5 | 1 | 2;
export const FLOW = { PULSE_MS: 400, TRAVEL_MS: 600, DWELL_MS: 300, REDUCED_STEP_MS: 1000, END_HOLD_MS: 1500, FADE_MS: 300, MAX_DT_MS: 100, DIM_ALPHA: 0.35 } as const;
export interface FlowFrame { step: number; travel: number; pulse: number; alpha: number } // travel/pulse 0..1 for the current step; alpha 1..0 during the end fade
export class FlowPlayer {
  readonly order: FlowOrder;
  playing = true; speed: FlowSpeed = 1; loop = false; reduced: boolean;
  constructor(order: FlowOrder, opts: { reduced: boolean; now: number });
  get step(): number; get total(): number;
  play(now: number): void;        // at the end: restart from step 0
  pause(): void;
  toggle(now: number): void;
  stepBy(dir: 1 | -1): void;      // pauses, clamps, shows the step complete
  setSpeed(s: FlowSpeed): void;
  /** Advance the clock. dt = min(now - last, MAX_DT_MS) * speed, only while playing. */
  tick(now: number): { stepChanged: boolean; changed: boolean; finished: boolean };
  frame(): FlowFrame;
  /** Everything lit up to and including the current step (cached per step). */
  lit(): { nodes: ReadonlySet<string>; arrows: ReadonlySet<string> };
  current(): FlowStep;
}
```
Step duration: reduced -> `REDUCED_STEP_MS`; step 0 -> `PULSE_MS`; else `TRAVEL_MS + DWELL_MS`. Step 0: `pulse = t / PULSE_MS`, `travel = 1`. Later steps: `travel = t / TRAVEL_MS`, `pulse = (t - TRAVEL_MS) / DWELL_MS`, clamped. Reduced or after `stepBy`: `travel = pulse = 1`. After the last step: hold `END_HOLD_MS`; then loop -> step 0 (`stepChanged`), else fade `alpha` to 0 over `FADE_MS` (0 ms when reduced) and return `finished`. `changed` is false when nothing visible moved (paused, hold, reduced mid-step). The `MAX_DT_MS` clamp stops a background tab from skipping steps.

**A5. `apps/web/src/app/engine/flowDraw.ts`** (commit: "engine: flow overlay drawing")

```ts
export interface FlowDrawDeps {
  shape(id: string): ShapeRecord | undefined;      // store.getShape, undefined if hidden
  geom(s: ShapeRecord): ShapeGeom;
  contactGeom(s: ShapeRecord): ShapeGeom;
  startNode(arrowId: string): string | undefined;  // toId of the start-terminal binding
  toS(p: Vec): Vec; zoom: number; viewport: Box;
}
export function drawFlowOverlay(ctx: CanvasRenderingContext2D, p: FlowPlayer, d: FlowDrawDeps): void;
```
- Route of a hop: `geom(arrow).path ?? outline`; reverse the array when `hop.from !== startNode(hop.arrow)` (self-loops: never reverse).
- Earlier steps' hops: full route, `ACCENT`, round caps, width `max(3, STROKE_WIDTH[size] * zoom + 2)`, alpha 0.9. Back hops: `setLineDash([6, 4])`, alpha 0.6. Dead ends: full route + 5 px ring at the tip.
- Current step hops: `polylinePrefix(route, travel)` with the same stroke; when `travel < 1` a dot r=5 at `polylineAt(route, travel)` filled `ACCENT` with a 1.5 px `HANDLE_FILL` ring.
- Lit nodes: closed shapes use `contactGeom(s).outline`, others `boxCorners(g.bounds)`; stroke `ACCENT` 2.5 px alpha 0.9. Current step nodes are drawn only once `travel >= 1` (step 0: always) with an extra ring: width `2.5 + 8 * (1 - pulse)`, alpha `0.35 * (1 - pulse)`.
- Multiply every alpha by `frame.alpha`. Skip ids whose shape is gone or whose bounds miss `viewport`; draw at most 500 hops and 500 nodes per frame (current step first).
- `save()`/`restore()` around the block; reset `lineDash`.

**A6. `apps/web/src/app/engine/render.ts`** (commit: "render: dim predicate")
- `RenderEnv` (line 19): add `/** Shapes drawn dimmed (flow play-through). */ dim?: (s: ShapeRecord) => boolean;`
- Line 474: `ctx.globalAlpha = s.opacity * (env.faded?.has(s.id) ? 0.3 : env.dim?.(s) ? FLOW_DIM_ALPHA : 1);` with `FLOW_DIM_ALPHA = 0.35` exported from `render.ts` (flowPlay's `FLOW.DIM_ALPHA` re-uses it; do not import flowPlay into render).
- Do not add `dim` to `Editor.renderEnv()`: `export.ts:56` spreads it and exports must stay clean.

**A7. `apps/web/src/app/engine/editor.ts`** (commit: "editor: play flow")
- `UiState` (line 93): add `flow: FlowUi | null;` and `canPlayFlow: boolean;` where
  `export interface FlowUi { playing: boolean; step: number; total: number; speed: FlowSpeed; loop: boolean; dim: boolean; follow: boolean; label: string }`.
- Fields: `flow: FlowPlayer | null = null; flowDim = true; flowFollow = false; private flowTap: Vec | null = null;`
- `private graphSource(): GraphSource` — `bindings: this.store.bindings()`; `arrow(id)`: shape is an arrow and not `isHidden` -> its `arrowheadStart/End`; `node(id)`: shape exists, type is not `arrow`, not `isHidden`.
- `flowStartIds(): string[]` — per section 3 "Start". For the cheap check use `edgeOf(arrowId, this.bindingsOf(arrowId), src)` over `this.arrowsBoundTo(id)` (no full graph). Frame and empty-selection cases build the full graph and call `sources()`; frame: `within = (id) => store.getShape(id)?.parentId === frame.id`. Return [] when the selection is larger than 200.
- `canPlayFlow` in `computeUi()` (line 399): `this.selection.size > 0 && this.selection.size <= 200 && this.flowStartIds().length > 0`. (Empty selection is evaluated lazily by the canvas menu via `canPlayFlowFromStart()`.)
- `canPlayFlowFromStart(): boolean` — `this.selection.size === 0 && sources(buildGraph(graphEdges(this.graphSource()))).length > 0`; called only when the canvas menu opens.
- `playFlow(startIds: string[] = this.flowStartIds()): boolean` — build `buildGraph(graphEdges(src))`, `flowOrder(g, startIds, { pos: (id) => { const s = store.getShape(id); return s && { x: s.x, y: s.y }; } })`; if `steps.length < 2` -> `toast("Nothing flows out of this shape.")`, return false. Else `this.flow = new FlowPlayer(order, { reduced: motionOff(), now: performance.now() })`, `if (order.truncated) toast("This flow is very large. Only the first part plays.")`, `requestRender()`, `emitUi()`, `flowFollowStep()`, return true.
- `stopFlow()` — no-op when null; `this.flow = null; this.flowTap = null; requestRender(); emitUi()`.
- `flowCommand(c: "toggle" | "next" | "prev" | "speed" | "loop" | "dim" | "follow")` — refreshes `flow.reduced = motionOff()`, applies, `requestRender(c === "dim" || stepChanged)`, `emitUi()`. `speed` cycles 0.5 -> 1 -> 2 -> 0.5.
- `computeUi`: `flow: this.flow ? { playing, step: flow.step + 1, total: flow.total, speed, loop, dim: this.flowDim, follow: this.flowFollow, label } : null`; `label` = `Step N of M` + `: ` + up to 3 current-step node texts (`props.text`, whitespace collapsed, 40 chars each), computed in a small private `flowLabel()`.
- Clock: in `schedule()` (line 1141) at the top of the rAF callback, after `this.frame = 0`:
  ```ts
  const f = this.flow;
  if (f) {
    const r = f.tick(performance.now());
    if (r.finished) this.stopFlow();
    else {
      if (r.stepChanged) { if (this.flowDim) this.dirtyScene = true; this.flowFollowStep(); this.emitUi(); }
      if (r.changed || r.stepChanged) this.dirtyOverlay = true;
    }
  }
  ```
  and at the end of the callback: `if (this.flow?.playing) this.schedule();`. (`stopFlow` and `emitUi` inside the callback are safe: `this.frame` is already 0.)
- `renderScene()` (line 1199): `const env = { ...this.renderEnv(), frost: …, dim: this.flowDimFn() };` where `flowDimFn()` returns undefined unless `flow && flowDim`, else `(s) => s.type !== "frame" && !lit.nodes.has(s.id) && !lit.arrows.has(s.id)` with `lit = flow.lit()` captured once per scene render.
- `renderOverlay()` (line 1221): after the selection outlines / handles block and before `this.renderQuick(ctx)`, `if (this.flow) drawFlowOverlay(ctx, this.flow, { shape: (id) => { const s = this.store.getShape(id); return s && !this.isHidden(s) ? s : undefined; }, geom: this.geom, contactGeom: (s) => this.contactGeom(s), startNode: (a) => this.bindingsOf(a).find((b) => b.terminal === "start")?.toId, toS, zoom: this.camera.z, viewport: this.viewport });`
- `private flowFollowStep()` — when `flowFollow`: union `geom(s).bounds` of the current step's nodes (fall back to its hops' arrows); if not `boxContainsBox(this.viewport, box)`: `z = Math.min(this.camera.z, clampZoom(Math.min(this.width / (box.w + 192 / z0), this.height / (box.h + 192 / z0))))` (simple: compute fit zoom with 96 screen px padding, never zoom in), then `setCamera({ x: this.width / 2 / z - c.x, y: this.height / 2 / z - c.y, z }, { follow: true })`.
- Keys. If 01's dispatcher exists: register handlers for `flow.play`, `flow.toggle`, `flow.next`, `flow.prev`, `flow.stop`; the dispatch context gets `flow: !!editor.flow`; also bind ArrowUp/ArrowDown in scope `flow` to a no-op (or have the scope swallow arrows) so selection nudge does not fire. Fallback (01 not landed), in `onKeyDown` (line 2345) right after the two `isCanvasTarget` guards and before the `e.code === "Space"` block:
  ```ts
  if (this.flow && !mod && !e.altKey) {
    const k = e.key;
    if (e.code === "Space") { e.preventDefault(); this.flowCommand("toggle"); return; }
    if (k === "ArrowRight" || k === "ArrowLeft") { e.preventDefault(); this.flowCommand(k === "ArrowRight" ? "next" : "prev"); return; }
    if (k === "ArrowUp" || k === "ArrowDown") { e.preventDefault(); return; }
    if (k === "Escape") { e.preventDefault(); this.stopFlow(); return; }
  }
  if (!mod && !e.altKey && e.shiftKey && e.code === "KeyP") { e.preventDefault(); if (this.selection.size) this.playFlow(); return; }
  ```
- Presenter keys: in `ui/collab/Overlays.tsx` `usePresentShortcut` (line 247), after the Ctrl+Alt+P branch add `if (editor.flow) return;` so flow keys win (with 01 landed this is the scope priority instead).
- Stop hooks: `setTool()` (line 1496): `if (tool !== "select" && tool !== "hand") this.stopFlow();`. `TextEditor.start()` (`textEditor.ts:92`), after the early returns: `this.editor.stopFlow();`. `destroy()`: `this.flow = null`.
- Tap on empty canvas: in `onPointerDown` (line 2136) set `this.flowTap = null` at the top; just before `this.interaction = tools.startInteraction(this, info)` add `if (this.flow && this.tool === "select" && !this.getShapeAt(info.page)) this.flowTap = info.screen;`. Two-finger branch already returns earlier; also set `flowTap = null` there. In `onPointerUp`, after `const info = …`: `if (this.flowTap && dist(this.flowTap, info.screen) < 8) this.stopFlow(); this.flowTap = null;`.

**A8. UI** (commit: "ui: flow player bar and entry points")
- New `apps/web/src/app/ui/FlowPlayerBar.tsx`: `export function FlowPlayerBar({ editor }: { editor: Editor })`; `const f = useUi(editor).flow; if (!f) return null;`. Markup: `<div className="ob-island ob-flowbar" role="toolbar" aria-label="Flow playback" onMouseDown={keepCanvasFocus-style preventDefault}>` with `ob-btn` buttons calling `editor.flowCommand(...)` / `editor.stopFlow()`, the counter `{f.step} / {f.total}`, and `<span className="ob-sr-only" aria-live="polite">{f.label}</span>` (reuse the existing visually-hidden class in `app.css`; add `.ob-sr-only` if none exists). Buttons must not take canvas focus on mouse (`onMouseDown` preventDefault, as `Toolbar.tsx:334` does) so Space/arrows keep working; they stay reachable by Tab.
- Icons in `ui/icons.tsx`: `play`, `pause`, `stop` exist (lines 119-135). Add `step-forward`, `step-back`, `loop`, `dim`, `follow` as original stroke paths in the same 24-unit style.
- `App.tsx` (line 320): mount `<FlowPlayerBar editor={editor} />` right after `<Toolbar … />`.
- `app.css`: `.ob-flowbar { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(max(14px, env(safe-area-inset-bottom)) + 64px); display: flex; align-items: center; gap: 2px; padding: 4px; max-width: calc(100vw - 16px); }`. Check it does not overlap `.ob-presenter` (line 994, bottom 16 px) or the recording bar; raise the offset if it does. No CSS animation needed.
- `ui/ContextMenu.tsx`: in `selectionEntries` (line 29) add, before "Arrange": `{ label: "Play flow from here", keys: ["shift", "P"], disabled: !editor.getUi().canPlayFlow, run: () => void editor.playFlow() }` only when the selection is all non-arrows, one arrow, or one frame (hide otherwise). In `canvasEntries` (line 121) add after "Select all": `{ label: "Play flow from the start", disabled: !editor.canPlayFlowFromStart(), run: () => void editor.playFlow() }`.
- `ui/contextbar/sections/CommonSection.tsx`: first child of the `BarGroup`: `{editor.getUi().canPlayFlow && <BarButton label="Play flow · Shift+P" onClick={() => void editor.playFlow()}><Icon name="play" size={18} /></BarButton>}` (label via 01's `kbd("flow.play")` when available).
- Shortcut reference: with 01 landed the keymap rows are enough; otherwise add rows to `Shortcuts.tsx` `GROUPS`.

**A9. MCP** — see section 8 (commit: "mcp: get_flow").

**A10. Docs**: add one bullet to `CLAUDE.md`: "Graph helpers (edges from bindings, downstream, connected, flow order) live in `packages/schema/src/graph.ts`; web and MCP both use them. Flow play-through is overlay-only: it never writes to the doc."

### 6B. Phase B — "Play for everyone" (later; not part of the R3 execution)

Preconditions: Phase A shipped; PR #56 merged (it edits the same collab files); Nick confirms.
- `packages/schema/src/collab.ts`: new key `flow` in `COLLAB_MAP`. `export const FlowPlay = z.object({ id: z.string().regex(KEY), by: Author, startIds: z.array(ShapeIdRef).min(1).max(50), step: z.number().int().min(0).max(FLOW_MAX_STEPS), playing: z.boolean(), speed: z.union([z.literal(0.5), z.literal(1), z.literal(2)]), startedAt: time })`. `CollabDoc`: `flow()`, `startFlow(by, startIds)`, `setFlow(patch: { step?, playing?, speed? })` (false when none), `stopFlow()`; add `flow` to the state snapshot (line 226/285). Parse with the same `parse()` helper as `Presentation`.
- Only allowed while the writer is the presenter (`presentation().by.key === me.key`); `stopPresentation()` also clears `flow`.
- `apps/web/src/sync/session.ts`: presenter mirrors local player state into the collab key on start/step change/pause/speed/stop (publish the step index, never a clock). Viewers: on a `flow` change with a new `id`, call `editor.playFlow(startIds)` in "remote" mode (bar shows "Following <name>" with a Leave button, controls disabled); on `step` change call `player.goTo(step)` and animate that step locally; `null` -> `stopFlow()`. Viewers detached from the presentation (`presentDetached`) ignore it; `rejoin()` re-attaches. Every client computes `flowOrder` locally from the same doc; if a viewer's order has fewer steps than the published `step`, clamp.
- `FlowPlayer`: add `goTo(step: number, now: number)`.
- MCP: extend the `presentation` tool (`tools.ts:798`) with actions `flow_start` (`shapeIds`), `flow_step` (`dir: 'next' | 'prev'`), `flow_stop`; `get_session` reports `flow: { step, total, playing } | null`.
- Tests: `collab.test.ts` FlowPlay validation (bad step, bad id, too many ids rejected), start/step/stop round trip, stopPresentation clears flow; `session` test that a viewer follows and a detached viewer does not; MCP `collab.test.ts` for the three actions.
- Not via awareness (per-client, untrusted). No new CSP origins.

## 7. Schema / data changes

Phase A: none. No record fields, no Y.Doc keys, no prefs keys, no migration. `packages/schema` gains a pure module and an export line only.
Phase B: one optional collab-map key `flow`; old clients ignore unknown keys, and a missing/invalid value parses to `null`.

## 8. MCP parity

Playback itself is a viewer feature (nothing for an agent to animate), so parity is the read side: an agent can get the same wave order to narrate a process, check reachability or find dead ends.

- `packages/mcp/src/board/api.ts` (next to `connections()`, line 161):
  ```ts
  flow(startIds?: string | string[], opts: { maxSteps?: number } = {}): {
    start: string[];
    steps: Array<{ step: number; nodes: Array<{ id: string; type: string; text?: string }>; arrows: FlowHopView[]; loopBacks: FlowHopView[]; deadEnds: FlowHopView[] }>;
    reached: number; unreached: number; truncated: boolean;
  }
  // FlowHopView = { id: string; from: string; to?: string; label?: string }
  ```
  Built with `graphEdges` / `buildGraph` / `flowOrder` / `sources` from `@open-board/schema` over `this.store.bindings()` and `this.store.get(id)` (`node`: exists and type is not `arrow`). `startIds` omitted -> `sources(g)`. A given id that is not a non-arrow shape on the board -> `BoardError('not_found', …)`. `maxSteps` clamped to 1..`FLOW_MAX_STEPS`, default 200; total nodes + hops returned capped at `limits.maxFind * 4`, setting `truncated`. `text` / `label` cut to 200 chars. `unreached` = nodes that have at least one binding but were not visited. No private-mode filtering: MCP reads already see private shapes (`get_session` reports `privateHiddenCount`), keep that consistent.
- `packages/mcp/src/tools.ts` (after `set_connection_anchor`, ~line 370): `get_flow`, title "Flow order", input `z.object({ boardId, startIds: z.array(z.string()).min(1).max(50).optional(), maxSteps: z.number().int().min(1).max(2000).optional() })`, annotations `{ readOnlyHint: true, openWorldHint: false }`, handler `ok(capped(await svc.read(p, boardId, (api) => api.flow(startIds, { maxSteps }))))`. Description: "Walk the arrows downstream from startIds (default: every shape with no incoming arrow) in waves: step 0 is the start shapes, each next step lists the arrows followed and the shapes reached. loopBacks point at shapes already reached; deadEnds are arrows with a loose end; unreached counts connected shapes the walk never got to. Arrow direction follows the arrowheads; arrows with equal heads on both ends count both ways." + `UNTRUSTED_NOTE`. Mention `get_flow` in the server instructions text near line 37 if that block lists read tools.
- `packages/mcp/src/codemode/host.ts`: `flow: (ids, o) => api.flow(ids as string | string[] | undefined, (o ?? {}) as { maxSteps?: number }),`.
- `packages/mcp/src/codemode/typings.ts` (after `connections`, line 36): `flow(startIds?:string|string[],o?:{maxSteps?:number}): {start:string[],steps:{step,nodes:{id,type,text?}[],arrows:{id,from,to?,label?}[],loopBacks:[...],deadEnds:[...]}[],reached:number,unreached:number,truncated:boolean}; // waves downstream along arrows; default start = shapes with no incoming arrow`.
- Phase B adds the `presentation` actions listed in 6B.

## 9. Tests

`packages/schema/src/graph.test.ts`
- edgeDirection: arrow end only is forward; arrow start only is reverse; dot vs arrow follows the arrow; none/none, arrow/arrow, dot/dot are undirected
- graphEdges: builds from/to from start and end bindings
- graphEdges: reversed arrow swaps from/to and sets reversed
- graphEdges: drops arrows the source does not know; treats a non-node target as a loose end; drops edges with no ends
- graphEdges: duplicate bindings for one terminal keep the lowest binding id; output is sorted by arrow id
- outgoing/incoming: directed, undirected (both sides), self-loop returned once
- sources: in-degree 0 with an outgoing hop; isolated and undirected-only nodes are not sources; `within` filter
- downstream: follows direction, includes start, stops on cycles
- connected: ignores direction, returns the whole component
- flowOrder: linear chain gives one node per step
- flowOrder: fork advances both branches in the same step
- flowOrder: merge visits the shared node once and lists both arrows
- flowOrder: cycle reports the closing arrow as a back arrow and terminates
- flowOrder: self-loop is a back arrow
- flowOrder: undirected edge is walked once, from whichever side is reached first
- flowOrder: loose-ended arrow is a dead end
- flowOrder: multiple start nodes are wave 0
- flowOrder: unknown start id gives no steps
- flowOrder: sibling order uses pos (y, x) then id, and is stable across input order
- flowOrder: maxSteps and maxItems set truncated
- FLOW_MAX_ITEMS equals MAX_RECORDS

`apps/web/src/app/engine/polyline.test.ts`
- polylineAt at t = 0, 0.5, 1 on a straight, an elbow (4 points) and a 33-point curve
- polylinePrefix ends exactly at polylineAt(t) and keeps earlier vertices
- clamps t outside 0..1; empty and zero-length routes do not throw

`apps/web/src/app/engine/flowPlay.test.ts`
- tick advances steps on the 400 / 900 ms timeline at 1x; 2x halves it, 0.5x doubles it
- frame: travel then pulse within a step
- dt is clamped (a 10 s gap advances at most 100 ms)
- pause freezes; toggle resumes without a jump
- stepBy pauses, clamps at both ends and shows the step complete
- end: hold, fade, then finished; paused at the end never finishes
- loop restarts at step 0 after the hold
- play at the end restarts
- reduced: travel and pulse are always 1, steps last 1000 ms, no fade
- lit() grows by step and shrinks on step back

`apps/web/src/app/engine/editor.test.ts` (new `describe("flow play-through")`, using the existing `mk()` / `sticky()` helpers plus bound arrows)
- canPlayFlow is true for a shape with an outgoing arrow, false for a leaf and for an unconnected shape
- playFlow from one selected arrow starts at its tail shape
- playFlow from a frame starts at the sources inside it
- playFlow with nothing selected starts at the board's sources
- playFlow writes nothing: store records unchanged and canUndo unchanged
- ui.flow reports step/total and a label with the node text
- unreached shapes are dimmed in the scene env; frames and lit shapes are not; export env has no dim
- Escape stops; Space toggles; ArrowRight steps and does not nudge the selection
- starting a text edit stops the flow; switching to the sticky tool stops; hand tool does not
- a tap on empty canvas stops; a drag on empty canvas (marquee) and a tap on a shape do not
- a shape deleted mid-play does not throw on the next overlay render
- hidden (private) shapes are not traversed
- destroy() with a running flow does not schedule further frames

`apps/web/src/app/ui/FlowPlayerBar.test.tsx` (jsdom, pattern of `collab/PresenterBar.test.tsx`)
- renders nothing when ui.flow is null
- buttons call flowCommand / stopFlow; toggles expose aria-pressed
- the live region shows the label as text (a `<img onerror>` string in a shape's text is rendered literally)

`packages/schema/src/keymap.test.ts` (if 01 landed): flow ids exist; `chordConflicts()` stays empty.

`packages/mcp/test/flow.test.ts`
- api.flow on a fork + cycle board returns the expected steps, loopBacks and counts
- api.flow with no startIds starts at the sources
- api.flow follows a reversed arrow against its drawn direction
- api.flow rejects an unknown id and an arrow id with not_found
- maxSteps truncates and sets truncated
- get_flow tool returns the same data through the server and is readable with a read-only scope (viewer `bob`)
- run_board_script can call board.flow()

## 10. Acceptance criteria

- [ ] Select a connected shape -> Play button in the ContextBar, "Play flow from here" in the right-click menu, Shift+P all start playback.
- [ ] Forks advance together; merges light the shared shape once; loops end with a dashed loop-back and do not run forever.
- [ ] Reversed and two-way arrows are walked as specified in section 3.
- [ ] Player bar: play/pause, step back/forward, speed, loop, dim, follow, stop all work by mouse, touch and keyboard; step counter and aria-live text update.
- [ ] Space / Left / Right / Esc drive the player; arrows do not nudge shapes during play; presenter slide keys do not fire while a flow is active.
- [ ] Tap on empty canvas, text edit, tool change stop it; pan, zoom, select, drag do not.
- [ ] With Reduce motion (pref or OS) there is no travelling dot, pulse or fade.
- [ ] Nothing is written to the Y.Doc, no undo entry appears, and PNG/SVG export during play shows the normal board.
- [ ] Private-mode hidden shapes are never highlighted or traversed.
- [ ] `get_flow`, `BoardApi.flow()` and `board.flow()` return the same order the app plays.
- [ ] `packages/schema/src/graph.ts` has no DOM/Yjs imports and is exported from the package index.
- [ ] No new dependencies, no new CSP origins, no `innerHTML`, no "miro" in names.
- [ ] `npm run typecheck && npm test && npm run build` pass.

## 11. Risks

- **Keymap not landed or shaped differently than assumed.** Mitigation: the A7 fallback intercept is self-contained; move it into the dispatcher when 01 lands. Shift+P may clash with a key another W2 plan picks; `chordConflicts()` catches it, then fall back to no start shortcut.
- **Scene redraw cost for dimming** on large boards. It happens once per step, not per frame; if a board with more than ~1500 visible shapes stutters, turn "Dim rest" off automatically above that count.
- **Continuous rAF while playing** also fires `subscribeFrame` listeners every frame (ContextBar position). They are documented as cheap; verify no React state churn. The loop stops when paused or stopped.
- **`computeUi` cost**: `canPlayFlow` runs on every `emitUi`. It is bounded (selection <= 200, per-arrow index lookups); the frame-source case builds the full graph, so cache it by frame id until the next store change if profiling shows it.
- **Snapshot order vs live edits**: arrows added during play are not picked up until restart; this is intended and should be mentioned in the tooltip-free UI only if users trip on it.
- **Tap-to-stop vs other tools' click handling** (02 changes click/modifier logic in the same pointer handlers): keep the `flowTap` lines minimal and re-test after 02 merges.
- **Theme hover (04) and flow both draw outlines**: a hovered lit shape shows two outlines. Acceptable; if it looks noisy, skip the hover outline for ids in `flow.lit().nodes`.
- **Direction heuristics** (dot vs arrow heads, two-way arrows) may surprise on unusual diagrams; the MCP tool description and the rules in section 3 are the single definition, with tests.
- **Phase B** shares files with PR #56 and with presentation follow; doing it before #56 merges will conflict.

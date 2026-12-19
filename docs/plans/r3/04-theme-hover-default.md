# 04 — Theme hover effects + theme default node

Wave 1. Owner of: the shared reduced-motion helper (`apps/web/src/app/prefs/motion.ts`) and the theme default-node layer of the new-object default resolver.
Paths are from repo root. Line numbers are for `r3-features` as read on 2026-12-05; re-grep the symbol if they drift.

## 1. Goal

Each theme can give nodes its own hover look (ring, glow, shadow), and each theme can say what a "new node" is (sticky note, or a shape of a given kind).
Hover stays cheap (overlay canvas only), never appears in exports, and its one motion (a short fade-in) is off under reduced motion.

### Key decisions for Nick

- Hovering a sticky or shape now shows the theme's own effect: Glass and Dark get a soft glow, Amorphous and 3D get a "raised" shadow, Classic keeps today's thin outline. Nothing moves; the effect only fades in quickly (instant with Reduce motion on).
- The hover outline now hugs the real shape (rounded corners, circles, wobbly edges) instead of a plain box, in every theme including Classic.
- Two themes get a default node: Amorphous starts with sticky notes, 3D starts with rounded rectangles. That sets the tool a board opens with, what double-click on empty canvas creates, and the Shape button's default. Classic, Glass and Dark behave exactly as today (opens on Shape tool, double-click makes a sticky).
- Your own picks still win: a shape kind you choose in the toolbar is kept until the theme changes, and the upcoming "default styles" setting will override the theme's kind.
- No "lift" (shape visibly moving up) in this round; it is costly on glass surfaces and can cover neighbours. Can come later if you want it.

## 2. Scope

In:
- `HoverToken` on `BoardTheme` (ring, glow, shadow, fadeMs), hover values for glass, dark, amorphous, 3d.
- Overlay hover drawing that follows the themed outline; themed glow/shadow for nodes (sticky, geo); ring only for everything else.
- `prefs/motion.ts` (`motionOff`, `onMotionChange`), `toolbarDrag.ts` switched to it.
- `ThemeDefaults.node` and `ThemeDefaults.geo.geo`; pure resolver `packages/schema/src/defaultNode.ts`; editor `defaultNode()` / `createDefaultNode()`; board-open tool, double-click, Shape button follow it.
- Theme picker line "Starts with: …".
- MCP: `board.defaultNode()`, `type: 'node'` alias on create, theme info/typings/descriptions.

Out (later):
- Lift (drawing the hovered shape offset). Per-user hover override. Hover effects on arrows/draw/text beyond the ring.
- User/board override of the node *type* (default-styles has no such key; the resolver already accepts it as a layer, see 5).
- Refactoring `Editor.styles` into per-type layers (owned by default-styles).
- Fixing the hard-coded black quick-create arrow (owner: 03 `newArrowProps`).

## 3. UX spec

### Hover
- When: mouse pointer, Select tool, pointer over a shape, not on a resize handle or quick-create dot (existing rule in `onPointerMove`, `editor.ts` l.2215–2224). Touch and pen: no hover (unchanged).
- Not drawn when the shape is selected, being text-edited, hidden (private mode), in the eraser's `faded` set, or while any interaction runs (`isInteracting`). Hover is already cleared when a drag starts (`tools.ts` l.58).
- Ring: stroke along the outline the theme actually draws (`contactGeom(s).outline`: radius + wobble, rotated). Default ring = `canvasUi.selection`, 1.5 screen px, alpha 0.5 (today's look). Open shapes (arrows, draw) keep `g.path ?? g.outline`.
- Glow and shadow: only for nodes (`sticky`, `geo`), only when `zoom >= EFFECT_MIN_ZOOM` (0.3). Painted outside the outline only (evenodd clip), so the shape under it in the scene canvas is untouched. Sizes are page px (scale with zoom, like surface shadows).
- Fade: alpha ramps 0 → 1 over `fadeMs` (max 200) when a new shape becomes hovered. Hover out is instant. Moving A → B restarts the fade on B.
- Reduced motion (pref "Reduce motion" or OS `prefers-reduced-motion`): `fadeMs` forced to 0. Ring, glow and shadow stay (static, not motion).
- High contrast pref: no change (ring is already the selection colour).
- Bind hint (arrow drag target, `bindHintId`): unchanged, still 3px box outline + midpoint dots.
- Z-order on overlay: selection > play-through highlight (07) > hover. 07 skips hover for ids it highlights by adding one condition in `hoverTarget()` (step 6.4).
- Exports (PNG/SVG, `capture_view`): never show hover (overlay only; `export.ts` draws shapes itself).
- a11y: hover is decorative. Keyboard users get selection outlines as today. No new focus stops, no ARIA changes.

Per theme (tunable; keep within zod ranges):

| theme | ring | glow | shadow | fadeMs |
|---|---|---|---|---|
| classic | (no `hover` key: default ring) | – | – | 0 |
| glass | `rgba(255,255,255,0.9)`, 1.5 | `rgba(91,108,255,0.45)`, blur 18 | – | 120 |
| dark | theme `ACCENT` at 0.8 alpha, 1 | theme `ACCENT` at 0.55 alpha, blur 20 | – | 120 |
| amorphous | `rgba(176,70,122,0.5)`, 1.5 | – | `rgba(176,70,122,0.28)` x0 y8 blur 22 | 140 |
| 3d | default (omit `ring`) | – | `rgba(20,30,70,0.35)` x0 y12 blur 26 | 100 |

### Default node
"Default node" = `{type:"sticky"}` or `{type:"geo", geo:<kind>}`.

- Type comes from `theme.defaults.node`. If the theme has none, each entry point keeps its legacy fallback (below), so classic/glass/dark do not change.
- Kind (when type is geo, and for the Shape tool in general) = `editor.styles.geo`, resolved as: `"rectangle"` < `theme.defaults.geo.geo` < board default style `geo.geo` < device default style `geo.geo` (both from default-styles, once landed) < session pick (`setTool("geo", kind)`).
- Unknown kind (pack not loaded, typo) falls back to `"rectangle"`.

| entry point | theme sets node | theme has no node (legacy) |
|---|---|---|
| Tool when a board opens | `sticky` tool or `geo` tool with the kind | `geo` tool, rectangle |
| Double-click empty canvas | creates the node, starts typing | creates a sticky |
| Shape button in toolbar | kind = resolved kind | rectangle (or session pick) |
| R3 fast build with no source (08), text commands (09), arrow "+" with no source (10) | `editor.defaultNode()` | `editor.defaultNode()` → sticky |
| Quick-create dots, `add_next_shape` | copies the source (unchanged) | same |

Edge cases:
- Board-open tool follows the theme only while the tool is "pristine": the user has not called `setTool` yet (any tool pick, Escape, or placing a shape ends it). The theme id arrives after IndexedDB load or from a peer, so the switch can happen a moment after open; after the first user tool action it never happens again.
- Theme change (local or remote): session kind is dropped and re-resolved, same as colours today. Exception: if the Shape tool is armed and not pristine, keep the armed kind (never swap what the user is about to place).
- Board rename / icon change must not reset anything (today `syncTheme` only re-seeds when the theme object changes; keep that).
- "Apply to all objects" (`themePatch`) never changes an existing object's type or kind (`geo` is not in its `KEYS`).

## 4. Decisions on research open questions

1. Lift in v1? No. Ring + glow + shadow, plus fade. `HoverToken` has no `lift` field yet (optional field can be added later without migration).
2. Double-click follows the theme node? Yes when the theme sets one; otherwise stays sticky.
3. Does the user default style include node type, per device or board? Not in v1. default-styles stores `geo.geo` (kind) per board and per device and those override the theme's kind. Node type stays theme-only; `resolveNodeDefaults` accepts `node` in any layer so it can be added later.
4. Hover effect on arrows/draw/text? Ring only. Glow/shadow for sticky and geo only.
5. Should switching theme reset session picks? Yes for the shape kind (matches colours today), except an armed non-pristine Shape tool.

## 5. Dependencies and conflict handling

- 01 shortcuts-reference: no new shortcut here. Nothing to register.
- 06 gif-embed, 07 flow-playthrough: import `motionOff` / `onMotionChange` from `apps/web/src/app/prefs/motion.ts`. If either runs before this plan, it creates the file exactly as in step 6.1; then this plan skips 6.1 after diffing the file against the code below.
- 08 fast-build, 09 text-commands, 10 arrow-add-shape: call `editor.defaultNode()` / `editor.createDefaultNode()`; MCP side uses `api.defaultNode()` or `type: 'node'`. They must not read `theme.defaults.node` themselves.
- 03 connect-or-group: touches `quickCreate` arrow props. This plan does not edit `quickCreate`.
- Toolbar customization (merged): Shape button reads `ui.styles.geo`; no change needed.
- Audience features (PR #56): may draw on the overlay; keep the z-order rule in 3.

### default-styles thread (`/mnt/project-files/default-styles/plan.md`, branch `claude/project-thread-nfjvf9`)

State on 2026-12-05: not landed (`packages/schema/src/styleDefaults.ts` and `Editor.seedStyles` do not exist). Check again before starting: `ls packages/schema/src/styleDefaults.ts`.

This plan keeps its resolver in its own file (`defaultNode.ts`) and its editor logic in two small methods, so either order merges cleanly.

A. default-styles has NOT landed (expected): follow step 6 as written. `useThemeDefaults` (`editor.ts` l.501) gains the node/kind seed. Leave a comment `// default-styles: board/device geo.geo layers plug in here` at the `resolveNodeDefaults` call. When default-styles lands later, its executor must:
   - keep `defaultNode()`, `createDefaultNode()`, `applyNodeTool()`, `toolPristine`;
   - move the `resolveNodeDefaults(...)` call from `useThemeDefaults` into `seedStyles`, passing `{ geo: board.geo?.geo }` and `{ geo: user.geo?.geo }` after the theme layer, and assign the result to its `geoKind`;
   - make `themeStyleDefaults(theme)` copy `defaults.geo.geo` (it is in their `STYLE_DEFAULT_KEYS.geo`) and ignore `defaults.node`;
   - keep the `createGeo` stroke fix (theirs supersedes it).

B. default-styles HAS landed: do steps 6.1–6.4 and 6.7–6.9 unchanged. Replace 6.5/6.6 editor wiring with:
   - in `seedStyles`, after layers are resolved: `const nd = resolveNodeDefaults(themeNodeLayer(theme), { geo: board.geo?.geo }, { geo: user.geo?.geo })`; set `this.geoKind = known(nd.geo)` (subject to the armed-tool exception), `this.nodeType = nd.node`, then `this.applyNodeTool()`;
   - `defaultNode()` reads `this.styles.geo` (their flat getter) exactly as in path A;
   - `createDefaultNode` calls their `createGeo` / `createSticky`; drop this plan's `geoStrokeDefault` edit;
   - MCP `api.defaultNode()` adds the board layer: `resolveNodeDefaults(themeNodeLayer(theme), { geo: this.store.styleDefaults().geo?.geo })`;
   - add the test "device default kind beats theme kind; theme switch keeps it".

## 6. Implementation steps (one commit each)

### 6.1 Reduced-motion helper (shared)

New `apps/web/src/app/prefs/motion.ts`:

```ts
/** Reduced motion: the "Reduce motion" pref or the OS setting. One place for canvas and UI code. */
import { prefs as defaultPrefs, type PrefsStore } from "./prefs";

const QUERY = "(prefers-reduced-motion: reduce)";

function media(): MediaQueryList | null {
  try {
    return typeof matchMedia === "function" ? matchMedia(QUERY) : null;
  } catch {
    return null;
  }
}

/** True when animations should not run. */
export function motionOff(store: Pick<PrefsStore, "get"> = defaultPrefs): boolean {
  if (store.get().reducedMotion) return true;
  return !!media()?.matches;
}

/** Calls `fn` when `motionOff()` may have changed (pref toggled or OS setting changed). Returns unsubscribe. */
export function onMotionChange(fn: () => void, store: Pick<PrefsStore, "get" | "subscribe"> = defaultPrefs): () => void {
  let last = store.get().reducedMotion;
  const offPrefs = store.subscribe(() => {
    const next = store.get().reducedMotion;
    if (next !== last) {
      last = next;
      fn();
    }
  });
  const mq = media();
  mq?.addEventListener?.("change", fn);
  return () => {
    offPrefs();
    mq?.removeEventListener?.("change", fn);
  };
}
```

- `apps/web/src/app/ui/toolbarDrag.ts`: delete `motionOff` (l.29–36) and the `prefs` import (l.4); add `import { motionOff } from "../prefs/motion";`. No re-export (only caller is `flip`, l.61; `Toolbar.tsx` and `toolbarLayout.test.ts` import other names).
- Check `PrefsStore.subscribe` exists with `() => void` listener (it does: `prefs.ts`, used at `editor.ts` l.287).
- New `apps/web/src/app/prefs/motion.test.ts` (cases in 9).

### 6.2 Schema: tokens

`packages/schema/src/theme.ts`:
- After `SurfaceToken` add:

```ts
/** How a hovered object is marked (drawn on the overlay only; never exported). */
export interface HoverToken {
  /** Outline along the drawn edge. Omit = canvasUi.selection at half strength, 1.5px. null = none. width in screen px. */
  ring?: { color: string; width: number } | null;
  /** Soft halo outside the surface. blur in page px. Stickies and shapes only. */
  glow?: { color: string; blur: number } | null;
  /** Extra drop shadow outside the surface (page px): reads as raised. Stickies and shapes only. */
  shadow?: ShadowToken | null;
  /** Fade-in in ms (0 = instant). Ignored under reduced motion. */
  fadeMs?: number;
}
```

- `ThemeDefaults`: add `node?: "sticky" | "geo";` (doc: "What a new node is: double-click, the tool a board opens with, agents' `type:'node'`. Omit to keep the app's built-in behaviour.") and `geo?: string` inside `geo` (doc: "Shape kind the Shape tool starts on, and the kind of a geo node. Built-in ids only. Omit = rectangle.").
- `BoardTheme`: add `hover?: HoverToken;` after `canvasUi`.
- `BoardThemeSchema`: 
  - `hover: z.object({ ring: z.object({ color, width: z.number().min(0).max(6) }).nullable().optional(), glow: z.object({ color, blur: z.number().min(0).max(40) }).nullable().optional(), shadow: shadow.nullable().optional(), fadeMs: z.number().min(0).max(200).optional() }).optional()`
  - `defaults.node: z.enum(["sticky", "geo"]).optional()`; `defaults.geo.geo: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/).optional()` (no `/`: pack ids are not allowed in themes).
- Update the file header comment: hover is overlay-only.

Theme files (`packages/schema/src/themes/`): add `hover` per the table in 3 to `glass.ts`, `dark.ts` (use its `ACCENT` const via `withAlpha`-free literals: write the rgba by hand from the hex), `amorphous.ts`, `3d.ts`. Add `node: "sticky"` to amorphous `defaults`; add `node: "geo"` and `geo: "rounded"` (inside `defaults.geo`) to 3d. `classic.ts` unchanged.

### 6.3 Schema: resolver (the default-node layer)

New `packages/schema/src/defaultNode.ts` (type-only imports; no zod at module top level, see TDZ note in default-styles plan):

```ts
import type { BoardTheme } from "./theme";

export type DefaultNodeType = "sticky" | "geo";
export const DEFAULT_GEO_KIND = "rectangle";
export type DefaultNode = { type: "sticky" } | { type: "geo"; geo: string };

/** One layer of "what is a new node". Missing/null keys fall through to the layer below. */
export interface NodeDefaultsLayer { node?: DefaultNodeType | null; geo?: string | null }
export interface ResolvedNodeDefaults { node: DefaultNodeType | null; geo: string }

/** The theme's layer. */
export function themeNodeLayer(theme: Pick<BoardTheme, "defaults">): NodeDefaultsLayer;

/**
 * Later layers win per key. Order callers must use:
 * theme < board default style < device default style < session last-used.
 * Bad values (wrong type, empty, > 80 chars) are skipped. Base: { node: null, geo: "rectangle" }.
 */
export function resolveNodeDefaults(...layers: Array<NodeDefaultsLayer | null | undefined>): ResolvedNodeDefaults;

/** The node to create. `fallback` is used when no layer names a type. `known` rejects kinds that aren't loaded. */
export function defaultNodeOf(r: ResolvedNodeDefaults, fallback: DefaultNodeType, known?: (geo: string) => boolean): DefaultNode;
```

- `defaultNodeOf`: `type = r.node ?? fallback`; geo → `{ type: "geo", geo: known && !known(r.geo) ? DEFAULT_GEO_KIND : r.geo }`.
- `packages/schema/src/index.ts`: `export * from "./defaultNode";` next to `export * from "./theme";` (l.259). Add one line to the layout/header comment if themes are described there.
- New `packages/schema/src/defaultNode.test.ts`.

### 6.4 Web: hover painting

New `apps/web/src/app/engine/hover.ts` (pure; no Editor import):

```ts
import type { BoardTheme, ShadowToken } from "@open-board/schema";
import type { Vec } from "./camera";
import { EFFECT_MIN_ZOOM } from "./effects";

export const HOVER_RING_WIDTH = 1.5;
export const HOVER_RING_ALPHA = 0.5;

export interface HoverPaint {
  ring: { color: string; width: number; alpha: number } | null;
  glow: { color: string; blur: number } | null;
  shadow: ShadowToken | null;
  fadeMs: number;
}

/** What to draw for a hovered shape. `node` = sticky or geo. Effects drop out when zoomed far out; fade drops under reduced motion. */
export function hoverPaint(theme: BoardTheme, o: { node: boolean; zoom: number; motionOff: boolean }): HoverPaint;

/** 0..1 fade progress. */
export function hoverAlpha(now: number, t0: number, fadeMs: number): number;

/**
 * Draw on the overlay. `pts` are screen px; ctx transform must be the overlay's (dpr only).
 * `scale` = camera zoom (page px → screen px); `dpr` for shadow units; `w`/`h` = overlay size in CSS px.
 */
export function drawHover(
  ctx: CanvasRenderingContext2D, pts: Vec[], closed: boolean, paint: HoverPaint,
  o: { alpha: number; scale: number; dpr: number; w: number; h: number },
): void;
```

Rules:
- `hoverPaint`: `ring` = `theme.hover?.ring === null ? null : theme.hover?.ring ? { ...ring, alpha: 1 } : { color: theme.canvasUi.selection, width: HOVER_RING_WIDTH, alpha: HOVER_RING_ALPHA }`. `glow`/`shadow` only when `o.node && o.zoom >= EFFECT_MIN_ZOOM`. `fadeMs = o.motionOff ? 0 : clamp(theme.hover?.fadeMs ?? 0, 0, 200)`. If ring is null and no glow/shadow survives (non-node or zoomed out), fall back to the default ring so hover is never invisible.
- `drawHover`, in order, all inside one `ctx.save()/restore()` with `ctx.globalAlpha = o.alpha`:
  1. If `closed` and (`shadow` or `glow`): `save`; `beginPath`; `rect(0, 0, o.w, o.h)`; trace `pts` + `closePath`; `clip("evenodd")` (outside only). For each of shadow then glow: `beginPath`, trace, set `shadowColor`, `shadowBlur = blur * o.scale * o.dpr`, `shadowOffsetX/Y = x|y * o.scale * o.dpr` (0 for glow), `fillStyle = "#000"`, `fill()`. `restore`. (Canvas shadow units ignore the transform, hence `* dpr`; same idea as `pixelScale` in `effects.ts` l.335.)
  2. If `ring`: `beginPath`, trace (close when `closed`), `lineWidth = ring.width`, `strokeStyle = ring.color`, `globalAlpha = o.alpha * ring.alpha`, `lineJoin = "round"`, `stroke()`.
- `pts.length < 2` → return.

`apps/web/src/app/engine/editor.ts`:
- Imports: `drawHover, hoverAlpha, hoverPaint` from `./hover`; `motionOff, onMotionChange` from `../prefs/motion`.
- Fields near `hoverId` (l.169): `private hoverShown: string | null = null; private hoverT0 = 0; private hoverFading = false; private reduceMotion = false;`
- Constructor, after the grid prefs subscription (l.286–292): `this.reduceMotion = motionOff(this.prefs); this.disposers.push(onMotionChange(() => { this.reduceMotion = motionOff(this.prefs); this.requestRender(false); }, this.prefs));`
- New method:

```ts
/** The shape whose hover effect is drawn now, or null. One place for the skip rules (07 adds its highlight check here). */
private hoverTarget(): ShapeRecord | null {
  const id = this.hoverId;
  if (!id || this.selection.has(id) || this.isInteracting || this.faded.has(id) || this.textEditor.editingId === id) return null;
  const s = this.store.getShape(id);
  return s && !this.isHidden(s) ? s : null;
}
```

- `renderOverlay` (l.1221): split the `for (const id of [this.hoverId, this.bindHintId])` loop (l.1243–1263).
  - Before it, add the hover block:

```ts
const hs = this.hoverTarget();
if (hs?.id !== this.hoverShown) {
  this.hoverShown = hs?.id ?? null;
  this.hoverT0 = performance.now();
}
this.hoverFading = false;
if (hs && hs.id !== this.bindHintId) {
  const g = this.geom(hs);
  const paint = hoverPaint(ACTIVE_THEME, { node: hs.type === "sticky" || hs.type === "geo", zoom: this.camera.z, motionOff: this.reduceMotion });
  const alpha = hoverAlpha(performance.now(), this.hoverT0, paint.fadeMs);
  const pts = (g.closed ? this.contactGeom(hs).outline : g.path ?? g.outline).map(toS);
  drawHover(ctx, pts, g.closed, paint, { alpha, scale: this.camera.z, dpr, w: this.width, h: this.height });
  this.hoverFading = alpha < 1;
}
```

  - Change the loop to bind hint only: `const id = this.bindHintId; if (id && !this.selection.has(id)) { …existing body with the bindHint branch values (lineWidth 3, alpha 0.6, dots)… }`. Re-set `ctx.lineWidth = 1.5; ctx.strokeStyle = ACCENT;` before it as today, because `drawHover` restores state.
- `schedule()` (l.1141): after `this.dirtyOverlay = false;` add `if (this.hoverFading) this.requestRender(false);`. It must be after the flags are cleared: a `requestRender` from inside `renderOverlay` would be wiped by `dirtyOverlay = false`. This keeps the fade to overlay-only frames and stops by itself when `alpha` reaches 1.
- No change to `onPointerMove`, `updateCursor`, scene rendering or `export.ts`.

### 6.5 Web: default node in the editor (path A; see 5.B for the other path)

`apps/web/src/app/engine/editor.ts`:
- Imports from `@open-board/schema`: `resolveNodeDefaults, themeNodeLayer, defaultNodeOf, type DefaultNode, type DefaultNodeType`. From `@open-board/shapes`: `hasShape` (file already imports `getShapeDef`). From `./theme`: `geoStrokeDefault`.
- Fields near `tool` (l.199): `private toolPristine = true; private nodeType: DefaultNodeType | null = null;`
- `setTool` (l.1496): first line `this.toolPristine = false;`.
- `useThemeDefaults(t)` (l.501): after the existing `this.styles = {...}` line:

```ts
// default-styles: board/device geo.geo layers plug in here (theme < board < device < session).
const nd = resolveNodeDefaults(themeNodeLayer(t));
this.nodeType = nd.node;
const armed = this.tool === "geo" && !this.toolPristine;
if (!armed) this.styles.geo = hasShape(nd.geo) ? nd.geo : "rectangle";
this.applyNodeTool();
```

  `useThemeDefaults` runs from the constructor (`syncTheme(false)`, l.262) before `this.ui` exists and before `textEditor`-dependent calls matter; `applyNodeTool` must therefore not call `emitUi`/`updateCursor` when `!this.ui` (guard with `if (this.ui) { … }`). The later `syncTheme()` → `emitUi()` in the `subscribeMeta` handler (l.263–266) publishes the change.

- New methods (in the Themes section):

```ts
/** What a new node is right now: the theme's node type (or `fallback`), with the current shape kind. */
defaultNode(fallback: DefaultNodeType = "sticky"): DefaultNode {
  return defaultNodeOf({ node: this.nodeType, geo: this.styles.geo }, fallback, hasShape);
}

/** Create the default node centred on a page point (selects it, returns to Select). Caller starts text editing. */
createDefaultNode(center: Vec, fallback: DefaultNodeType = "sticky"): ShapeOf<"sticky"> | ShapeOf<"geo"> {
  const n = this.defaultNode(fallback);
  return n.type === "sticky" ? this.createSticky(center) : this.createGeo(n.geo, center);
}

/** Until the user picks a tool, the armed tool follows the theme's node. */
private applyNodeTool() {
  if (!this.toolPristine || (this.tool !== "geo" && this.tool !== "sticky")) return;
  const want = this.defaultNode("geo").type;
  if (this.tool === want) return;
  this.tool = want; // not setTool: that would end "pristine" and clear selection
  if (this.ui) {
    this.updateCursor();
    this.requestRender(false); // place preview ghost
    this.emitUi();
  }
}
```

- `createGeo` (l.1784): add `...geoStrokeDefault()` at the end of `props` (same as `buildBoxShape`, `tools.ts` l.624), so a double-clicked 3D node has no border like a tool-placed one.
- `onDoubleClick` (l.2264): replace `const s = this.createSticky(info.page);` with `const s = this.createDefaultNode(info.page);`. Rest unchanged (`setSelection`, `textEditor.start(s.id, false, step)`).
- If the place preview caches by tool (check `setPlaceAt` / `renderPlacePreview`, l.1331): make sure the ghost is rebuilt after `applyNodeTool` (clear any cached preview record there).
- No change to `tools.ts` (`defaultBox`/`buildBoxShape` already read `styles.geo`), `Toolbar.tsx` (reads `ui.styles.geo`), `quickCreate`.

### 6.6 Web: theme picker hint

`apps/web/src/app/ui/ThemePicker.tsx`: under `<span className="ob-theme-desc">` (l.71), when `t.defaults.node` is set, render `<span className="ob-theme-desc ob-theme-node">Starts with: {label}</span>` where label = `"Sticky note"` for sticky, else `getShapeDef(t.defaults.geo.geo ?? "rectangle").label` (text node via React, never `innerHTML`). CSS in `ui/app.css`: `.ob-theme-node { opacity: .8; }` only if needed.

### 6.7 MCP

`packages/mcp/src/board/api.ts`:
- Import `resolveNodeDefaults, themeNodeLayer, defaultNodeOf, type DefaultNode` from `@open-board/schema`; `Shapes` access the same way `schema.ts` does (`Shapes.hasShape`), or re-export a `hasGeoKind` helper from `../schema.js`.
- `withThemeDefaults` (l.22): harden `if (!def || typeof def !== 'object') return i;` (`defaults.node` is a string; without this, a bad `type` could spread its characters). `defaults.geo.geo` now flows through this function unchanged on themed boards, and `parseProps` (`schema.ts` l.123) then applies that kind's natural size.
- New:

```ts
/** What a new node is on this board (the app's double-click): theme default, sticky when the theme has none. */
defaultNode(): DefaultNode {
  const t = getTheme(this.store.themeId());
  return defaultNodeOf(resolveNodeDefaults(themeNodeLayer(t)), 'sticky', (g) => Shapes.hasShape(g));
}
```

- `create(input)` (l.271): accept `type: 'node'`. Type: `export type CreateInput = Omit<ShapeInput, 'type'> & { type: ShapeType | 'node' };` signature `create(input: CreateInput | CreateInput[])`. Before `withThemeDefaults`: `if (i.type === 'node') { const n = this.defaultNode(); i = { ...i, type: n.type, props: n.type === 'geo' ? { geo: n.geo, ...(i.props ?? {}) } : i.props }; }` (resolve `defaultNode()` once per call, outside the map). Props are then validated for the resolved type as usual (so `text`, `color`, `size`, `align`, `w`, `h` are safe; type-specific props may be rejected with the normal error).
- `themedDefaults()` classic skip (l.327) stays: classic has no `node`/`geo.geo`, so classic output is unchanged.

`packages/mcp/src/tools.ts`:
- `shapeInput.type` (l.43): `z.enum([...SHAPE_TYPES, 'node'])` with `.describe("'node' = the board theme's default node (sticky, or a shape of the theme's kind)")`.
- `create_shapes` description (l.314): add "Use type 'node' for a plain box when the kind doesn't matter: it follows the board theme (list_themes → defaults.node)."
- `list_themes` description (l.530): add "defaults.node (sticky|geo, optional) and defaults.geo.geo say what a new node is on that theme."
- `INSTRUCTIONS` (l.33) Themes sentence: append "type:'node' creates the theme's default node."
- No new tool: tool-order tests (`test/http.test.ts` l.94, `test/collab.test.ts` l.37) and README count stay as they are.

`packages/mcp/src/codemode/host.ts`: add `defaultNode: () => api.defaultNode(),` next to `themes` (l.27).
`packages/mcp/src/codemode/typings.ts`: `Input` type (l.13) → `type:Type|'node'/*theme's default node*/`; add `defaultNode(): {type:'sticky'}|{type:'geo',geo:string}; // what a new node is on this board (theme default)` near `themes()` (l.68); note `defaults.node?` in the `themes()` comment.

Hover has no MCP surface (see 8).

### 6.8 Docs

- `CLAUDE.md`: no change needed. If the repo has a theme authoring note (header of `packages/schema/src/theme.ts`), that is where `hover`, `defaults.node`, `defaults.geo.geo` are documented (done in 6.2).
- `packages/mcp/README.md`: one line under themes about `type: 'node'` if the README lists create options; tool count unchanged.

### 6.9 Gate

`npm run typecheck && npm test && npm run build`.

## 7. Schema / data changes

- Theme tokens are code, not board data: `BoardTheme.hover?`, `ThemeDefaults.node?`, `ThemeDefaults.geo.geo?`. All optional, so existing themes and any out-of-tree theme stay valid.
- No Yjs record or META_MAP change. No migration. Boards made before this change open the same; only boards on amorphous/3d get the new open tool and double-click result.
- Peers on an older client simply don't draw the new hover and keep the old double-click; nothing they write conflicts.
- New pure module `defaultNode.ts` exported from `@open-board/schema` (additive).

## 8. MCP parity

- Default node: yes. `board.defaultNode()` (code mode), `type: 'node'` on `create` / `create_shapes`, `defaults.node` + `defaults.geo.geo` visible in `list_themes` / `board.themes()` (they are part of `ThemeDefaults`, which `themeInfo` already returns). Theme kind applies to `{type:'geo'}` with no `geo` prop on non-classic boards through the existing `withThemeDefaults`.
- Setting it: themes are code; the board's node changes with `set_board_theme` (existing tool). A board-level override belongs to default-styles (`set_default_styles`).
- Hover: N/A. It is pointer feedback on the overlay canvas, not board state; agents have no pointer, it is not exported or captured, and `themeInfo` deliberately omits render tokens. Nothing for an agent to read or set.

## 9. Tests

`apps/web/src/app/prefs/motion.test.ts`
- "off by default": fake prefs `{reducedMotion:false}`, no `matchMedia` → false.
- "pref turns it off": `{reducedMotion:true}` → true.
- "follows the OS setting": stub `globalThis.matchMedia` → `{matches:true}` → true.
- "survives a throwing matchMedia" → false.
- "onMotionChange fires only when reducedMotion flips" (toggle `grid` → no call; toggle `reducedMotion` → one call), "fires on media change", "unsubscribe removes both".

`packages/schema/src/theme.test.ts` (extend)
- "every theme matches the token schema" already covers new keys; add "hover ranges are enforced" (`ring.width: 7`, `glow.blur: 41`, `fadeMs: 201` each fail `BoardThemeSchema`).
- "a theme hover always shows something" (not `ring:null` with no glow and no shadow).
- "defaults.node is sticky or geo; defaults.geo.geo has no pack prefix".
- "themePatch never writes geo kind" (3d patch on a geo with `geo:"diamond"` has no `geo` key).

`packages/schema/src/defaultNode.test.ts`
- "base is no node type and rectangle".
- "theme layer: amorphous → sticky; 3d → geo + rounded; classic → nothing".
- "later layers win per key" (theme rounded < board diamond < device ellipse < session star).
- "null/undefined/bad values fall through" (`geo: ""`, `geo: 5 as never`, `node: "frame" as never`).
- "defaultNodeOf uses the fallback type when no layer sets one".
- "defaultNodeOf falls back to rectangle for unknown kinds" (`known: () => false`).

`apps/web/src/app/engine/hover.test.ts` (recording ctx: object that logs method calls and property sets)
- "classic: default ring from canvasUi.selection, 1.5px, half alpha, no glow/shadow, no fade".
- "glass node: ring + glow; non-node (arrow) gets ring only".
- "zoomed out below EFFECT_MIN_ZOOM: no glow/shadow, ring stays".
- "reduced motion forces fadeMs 0 and keeps ring/glow/shadow".
- "ring:null with effects gated off falls back to the default ring".
- "hoverAlpha: 0 at t0, 0.5 halfway, 1 after, 1 when fadeMs 0".
- "drawHover clips to outside before filling shadow/glow" (call order: `rect`, `clip('evenodd')`, `fill`, then `stroke`) and "scales blur by zoom and dpr".
- "drawHover does nothing for fewer than 2 points"; "open paths are stroked without closePath and without effects".

`apps/web/src/app/engine/editor.test.ts` (extend; `mk()` at l.31; set theme with `ed.applyTheme(id)`, reset with `setActiveTheme(getTheme("classic"))` in `afterEach` like the existing theme tests at l.450)
- "hover target skips selected, editing, hidden, faded and interacting shapes" (call the private method through `(ed as any).hoverTarget()`).
- "hover follows the themed outline": on amorphous, the points passed to the overlay equal `contactGeom(s).outline` (spy on `drawHover` with `vi.mock("./hover")` or record ctx `lineTo` calls), not the 4 box corners.
- "classic: board opens on the Shape tool with rectangle; double-click empty canvas creates a sticky" (regression).
- "amorphous: pristine board switches to the Sticky tool; double-click creates a sticky".
- "3d: pristine tool stays Shape with kind rounded; double-click creates a rounded geo with strokeWidth 0 and starts editing it".
- "after the user picks a tool, a theme change does not change the tool" (`setTool("select")`, then `applyTheme("amorphous")` → still select).
- "theme change resets the picked kind, but not while the Shape tool is armed" (`setTool("geo","diamond")` → `applyTheme("3d")` → kind diamond; `setTool("select")` → `applyTheme("classic")` → rectangle).
- "remote theme change (store meta write) behaves like a local one" (`ed.store.setThemeId("3d")` without `applyTheme`).
- "renaming the board keeps the picked kind" (`store.setName` → `styles.geo` unchanged).
- "unknown theme kind falls back to rectangle" (temporarily pass a theme object with `defaults.geo.geo: "nope"` through `useThemeDefaults` via `(ed as any)`).
- "quickCreate still copies the source type on a sticky-node theme".
- "createGeo applies the theme stroke width" (glass → 2).

`apps/web/src/app/engine/export.test.ts` (extend)
- "hover never reaches exports": set `ed.hoverId` to a shape on glass, export SVG; output equals the export with `hoverId = null`.

`packages/mcp/test/themes.test.ts` (extend)
- "theme list exposes default node and kind" (3d: `defaults.node === 'geo'`, `defaults.geo.geo === 'rounded'`; amorphous: `'sticky'`; classic: undefined).
- "every theme's geo kind is a real built-in shape" (`Shapes.hasShape`).
- "defaultNode follows the board theme" (classic → sticky; 3d → geo/rounded; after `setTheme('amorphous')` → sticky).
- "type 'node' creates the theme's node" (3d → geo record with `geo:'rounded'`, natural size 180×110, theme colour/fill; classic → sticky 200×200).
- "node props win over theme" (`{type:'node', props:{geo:'diamond'}}` on 3d → diamond; `{text:'hi', color:'red'}` kept).
- "geo without a kind takes the theme kind on themed boards and stays rectangle on classic".
- "a bad type is still rejected" (`type:'nodes'` → `invalid_input`).

`packages/mcp/test/script.test.ts` (extend): "script can read board.defaultNode() and create type 'node'".
`packages/mcp/test/http.test.ts`: tool order unchanged (no edit expected); add one `create_shapes` call with `type:'node'` to the existing round trip.

## 10. Acceptance criteria

- [ ] `apps/web/src/app/prefs/motion.ts` exists with `motionOff` and `onMotionChange`; `toolbarDrag.ts` has no own copy; toolbar FLIP animation still respects the pref.
- [ ] Classic: hover is a thin half-strength outline that follows the drawn shape (circle hugs the circle); no glow, no fade.
- [ ] Glass/Dark show a glow, Amorphous/3D a shadow, around hovered stickies and shapes only, outside the shape, fading in; arrows, text, frames, icons, GIFs get the ring only.
- [ ] With "Reduce motion" on (or OS setting), hover appears instantly; toggling the pref takes effect without reload.
- [ ] Hover is not drawn for selected, edited, hidden, erasing or dragged shapes, and not below 30% zoom for glow/shadow.
- [ ] Hovering redraws the overlay canvas only (no `renderScene` call from hover or its fade).
- [ ] PNG/SVG export and `capture_view` never contain hover.
- [ ] Amorphous board opens on the Sticky tool; 3D board opens on the Shape tool with a rounded rectangle; double-click on empty canvas creates that node and starts typing. Classic/Glass/Dark unchanged.
- [ ] After any user tool action, theme changes (local or remote) never switch the tool; an armed Shape tool keeps its kind.
- [ ] Theme picker shows "Starts with: …" for themes with a default node.
- [ ] MCP: `list_themes` shows `defaults.node`; `create_shapes` with `type:'node'` and `board.defaultNode()` work; tool list and order unchanged.
- [ ] New tests in 9 exist and pass; no existing test deleted.
- [ ] `npm run typecheck && npm test && npm run build` passes.
- [ ] No new deps, no new origins (CSP untouched), no `innerHTML`.

## 11. Risks

- Merge with default-styles in `useThemeDefaults` / `createGeo` / `setTool`: kept to a few lines with a marker comment; section 5 says exactly what each side does.
- Fade loop: a `requestRender` issued inside `renderOverlay` is erased by `schedule()` resetting `dirtyOverlay`; the re-request must sit after the reset (6.4). Without it the fade freezes at its first frame.
- `subscribeFrame` listeners run on each fade frame (about 6–12 extra frames per hover). They are documented as cheap; watch the context bar positioning code for cost.
- Canvas shadow units ignore transforms: forgetting `* dpr` makes glows half-size on retina. Covered by a `drawHover` test.
- evenodd outside-clip assumes a simple outline polygon. Self-intersecting pack shapes could show glow inside; acceptable (falls back visually to a ring-like look).
- Classic visual change: hover on non-rectangular shapes now follows the shape, not its box. Intended; listed in key decisions.
- Tool switch shortly after open (theme arrives from IndexedDB/peer): the place-preview ghost may change from rectangle to sticky once. Limited to pristine state.
- 3D default kind `rounded` relies on `geoStrokeDefault` in `createGeo`; without that fix double-click nodes would get a border that tool-placed ones don't.
- MCP `type:'node'` with type-specific props can fail validation depending on the theme (e.g. `fill` on a sticky node). Documented in the tool description; agents that need a specific type should name it.
- 07 flow play-through shares the overlay: it must add its highlighted ids to `hoverTarget()`'s skip rules rather than draw over hover.

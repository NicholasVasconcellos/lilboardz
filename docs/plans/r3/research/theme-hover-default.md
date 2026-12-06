# R3 research: theme hover effects + theme default node type

Scope: (a) per-theme hover look for nodes (lift / glow / shadow), (b) a theme may set the default node
(e.g. sticky, or geo `rounded`). Overlaps heavily with in-flight **default styles** (/mnt/project-files/default-styles/research.md).

## 1. What exists today (file:line)

- Token types: `packages/schema/src/theme.ts` — `SurfaceToken` l.56–78, `ThemeDefaults` l.116–122
  (sticky/geo/text/arrow/draw; **no geo kind, no node type**), `BoardTheme` l.124–155, zod `BoardThemeSchema` l.184–220.
- Themes: `packages/schema/src/themes/{classic,glass,dark,amorphous,3d}.ts`; registry + `themePatch` `themes/index.ts` l.11, l.48–72.
- Active theme in engine: `apps/web/src/app/engine/theme.ts` `setActiveTheme` l.107, `ACTIVE_THEME` l.98, `geoStrokeDefault` l.132.
- Theme → new-object styles: `editor.ts` `syncTheme` l.489, `useThemeDefaults` l.501–504 (overwrites
  color/stickyColor/fill/dash/kind on every theme change, incl. remote). `Styles` l.54–65; initial
  `tool: "geo"` + `styles.geo: "rectangle"` l.199–203.
- Creation paths that pick node type: `tools.ts` `defaultBox` l.595–609, `buildBoxShape` l.614–628,
  `placePreview` l.640; `editor.ts` `createGeo` l.1784, `createSticky` l.1842, double-click empty
  canvas → **always sticky** `onDoubleClick` l.2264–2277, `quickCreate` l.990 (copies source type),
  Toolbar shape button `ui/Toolbar.tsx` l.290/302 (`ui.styles.geo`).
- Hover tracking: `editor.hoverId` l.169; set in `onPointerMove` l.2215–2224 (mouse + select tool only,
  suppressed on handles and quick-create dots via `updateQuickHover` l.1028); cleared on drag `tools.ts` l.58.
  Hover change calls `requestRender(false)` → **overlay canvas only**, scene untouched.
- Hover drawing: `renderOverlay` l.1243–1263: 1.5px ACCENT outline at 0.5 alpha, from
  `boxCorners(g.box)` (ignores theme radius/wobble), skipped for selected shapes.
- Surface painting: `effects.ts` `fillSurface` l.355 (shadow/extrude/bevel/gradient, gated by
  `EFFECT_MIN_ZOOM` 0.3 l.10); `render.ts` `drawShape` l.471, `surfaceOutline` l.437, `geoSurfacePath` l.407.
- Reduced motion: pref `prefs.ts` l.21 `reducedMotion`; helper `motionOff()` `ui/toolbarDrag.ts` l.29
  (pref OR `matchMedia("(prefers-reduced-motion: reduce)")`); CSS `.ob-reduce-motion` App.tsx l.306.
- MCP: `list_themes` / `set_board_theme` / `apply_theme_to_shapes` `packages/mcp/src/tools.ts` l.528–567;
  `themeInfo` `board/api.ts` l.19; `withThemeDefaults` l.22 (skipped on classic, l.327); `DEFAULTS`
  `packages/mcp/src/schema.ts` l.66.

## 2. Prior art (brief)

- tldraw: hover = thin "indicator" outline in selection color drawn in an overlay layer; no lift. ([highlighting](https://tldraw.dev/sdk-features/highlighting), [indicators](https://tldraw.dev/sdk-features/indicators), [hover areas review](https://tldraw.dev/blog/a-review-of-design-tool-hover-areas))
- FigJam: blue outline + connector "+" buttons on diagram shapes ([forum](https://forum.figma.com/report-a-problem-6/connector-s-hover-button-doesn-t-show-on-diagram-shapes-60117)).
- Miro / Whimsical: thin accent outline + 4 connection dots; no motion. (from product use; not re-verified)
- Takeaway: everyone does a **static outline**; nobody animates. A themed lift/glow is our differentiator,
  so keep it subtle, static by default, and never in exports.

## 3. Token schema proposal

```ts
// theme.ts
export interface HoverToken {
  /** Outline ring around the themed surface. null = none. Default: canvasUi.selection @ 0.5, 1.5px. */
  ring?: { color: string; width: number /* screen px */ } | null;
  /** Soft glow outside the surface (screen-px blur). */
  glow?: { color: string; blur: number } | null;
  /** Extra drop shadow outside the surface (page px, like ShadowToken). Reads as "lift". */
  shadow?: ShadowToken | null;
  /** Visual lift in page px (shape drawn offset up). Ignored under reduced motion. 0..8. */
  lift?: number;
  /** Fade-in ms (0 = instant). Forced 0 under reduced motion. 0..200. */
  fadeMs?: number;
}
export type DefaultNode = { type: "sticky" } | { type: "geo"; geo: string /* shape def id, e.g. "rounded" */ };

BoardTheme { …; hover?: HoverToken; }     // optional: missing = today's outline
ThemeDefaults { …; node?: DefaultNode; geo: { …; geo?: string } }  // node missing = {type:"geo",geo:"rectangle"}
```
Zod: `ring.width` 0..6, `glow.blur` 0..40, `lift` 0..8, `fadeMs` 0..200; `geo` id must satisfy
`Shapes.hasShape` (test, not zod — schema pkg must not import shapes).
Suggested per theme: classic = ring only (unchanged); glass = white ring + soft blue glow; dark = accent
glow, no shadow; amorphous = tinted shadow, node `{type:"sticky"}`; 3d = bigger shadow + lift 3, node `{type:"geo",geo:"rounded"}`.
`defaults.geo.geo` (kind used when the node is geo, or for the shape tool) is separate from `node` so a
sticky-first theme can still have a preferred shape kind.

## 4. Render approach (cost)

- **Stay on the overlay** (no scene re-render on hover). Hover changes already redraw only the overlay,
  which is cheap (one shape). Draw in `renderOverlay` replacing l.1243–1257 for `hoverId` (bind hint unchanged):
  1. Path = themed outline via `surfaceOutline(s)` / `geoSurfacePath` (follows radius + wobble; fixes the
     current box-corner hint mismatch). Fallback to `g.outline` for arrows/draw/text.
  2. `shadow`/`glow`: fill the path with `shadowColor/blur` while clipped to **outside** the path
     (evenodd rect+path clip), so the scene shape underneath stays visible and untouched.
  3. `ring`: stroke path.
  4. `lift` (optional, motion): redraw the hovered shape with `drawShape` into the overlay at `translate(0,-lift)`
     plus the extra shadow. Cost = one shape draw/frame-change. Caveats: covers overlapping neighbours,
     glass frost reads the overlay not the scene (disable lift for glass surfaces), GIF shapes need the
     media frame loop. Recommend shipping lift **behind a flag/after v1**, or only for opaque surfaces.
- Gate shadow/glow/lift on `zoom >= EFFECT_MIN_ZOOM`; skip when `isInteracting`, when the shape is selected,
  edited (`textEditor.editingId`), locked, faded, or hidden. Touch: no hover (already).
- Fade: if `fadeMs > 0` and motion allowed, keep a `hoverT0` and request overlay frames until done (≤12
  overlay-only frames). Never touch scene.
- Exports (`export.ts`) unaffected: hover lives only in overlay.

## 5. Reduced motion

`motionOff()` (move from `ui/toolbarDrag.ts` to a shared `app/prefs/motion.ts`; engine reads it via
`editor.prefs` + a matchMedia listener). When on: `lift = 0`, `fadeMs = 0`; static ring/glow/shadow stay
(not motion). Same helper should be reused by the R3 edge play-through animation.

## 6. Precedence with default styles (in-flight)

Layers, lowest → highest, resolved by one function `resolveNewDefaults(theme, userDefault, session)`:
1. Hard-coded fallback (`Styles` init l.199; MCP `DEFAULTS`).
2. **Theme** `defaults` (+ new `node`, `geo.geo`).
3. **User/board default style** (default-styles feature): wins over theme for every key it sets.
   It is an explicit user choice, the theme is ambient. If default-styles stores node type, it wins too.
4. **Session last-used** (`setStyle`, toolbar shape pick `setTool(tool, geo)`): wins until the next theme change.
- Theme change (`useThemeDefaults` l.501) must recompute 2→3 and drop layer 4, instead of overwriting
  styles wholesale (today it would clobber the user default, a conflict default-styles also hits).
- Remote theme changes: same recompute, but do not change the *active tool* under the user mid-action.
- Hover tokens are theme-only (no user override in v1; reduced-motion is the user override).

Where the default node applies: initial tool on board open (l.199: `geo` + `node.geo`, or `sticky` tool),
double-click on empty canvas (l.2274, today always sticky → use resolved node), R3 fast-build mode when
there is no source node, Toolbar shape button default kind. `quickCreate` keeps copying the source (source wins).

## 7. MCP parity

- `themeInfo` (api.ts l.19) adds `hover` (summary) and `defaults.node`; `list_themes` description
  mentions default node. No new tool needed for read.
- Set: themes are code, so "set" = `set_board_theme` (unchanged). If default-styles adds a board-level
  default, add `set_default_node` there, not here.
- Creation: `create_shapes` keeps `type` required (explicit). Add `type: "node"` alias? Prefer instead an
  optional `node: true` flag on create/connect/next inputs that resolves via theme `defaults.node` +
  board default. `withThemeDefaults` (l.22) also fills `geo` from `defaults.geo.geo` when omitted, and
  should no longer skip classic once classic gains explicit values (l.327).
- Update script typings (`packages/mcp/src/codemode/typings.ts`, ThemeInfo/create input) per CLAUDE.md.
- Hover is visual-only: no MCP write surface.

## 8. Tests

- schema `theme.test.ts`: every theme passes extended zod; `defaults.node.geo`/`defaults.geo.geo` exist in
  `@open-board/shapes` (test in web or shapes pkg); hover ranges.
- engine: `resolveNewDefaults` precedence table (theme only / user default / session / theme switch drops session).
- editor.test: double-click empty canvas creates theme node; board open tool follows node; quickCreate still copies source.
- render: `hoverPaint(theme, motionOff)` pure helper returns lift 0 / fade 0 under reduced motion; overlay
  hover path uses `surfaceOutline` (radius) not box corners; hover not drawn when selected/zoomed out.
- export test: hover never appears in SVG/PNG.
- MCP `themes.test.ts`: `list_themes` exposes `defaults.node` + `hover`; `node: true` creation follows theme;
  omitted geo kind follows `defaults.geo.geo`.

## 9. Conflicts / overlap

- **Default styles** (unmerged): same files (`useThemeDefaults`, `Styles`, `buildBoxShape`, `createGeo`,
  `withThemeDefaults`, ThemePicker). Land precedence resolver once, shared by both; sequence after or merge with it.
- R3 fast build mode + "button on arrow creates shape after it": both consume the resolved default node.
- R3 edge play-through animation: shares `motionOff` and overlay animation loop; highlight should win over hover.
- Audience/voting overlays (PR #56) may also draw on overlay for hovered shapes; keep z-order rule: selection > play-through > hover.
- Toolbar customization (merged): shape button icon reads `ui.styles.geo`; fine once resolver sets it.
- MCP tool-order tests (http.test.ts l.94, collab.test.ts l.37) only if a new tool is added (not proposed).

## 10. Open questions (for Nick)

1. Lift (shape visibly moves) in v1, or glow/shadow only? (Recommend glow/shadow v1; lift later.)
2. Should double-click on empty canvas follow the theme node, or stay sticky always (muscle memory)?
3. Does a user default style (default-styles) include node type, and is it per device or per board?
4. Hover effect on arrows/draw/text too, or only nodes (sticky/geo/frame/icon)? (Recommend nodes; others keep outline.)
5. Should switching theme reset the user's session tool picks (current behaviour) or keep them?

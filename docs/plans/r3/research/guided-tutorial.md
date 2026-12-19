# R3 research: guided interactive tutorial

Ask (Nick): a guided, click-through tutorial for each main section (placing shapes, connecting arrows,
resizing, grouping a selection, etc.). Each step waits until the user actually does it. It can be skipped
at any time, and it shows visuals and makes the controls easy to see.

**Recommendation:** build it in-house as a small "coach" layer: a data-driven lesson list, completion
predicates that run on editor and store events, and a non-modal spotlight with a popover. Lessons run on a
**throwaway, local-only sandbox board** (not persisted, not synced). Add no new dependency.

## 1. What others do (competitor summary)

| Product | Pattern | Takeaway |
|---|---|---|
| Miro | No strong in-product step tour. Onboarding relies on template boards ("Welcome to Miro", "Participant onboarding playground", "Miro Sandbox") where the instructions *are board content*, plus light tooltips and a checklist. Facilitators send a practice board before workshops. | A practice board people can't break works well. Instructions on the canvas tend to go stale and can't check completion. |
| FigJam / Figma | New users get a playground/"Welcome" file to try things in. Coach-mark callouts point at the toolbar, and Figma has an onboarding "choose what to do" step. Help → "Get started" resources. | A **sandbox file** plus **coach marks on real chrome**. The tour reopens from the Help menu. |
| Whimsical | A welcome doc with sample content and short hints. | The same "learn by doing in a sample doc" idea. |
| tldraw | No guided tour: an empty canvas, a discoverable toolbar, and a `?` shortcuts dialog. | A minimal baseline. Our EmptyState plus the `?` dialog is at this level today. |

Common to all of them: practice happens in a separate sandbox, not on the user's real work. Tips are short
(one action each) and anchored to the real control. Tours can always be dismissed and reopened from Help.
Product tours that only say "click Next" are widely seen as weak. Steps that wait for the real action
(which is what Nick asked for) are what make it stick.

## 2. Library vs in-house

| Option | License | Fit |
|---|---|---|
| intro.js | AGPL-3.0 / commercial | **Banned** (AGPL). |
| shepherd.js | **AGPL-3.0 / commercial** (dual-licensed per its README) | **Banned** under our deps rule. Don't use it, even though it's widely thought of as MIT. |
| driver.js | MIT, no dependencies, small | Spotlight and popover for **DOM elements** only. It has no concept of canvas targets (shape handles, quick-create dots). Interactive steps need manual `moveNext()` plumbing. Its inline styles are fine under our CSP (`style-src 'self' 'unsafe-inline'`, vite.config.ts:20). |
| react-joyride | MIT; React 16.8 to 19; v3 | Advertises focus trapping, keyboard support and ARIA, and has a controlled mode. It's heavier, and it's DOM-target based. Its overlay blocks clicks unless `spotlightClicks` is set. Focus trapping is wrong for us: the user must keep interacting with the canvas. |
| reactour | MIT | Similar to the above, React-only. |
| **In-house** | ours | About 300 to 400 LOC: a spotlight (4 dimming rects or an SVG mask with a hole), a popover, a step runner, and predicates. It anchors to **canvas geometry** (`editor.pageToScreen`, `selectionScreenBounds`, `handles()`, `quickDots()`) and follows the camera via `subscribeFrame`. It reuses our existing island and pill styles, so the look stays original. |

**Pick in-house.** The hard parts are canvas anchors and event-based completion, and every library leaves
those to us anyway. What a library would add (a positioned popover) is about 80 lines. If we ever want a
library, driver.js (MIT) is the only acceptable fallback.

### Accessibility requirements (any implementation)
- **Non-modal.** The popover is `role="dialog" aria-modal="false"` with `aria-labelledby` and `aria-describedby`.
  Never trap focus, because the user has to reach the canvas and toolbar.
- On step change, announce "Step 2 of 5: Draw an arrow…" through a polite live region (pattern already in
  Toolbar.tsx:451). Focus does **not** move on its own. The popover can be reached with a key such as
  F6 or a "Tutorial" landmark.
- **Esc** while focus is in the popover, or the visible **Skip** and **Close tutorial** buttons, end the
  tour at any time. Esc on the canvas keeps its normal meaning (deselect or cancel).
- Every step names its **keyboard alternative** (for example "or press N"). A step must be completable by
  keyboard when the editor allows it. Where it doesn't (for example drag-to-resize), offer "Show me" (an
  animated demo) and "Skip step".
- Reduced motion: respect `p.reducedMotion` / `.ob-reduce-motion` (App.tsx:316) and
  `@media (prefers-reduced-motion)` (app.css:263). No pulsing rings and no animated demo cursor. Use static
  arrows and highlighted outlines instead.
- High contrast (`.ob-high-contrast`): the spotlight outline should be a 2px solid ring, not a glow only.
  Dimming must not reduce popover text contrast below AA.
- Spotlight dimming is `pointer-events: none` everywhere, so it never blocks the real controls.

## 3. Sandbox vs overlay on the real board

**Sandbox, local-only.** Tutorial steps create shapes, arrows and groups. Running them on a real board would
write those records to the shared Y.Doc, sync them to peers, and add them to undo history and the library
list. Tagging and cleaning them up afterwards would be fragile (peers may have edited them, and undo
could bring them back).

- `BoardStore` already supports `{ persist: false }` (store.ts:39, 93). The sandbox is
  `new BoardStore(<tutorial id>, { persist: false })` with **no `LiveSync`**, **no `trackInLibrary`**,
  **no `BoardSession`, comments or recorder**.
- Routing: `/app/?tour=<lessonId>` (query param, like `?item=`, App.tsx:138), so `#<boardId>` stays a real
  board id. The `Board` component gets a `sandbox` mode. Today `Board`'s effect (App.tsx:104 to 160) always
  builds LiveSync, BoardSession and comments, and the render (App.tsx:318) requires `live && comments && session`.
  That means a small refactor: make those optional, or build a `TutorialBoard` that renders only
  TopBar-lite, Toolbar, ContextBar, StyleBar, Toast and the Coach. **This is the main cost.**
- Seed content per lesson (for example two stickies for "connect" and three shapes for "group") is put into
  the sandbox store with `store.put(...)` then `undoManager.clear()`, the same way pendingImport does it
  (App.tsx:131 to 137).
- When the tour ends, show "Back to my board" (go back to the previous hash) and "Keep practicing". Nothing
  is ever saved.
- Optional later: a lightweight "tips on your real board" mode that is **read-only coaching**. It only
  points at controls and never creates records.

## 4. Architecture

```
apps/web/src/app/tutorial/
  lessons.ts        data: Lesson[] (pure, no React)
  predicates.ts     completion predicates over TourEvent (pure, unit-tested)
  runner.ts         TutorialRunner: subscribes to editor/store, advances steps, emits state
  anchors.ts        resolve Anchor -> screen Box (DOM query or canvas geometry)
  progress.ts       per-device progress in localStorage (key "ob:tutorial"), parse/normalize like toolbarLayout.ts
  Coach.tsx         spotlight + popover + live region
  *.test.ts
```

### Step format (data-driven)
```ts
type Anchor =
  | { kind: "tool"; id: ToolbarItemId }            // [data-tb-id="<id>"] (Toolbar.tsx:415)
  | { kind: "ui"; id: TourAnchorId }               // [data-tour="<id>"] (new attrs; registry constant)
  | { kind: "shape"; ref: string }                 // seeded shape by lesson-local ref -> editor.pageToScreen
  | { kind: "selection" } | { kind: "handle"; id: HandleId } | { kind: "quickDot"; dir: QuickDir }
  | { kind: "none" };                              // centered card
interface Step {
  id: string;
  title: string; body: string;                     // plain text only (no HTML)
  keys?: string[];                                 // keyboard alt, shown as <kbd>
  anchor: Anchor;
  done: Predicate;                                 // e.g. created("sticky"), bound(), resized(), grouped(2)
  demo?: "drag" | "click" | "drag-handle";         // optional "Show me" illustration (skipped if reduced motion)
}
interface Lesson { id: LessonId; title: string; seed?: (ids) => AnyRecord[]; steps: Step[] }
```
`TourEvent` = `{ kind: "store", change: StoreChange } | { kind: "ui", ui: UiState } | { kind: "camera" }`.
Predicates are pure `(ev, editor, ctx) => boolean`. Only `change.local === true` counts (StoreChange.local,
store.ts:27), so undo or remote edits never complete a step.

### Predicates (and the events that power them)
| Predicate | Signal |
|---|---|
| `toolIs(t)` | `ui.tool` via `editor.subscribeUi` (editor.ts:310; UiState editor.ts:93) |
| `created(type)` | `change.added` shape of that type (`store.subscribe`, store.ts:406) |
| `bound()` | `change.added` has a `binding:` record (schema index.ts:211 `fromId`/`toId`) whose arrow binds two shapes, or an arrow from quick-create (`editor.quickCreate`, editor.ts:990) |
| `resized()` | `change.updated` shape whose `prev` w/h differ (ResizeInteraction, tools.ts:276) |
| `moved()` | updated x/y with the same w/h (TranslateInteraction, tools.ts:72) |
| `selected(n)` | `ui.selectionCount >= n` |
| `grouped(n)` | n or more shapes share a new `meta.groupId` (`group()`, commands.ts:56) |
| `textEdited()` | `ui.editingId` set, then cleared with non-empty text |
| `panned()/zoomed()` | `editor.subscribeCamera` (editor.ts:316) |

No editor change is needed to detect completion: store changes, UI state and camera events cover it.
A helper predicate also checks that the step's **precondition** still holds. If the user deletes the seeded
shape, the runner re-seeds it or steps back.

### Entry points
- **First run:** EmptyState (App.tsx:338 to 354) gains a third button, "Take a 2-minute tour". Show it only if
  `progress.seen` is false. Never auto-start: on a shared board link, a tour that pops up on its own
  gets in the way.
- **Help menu:** TopBar today has an "Accessibility → Keyboard shortcuts" entry (TopBar.tsx:309) and
  "About". Add a top-level **Help** sub: "Tutorial" (opens the lesson picker with checkmarks), "Keyboard
  shortcuts", "Controls reference". This overlaps the R3 "reference list of all controls" feature, so
  agree on one Help menu.
- Lesson picker: a small island listing lessons with their done state and a Reset button. Lessons can run
  in any order (one "per main section", as asked).
- Landing page `/` may link to `/app/?tour=basics`. The link loads no canvas code on `/`, which is fine.

### Persistence
Separate key `ob:tutorial`: `{ v: 1, seen: boolean, done: LessonId[], dismissedPrompt: boolean }`, with
`parseTutorial()` normalizing unknown ids away, mirroring `normalizeLayout` (toolbarLayout.ts:31). Don't
put it in `Prefs` (prefs.ts:9, 38 lists BOOL_KEYS): the prompt and progress are not settings, and the
Prefs object goes through a JSON equality check on every set. Per device only, never synced.

## 5. Lesson list (v1)

1. **Basics: move around.** Pan (hand tool, or Space+drag, or two fingers) and zoom (Ctrl+wheel or pinch; Shift+1 to fit). Done when: camera changed.
2. **Place shapes.** Pick Sticky (`tool:sticky`, N) and click to place it. Then Shape (`tool:geo`) and choose one in the subbar (Toolbar.tsx:394 `aria-label="Shapes"`). Type text in it. Done when: `created(sticky)`, `created(geo)`, `textEdited`.
3. **Select, move, resize.** Click a seeded shape, drag it, then drag a corner handle (anchor `handle:se`). Done when: `moved`, `resized`.
4. **Connect with arrows.** (a) Arrow tool (`tool:arrow`, A), drag from shape A to shape B. (b) The quick-create dot on a shape (anchor `quickDot:right`). Done when: `bound()` twice.
5. **Multi-select and group.** Drag a marquee or Shift-click 3 seeded shapes, then Ctrl/Cmd+G, or use the ContextBar "More" → Group (CommonSection.tsx:17, ContextMenu.tsx:85). Done when: `selected(3)`, `grouped(3)`.
6. **Style it.** With a selection, the ContextBar appears (ContextBar.tsx:174): change the color and the font. Done when: an updated prop on the selection.
7. **Frames, comments, emoji** (optional "more tools" lesson): `tool:frame`, `tool:comment`, `tool:emoji`.
8. **Undo, shortcuts and Help.** Ctrl+Z, `?` dialog (Shortcuts.tsx:23). Done when: an undo stack pop, or the dialog opened.

Later lessons can follow R3 features as they land (fast-build mode, two-node connect, `#` commands,
flow play-through). Each feature PR adds its own lesson.

## 6. Integration points (file:line)

- `apps/web/src/app/ui/App.tsx:55` App, which reads `?tour=` and renders the sandbox board. `:99` Board,
  which needs the sandbox mode (skip LiveSync, presence, session and comments, `:104` to `:160`). `:316` root
  class (reduced motion). `:318` the `live && comments && session` gate. `:338` EmptyState CTA.
- `apps/web/src/app/store/store.ts:39,93`: `persist: false`. `:21` StoreChange (`local`). `:406` subscribe.
- `apps/web/src/app/engine/editor.ts:310` subscribeUi. `:316` subscribeCamera. `:1155` subscribeFrame
  (reposition the spotlight on pan/zoom). `:1163` selectionScreenBounds. `:848` handles(). `:942` quickDots().
  `:765/768` screenToPage/pageToScreen. `:1496` setTool.
- `apps/web/src/app/ui/Toolbar.tsx:415` `data-tb-id` on each bar item (stable, typed by `TOOLBAR_ITEMS`,
  toolbarLayout.ts:8). This is the only stable anchor attribute today.
- `apps/web/src/app/ui/contextbar/ContextBar.tsx:174` and `parts.tsx` `BarGroup`: add `data-tour` per section
  (`cb-shape`, `cb-text`, `cb-arrow`, `cb-more`). `Toolbar.tsx:394` subbar: `data-tour="geo-subbar"`.
- `apps/web/src/app/ui/TopBar.tsx:306` to `:320` menu: add the Help sub-menu and `data-tour="main-menu"` on its button.
- `apps/web/src/app/engine/commands.ts:56` group. `apps/web/src/app/engine/tools.ts:276` resize, `:422` arrow create.
- `apps/web/src/app/prefs/toolbarLayout.ts`: see the conflicts section.
- CSP (vite.config.ts:15 to 38): no new origins. No inline script. Demo visuals are inline SVG or CSS, with
  no GIFs or video from external hosts. If we ship short clips, use self-hosted assets under `public/`, or
  inline SVG animations gated by reduced motion.
- Security: lesson text is static and rendered as React text, never `innerHTML`. No links from board data.

## 7. Tests (vitest, jsdom: headless `new Editor(store, el)` already works, e.g. editor.test.ts:35)

- `predicates.test.ts`: each predicate is checked against a real Editor and `BoardStore({ persist:false })`
  by doing the action through the engine API (createSticky, createGeo, quickCreate, store.update w/h,
  `cmd.group`). It must turn true for local changes and stay false for remote or undo changes.
- `lessons.test.ts` (**keeps lessons valid as the UI changes**):
  - every `tool` anchor is in `TOOLBAR_ITEMS`. Every `ui` anchor is in a `TOUR_ANCHORS` registry constant,
    and a render test of Toolbar, ContextBar and TopBar (with a selection) finds `[data-tour=…]` for each.
  - every lesson can be completed headlessly: a scripted "player" runs each step's `simulate(editor)`
    (stored next to the step and used only by tests and "Show me"), and the runner reaches the end. If an
    engine change breaks a lesson, CI fails.
  - text limits: title 40 characters or less, body 140 characters or less. Each step has `keys` or a `demo`
    (accessibility rule).
- `progress.test.ts`: parse and normalize garbage, unknown lesson ids, and blocked storage (like the prefs tests).
- `runner.test.ts`: skip, close, Esc, re-seed when the target shape is deleted, and no advance on `local:false`.
- `Coach` render test: `role="dialog"`, `aria-modal="false"`, live region text, no focus trap, and no motion
  classes when reduced motion is on.

## 8. Conflicts and overlaps

- **Toolbar customization (merged, toolbarLayout.ts):** the user may have hidden `arrow`, `sticky` and so on
  (only `select` is LOCKED, toolbarLayout.ts:15), or reordered them. Rules:
  1. Anchor tools by `data-tb-id`, never by position.
  2. In the sandbox, render the toolbar from `DEFAULT_LAYOUT` through an **ephemeral override** (a
     `toolbarLayout.withOverride()` or a `layout` prop that is never written to `ob:tutorial` or `ob:toolbar`).
     The user's saved layout stays untouched.
  3. If coaching on a real board (later mode) and the tool is hidden, point at the "Customize toolbar" button
     (Toolbar.tsx:434) with "This tool is hidden. Press N, or add it back", and accept the shortcut.
  4. Also block toolbar-edit mode (`setToolbarEditing`) during a tour step, or pause the tour while it's open.
- **Default styles (in flight):** the sandbox should use the built-in defaults, not the user's or board's
  defaults, so the screenshots in lessons match. Predicates must not assert specific colors.
- **Version history (in flight):** the sandbox store must not create snapshots. Check its hooks honor `persist:false`.
- **Elbow arrows / fixed connection points (in flight):** `bound()` should check bindings, not arrow geometry.
- **Audience engagement (PR #56):** join-flow overlays and the tutorial popover can collide. Give them a shared
  z-index and "one coach at a time" rule. Never offer the tour to people joining a session as participants.
- **R3 siblings:** the "controls and shortcuts reference" shares the Help menu and could share a source of
  truth (one `CONTROLS` table feeding Shortcuts.tsx:19, the reference, and lesson `keys`). Fast-build mode,
  two-node connect, `#` commands, arrow-to-shape buttons and flow play-through each need a lesson. Add a PR
  checklist item: "new main control means a new or updated lesson".

## 9. MCP parity

**N/A, and this is a justified exception to the parity rule (CLAUDE.md requires parity for *board* features; this one isn't).** The tutorial is per-device UI chrome. It
creates nothing on any board (the sandbox is never persisted or synced), and its progress lives in
localStorage. That matches how toolbarLayout.ts:1 to 4 already documents its own MCP exemption. An agent
gains nothing from "running" a tour. Optional and cheap: move `lessons.ts` data (titles, bodies, keys only)
to `packages/schema/src/lessons.ts` and expose a read-only MCP resource `lilboardz://help/lessons`, so an
agent can answer "how do I group things?" with the same text the app shows. This is worth doing only if the
controls reference also moves there. Otherwise skip it.

## 10. Open questions

1. Is a sandbox only acceptable for v1, or does Nick want coach marks on the real board too ("clear view of
   controls" could mean either)? Recommendation: sandbox first, then real-board tips later.
2. Should the first-run prompt appear on boards opened from a shared link, or only on boards the user created?
3. "Visuals": static SVG illustrations, animated SVG demos ("Show me"), or short self-hosted videos? Video
   adds bundle size and work to keep it current.
4. Should the sandbox show TopBar features (share, collab, comments) as disabled, or hide them?
5. Touch/mobile: drag-to-resize and marquee steps need touch-specific text. Is mobile in scope for v1?

Sources: [Shepherd README (AGPL/commercial)](https://raw.githubusercontent.com/shipshapecode/shepherd/main/README.md),
[driver.js vs intro.js vs shepherd vs reactour](https://inlinemanual.com/blog/driverjs-vs-introjs-vs-shepherdjs-vs-reactour),
[react-joyride README](https://raw.githubusercontent.com/gilbarbara/react-joyride/HEAD/README.md),
[Onboarding first-time users (practice boards)](https://miro.com/blog/onboard-first-time-miro-users/),
[Figma onboarding example](https://www.saasframe.io/examples/figma-onboarding-choose-what-to-do),
[Explore FigJam files](https://help.figma.com/hc/en-us/articles/15300412458647).

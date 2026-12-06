# R3 plan 11: guided interactive tutorial

Wave 3, runs **last** (after 01 to 10). Research: `docs/plans/r3/research/guided-tutorial.md`.
Code refs below were checked against the repo on `r3-features` before any R3 plan landed. Line numbers will
drift once W1/W2 land: find things by symbol name, not line.

## 1. Goal

A click-through tutorial, one short lesson per main section of the app, where each step waits until the
user really does the action. It runs on a throwaway practice board, can be left at any moment, and points
at the real controls with a highlight ring, key caps and a small picture.

### Key decisions for Nick

- Lessons run on a **practice board** that is never saved and never shared. Your real boards are not touched. Leaving the tutorial brings you back to the board you were on.
- The tutorial **never starts by itself**. You open it from "Learn the basics" on an empty board, from Help in the main menu, or from a link on the home page. Every card has **Skip step** and **Exit**.
- Seven core lessons (move around, place shapes, select/move/resize, arrows, select and group, style, frames/undo/help), about 1 minute each, in any order. Each new R3 feature gets its own optional lesson, and that lesson **only shows if the feature has shipped** and works on your device.
- Controls are shown with a **ring around the real button or shape** (no dark overlay over your work), key caps for the shortcut, and a small animated picture. Every step has **"Do it for me"**, so nobody gets stuck (also covers keyboard-only users on drag steps).
- No coaching on real boards in this round, and no videos. Both can come later.

## 2. Scope

**In**
- `apps/web/src/app/tutorial/*`: lesson data, predicates, runner, anchors, progress, Coach UI, sandbox board.
- Sandbox route `/app/?tour=<lessonId|menu>` (local-only `BoardStore`, no sync, no library entry).
- Seven core lessons. Up to nine optional R3 lessons, one per landed feature (section 3.6).
- Entry points: EmptyState button, main menu Help, landing page link, lesson-complete card.
- Per-device progress in localStorage (`ob:tutorial`).
- Lesson text in `packages/schema/src/tutorial.ts`, plus one read-only MCP tool `list_tutorials`.
- Tests that fail CI when a UI or engine change breaks a lesson.

**Out (later)**
- Coach marks on a real board (read-only tips mode).
- Video or GIF demos, localisation, analytics, synced progress.
- Lessons for comments, voting, presenting, recording (need a live session; not in the sandbox).
- Auto-start on first visit.

## 3. UX spec

### 3.1 Entering and leaving

| Entry | Behaviour |
|---|---|
| EmptyState (`App.tsx` `EmptyState`) | New third button "Learn the basics" (plain pill, left of "Open file"). Goes to `?tour=move-around` if nothing is done yet, else `?tour=menu`. |
| Main menu → Help → "Tutorial" | Goes to `?tour=menu`. If a recording or presentation is running (`recorder.getState().status !== "idle"` or `session.view.presenting`), open in a **new tab** (`window.open(url, "_blank", "noopener")`) so the board is not unmounted. |
| Landing page | Text link "Take the tutorial" → `./app/?tour=menu` (static link, no JS on `/`). |
| Direct URL | `/app/?tour=<id>`; an unknown or gated-off id falls back to `menu`. A `#<boardId>` in the URL is kept as the return board. |

Never auto-start. Never show the EmptyState button text as primary (Start blank stays primary).

Leaving, always available:
- "Exit tutorial" button in the sandbox top-left island (always visible).
- ✕ on the coach card, and Esc **while focus is inside the card**. Esc on the canvas keeps its normal meaning.
- Browser Back.
- All of these go to `/app/` + the kept hash. No confirm dialog (nothing can be lost). With no hash, the normal "new board" path runs.

Navigation uses `history.pushState` plus a `popstate` listener (no reload). The real `Board` unmounts while
the tutorial is open and remounts on return (local-first, so it reloads from IndexedDB and reconnects).

### 3.2 Sandbox board

- `new BoardStore("tutorial", { persist: false })`. No `LiveSync`, no `bindPresence`, no `trackInLibrary`, no `CommentStore`, no `BoardSession`, no `ScreenRecorder`, no version-history hooks, no `markFreshBoard`.
- Chrome shown: top-left island (brand, label "Practice board", `ThemePicker`, "Lessons" button, "Exit tutorial" button), zoom bar (undo/redo/zoom), `Toolbar`, `StyleBar`, `ContextBar`, `ShapesPanel`, `ContextMenu`, `Toast`, shortcuts panel, Coach.
- Not shown: sidebar, board name/icon, export, collab bar, comments, minimap, session overlays.
- Toolbar uses the default layout with `comment` hidden, through an in-memory override. The user's saved layout (`ob:toolbar`) is neither read nor written. Customize mode is off in the sandbox.
- Built-in default theme and built-in default styles (ignore the user's default theme and, if the default-styles thread has landed, the user/board default style). Lessons must look the same for everyone.
- Each lesson starts from a **fresh store** (new `TutorialBoard` key per lesson run): seed records are `store.put(...)`, then `store.undoManager.clear()`, then the editor is created and `zoomToFit()` runs.
- A thin banner is not needed: the "Practice board" label and the coach card make the mode clear.

### 3.3 Coach card (non-modal)

- An `ob-island` card, `role="dialog" aria-modal="false"`, `aria-labelledby` (step title), `aria-describedby` (body). No focus trap. No scrim.
- Content, top to bottom: lesson title + "Step 2 of 5" + progress dots; step title (≤ 40 chars); body (≤ 140 chars, plain text); key caps (`<kbd>`) for the keyboard way; small illustration (inline SVG, 120×72); buttons **Back**, **Do it for me**, **Skip step**; ✕ (Exit).
- Position: next to the anchor without covering it (`placeCard`, section 6.6): toolbar anchors → above; canvas anchors → right, then left, then below, then above; no anchor or no room → docked top-right under the top bar. Under 640px wide: always docked at the top, full width minus 16px.
- The card and ring follow pan/zoom/drag through `editor.subscribeFrame` (direct style writes, no React state per frame).
- **Ring**: a 2px accent outline with 6px radius around the anchor box (padded 6px), `pointer-events: none`. With motion on it has a slow pulse (soft halo). No dimming of the board.
- Step done: the card shows a check and "Nice" for 700ms, then the next step. Completion is held back until the pointer interaction ends (`!editor.isInteracting`), so the card never jumps mid-drag.
- **Do it for me**: runs the step's scripted `simulate` through the engine API (the same script the tests use), then advances. Disabled for the 700ms success state.
- **Skip step**: advances without doing it. If a later step needs the result (e.g. a selection), the runner runs `simulate` silently first so the board is in the right state.
- **Back**: shows the previous step again (does not undo board changes; the step re-checks its precondition and re-seeds if needed).
- If the user deletes or wrecks what the step needs (precondition false), the runner re-seeds the missing records and announces "We put the shapes back."
- No timers that nag. No auto-advance on idle.
- Lesson end: card "Lesson done" with **Next lesson** (next not-done lesson in list order), **All lessons**, **Back to my board**, and a text button **Keep practicing** (closes the card, leaves the sandbox open with the "Lessons" button).

### 3.4 Lesson picker (`?tour=menu`)

Centered `ob-island` panel on the (empty) sandbox, `role="dialog" aria-modal="false"`, title "Tutorial".
Two groups: **Basics** (core lessons) and **More** (optional lessons that pass their gate). Each row: check
mark if done, title, one-line summary, "about 1 min", button "Start" / "Again". Footer: "Reset progress"
and "Exit tutorial". Rows are buttons in tab order; Enter starts.

### 3.5 Core lessons (always present)

Key caps come from the keymap registry (plan 01) when it exists, so a rebinding updates the lessons.
`mod` = ⌘ on Mac, Ctrl elsewhere. "Seed" = records put on the board before the lesson starts.
Predicate names are defined in section 6.3.

**1. `move-around` — Move around** (seed: 3 stickies spread ~2000px apart)
| Step | Text (title / body) | Keys | Anchor | Done when |
|---|---|---|---|---|
| pan | Pan the board / Hold Space and drag, or pick the Hand tool. On a trackpad, slide two fingers. | Space+drag, H | tool `hand` | `panned(80)` |
| zoom | Zoom in and out / Hold Ctrl (⌘) and scroll, pinch, or use the buttons. | mod +, mod − | ui `zoombar` | `zoomed(1.15)` |
| fit | See everything / Zoom to fit shows the whole board. | Shift 1 | ui `zoom-fit` | `signal("zoom-fit")` or camera shows `contentBounds()` |

**2. `place-shapes` — Place shapes** (seed: none)
| Step | Text | Keys | Anchor | Done when |
|---|---|---|---|---|
| sticky-tool | Pick the sticky note / Click the sticky tool. | N | tool `sticky` | `toolIs("sticky")` |
| sticky-place | Place it / Click anywhere on the board. | – (demo `click`) | none (card docked) | `created("sticky")` |
| type | Write on it / Type a few words, then click outside. | Enter to edit, Esc to finish | shape `$last` | `textEdited()` |
| geo-tool | Pick a shape / Open Shape and choose one from the row above. | R, O, D | tool `geo` then ui `geo-subbar` once open | `toolIs("geo")` |
| geo-place | Draw it / Click, or drag to set the size. | – (demo `drag`) | none | `created("geo")` |

**3. `select-move-resize` — Select, move, resize** (seed: 1 rectangle `a`, 1 sticky `b`)
| Step | Text | Keys | Anchor | Done when |
|---|---|---|---|---|
| select | Select a shape / Click the rectangle. | V | shape `a` | `selectedRef("a")` |
| move | Move it / Drag it somewhere else. | Arrow keys nudge | selection | `moved("a")` |
| resize | Resize it / Drag a corner handle. | – (demo `drag-handle`) | handle `se` | `resized("a")` |
| delete | Delete and undo / Press Delete, then undo to bring it back. | Delete, mod Z | ui `undo` | `removedRef("a")` then `undone()` |

**4. `connect-arrows` — Connect with arrows** (seed: geo `a` left, geo `b` right, 320px apart)
| Step | Text | Keys | Anchor | Done when |
|---|---|---|---|---|
| arrow-tool | Pick the arrow / Click the arrow tool. | A | tool `arrow` | `toolIs("arrow")` |
| draw | Join two shapes / Drag from the first shape to the second. | – (demo `drag`) | shape `a` | `boundBetween("a","b")` |
| stick | Arrows stay attached / Move a shape. The arrow follows. | V | shape `b` | `moved("b")` |
| quick | Add the next shape fast / Select a shape and click a dot beside it. | – (demo `click`) | quickDot `right` of `b` | `createdLinkedFrom("b")` |

**5. `select-group` — Select many and group** (seed: 3 stickies `a` `b` `c` in a loose cluster)
| Step | Text | Keys | Anchor | Done when |
|---|---|---|---|---|
| marquee | Select several / Drag a box around all three, or Shift-click each one. | Shift+click, mod A | shapes `a,b,c` (union box) | `selected(3)` |
| group | Group them / Press the shortcut, or right-click and choose Group. | mod G | selection | `grouped(3)` |
| move | Move as one / Drag any of them. They move together. | – | selection | `movedAll(["a","b","c"])` |
| ungroup | Ungroup / Split them again. | mod Shift G | selection | `ungrouped()` |

Note: Group is in the right-click menu (`ContextMenu.tsx`) and on mod+G (`commands.ts` `handleCommandKey`).
It is **not** in the ContextBar "More" menu (the research said it was). If plan 02 or 03 adds a Group button
to the ContextBar, anchor the step to that button (`data-tour="cb-group"`) and update the body text.

**6. `style` — Style it** (seed: 1 geo `a` with text "Idea")
| Step | Text | Keys | Anchor | Done when |
|---|---|---|---|---|
| select | Select the shape / The style bar appears next to it. | – | shape `a` | `selectedRef("a")` |
| color | Change the color / Open Fill and pick a color. | – | ui `contextbar` | `propChanged("a", ["color","fill"])` |
| turn-into | Change the shape / Open the shape picker and choose another one. | – | ui `contextbar` | `propChanged("a", ["geo"])` or type changed |
| theme | Change the whole look / Pick a theme for the board. | – | ui `theme-picker` | `themeChanged()` |

**7. `frames-undo-help` — Frames, undo and help** (seed: 2 stickies `a` `b`)
| Step | Text | Keys | Anchor | Done when |
|---|---|---|---|---|
| frame | Add a frame / Pick Frame and drag around the notes. | F | tool `frame` | `created("frame")` |
| undo | Undo anything / Undo the frame, then redo it. | mod Z, mod Shift Z | ui `undo` | `undone()` then `redone()` |
| shortcuts | All shortcuts in one place / Open the shortcuts list. | ? | none | `signal("shortcuts-open")` |
| end | That's it / Find this tutorial again in the main menu under Help. | – | none | `ack` (button "Finish") |

`ack` steps (button only) are allowed at most once per lesson and only as the last step.

### 3.6 Optional R3 lessons (gated)

A lesson is listed only when **both** hold:
1. **Landed gate (build time)**: the feature's code exists. The executor checks the "Landed if" column at execution time. A lesson file is written only for landed features. The gate imports a real symbol from the feature, so removing the feature later breaks typecheck instead of leaving a dead lesson.
2. **Runtime gate**: `FEATURES[id](env)` is true (section 6.2), e.g. the keymap has the action, the device has a keyboard, a GIPHY key is set.

Keys below are the binding ones from the BRIEF. Signals marked (✱) depend on what the owner plan actually
shipped: read that plan and its code, use a store-based predicate when one works, and only add a
`emitTourSignal("<name>")` call to the owner's code when nothing else can detect the action.

| Lesson id — title | Feature (plan) | Landed if | Runtime gate | Seed | Steps → done when |
|---|---|---|---|---|---|
| `multi-select` — Pick exactly what you want | multiSelect (02) | `selectionOrdered` exists on Editor | always | 5 stickies `a`..`e` in a row | 1. "Click one, then ⌘/Ctrl-click two more" → `selectedExactly(3)` with no marquee. 2. "⌘/Ctrl-click one again to drop it" → selection shrank to 2. 3. (if "select connected/downstream" shipped) do it once → `selected(n)` after its action (✱). |
| `connect-selected` — Connect two shapes in one key | connectSelected (03) | keymap action for `L` / `newArrowProps` exported from schema | keyboard | geo `a`, geo `b`, not joined | 1. Select both (click `a` first, then add `b`) → `selectedRefs(["a","b"])`. 2. "Press L" → `boundBetween("a","b")`. 3. "The first one you clicked is the start" → `ack`. |
| `themes-hover` — Themes that react | themeHover (04) | theme schema has a hover effect field / default node type field | fine pointer (`(hover: hover)`) | 2 geos | 1. Pick a theme that has a hover effect (anchor `theme-picker`) → `themeChanged()`. 2. "Move the pointer over a shape" → hover signal (✱) or `ack`. 3. "New shapes use the theme's default shape: press R and click" → `created("geo")` (or the theme's default type). |
| `tidy-layout` — Tidy and lay out | autoAlign (05) | `packages/schema/src/layout.ts` exists | keyboard, else menu path if 05 added a button | 6 messy stickies, 3 joined by arrows | 1. Select all (mod A) → `selected(6)`. 2. "Tidy: Alt+Shift+T" → `movedMany(4)` in one local change with no pointer interaction. 3. "Lay out the flow to the right: Alt+Shift+L" → `movedMany(2)`. |
| `gifs` — Add a GIF | gifEmbed (06) | 06's link paste/drop handler exists | `gifsEnabled()` and online | none | 1. Open the picker (tool `emoji`) → `signal("emoji-picker-open")`. 2. Pick a GIF → `created("gif")`. 3. "You can also paste a GIPHY link onto the board" → `ack`. |
| `flow-play` — Play a flow | flowPlay (07) | `packages/schema/src/graph.ts` exists and the play control exists | always | chain of 4 geos joined by arrows | 1. Select the first shape → `selectedRef("a")`. 2. Start play (anchor: 07's play button, `data-tour="flow-play"`) → play started (✱). 3. Stop or let it end → play ended (✱). Reduced motion: body text says steps are shown without animation, per 07. |
| `fast-build` — Build with the keyboard | fastBuild (08) | `packages/schema/src/placement.ts` exports `placeNext` and the keymap has the fast-build actions | keyboard | 1 geo `a` with text "Start" | 1. Select it → `selectedRef("a")`. 2. "Alt+→ adds the next shape" → `createdLinkedFrom("a")`. 3. "Type, then press Tab for another" → `createdLinked(2)` total. 4. "Alt+Shift+↓ makes a branch" → a second arrow leaves the fork origin. 5. "Esc ends it" → no text editing and fast-build session ended (✱, fallback: `!ui.editingId`). |
| `text-commands` — Type a command | textCommands (09) | `packages/schema/src/commands/` exists | keyboard | none | 1. "Press / on the board" → palette open (✱). 2. "Type swimlane and pick it" → the command is chosen (✱; if 09 exposes no signal, merge this step into step 3). 3. "Add names, comma separated, then Enter" → `addedMany(2)` in one local change. |
| `arrow-add-shape` — Grow from an arrow | arrowAddShape (10) | 10's arrow button (hit test or `data-tour="arrow-add"`) exists | always | geo `a` with an arrow `r` that ends in empty space | 1. Select the arrow → `selectedRef("r")`. 2. "Click the + at its end" (anchor: 10's button; canvas anchor resolver added in 6.5) → a new shape plus a binding from `r`'s end: `boundEnd("r")`. |

If a feature did not land, do **not** write its lesson. List it under "Lessons not written" in the PR
description so it can be added with the feature later. The shortcuts panel (01) has no own lesson: it is
the `shortcuts` step of lesson 7.

### 3.7 Edge cases

- Toolbar item hidden in the user's layout: not relevant in the sandbox (layout override).
- Anchor element missing at render (e.g. subbar not open yet): fall back to the step's `fallbackAnchor`, else docked card with no ring. Never throw.
- Anchor off-screen (user panned away from the seeded shape): ring hidden, card docked, with a text button "Show it" that calls `editor.showBox(...)`.
- Window resize / zoom: re-measured on `subscribeFrame` and on `resize`.
- User completes a later step's action early: no skip-ahead; each step checks only its own predicate from the moment it becomes active (with a baseline taken on enter). Exception: if the predicate is a pure state check (`toolIs`, `selected`) and already true on enter, complete it after 400ms so the user sees the step.
- Undo/redo and remote changes never complete a "do" step: only `change.local === true` counts (`StoreChange.local`). `undone()`/`redone()` are the only predicates that look at non-local changes (`change.origin === store.undoManager`).
- Text editing in progress when a step completes: do not steal focus or blur the editor.
- Shortcuts panel open (modal): the coach card stays under it (`--ob-z-floating`), and resumes when it closes.
- Storage blocked: progress is kept in memory for the session.
- Two tabs: last writer wins on `ob:tutorial`; no cross-tab sync needed.

### 3.8 Reduced motion, contrast, touch, a11y

- Reduced motion = `motionOff()` from `apps/web/src/app/prefs/motion.ts` (owner 04; create it there exactly if missing, moving it out of `ui/toolbarDrag.ts`) **or** the root `.ob-reduce-motion` class. Then: no ring pulse, static illustration (first/last frame with an arrow drawn), success state 0ms, "Do it for me" applies the result at once without an animated cursor.
- High contrast (`.ob-high-contrast`): ring is 3px solid `currentColor`-style high-contrast outline, no halo; card border 2px (inherits `.ob-island`).
- Live region: one `aria-live="polite"` `.ob-sr-only` node in the Coach. On step change: "Step 2 of 5. Draw an arrow. Drag from the first shape to the second. Shortcut: A." On completion: "Done." On re-seed: "We put the shapes back."
- Focus does not move on step change. **F6** moves focus between the canvas and the coach card (registered in the keymap if 01 landed; otherwise a small `keydown` listener in `TutorialBoard`). Tab order inside the card: Back, Do it for me, Skip step, Exit.
- Every step has `keys` or a `demo`, and always "Do it for me". Lessons 1, 2, 5, 6, 7 can be completed by keyboard alone where the editor has a keyboard path; drag-only steps use "Do it for me".
- Touch (`pointer: coarse`): steps may carry `bodyTouch` (e.g. "Drag with one finger. Pinch to zoom."). Key caps are hidden when `env.keyboard` is false. Card is docked at the top. Lessons whose gate needs a keyboard are hidden. Hit targets ≥ 40px.
- All lesson text is static and rendered as React text. No `innerHTML`, no links from board data, no new origins, no inline script (CSP unchanged).
- Copy rules: sentence case, one action per step, no product name in text (use `APP_NAME` where a name is needed).

## 4. Decisions on research open questions

1. **Sandbox only or real-board coach marks?** Sandbox only in R3. Real-board tips are out of scope.
2. **First-run prompt on shared links?** No prompt anywhere. The only first-run surface is the EmptyState button, which shows only on an empty board.
3. **Visuals?** Inline SVG illustrations animated with CSS (static under reduced motion), plus the ring on the real control and key caps. No video, no external assets.
4. **TopBar features in the sandbox?** Hidden, not disabled. The sandbox has its own small top-left island.
5. **Touch/mobile?** In scope for the core lessons with touch wording; keyboard-only optional lessons are hidden on touch-only devices.
6. **Library?** In-house, no new dependency (intro.js and shepherd.js are AGPL: banned).
7. **Lesson order?** Free order; "Next lesson" suggests the next not-done one.
8. **Dimming?** None. Ring only, so the board stays readable and nothing blocks input.

## 5. Dependencies and conflicts

| Dependency | Owner | Use here | If missing at execution |
|---|---|---|---|
| Keymap registry `packages/schema/src/keymap.ts` + web dispatcher + shortcuts panel (`?`, F1, Mod+/) | 01 | Key cap labels by action id; register F6; `signal("shortcuts-open")`; Help menu placement | Use `shortcutLabel(keys)` from `engine/commands.ts` with literal keys; emit the signal from `ShortcutsDialog` mount; own F6 listener |
| `motionOff()` in `apps/web/src/app/prefs/motion.ts` | 04 | Reduced motion | Create it there (move from `ui/toolbarDrag.ts`, re-export from the old place) |
| `selectionOrdered`, modifier matrix | 02 | `multi-select` lesson; wording of lesson 5 ("Shift-click or ⌘/Ctrl-click") | Lesson 5 says "Shift-click"; skip optional lesson |
| `facingSide`, `newArrowProps`, connect `L` | 03 | `connect-selected` lesson | Skip lesson |
| `graph.ts`, play control | 07 | `flow-play` lesson; `boundBetween` may reuse `outgoing()` | Skip lesson; predicates read `store.bindings()` directly |
| `placement.ts` `placeNext`, fast-build keys | 08 | `fast-build` lesson | Skip lesson |
| `layout.ts`, tidy/layout keys | 05 | `tidy-layout` lesson | Skip lesson |
| `commands/` parser + palette | 09 | `text-commands` lesson | Skip lesson |
| Arrow add-shape button | 10 | `arrow-add-shape` lesson | Skip lesson |
| GIF link paste | 06 | `gifs` lesson | Skip lesson |
| New-object default resolver | 04 + default-styles thread | Sandbox must use built-in defaults | Nothing to do (today `Editor.styles` starts from hard-coded defaults) |

Conflict handling:
- **Help menu (01)**: one Help sub-menu only. If 01 already added "Help", add the "Tutorial" item at its top. If not, add `Help` (icon `info`) before "About" with "Tutorial" and "Keyboard shortcuts", and keep the existing Accessibility → Keyboard shortcuts entry.
- **Toolbar customization (merged)**: anchor by `data-tb-id`; sandbox uses a layout override prop; customize mode disabled in the sandbox.
- **Default styles (in flight)**: if its resolver reads user/board defaults globally, pass an opt-out for the sandbox editor (e.g. an `Editor` option `defaults: "builtin"`). Predicates never check colors.
- **Version history (in flight)**: it must hook in `Board`, not in `BoardStore`. If it hooks in the store, make it honor `persist: false` and add a test.
- **Elbow arrows (in flight)**: predicates look at binding records only, never at arrow geometry.
- **Audience engagement (PR #56)**: no session in the sandbox, so no overlay clash. The EmptyState button is hidden while the user is a participant in a session, if that state exists on the branch.
- **Other R3 plans touching `App.tsx` / `Toolbar.tsx` / `TopBar.tsx`**: this plan runs last, so rebase on them; changes here are additive (new props with defaults, new attributes).

## 6. Implementation, step by step

All web paths are under `apps/web/src/app/`. One commit per numbered step. Run
`npm run typecheck && npm test` after each.

### 6.0 Feature inventory (no code)

For each row of 3.6, check "Landed if" in the repo and read the owner plan (`docs/plans/r3/0N-*.md`) for
the real symbol names, action ids and UI anchors. Write the result as a comment block at the top of
`tutorial/features.ts` (feature → landed yes/no → symbol used as the gate). Also note whether 01 landed
(keymap, Help menu, shortcuts panel component name).

### 6.1 Lesson content in schema — `packages/schema/src/tutorial.ts` (new), export from `index.ts`

Pure data, no DOM, no web imports.

```ts
export const TUTORIAL_FEATURES = ["multiSelect","connectSelected","themeHover","autoAlign","gifEmbed","flowPlay","fastBuild","textCommands","arrowAddShape"] as const;
export type TutorialFeature = (typeof TUTORIAL_FEATURES)[number];
/** A key combo as parts: "mod" | "alt" | "shift" | key name. Or a keymap action id when `action` is set. */
export interface LessonKeys { action?: string; keys?: string[]; label?: string }   // label: e.g. "Space + drag"
export interface LessonStepText { id: string; title: string; body: string; bodyTouch?: string; keys?: LessonKeys[] }
export interface LessonText { id: string; title: string; summary: string; group: "basics" | "more"; requires?: TutorialFeature; steps: LessonStepText[] }
export const LESSONS: readonly LessonText[];             // core 7 first, then landed optional lessons
export const LESSON_ID_RE = /^[a-z0-9-]{1,40}$/;
export const TUTORIAL_PARAM = "tour";
export const tutorialPath = (id: string) => `/app/?${TUTORIAL_PARAM}=${encodeURIComponent(id)}`;
export const MAX_STEP_TITLE = 40, MAX_STEP_BODY = 140;
```

Text comes from sections 3.5 and 3.6. Test file `tutorial.test.ts` (section 9).

### 6.2 `tutorial/features.ts` (new)

```ts
export interface FeatureEnv { keyboard: boolean; hover: boolean; online: boolean; gifs: boolean; hasAction(id: string): boolean }
export function readEnv(): FeatureEnv;       // matchMedia("(pointer: fine)") / "(hover: hover)", navigator.onLine, gifsEnabled(), keymap lookup
export const FEATURES: Record<TutorialFeature, (env: FeatureEnv) => boolean>;
export function visibleLessons(env: FeatureEnv): LessonText[];   // LESSONS filtered by requires
```

`keyboard` = `matchMedia("(any-pointer: fine)").matches || !("ontouchstart" in window)`. For a feature that
did not land the entry is `() => false`. For a landed one it references a real imported symbol (e.g.
`typeof placeNext === "function" && env.keyboard && env.hasAction("<08's action id>")`).

### 6.3 `tutorial/predicates.ts` (new, pure)

```ts
export type TourEvent =
  | { kind: "store"; change: StoreChange }
  | { kind: "ui"; ui: UiState }
  | { kind: "camera"; camera: Camera }
  | { kind: "signal"; name: TourSignal }
  | { kind: "enter" };                                   // fired once when the step becomes active
export interface StepCtx {
  editor: Editor;
  ref(name: string): string | undefined;                // lesson-local ref -> record id ("$last" = last shape created locally in this lesson)
  refs: Map<string, string>;
  base: { camera: Camera; ids: Set<string>; selection: string[]; themeId: string };   // snapshot on step enter
  memo: Record<string, unknown>;                         // per-step scratch, cleared on enter
}
export type Predicate = (ev: TourEvent, ctx: StepCtx) => boolean;
```

Builders (each returns a `Predicate`; "local" means `ev.kind === "store" && ev.change.local`):

| Builder | True when |
|---|---|
| `toolIs(t)` | `ctx.editor.getUi().tool === t` (checked on `ui` and `enter`) |
| `created(type)` | local change, an added id is a shape of `type`; stores it as `$last` |
| `addedMany(n)` | one local change adds ≥ n shapes |
| `textEdited()` | memo: saw `ui.editingId` set; later `editingId === null` and that shape's `props.text` (or frame `name`) is non-empty |
| `selected(n)` / `selectedExactly(n)` | `ui.selectionCount` ≥ / = n |
| `selectedRef(r)` / `selectedRefs(rs)` | `editor.selection` has (exactly) those refs |
| `moved(r)` | local update of `r` with x or y different from `change.prev` and same w/h |
| `movedAll(rs)` | one local change (or one drag: accumulate in memo) moves every ref |
| `movedMany(n)` | one local change moves ≥ n shapes while `!editor.isInteracting` |
| `resized(r)` | local update of `r` where `props.w` or `props.h` differs from prev |
| `removedRef(r)` | local change removes `r` |
| `undone()` / `redone()` | store change with `!local && change.origin === editor.store.undoManager`; told apart by comparing `ui.canRedo` before/after (keep previous `canRedo`/`canUndo` in memo from `ui` events). Simpler accepted form: `undone` = canRedo went false→true; `redone` = canRedo went true→false with canUndo true. |
| `boundBetween(a, b)` | some arrow has a `start` binding to one of a/b and an `end` binding to the other (`store.bindings()`, `BindingRecord.fromId` = arrow, `toId` = shape, `terminal`); direction ignored |
| `boundEnd(arrowRef)` | arrow has an `end` binding to a shape not in `base.ids` |
| `createdLinkedFrom(r)` | a shape not in `base.ids` exists and an arrow is bound to both it and `r` |
| `createdLinked(n)` | ≥ n shapes not in `base.ids`, each bound by an arrow to another shape |
| `grouped(n)` | ≥ n shapes share one `meta.groupId` that no shape had at `base` (use `groupIdOf` from `engine/commands.ts`) |
| `ungrouped()` | no shape among the lesson refs has a `groupId` |
| `propChanged(r, keys)` | local update of `r` where any `props[key]` differs from prev (or `type` differs) |
| `themeChanged()` | `ui.themeId !== base.themeId` |
| `panned(px)` | camera moved ≥ px in screen space vs `base.camera` at about the same zoom |
| `zoomed(ratio)` | `camera.z / base.camera.z` ≥ ratio or ≤ 1/ratio |
| `signal(name)` | `ev.kind === "signal" && ev.name === name` |
| `seq(...ps)` | predicates in order; index kept in memo |
| `any(...ps)` / `all(...ps)` | combinators |
| `ack` | never true from events; the card shows a "Got it"/"Finish" button that completes the step |

### 6.4 `tutorial/signals.ts` (new)

```ts
export type TourSignal = "shortcuts-open" | "zoom-fit" | "emoji-picker-open" | /* R3, only if needed */ string;
export function emitTourSignal(name: TourSignal): void;          // no-op when nobody listens
export function onTourSignal(l: (name: TourSignal) => void): () => void;
```

Call sites (one line each):
- `shortcuts-open`: mount effect of the shortcuts panel (`ui/Shortcuts.tsx`, or 01's replacement).
- `zoom-fit`: the zoom bar button `onClick` and the Shift+1 key path (editor `onKeyDown`, or 01's keymap action). Do **not** emit inside `Editor.zoomToFit()`: it also runs on load.
- `emoji-picker-open`: where `Toolbar.tsx` opens the picker (`setPicker(true)`).

### 6.5 `tutorial/anchors.ts` (new)

```ts
export const TOUR_ANCHORS = ["zoombar","zoom-fit","undo","geo-subbar","contextbar","theme-picker","lessons","exit", /* R3: "flow-play","arrow-add","cb-group" when present */] as const;
export type TourAnchorId = (typeof TOUR_ANCHORS)[number];
export type Anchor =
  | { kind: "tool"; id: ToolbarItemId }
  | { kind: "ui"; id: TourAnchorId }
  | { kind: "shape"; ref: string | string[] }       // union box of the refs
  | { kind: "selection" }
  | { kind: "handle"; id: HandleId }
  | { kind: "quickDot"; ref: string; dir: QuickDir }
  | { kind: "none" };
/** Screen box in viewport (client) px, or null when the target is not on screen / not in the DOM. */
export function resolveAnchor(a: Anchor, editor: Editor, ctx: { ref(name: string): string | undefined }, root: ParentNode = document): Box | null;
```

- `tool` → `root.querySelector('.ob-toolbar [data-tb-id="<id>"]')?.getBoundingClientRect()`.
- `ui` → `[data-tour="<id>"]`.
- `shape` → `editor.store.getShape(id)`, page bounds from `editor.contentBounds([ids])`, convert with `editor.pageToScreen` and `camera.z`, then offset by `editor.container.getBoundingClientRect()`.
- `selection` → `editor.selectionScreenBounds()` + container offset.
- `handle` → `editor.handles().find(h => h.id === id)`, `pageToScreen`, 24px box around it.
- `quickDot` → `editor.quickDots(shape).find(d => d.dir === dir)`, 24px box. The dots only show for the quick target (`editor.quickTarget()`): when it is not that shape, fall back to the shape anchor.
- Returns null when the box lies fully outside the viewport.

Add the attributes (no behaviour change):
- `ui/TopBar.tsx`: extract the zoom island into `export function ZoomBar({ editor })` (same markup, `data-tour="zoombar"`; `data-tour="undo"` on the Undo button; `data-tour="zoom-fit"` on the fit button). `TopBar` renders `<ZoomBar>`.
- `ui/Toolbar.tsx`: `data-tour="geo-subbar"` on the `.ob-subbar` div.
- `ui/contextbar/ContextBar.tsx`: `data-tour="contextbar"` on `.ob-contextbar`.
- `ui/ThemePicker.tsx`: `data-tour="theme-picker"` on its trigger button.
- R3 anchors (`flow-play`, `arrow-add`, `cb-group`): add `data-tour` on the owner's DOM control if it is DOM; if it is drawn on the canvas, add an `Anchor` kind that calls the owner's hit-geometry function.

### 6.6 `tutorial/place.ts` (new, pure)

```ts
export type Side = "top" | "right" | "bottom" | "left" | "dock";
export function placeCard(anchor: Box | null, card: { w: number; h: number }, viewport: { w: number; h: number },
  opts?: { prefer?: Side[]; gap?: number; margin?: number; narrow?: boolean }): { x: number; y: number; side: Side };
```

Default order: right, left, bottom, top; toolbar anchors pass `prefer: ["top"]`. A side fits when the card
box stays inside the viewport minus `margin` (12) and does not intersect the anchor. Otherwise `dock` =
top-right (x = viewport.w − card.w − 12, y = 64). `narrow` (viewport.w < 640) forces dock at x = 8.

### 6.7 `tutorial/lessons.ts` + `tutorial/lessons/*.ts` (new)

Behaviour for each text lesson, joined by id.

```ts
export interface StepDef {
  anchor: Anchor; fallbackAnchor?: Anchor;
  done: Predicate | "ack";
  /** True when the board still has what this step needs. Default: all refs used by the anchor exist. */
  pre?: (ctx: StepCtx) => boolean;
  /** Does the step through the engine API. Used by tests, "Do it for me" and silent skip. Must make `done` true. */
  simulate: (ctx: StepCtx) => void;
  demo?: "click" | "drag" | "drag-handle" | "marquee" | "keys";
}
export interface LessonDef { id: string; seed?: (mk: SeedKit) => AnyRecord[]; steps: Record<string, StepDef> }
export interface SeedKit { sticky(ref: string, x: number, y: number, text?: string): ShapeRecord; geo(ref: string, x: number, y: number, o?: { geo?: string; text?: string }): ShapeRecord;
  arrow(ref: string, from: string | Vec, to: string | Vec): AnyRecord[]; id(ref: string): string }
export const LESSON_DEFS: Record<string, LessonDef>;
export interface Lesson { text: LessonText; def: LessonDef }
export function getLesson(id: string): Lesson | null;          // null when text or def is missing
```

- `SeedKit` builds valid records (`createShapeId()`, `createBindingId()`, `DEFAULT_PAGE_ID`, fractional indexes from `engine/fractional.ts` `keysBetween`), and records `ref → id`. Every seed record must pass `parseRecord`. Arrow seeds reuse `newArrowProps` (03) if landed; bindings use `SIDE_ANCHORS` / `isPrecise` the same way `Editor.makeBinding` does.
- `simulate` examples: `editor.setTool("sticky")`; `editor.createSticky(editor.viewCenter())`; `editor.createGeo("rectangle", p)`; `editor.setSelection([id])`; `editor.nudge(40, 0)` (move); `store.update(id, { props: { w, h } })` (resize); `cmd.group(editor)` / `cmd.ungroup(editor)`; `editor.quickCreate(id, "right")`; arrow: put an arrow + two bindings in one `store.transact`; `editor.setProps({ color })`; `store.setThemeId(...)`; `cmd.createFrame(editor)`; `editor.undo()` / `editor.redo()`; `editor.setCamera(...)`; `emitTourSignal(...)` for signal steps (and really open the panel in the UI path of "Do it for me").
- One file per lesson under `tutorial/lessons/` (`moveAround.ts`, `placeShapes.ts`, …, R3: `r3/<id>.ts`), collected in `lessons.ts`.

### 6.8 `tutorial/runner.ts` (new, no React)

```ts
export interface RunnerState { lessonId: string; index: number; total: number; step: LessonStepText; def: StepDef;
  phase: "active" | "success" | "finished"; reseeded: number /* bump to announce */ }
export class TutorialRunner {
  constructor(editor: Editor, lesson: Lesson, opts?: { successMs?: number; onFinish?(): void });
  getState(): RunnerState; subscribe(l: () => void): () => void;
  ctx(): StepCtx;
  skip(): void; back(): void; doItForMe(): void; ack(): void; destroy(): void;
}
```

- Subscribes to `editor.store.subscribe`, `editor.subscribeUi`, `editor.subscribeCamera`, `onTourSignal`, and `editor.subscribeFrame` (only to resolve a pending completion once `!editor.isInteracting`).
- On step enter: build `base`, clear `memo`, check `pre`; if false, re-put the missing seed records (as one transaction, then **not** clearing the undo stack) and bump `reseeded`; then dispatch `{ kind: "enter" }`.
- A step can complete only in phase `active`. On completion: phase `success` for `successMs` (700, or 0 when motion is off), then next step or `finished` (calls `progress.markDone(lessonId)` and `onFinish`).
- `skip()`: if any later step's `pre` would fail, call `simulate` first; then advance. `back()`: index − 1, phase active.
- `doItForMe()`: `def.simulate(ctx)`; if the predicate did not fire by the next frame, complete anyway (and `console.warn` in DEV: this is a lesson bug the tests should catch).
- Tracks `$last`: last shape id added by a local change.
- Events caused by seeding are ignored (seed happens before subscribe; re-seed sets a `seeding` flag).

### 6.9 `tutorial/progress.ts` (new)

Mirror `prefs/toolbarLayout.ts` (`ToolbarLayoutStore`): class + singleton + `useSyncExternalStore` hook.

```ts
export const TUTORIAL_KEY = "ob:tutorial";
export interface TutorialProgress { v: 1; seen: boolean; done: string[] }
export function normalizeProgress(v: unknown): TutorialProgress;   // done: strings matching LESSON_ID_RE, unique, max 64; unknown-but-valid ids are KEPT (a gated lesson may come back)
export function parseProgress(raw: string | null | undefined): TutorialProgress;
export class TutorialProgressStore { get; markSeen(); markDone(id); reset(); subscribe }
export const tutorialProgress: TutorialProgressStore; export const useTutorialProgress: () => TutorialProgress;
```

Header comment like `toolbarLayout.ts`: per device, never synced, not board data.

### 6.10 `tutorial/route.ts` (new)

```ts
export function readTourParam(search: string, known: (id: string) => boolean): string | null;  // null = no tour; "menu" or a lesson id; unknown -> "menu"
export function tourUrl(id: string, loc?: { pathname: string; hash: string }): string;         // `${pathname}?tour=${id}${hash}`
export function exitUrl(loc?: { pathname: string; hash: string }): string;                     // `${pathname}${hash}`
export function openTour(id: string, opts?: { newTab?: boolean }): void;                       // pushState + dispatch "ob:tour" event, or window.open
export function closeTour(): void;                                                             // pushState(exitUrl) + dispatch "ob:tour"
export function useTour(): string | null;                                                      // state synced on popstate and "ob:tour"
```

`readTourParam` must not disturb `?item=` handling. Only `URLSearchParams.get("tour")`, validated with
`LESSON_ID_RE`.

### 6.11 `ui/Toolbar.tsx` — sandbox props

`Toolbar({ editor, recorder, layoutOverride, customizable = true })`.
`const layout = layoutOverride ?? stored` (keep calling `useToolbarLayout()` unconditionally for hook
order). When `customizable === false`: no context menu on items, no "Customize toolbar" button, `editing`
treated as false. Export `SANDBOX_LAYOUT = normalizeLayout({ order: [...TOOLBAR_ITEMS], hidden: ["comment"] })`
from `tutorial/TutorialBoard.tsx`.

### 6.12 `tutorial/Coach.tsx`, `tutorial/Illustration.tsx`, `tutorial/LessonPicker.tsx` (new) + CSS

- `Coach({ editor, runner, onExit, onNext, onMenu })`: reads runner state with `useSyncExternalStore`. Refs for card and ring; a `subscribeFrame` + `resize` effect calls `resolveAnchor` → `placeCard` and writes `style.transform` directly. Renders the card (3.3), ring, live region. Esc `keydown` handler on the card element only. `onMouseDown={keepCanvasFocus}`-style handling is **not** used on the card buttons' text area, but buttons must not steal canvas focus on mouse click (reuse the helper the toolbars use).
- Key caps: resolve `LessonKeys` → label via keymap (01) for `action`, else `shortcutLabel(keys)`, else `label`.
- `Illustration({ kind, still })`: five small inline SVG React components (click, drag, drag-handle, marquee, keys) drawn with theme CSS variables; CSS keyframes in `app.css`; `still` renders the static frame.
- `LessonPicker({ lessons, progress, onStart, onReset, onExit })` (3.4).
- `ui/app.css`: classes `.ob-coach`, `.ob-coach-ring`, `.ob-coach-kbd`, `.ob-coach-dots`, `.ob-tour-picker`, `.ob-tour-top`. z-index: ring and card `var(--ob-z-floating)` (above bars is not needed; they must stay **below** popovers, context menu and dialogs), add to the z-index block near the other assignments. Reduced motion: rely on the existing `.ob-reduce-motion *` rule and `@media (prefers-reduced-motion: reduce)` block; add the ring to it. High contrast rule for the ring.

### 6.13 `tutorial/TutorialBoard.tsx` (new, default export; lazy-loaded)

```tsx
export default function TutorialBoard({ tour }: { tour: string /* "menu" | lesson id */ })
```

- `runKey` state so "Again" / next lesson remounts a fresh store + editor.
- Effect (keyed by lesson id + runKey): `store = new BoardStore("tutorial", { persist: false })`; put seed; `undoManager.clear()`; `ed = new Editor(store, stageRef.current!)`; `ed.zoomToFit()` (or `centerOn` for empty seeds); `runner = new TutorialRunner(ed, lesson)`; cleanup destroys runner, editor, store. `tutorialProgress.markSeen()` on first mount.
- Root div uses the same class logic as `Board` (`ob-root`, `ob-reduce-motion`, `ob-high-contrast` from `usePrefs()`), plus `ob-tour`.
- Renders: stage; top-left island (`ob-island ob-topleft ob-tour-top`: brand `APP_NAME`, "Practice board", `<ThemePicker>`, "Lessons" `data-tour="lessons"`, "Exit tutorial" `data-tour="exit"`); `<ZoomBar>`; `<StyleBar>`; `<ContextBar>`; `<Toolbar layoutOverride={SANDBOX_LAYOUT} customizable={false}>`; `<ShapesPanel>`; `<ContextMenu actions={{ exportCsv: () => editor.toast("Not available on the practice board.") }}>`; `<Toast>` (export `Toast` from `App.tsx` or move it to `ui/Toast.tsx`); shortcuts panel with the same open logic as `Board` (reuse 01's hook/component; if 01 did not land, copy the `?` key effect); then `<LessonPicker>` when `tour === "menu"` else `<Coach>`.
- The `S` (shapes panel) key effect lives in `Board` today: if 01's dispatcher did not make it global, extract it to a small hook `useShapesKey(editor)` used by both.
- F6 handling (3.8).
- DEV only: `Object.assign(window, { __editor: ed, __tour: runner })`.

### 6.14 `ui/App.tsx` — routing and entry points

- Split `App`: `const tour = useTour();` → `if (tour) return <Suspense fallback={null}><TutorialBoard tour={tour} /></Suspense>;` else `<BoardRoute />`, where `BoardRoute` is today's `App` body (boardId state, hashchange listener, sidebar state). `readBoardId()` must **not** run while a tour is open (it would create and mark a fresh board). `const TutorialBoard = lazy(() => import("../tutorial/TutorialBoard"))`.
- `MenuActions` (in `TopBar.tsx`): add `startTutorial(): void`. In `Board`'s `actions`: `startTutorial: () => openTour("menu", { newTab: session is presenting || recorder not idle })` (the memo needs `session` in scope: read it from a ref, or build this one action outside the memo).
- `EmptyState`: add prop `onLearn`; third button "Learn the basics" → `openTour(firstNotDone ?? "menu")`.
- `ui/TopBar.tsx` `mainMenuItems`: Help entry per section 5.
- `apps/web/index.html`: add the "Take the tutorial" link next to an existing "Start a board" link (plain `<a href="./app/?tour=menu">`). No script.

### 6.15 Docs

- `CONTRIBUTING.md`: add the rule "A new main control or shortcut needs a new or updated tutorial lesson (`packages/schema/src/tutorial.ts` + `apps/web/src/app/tutorial/lessons/`)".
- `CLAUDE.md`: one bullet: tutorial runs on a non-persisted sandbox store at `/app/?tour=`; lesson text in `packages/schema/src/tutorial.ts`; every step needs `simulate`; progress key `ob:tutorial`.

### 6.16 MCP tool (section 8)

### Commit order

1. schema `tutorial.ts` + tests. 2. `features.ts`, `predicates.ts`, `signals.ts` + tests. 3. `anchors.ts`, `place.ts`, `data-tour` attributes, `ZoomBar` extraction + tests. 4. `lessons` (core) + `runner.ts` + headless completion tests. 5. `progress.ts`, `route.ts` + tests. 6. Toolbar props, Coach, Illustration, LessonPicker, CSS + render tests. 7. `TutorialBoard`, `App.tsx` routing, entry points, landing link. 8. Optional R3 lessons, one commit per lesson. 9. MCP tool + tests. 10. Docs.

## 7. Schema / data changes

- **No record or Y.Doc changes.** Nothing is written to any board.
- New pure-data module `packages/schema/src/tutorial.ts` (constants and types only).
- New localStorage key `ob:tutorial` = `{ v: 1, seen, done[] }`. Missing or garbage → defaults. No migration. Future shape changes bump `v` and normalize.
- New URL query param `tour` on `/app/`. Unknown values fall back to the picker. Old links are unaffected.

## 8. MCP parity

The tutorial is per-device chrome and writes nothing to a board, so there is **no BoardApi method and no
codemode typing** (same reasoning as the header of `prefs/toolbarLayout.ts`). What does make sense for an
agent is being able to explain a control with the app's own words and to send the user to the right lesson.

- `packages/mcp/src/tools.ts`: register read-only tool **`list_tutorials`**.
  - Input: `{ lesson?: string }` (optional lesson id).
  - Output: `{ lessons: [{ id, title, summary, group, path, steps: [{ title, body, keys: string[] }] }] }` built from `LESSONS` in `@open-board/schema`; `path` = `tutorialPath(id)`; `keys` rendered in neutral form ("Mod+G", "Shift+1"). With `lesson` set: only that lesson, or a not-found error using the server's existing error helper (`errors.ts`).
  - Description: "List the app's guided tutorial lessons and steps. Use it to explain how a control works, or give the user the lesson link. Read-only; does not touch any board."
  - No auth scope beyond what other read-only, board-less tools (`list_themes`, `list_shape_kinds`) use; follow their registration pattern, annotations and rate limiting.
- If plan 01 exposed the keymap through MCP, keep the two consistent: `keys` resolve through the same keymap helper.

## 9. Tests

Vitest + jsdom (`apps/web/vite.config.ts` `test.environment`), files next to sources. Headless editor
pattern: `new BoardStore("t", { persist: false })` + `new Editor(store, div)` as in `engine/editor.test.ts`.
React render pattern: `createRoot` + `act` as in `ui/collab/RecordingBar.test.tsx`.

`packages/schema/src/tutorial.test.ts`
- "lesson ids are unique and match LESSON_ID_RE"
- "step ids are unique within a lesson"
- "titles are at most 40 chars and bodies at most 140"
- "core lessons come first and have no requires"
- "requires values are known TutorialFeature ids"
- "tutorialPath encodes the id"
- "no lesson text contains the banned product word" (case-insensitive check for "miro")

`tutorial/predicates.test.ts` (real Editor + store)
- "created(sticky) fires for a local put and not for a remote one" (remote = `Y.applyUpdate` from a second doc)
- "created does not fire on undo/redo"
- "moved fires on x/y change, not on resize; resized the other way round"
- "boundBetween is true for an arrow bound start→a, end→b and for the reverse"
- "createdLinkedFrom is true after editor.quickCreate"
- "grouped(3) is true after cmd.group, ungrouped after cmd.ungroup"
- "grouped ignores a group that existed at step start"
- "textEdited needs editing to start and end with non-empty text"
- "undone / redone follow the undo manager, not local edits"
- "panned / zoomed compare against the baseline camera"
- "propChanged sees a props.color change and ignores x/y"
- "seq advances in order only"

`tutorial/lessons.test.ts` (**the guard against UI/engine drift**)
- "every lesson text has a def and every def step id exists in the text"
- "every tool anchor is in TOOLBAR_ITEMS and visible in SANDBOX_LAYOUT"
- "every ui anchor id is in TOUR_ANCHORS"
- "every seed record passes parseRecord"
- "every step has keys or a demo" (a11y rule)
- "ack is only used on a last step"
- `it.each(lessons)("%s can be completed headlessly")`: seed, create runner with `successMs: 0`, call each step's `simulate`, expect the runner to reach `finished` with no forced completion
- "simulate alone makes the step's predicate true" (per step; fails if "Do it for me" would need the fallback)
- "optional lessons: a landed feature has a lesson, and FEATURES for a not-landed one returns false"

`tutorial/runner.test.ts`
- "does not advance on a remote change"
- "holds completion until the interaction ends" (set `editor.interaction`, as editor tests do)
- "skip advances and prepares the board for the next step"
- "back returns to the previous step without undoing"
- "re-seeds when the target shape is deleted and bumps reseeded"
- "state predicates already true on enter complete after the delay"
- "finishing marks the lesson done in progress"
- "destroy removes every subscription" (no listener calls after destroy)

`tutorial/anchors.test.ts` / `tutorial/place.test.ts`
- "resolves a tool anchor from data-tb-id" (render `Toolbar` with the sandbox layout)
- "every TOUR_ANCHORS id is found in rendered chrome" (render `ZoomBar`, `Toolbar` with geo tool active, `ContextBar` with a selection, `ThemePicker`, sandbox top island)
- "shape / selection / handle / quickDot anchors follow the camera"
- "returns null for an off-screen shape and for a missing element"
- "placeCard never overlaps the anchor and stays in the viewport"; "falls back to dock"; "narrow viewport docks"

`tutorial/progress.test.ts`
- "parses garbage to defaults"; "drops ill-formed ids, keeps unknown valid ids, dedupes"; "survives blocked storage"; "reset clears done but keeps seen"

`tutorial/route.test.ts`
- "reads ?tour=, unknown id becomes menu, absent is null"; "keeps the hash in tour and exit URLs"; "does not eat ?item="

`tutorial/Coach.test.tsx`, `tutorial/LessonPicker.test.tsx`, `tutorial/TutorialBoard.test.tsx`
- "card is a non-modal dialog with labelled title and body"
- "announces the step in the live region on change"
- "does not move focus on step change and does not trap Tab"
- "Esc inside the card exits; Esc on the canvas does not"
- "Skip step, Back, Do it for me call the runner"
- "no pulse class and still illustration when motion is off"
- "key caps hidden when env.keyboard is false"
- "picker lists core lessons, hides gated ones, shows check marks, Reset works"
- "TutorialBoard creates a non-persisted store and writes nothing to the library" (spy on `library()` and assert `store.persistence === null`)
- "TutorialBoard does not write ob:toolbar"

`ui/App` / `TopBar` (extend existing tests where they exist, else new `ui/tourEntry.test.tsx`)
- "main menu has Help → Tutorial"; "EmptyState shows Learn the basics"; "with ?tour= the board route does not create a board id" (hash unchanged, `markFreshBoard` not called)

`packages/mcp` (next to the existing tools tests)
- "list_tutorials returns every lesson with steps and a /app/?tour= path"
- "list_tutorials with a lesson id returns one lesson; unknown id is an error"
- "list_tutorials needs no board and changes nothing"

## 10. Acceptance criteria

- [ ] `/app/?tour=menu` shows the lesson picker; `/app/?tour=<id>` starts that lesson; unknown id shows the picker.
- [ ] All seven core lessons can be finished by really doing each step with mouse, and with touch for lessons 1 to 5.
- [ ] Each step advances only on the user's own action; undo, redo and remote changes do not advance "do" steps.
- [ ] "Skip step", "Do it for me", "Back", ✕, "Exit tutorial", Esc in the card and browser Back all work at every step.
- [ ] Exiting returns to the board in the hash (or a new board), with nothing from the sandbox on it, in the library, in IndexedDB, or sent to peers.
- [ ] The ring and card follow pan, zoom and drags without visible lag and never block clicks on the app.
- [ ] Sandbox toolbar shows the default layout; the user's saved toolbar layout is unchanged afterwards.
- [ ] Optional lessons appear only for landed features that pass their runtime gate; the PR lists lessons not written.
- [ ] Reduced motion: no pulse, still pictures, instant step change. High contrast: solid ring.
- [ ] Screen reader: step changes are announced; focus is never moved or trapped; F6 reaches the card.
- [ ] Entry points exist: EmptyState button, main menu Help → Tutorial, landing page link. Nothing auto-starts.
- [ ] Landing `/` still loads no canvas bundle; the tutorial code is a lazy chunk of `/app/`.
- [ ] No new dependency, no new CSP origin, no `innerHTML`, no inline script.
- [ ] MCP `list_tutorials` works and is tested.
- [ ] `npm run typecheck && npm test && npm run build` pass.

## 11. Risks

- **Lessons rot as the UI changes.** Mitigation: `lessons.test.ts` completes every lesson headlessly and checks every anchor; the CONTRIBUTING rule; gates import real symbols.
- **Owner plans shipped different names/keys than the BRIEF.** Mitigation: step 6.0 inventory; lessons take keys from the keymap by action id; (✱) signals are decided after reading the owner's code.
- **`simulate` passes in tests but the real gesture does not satisfy the predicate** (pointer paths differ from API calls). Mitigation: for the drag steps add editor-level tests that drive `TranslateInteraction`, `ResizeInteraction`, `ArrowCreateInteraction`, `MarqueeInteraction` with `PointerInfo` (pattern in `engine/editor.test.ts`) and assert the predicate; manual pass over all lessons before PR.
- **Unmounting the real board to show the sandbox** drops live presence for a moment and would stop a recording. Mitigation: new tab when recording or presenting; local-first reload on return.
- **`App.tsx` / `Toolbar.tsx` / `TopBar.tsx` are edited by many R3 plans.** Mitigation: run last, additive changes, small commits.
- **Card covers what the user needs** on small screens. Mitigation: `placeCard` tests, top dock under 640px, card max width 320px.
- **Global key handlers** (editor `onKeyDown`, 01's dispatcher) acting while focus is in the card. Mitigation: card buttons are real buttons (plain keys already ignored off-canvas by `isCanvasTarget`); Esc handled on the card with `stopPropagation`.
- **Scope creep from nine optional lessons.** Mitigation: one commit per lesson, each independent; core seven are the release bar.

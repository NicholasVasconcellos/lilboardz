# R3 plan 09: text commands (`#swimlane vertical, Design, Build, Ship`)

Wave 2. Owns `packages/schema/src/commands/` (parser, registry, builders). Needs 01 (keymap) and 03 (`newArrowProps`); has a fallback for each.
Research: `docs/plans/r3/research/text-commands.md`. Code refs below were checked against the repo on 2026-12-05.

## 1. Goal

Press `/` or `#` on the board, type a short command with code-editor-style completion and argument hints, press Enter, and get a ready-made structure (swimlanes, kanban, grid, table, flow, and more) as one undo step.
The same commands run from the MCP server, from one shared pure implementation, so the app and agents always build the same thing.

### Key decisions for Nick

- The command bar opens at the top centre of the board when you press `/` or `#` (also from the main menu). A dashed outline on the board shows where the result will land: at your pointer, or the middle of the view. Commands never run from text typed inside a note, so `#tags` in notes stay plain text.
- First release has nine commands: `#swimlane`, `#kanban`, `#grid`, `#table`, `#flow`, `#stickies`, then `#mindmap`, `#timeline`, `#matrix`. Arguments are forgiving: `#swimlane Design, Build, Ship` works without saying how many lanes or which direction.
- Swimlanes and kanban columns are built from the frames we already have (lanes are frames inside an outer frame), so anything you drop in a lane moves with it. They are not a special widget: resizing one lane does not push its neighbours, and lane names are the normal frame titles. Side-by-side lanes touch; stacked lanes have a small gap so each title stays readable.
- Deleting the outer swimlane frame also deletes its lane frames; the notes and shapes that were inside go back to the board instead of being deleted. (Today, frames inside frames only come from agents; this makes them behave properly in the app: moving, copying and deleting the outer frame now carries everything inside.)
- `#table` is a frame holding plain rectangles laid edge to edge (max 200 cells), not a real table: no add-row button or cell merging. A real table object is a later, larger project.

## 2. Scope

In:
- Pure command library in `packages/schema/src/commands/`, exported as `@open-board/schema/commands`: tokenizer, argument binder, completion engine, static registry, nine builders, `Plan` format.
- Web: command bar UI (combobox with list autocomplete, signature line, inline errors), plan-to-records adapter, ghost outline, menu entry, keymap entries, shortcuts-panel section listing the commands.
- Web engine fixes so nested frames work (verified gaps, section 5.1): recursive descendants, depth-aware frame order, nested-frame delete, lane drag-out.
- MCP: `run_board_command`, `list_board_commands`, `board.command()` / `board.commands()` in code mode.
- Tests in schema, web engine, web UI and MCP.

Out (later):
- Running a command from text inside a sticky/text shape ("Run as command").
- Lane re-tiling on resize, add-lane handles, native table record.
- Full command-line history recall (only "recently used" ranking ships), localized command names, user-defined commands, `#tpl <name>`, `#retro`, `#calendar`, `#journey`, `#bpmn-pool`.
- A toolbar button (would need a `toolbarLayout.ts` item); the main-menu entry covers mouse and touch.

## 3. UX spec

### 3.1 Opening and closing

- Keys: `/` or `#` with no Ctrl/Cmd/Alt, while the key event targets the canvas (`editor.isCanvasTarget(e.target)`), no text is being edited, and no dialog is open. Shift is ignored for these two keys (`#` is Shift+3 on US, `/` is Shift+7 on German layouts): match on `e.key`, not `e.code`. `Mod+/` stays the shortcuts panel (plan 01).
- Main menu (TopBar `MainMenu`): "Insert from command…" with the `/` key hint. This is the touch and mouse path.
- The bar is a single-line input docked top-centre of the stage (below the top bar, `position: absolute`, width `min(560px, 100% - 24px)`), prefilled with `#`, caret after it. Typing `/` first is accepted and shown as `#`.
- Anchor (where the result lands), fixed when the bar opens: the pointer's page position if the pointer has moved over the canvas and is inside the viewport; otherwise the viewport centre. Opened from the menu or on touch: viewport centre.
- Esc: closes the list if it is open and the input has text beyond `#`; a second Esc (or Esc with the list already closed) closes the bar. Clicking outside closes the bar. Closing returns focus to the canvas (`editor.focus()`).
- Deleting the leading `#` with Backspace on an otherwise empty input closes the bar.
- While the bar is open the editor's plain-key shortcuts do not fire (the input is a typing target; `Editor.isTypingTarget`, editor.ts:2324).

### 3.2 Name mode (caret inside the command name)

- Listbox of commands filtered by: exact prefix, then alias prefix, then substring, then subsequence. Ties: recently used first (localStorage key `ob.cmd.recent`, last 8 names), then registry order.
- Row: `#name`, one-line summary, usage hint (for example `#swimlane [orientation], [lanes], [names…]`).
- First row preselected. Up/Down move and wrap. Tab or Enter accepts: replaces the name token with the canonical name plus one space. Enter on an exact, complete name with no required args runs it directly (all v1 commands have defaults, so `#kanban` + Enter runs).
- Unknown name with no matches: list shows a single disabled row "No command named 'x'" plus "Did you mean #y?" (edit distance ≤ 2), selectable.

### 3.3 Args mode (after the name and a space)

- Signature line above the input: the usage hint with the active parameter in bold (also marked with `aria-current="true"`, not weight alone).
- Below the input: the active parameter's doc and default ("lanes: how many lanes, 1–20. Default: number of names, or 3").
- If the active parameter is an enum or bool, the listbox shows its values, filtered by what is typed; Tab or Enter-on-list inserts the value plus `, `. Named-only parameters are suggested as `title=` etc. when the typed prefix matches their name.
- Enter with the list closed or nothing highlighted: runs the command if there are no errors. With errors, Enter does nothing and the first error is announced again.
- Rule for Enter when a list row is highlighted in args mode: accept the row (do not run). The list in args mode is not preselected, so plain typing then Enter runs.
- Errors: under the input, with an icon and the argument name ("lanes: expected a number from 1 to 20, got 'three'"). The offending text is underlined in the input via a positioned underline element from token offsets (no rich text input). Warnings (yellow icon + text) do not block Enter ("2 extra names ignored").
- Ghost: while the line parses, a dashed rectangle of the plan's bounds is drawn on the overlay canvas, centred on the anchor. No animation.

### 3.4 Running

- One undo step. New top-level shapes are selected, tool switches to Select, bar closes, focus returns to the canvas, toast "Added swimlanes (4 items)".
- Placement: plan centre at the anchor. Top-level non-frame shapes whose centre is inside an existing frame become children of that frame (same rule as `createSticky`). Top-level frames from a command always go on the page.
- Board full: if the plan would pass `MAX_RECORDS`, nothing is written and the bar shows "This board is full. Remove some items first."
- Private mode: nothing special; `store.put` tags new shapes (store.ts:269).

### 3.5 Grammar (as research section 3, pinned)

```
line   := ws? ("#" | "/") name (ws+ args)? ws?
name   := [A-Za-z][A-Za-z0-9-]*          case-insensitive; aliases allowed
args   := arg ("," arg)*
arg    := ws? (quoted | bare) ws?  |  ws? key ws? "=" ws? (quoted | bare) ws?
bare   := any chars except ","; "\," is a literal comma; trimmed
quoted := '"' ( [^"\\] | "\\" ["\\,n] )* '"'
```

Binding rules (deterministic, documented in the bar's help row):
1. A token is *named* only if it is unquoted, has `=`, and the text before `=` is a parameter name or alias of this command. Otherwise it is positional (so a lane called `a=b` works).
2. Positional tokens walk the positional parameters in order. If a token cannot be coerced to the current parameter and that parameter is optional, the parameter keeps its default and the token is tried against the next one. A `rest` parameter takes every remaining token. An empty token (`,,`) skips one parameter.
3. A quoted token is always text: it never matches an enum, number or bool (so `"3"` or `"vertical"` can be lane names).
4. If no parameter accepts the token, the error names the first parameter that was tried.
5. Named arguments fill their parameter; giving a parameter twice is an error.
6. Then the command's `resolve` step reconciles counts and names: an explicit count wins (extra names dropped with a warning; missing names filled with "Lane 4" etc.); with no count, the count is the number of names; with neither, the default.

Types: `enum(values, aliases)`, `int(min,max)`, `text(maxLen)`, `color` (palette name or `#rrggbb`, via the schema's `Color`), `bool` (`yes|no|true|false|on|off`), plus `rest: true` on the last positional text parameter.

Caps: line ≤ 2000 chars; ≤ 20 lanes/columns; ≤ 200 shapes and ≤ 200 links per plan (`MAX_PLAN_SHAPES`, `MAX_PLAN_LINKS`); frame names ≤ 200 chars; other text ≤ 2000 chars. Over a cap is an error, never a silent cut (except names over the explicit count, which is a warning).

### 3.6 Command set

All sizes in page px. `GAP = 80` (same as `QUICK_GAP`, editor.ts:130), `STICKY = 200`, `PAD = 24`, `HEAD = 48` (space under a frame's top edge for child titles), `ROW_GUTTER = 32`.

| Command (aliases) | Positional | Named only | Builds |
|---|---|---|---|
| `swimlane` (`lanes`, `swimlanes`) | `orientation=horizontal` enum `horizontal\|vertical` (aliases `h`, `rows`, `v`, `cols`, `columns`), `lanes` int 1–20, `names…` | `title` text ("Swimlanes"), `size` int 200–4000 (lane length; default 960 horizontal, 640 vertical) | Pool frame + N lane frames as its children. Horizontal: lanes are rows `size × 240`, stacked with `ROW_GUTTER` between them. Vertical: lanes are columns `320 × size`, touching. Pool = lanes' union + `PAD` sides/bottom, `HEAD` top. `select: [pool]`. |
| `kanban` (`board`) | `columns…` (default `To do, Doing, Done`; max 20) | `cards` int 0–10 (0), `color` color, `title` text ("Kanban") | Pool frame + one column frame each (`248 × max(520, HEAD + cards*(STICKY+16) + PAD)`, 16 apart), `cards` empty stickies per column as children of the column, 24 inset. |
| `grid` | `rows=3` int 1–20, `cols=3` int 1–20, `kind=sticky` enum `sticky\|rect\|ellipse\|diamond\|node` | `gap` int 0–400 (20) | rows×cols empty shapes; `rows*cols ≤ 200`. `node` = the adapter's default node (no `geo` prop). Geo cells are 160×100. |
| `table` | `rows=3` int 1–20, `cols=3` int 1–10, `headers…` | `cell` int 60–400 (cell width, 160) | Frame "Table" + rows×cols geo rectangles `cell × 48`, edge to edge, children of the frame. Header row: `fill: "solid"`, `bold: true`, texts from `headers` (if headers are given and `cols` is not, `cols` = number of headers). `rows*cols ≤ 200`. |
| `flow` | `direction=right` enum `right\|down\|left\|up`, `steps…` (default `Start, Step, End`; max 50) | `kind=node` enum `node\|rect\|ellipse\|diamond\|sticky\|flow` | N shapes in a line, `GAP` apart, joined by links with explicit sides (right→left etc.). `kind=flow`: first and last are `ellipse`, the rest `rectangle`. Geo nodes are 160×80. |
| `stickies` (`notes`) | `items…` (required, max 200) | `color` color, `cols` int 1–20 (default `ceil(sqrt(n))`) | One sticky per item in a grid, gap 20 (same layout as `pasteLines`, editor.ts:2041, and `api.stickies`, api.ts:442). |
| `mindmap` | `root=Topic` text, `branches…` (max 24) | none | Root ellipse 200×100 centred; branches as rectangles 160×60 split right (first half) and left (second half), stacked with 24 between; links root→branch with `props.kind: "curved"`, sides right/left. |
| `timeline` | `items…` (default `Q1, Q2, Q3, Q4`; max 30) | `orientation=horizontal` enum | One unbound arrow as the axis (length `n*220`), per item a 16×16 ellipse dot (`fill: "solid"`) on the axis and a text shape (`w: 180`, `autoSize: true`), alternating above and below (left/right when vertical). No links. |
| `matrix` (`2x2`) | `x=Effort` text, `y=Impact` text, `quadrants…` (max 4; defaults `Quick wins, Big bets, Fill-ins, Time sinks`) | `size` int 200–2000 (400) | Pool frame (named `"<y> / <x>"`) + 4 quadrant frames 2×2 (`ROW_GUTTER` between rows, touching horizontally) + two text shapes for the axis labels. |

`mindmap`, `timeline`, `matrix` are the last commits; cut them first if the wave runs long (registry and tests are per-command, so cutting is clean).

### 3.7 A11y, touch, reduced motion

- APG "combobox with list autocomplete": `<input role="combobox" aria-autocomplete="list" aria-expanded aria-controls aria-activedescendant aria-describedby aria-label="Board command">`; `<ul role="listbox">` / `<li role="option" aria-selected>`; DOM focus stays in the input. Signature, parameter doc, errors and warnings live in one `<div aria-live="polite">` referenced by `aria-describedby`. Errors use icon + text, not colour alone. High-contrast pref: reuse existing `ob-high-contrast` tokens (no new colours).
- Input attributes: `autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" maxLength={2000}`.
- Touch: list rows ≥ 40px tall, tap accepts. Bar is at the top so the on-screen keyboard does not cover it.
- Reduced motion: the bar and ghost have no animation. If an open/close transition is ever added, gate it with `motionOff()` from `apps/web/src/app/prefs/motion.ts` (owner 04).
- All text is rendered as React text nodes. Nothing uses `innerHTML`. Command text is user input, not board data, and reaches the board only through `store.put` validation.

## 4. Decisions on research open questions

1. Swimlane look: nested frames (pool + lane frames), labels are frame titles. Verified: nested frames do **not** fully work in the app today; section 5.1 lists the four fixes this plan ships. No header geo, no schema change.
2. Lane re-tiling on resize: no. Out of scope.
3. Trigger: both `/` and `#` (cross-plan decision). No conflict: search has no `/` shortcut; `Mod+/` is the shortcuts panel.
4. Bar closes after a run. "Recently used" ranks names only (`ob.cmd.recent`). No line history.
5. English only.
6. No in-shape "Run as command" in v1.
7. Table = frame + rectangles. No native table.

Additional decisions made here:
- Bar docked top-centre, not at the pointer, so it never hides the ghost outline or the landing spot.
- Table uses a frame, not `meta.groupId`, so cells stay individually editable and the whole table drags by its frame. The `Plan` format therefore has no groups.
- Builders never set colours or stroke styles except structural ones (table header fill/bold, timeline dot fill, mindmap curved links). Everything else comes from each adapter's defaults.
- Default placement in MCP when no `x`/`y`: 120px right of the board's content bounds (top aligned), or `0,0` on an empty board, so an agent command never lands on top of existing work.

## 5. Dependencies and conflict handling

### 5.1 Nested frames in the web engine (verified)

MCP already allows a frame inside a frame (`checkParent`, packages/mcp/src/board/store.ts:340). Coordinates are absolute page coordinates; `parentId` is membership only. In the app:

| Area | Today | Result for swimlanes | Fix (this plan) |
|---|---|---|---|
| `Editor.withDescendants` (editor.ts:748) | One level: children of frames only | Dragging, aligning, copying, duplicating or exporting the pool takes the lane frames but leaves the shapes inside the lanes behind | Make it recursive (cycle-safe) |
| `Editor.rebuildOrder` (editor.ts:651) | Frames first, then by `index` | The MCP store indexes per parent (`indexAtEnd(parentId)`, store.ts:351), so a lane can sort below its pool: the pool paints over the lanes and `frameAt` (editor.ts:817) returns the pool, not the lane | Sort frames by nesting depth, then index. Mark order dirty when a frame's `parentId` changes (editor.ts:636 only sets `childrenDirty`) |
| `Editor.deleteShapes` (editor.ts:1894) | Children of a deleted frame go back to the page | Deleting the pool leaves loose lane frames | Deleting a frame also deletes frames nested in it (recursively); non-frame contents still return to the page |
| `TranslateInteraction.up` (tools.ts:170) | "Frames stay on the page": a frame's `parentId` never changes on drag | A lane dragged out of its pool stays its child and jumps when the pool moves | A frame whose parent is a frame, dragged alone so its centre leaves the parent's box, is reparented to the page. Frames are still never auto-nested by dragging |

Already fine: `insertRecords` remaps nested `parentId`s (editor.ts:2015); render draws each frame independently (render.ts:612); `frameAt` picks the topmost by z, which is the lane once the order fix is in; `ResizeInteraction` does not scale frame children (unchanged).

### 5.2 Owner plans

| Needs | Owner | How this plan uses it | If not landed when 09 executes |
|---|---|---|---|
| Keymap registry + dispatcher (`packages/schema/src/keymap.ts`, web `engine/keymap.ts`, `useAction`) | 01 | Add one entry `create.command` (group "Create", scope "board", keys `["/", "#"]`, `match: "key"`); register the handler from `CommandBarHost` with `useAction` | Add the key check to the existing window listener in `apps/web/src/app/ui/App.tsx:292-305` next to `?`, and a row in `Shortcuts.tsx` `GROUPS`. Leave a `TODO(01)` so 01 migrates it |
| `newArrowProps(styles)` and `facingSide` in schema | 03 | Web adapter builds link arrows with `newArrowProps`; builders always give explicit sides so `facingSide` is not needed | Local fallback in `textCommands.ts`: props from `editor.styles` (`color, dash, size, kind, arrowheadStart, arrowheadEnd`), `bend: 0`, `text: ""` |
| `motionOff()` in `prefs/motion.ts` | 04 | Not needed in v1 (no animation). Import only if a transition is added | n/a |
| Default node type resolver | 04 | `kind=node` emits a geo with no `geo` prop; web adapter fills `editor.styles.geo`, MCP fills its default. Whatever 04 resolves flows through with no change here | Same code path works (falls to `styles.geo` / rectangle) |
| `placeNext()` / gap constant in `placement.ts` | 08 | `#flow` uses `GAP = 80`. If 08 exports a gap constant, import it in `commands/consts.ts` | Keep the local constant with a comment naming `QUICK_GAP` |
| `layout.ts` | 05 | Not used. Grid math in builders is three lines; avoiding the import keeps `commands/` free of cross-plan coupling | n/a |
| Graph helpers | 07 | Not used | n/a |

### 5.3 Shared-file conflicts

- `apps/web/src/app/engine/editor.ts`: 02, 03, 08 also edit it. This plan's edits are local to `withDescendants`, `rebuildOrder`, the change handler at ~636, `deleteShapes`, plus one new field and one overlay draw. Rebase, do not restructure.
- `apps/web/src/app/engine/tools.ts` `TranslateInteraction.up`: plan 05 may extract the reparent pass into `editor.reparentToFrames(ids, exclude)`. Apply the lane drag-out rule inside whichever function holds that loop at execution time.
- `packages/mcp/src/board/api.ts`, `tools.ts`, `codemode/typings.ts`, `codemode/host.ts`: 03, 05, 07, 08 add methods too. Append; keep alphabetical-free ordering as is.
- In-flight default styles: adapters read defaults from the same place new shapes do (`editor.styles` / `buildBoxShape`, MCP `withThemeDefaults`), so that thread needs no change here.
- Version history: one transaction per command. No conflict.
- Elbow arrow thread: links use side-midpoint precise bindings (`SIDE_ANCHORS`), `bend: 0`, same as `quickCreate`. If that thread adds required arrow props, `newArrowProps` (03) absorbs it.
- Audience engagement: none.
- Tutorial (11): can add a "Try `/kanban`" lesson; the registry's `listCommands()` is the data source.

## 6. Implementation steps

Each numbered step is one commit. Run `npm run typecheck && npm test` after each.

### Step 1: schema `commands/` types, tokenizer, binder

`packages/schema/package.json`: add `"./commands": "./src/commands/index.ts"` to `exports`.

`packages/schema/src/commands/types.ts`
```ts
import type { ConnectionSide, ShapeType } from "../index";

export type PlanShapeType = Extract<ShapeType, "sticky" | "text" | "geo" | "frame" | "arrow">;
export interface PlanShape {
  ref: string;                       // unique within the plan, e.g. "pool", "lane:0"
  parent?: string;                   // ref of a frame earlier in `shapes`
  type: PlanShapeType;
  x: number; y: number;              // relative to the plan's top-left (0,0)
  props: Record<string, unknown>;    // partial; must include w/h for sticky, geo, frame; w for text; start/end for arrow
}
export interface PlanLink { from: string; to: string; fromSide: ConnectionSide; toSide: ConnectionSide; props?: Record<string, unknown> }
export interface Plan { shapes: PlanShape[]; links: PlanLink[]; bounds: { w: number; h: number }; select: string[] }

export type ParamType =
  | { kind: "enum"; values: readonly string[]; aliases?: Readonly<Record<string, string>> }
  | { kind: "int"; min: number; max: number }
  | { kind: "text"; maxLen: number }
  | { kind: "color" }
  | { kind: "bool" };
export interface ParamSpec {
  name: string; aliases?: readonly string[]; type: ParamType; doc: string;
  positional: boolean; rest?: boolean;        // rest only on the last positional, type text
  default?: string | number | boolean | readonly string[]; defaultDoc?: string;
}
export interface CommandSpec {
  name: string; aliases: readonly string[]; summary: string; noun: string /* toast: "swimlanes" */;
  params: readonly ParamSpec[];
  build(args: Readonly<Record<string, unknown>>, out: Diagnostics): Plan;   // pure; may add warnings/errors
}
export interface Span { start: number; end: number }
export interface Diagnostic extends Span { param?: string; message: string }
export interface Diagnostics { errors: Diagnostic[]; warnings: Diagnostic[] }
export interface Token extends Span { raw: string; value: string; quoted: boolean; key?: string; keySpan?: Span; valueSpan: Span }
export interface Scan { sigil: Span | null; name: string; nameSpan: Span; args: Token[]; hasSpaceAfterName: boolean; errors: Diagnostic[] }
```

`packages/schema/src/commands/consts.ts`: `MAX_LINE = 2000`, `MAX_PLAN_SHAPES = 200`, `MAX_PLAN_LINKS = 200`, `MAX_LANES = 20`, `GAP = 80`, `STICKY = 200`, `PAD = 24`, `HEAD = 48`, `ROW_GUTTER = 32`, `NAME_MAX = 200`, `TEXT_MAX = 2000`.

`packages/schema/src/commands/scan.ts`
- `export function scan(line: string): Scan`. Hand-written single pass over at most `MAX_LINE` chars (longer input returns one error "command is too long"). No regex backtracking on user input beyond single-char classes; no `eval`. Never throws. Handles `\,` in bare tokens, `\" \\ \, \n` in quoted tokens, unterminated quote (error with span to end of line, token still returned so completion works), `key = value` split only for unquoted tokens matching `/^[A-Za-z][A-Za-z0-9-]*\s*=/`. Trailing comma yields a final empty token (needed for "next parameter" hints).

`packages/schema/src/commands/bind.ts`
- `export function coerce(type: ParamType, tok: Token): { ok: true; value: unknown } | { ok: false; expected: string }`. `color` uses `Color.safeParse` from `../index` (lowercase the input first); `int` accepts `/^-?\d+$/` only.
- `export interface Bound { values: Record<string, unknown>; given: Set<string>; tokenParam: Array<string | null> /* per token: param it bound to */; next: string | null /* next unfilled positional */; errors: Diagnostic[] }`
- `export function bind(spec: CommandSpec, toks: readonly Token[]): Bound` implementing rules 1–5 of section 3.5. Named-key detection needs the spec, so a `key` on a token whose key is not a param name/alias is folded back into a positional token with `value = raw` trimmed.
- Defaults are applied after binding for params not in `given`.

Tests: `scan.test.ts`, `bind.test.ts` (section 9).

### Step 2: registry, `planCommand`, first builders (swimlane, kanban, grid, stickies)

`packages/schema/src/commands/registry.ts`
- `const COMMANDS: readonly CommandSpec[]` (static array, imported builders; registry order = display order).
- `export function listCommands(): readonly CommandSpec[]`
- `export function getCommand(name: string): CommandSpec | undefined` (case-insensitive, aliases).
- `export function usage(spec: CommandSpec): string` → `#swimlane [orientation], [lanes], [names…]` (positional params only; `…` on rest).
- `export function describeCommands(): Array<{ name; aliases; summary; usage; params: Array<{ name; type: string; positional; rest?; default?; doc }> }>` (plain JSON for MCP and the shortcuts panel).
- `export function nearest(name: string): string | undefined` (Levenshtein ≤ 2 over names and aliases).

`packages/schema/src/commands/run.ts`
```ts
export type CommandResult =
  | { ok: true; command: string; noun: string; plan: Plan; warnings: Diagnostic[] }
  | { ok: false; command?: string; errors: Diagnostic[]; warnings: Diagnostic[] };
export function planCommand(line: string): CommandResult;
```
Flow: `scan` → `getCommand` (unknown → error with "Did you mean #x?") → `bind` → `spec.build` → `checkPlan`. Any error → `ok: false`.

`packages/schema/src/commands/plan.ts`
- `export function checkPlan(plan: Plan): Diagnostic[]`: refs unique; every `parent` refers to an earlier shape of type `frame`; link ends exist and are not frames/arrows; counts within `MAX_PLAN_SHAPES`/`MAX_PLAN_LINKS`; all numbers finite; `bounds` positive. Returns errors with span `{0,0}` (builder bug or cap).
- `export function planBounds(shapes: PlanShape[]): { w; h }` helper for builders (text height estimated as 28).
- `export function frameName(s: string): string` (trim, cut to `NAME_MAX`).

`packages/schema/src/commands/builders/swimlane.ts`, `kanban.ts`, `grid.ts`, `stickies.ts`: each exports a `CommandSpec`. Geometry exactly as section 3.6. Shared helper `reconcile(count: number | undefined, names: string[], fallback: (i) => string, dflt: number, out, max): string[]` in `builders/util.ts` implementing rule 6.

`packages/schema/src/commands/index.ts`: re-export types, `scan`, `bind`, `planCommand`, `checkPlan`, registry functions, consts, and (step 4) `complete`. Do **not** re-export from `packages/schema/src/index.ts` (keeps the main entry small; same pattern as `./collab`).

Tests: `builders.test.ts` (per-command cases), `run.test.ts`.

### Step 3: remaining builders (table, flow), then (mindmap, timeline, matrix)

Two commits: `table.ts` + `flow.ts`; then `mindmap.ts` + `timeline.ts` + `matrix.ts`. Add each to `COMMANDS`. Tests extend `builders.test.ts`.

### Step 4: completion engine

`packages/schema/src/commands/complete.ts`
```ts
export interface CompletionItem { label: string; insert: string; detail?: string; hint?: string; disabled?: boolean }
export interface Completion {
  phase: "name" | "args";
  items: CompletionItem[];            // empty = list closed
  replace: Span;                       // range of `line` an accepted item replaces
  command?: string;
  signature?: { parts: string[]; active: number /* index into parts, -1 none */ };
  param?: { name: string; doc: string; defaultDoc?: string };
  errors: Diagnostic[]; warnings: Diagnostic[];
  canRun: boolean;
  bounds?: { w: number; h: number };  // plan bounds when canRun (ghost)
}
export function complete(line: string, caret: number, recent?: readonly string[]): Completion;
export function applyCompletion(line: string, c: Completion, item: CompletionItem): { line: string; caret: number };
```
- Name phase when the caret is within or adjacent to the name span and no space follows before the caret. Ranking as section 3.2. `insert` = `#name ` (canonical).
- Args phase: find the token containing the caret (or the empty slot after the last comma); `bind` the tokens before it to learn which positional parameter is next; that is the active parameter. If the caret token has `key=`, the active parameter is that key's. Items: enum/bool values filtered by the token's typed prefix (insert `value, ` for positional, `value` for named), plus `name=` for named-only params whose name starts with the typed prefix (only when the prefix is non-empty or the positional params are exhausted). Text/int/color params produce no items.
- `errors`/`warnings`/`canRun`/`bounds` come from `planCommand(line)`; in name phase with an incomplete name, errors are suppressed (the list is the feedback).
- `applyCompletion` normalizes a leading `/` to `#`.

Tests: `complete.test.ts`.

### Step 5: web engine fixes for nested frames

`apps/web/src/app/engine/editor.ts`
- `withDescendants(ids)`: walk with a stack; for each frame push `childrenOf(id)`; `out` set guards cycles.
- Add `private frameDepth(s: ShapeRecord): number` (follow `parentId` while it starts with `shape:` and resolves to a shape; cap 16; seen-set for cycles). In `rebuildOrder` the comparator becomes: frames before non-frames; among frames, `depth(a) - depth(b)`, then `compareIndex`, then id. Compute depths once per rebuild into a `Map` (only for frames).
- Change handler (~line 636): `if (p.parentId !== n.parentId) { this.childrenDirty = true; if (n.type === "frame") this.orderDirty = true; }`.
- `deleteShapes(ids)`: after building `del`, expand it: for each frame in `del`, add descendant shapes of type `frame` (recursive via `childrenOf`) unless locked. The existing "children go back to the page" loop then handles the remaining non-frame children of every deleted frame (it already iterates `del`).

`apps/web/src/app/engine/tools.ts` `TranslateInteraction.up()` (or `editor.reparentToFrames` if 05 extracted it): before the `s.type === "frame"` skip, add: if `s.type === "frame"`, its `parentId` is a frame not in `this.ids`, and `boxCenter(editor.geom(s).box)` is outside that parent's box → patch `{ parentId: DEFAULT_PAGE_ID }`. Then `continue` as before.

Tests: `editor.test.ts` additions (section 9).

### Step 6: web adapter

`apps/web/src/app/engine/textCommands.ts` (new)
```ts
import type { Plan } from "@open-board/schema/commands";
export interface ApplyResult { ok: true; ids: string[]; top: string[] } | { ok: false; reason: "full" | "invalid" }
export function planRecords(editor: Editor, plan: Plan, at: Vec): { shapes: ShapeRecord[]; bindings: BindingRecord[]; top: string[] } | null;
export function applyPlan(editor: Editor, plan: Plan, at: Vec): ApplyResult;
export function runCommandLine(editor: Editor, line: string, at: Vec): { ok: true; count: number; noun: string } | { ok: false; message: string };
```
`planRecords`:
1. Origin `o = { x: at.x - plan.bounds.w / 2, y: at.y - plan.bounds.h / 2 }`.
2. `keys = editor.indexAbove(plan.shapes.length + plan.links.length)`; shapes take keys in plan order (parents first, so a pool sorts below its lanes even without the depth fix), link arrows take the rest.
3. Per shape: `base = { ...editor.baseShape(o.x + s.x, o.y + s.y, key) }`; `parentId` = mapped id of `s.parent`, else page.
   - `sticky | text | geo | frame`: `built = buildBoxShape(editor, s.type, { x, y, w: props.w ?? 1, h: props.h ?? 1 }, true, base)` (tools.ts:613), then `{ ...built, index: key, props: { ...built.props, ...s.props } }`. For `frame`, `buildBoxShape` overrides the index with `indexBelow`; reset it to `key`. For `text`, pass `dragged = false` when `props.autoSize !== false`.
   - `arrow` (unbound, timeline axis): `props = { ...arrowDefaults(editor), ...s.props }` where `arrowDefaults` = `newArrowProps(editor.styles)` from plan 03, or the fallback in 5.2.
4. Per link: arrow at `a = centre(from box)`, `props: { ...arrowDefaults, ...link.props, start: {0,0}, end: b - a, bend: 0, text: "" }`; two bindings via `editor.makeBinding(arrowId, terminal, id, SIDE_ANCHORS[side])` (editor.ts:2509).
5. Top-level non-frame shapes: `frame = editor.frameAt(centre, new Set())`; if found set `parentId`.
6. Validate every record with `parseRecord` (schema); any failure → return `null`.

`applyPlan`: `if (store.size + shapes.length + bindings.length > MAX_RECORDS) return { ok:false, reason:"full" }`; `const step = store.beginStep(); store.transact(() => { store.put(shapes); store.put(bindings); }, { merge: step });` then `editor.setTool("select")`, `editor.setSelection(top)` where `top` = ids of `plan.select` refs.

`runCommandLine`: `planCommand(line)` → on `ok:false` return first error message; else `applyPlan`; map `full` to the board-full sentence; on success `editor.toast(\`Added ${noun} (${count} items)\`)`.

Ghost: add `commandGhost: Box | null = null` to `Editor` with `setCommandGhost(b: Box | null)` (sets and `requestRender()`); draw in the overlay pass next to the snap guides (editor.ts:1314): dashed 1px `ACCENT` rect, no fill.

Pointer anchor: add `pointerOnCanvas = false` to `Editor`, set true in the pointer-move handlers that set `lastPointer` (editor.ts:2142, 2200), false on `pointerleave` of the container; add `commandAnchor(): Vec` returning `screenToPage(lastPointer)` when `pointerOnCanvas`, else `boxCenter(this.viewport)`.

Tests: `textCommands.test.ts`.

### Step 7: command bar UI

`apps/web/src/app/ui/commandbar/state.ts` (pure)
```ts
export interface BarState { line: string; caret: number; active: number /* -1 none */; listOpen: boolean; completion: Completion }
export type BarEvent = { type: "input"; line: string; caret: number } | { type: "caret"; caret: number } | { type: "key"; key: "ArrowDown" | "ArrowUp" | "Tab" | "Enter" | "Escape" } | { type: "pick"; index: number };
export type BarEffect = { type: "run"; line: string } | { type: "close" } | null;
export function initBar(recent: readonly string[]): BarState;           // line "#", caret 1
export function reduceBar(s: BarState, e: BarEvent, recent: readonly string[]): { state: BarState; effect: BarEffect };
```
Encodes section 3.1–3.3 exactly (preselect in name phase only; Enter accepts a highlighted row, otherwise runs when `canRun`; Esc two-stage; input `/x` normalized to `#x`; empty line → close).

`apps/web/src/app/ui/commandbar/recent.ts`: `loadRecent(): string[]`, `pushRecent(name)`; localStorage `ob.cmd.recent`, max 8, try/catch around storage, values filtered against `getCommand`.

`apps/web/src/app/ui/commandbar/CommandBar.tsx`
- Props `{ editor: Editor; anchor: Vec; onClose(): void }`. `useReducer`-style wrapper over `reduceBar`. Renders the label (visually hidden), signature line, input, underline for the first error span (measure with a hidden mirror `<span>` holding the text before the span; text nodes only), listbox, live region.
- Effects: `run` → `runCommandLine(editor, line, anchor)`; on failure show its message as an error and stay open; on success `pushRecent`, `onClose()`. `editor.setCommandGhost(...)` whenever `completion.bounds` changes; clear on unmount. On unmount `editor.focus()`.
- Dismiss on outside pointerdown with `useDismiss` (MenuList.tsx:198).
- `onKeyDown` calls `e.stopPropagation()` for handled keys so the window-level editor/keymap listeners never see them.

`apps/web/src/app/ui/commandbar/CommandBarHost.tsx`: holds `open` + `anchor` state; registers `create.command` via 01's `useAction` (or the App.tsx fallback); exposes `openCommandBar(fromMenu: boolean)`.

`apps/web/src/app/ui/App.tsx`: mount `<CommandBarHost>` next to `ShortcutsDialog` (App.tsx:330); add `showCommandBar` to `actions` (App.tsx:208).
`apps/web/src/app/ui/TopBar.tsx`: `MenuActions.showCommandBar(): void` (TopBar.tsx:18); menu item "Insert from command…" `kbd: "/"` in `MainMenu` (TopBar.tsx:327), near the insert/import items.
`apps/web/src/app/ui/app.css`: `.ob-cmd`, `.ob-cmd-sig`, `.ob-cmd-input`, `.ob-cmd-list`, `.ob-cmd-opt[aria-selected=true]`, `.ob-cmd-err`, `.ob-cmd-warn`, reusing existing popup surface variables (see `.ob-tb-menu`). `solidPopups.test.ts` lists popup classes that must be opaque: add `.ob-cmd` there if that test enumerates selectors.
`packages/schema/src/keymap.ts` (01's file): add the `create.command` entry. Verify with a test that Shift+3 (`key: "#"`) and a bare `/` both dispatch and that `Mod+/` does not; if 01's `matchChord` is strict about Shift, add the documented rule "single printable punctuation chords ignore Shift" there, in coordination with 01's tests.
Shortcuts panel (01's component, or `Shortcuts.tsx` today): add a "Text commands" section generated from `describeCommands()` (`usage` + `summary` rows).

Tests: `state.test.ts`, `CommandBar.test.tsx`.

### Step 8: MCP

`packages/mcp/src/board/api.ts`
```ts
/** Build a structure from a text command (same commands as the app's "/" bar). x,y = top-left. */
command(line: string, opts: { x?: number; y?: number; parentId?: string } = {}): { ids: string[]; refs: Record<string, string>; arrows: string[]; warnings: string[] }
/** The command list with parameters (no board access). */
commands(): ReturnType<typeof describeCommands>
```
`command`: `planCommand(String(line))`; `ok:false` → `throw new BoardError('invalid_input', errors.map(e => e.message).join('; '))`. Origin: `opts.x/y` if given (validate as numbers), else `summary().bounds` → `{ x: b.x + b.w + 120, y: b.y }`, else `{0,0}`. Create shapes **one at a time in plan order** through `this.create({ type, x, y, parentId: refs[s.parent] ?? (top-level ? opts.parentId : undefined), props: s.props })` so parents exist first and theme defaults apply (`withThemeDefaults`, api.ts:22). For unbound plan arrows pass `props.start/end` through unchanged. Then `this.connect(refs[l.from], refs[l.to], l.props ?? {}, { from: l.fromSide, to: l.toSide })` per link. Budget: `create`/`connect` already `spend`; the write is staged, so a limit error rolls everything back.

`packages/mcp/src/tools.ts` (after `add_next_shape`, ~line 386)
- `run_board_command`: `inputSchema: z.object({ boardId, command: z.string().min(1).max(2000).describe('e.g. "#swimlane vertical, Design, Build, Ship"'), x: z.number().optional(), y: z.number().optional(), parentId: z.string().optional() })`, `scopeChallenge: needs(SCOPES.write)`, annotations like `create_shapes`. Handler: `svc.write(p, boardId, (api) => api.command(command, { x, y, parentId }))` → `ok(result)`. Description lists the commands, generated once at module load from `describeCommands()` (`usage` + summary per line).
- `list_board_commands`: no `boardId`, `readOnlyHint: true`, returns `{ commands: describeCommands() }` (pattern of `list_shape_kinds`, tools.ts:302).

`packages/mcp/src/codemode/host.ts`: `command: (line, o) => api.command(String(line), (o ?? {}) as ...)`, `commands: () => api.commands()`.
`packages/mcp/src/codemode/typings.ts`: add to `declare const board`:
`command(line:string,o?:{x?,y?,parentId?}): {ids:string[],refs:Record<string,string>,arrows:string[],warnings:string[]}; // text command, e.g. '#kanban To do, Doing, Done'; board.commands() lists them` and `commands(): {name,aliases,summary,usage,params}[];`
Import path in MCP: `@open-board/schema/commands` (same resolution as `@open-board/schema/collab`, session.ts:11). Confirm `node build.mjs` bundles it (esbuild follows the `exports` map).

Tests: `packages/mcp/test/commands.test.ts`.

### Step 9: docs touch-ups

- `CLAUDE.md` is not changed. If the repo has a user-facing shortcuts/docs page that 01 generates from the registry, nothing else is needed.
- Add a short "Text commands" paragraph to `packages/mcp/README.md` if that file documents tools (check; skip if it does not list tools).

## 7. Schema and data changes

- No record schema change, no new record types, no `meta` keys, no migration. Everything a command creates is ordinary stickies, geo shapes, text, frames, arrows and bindings, so older clients and exports read it unchanged.
- New subpath export `@open-board/schema/commands` (pure, zod only, no yjs, no DOM).
- New localStorage key `ob.cmd.recent` (per browser, names only).
- Behaviour change for existing data: boards that already contain nested frames (made by agents) now move/copy/delete as a unit and draw child frames above their parent.

## 8. MCP parity

- Tools: `run_board_command` (write scope, one staged write, one `undo_last_change` step) and `list_board_commands` (read-only, generated from the registry).
- `BoardApi.command`, `BoardApi.commands`; code mode `board.command(...)`, `board.commands()`; typings updated.
- Same parser, binder and builders as the app, so results are identical in structure and geometry; only default styling differs by design (app: current styles; MCP: theme defaults).
- The command bar UI, ghost and recents are UI-only: N/A for MCP.
- The nested-frame engine fixes are app-only; MCP's store already recurses (`collectDeletion`, store.ts:253) and already deletes frame contents.

## 9. Tests

`packages/schema/src/commands/scan.test.ts`
- "splits name and comma args with offsets"
- "accepts / as sigil and reports the sigil span"
- "quoted token keeps commas and escapes"
- "backslash-comma in a bare token is a literal comma"
- "unterminated quote is an error but still yields a token"
- "trailing comma yields an empty final token"
- "key=value is split only for unquoted tokens"
- "line over 2000 chars is one error, no tokens"
- "never throws on 2000 random strings" (seeded PRNG, includes quotes, backslashes, unicode)

`bind.test.ts`
- "positional args fill params in order"
- "token that fails enum and int falls through to rest text" (`Design, Build, Ship`)
- "number lands on the int param when orientation is omitted" (`3, A, B`)
- "quoted number stays text"
- "empty token skips one param"
- "named arg fills its param; unknown key stays positional text"
- "same param given twice is an error"
- "enum aliases resolve (v → vertical)"
- "int out of range names the param and the range"
- "color accepts palette names and #rrggbb, rejects others"

`run.test.ts`
- "unknown command suggests the nearest name"
- "alias resolves to the canonical command"
- "errors carry spans inside the line"
- "every registered command runs with no arguments except stickies (required items)"
- "every plan passes checkPlan and respects MAX_PLAN_SHAPES / MAX_PLAN_LINKS"
- "every plan shape becomes a valid ShapeRecord after default filling" (fill with fixed defaults in the test, `ShapeRecord.parse`)

`builders.test.ts`
- swimlane: "horizontal lanes stack with ROW_GUTTER and equal size", "vertical lanes touch with no overlap", "pool contains every lane with PAD/HEAD", "lanes are children of the pool and come after it", "count wins over names: extra names warned, missing filled", "names without count set the count", "21 lanes is an error", "title names the pool; long names are cut to 200"
- kanban: "default three columns", "cards=2 puts two stickies inside each column as its children", "color applies to cards only"
- grid: "3x4 stickies with gap", "rows*cols over 200 is an error", "kind=node emits geo without a geo prop"
- table: "cells tile edge to edge", "header row is solid and bold with header texts", "headers set cols when cols is omitted", "all cells are children of the table frame"
- flow: "right flow links each step to the next with right/left sides", "down/left/up use matching sides", "kind=flow makes ellipse terminators", "one step has no links"
- stickies: "one sticky per item, cols default ceil(sqrt(n))", "no items is an error", "201 items is an error"
- mindmap: "branches split right then left, no overlaps", "links are curved from root", "no branches builds just the root"
- timeline: "dots sit on the axis and labels alternate sides", "vertical orientation swaps axes"
- matrix: "four quadrant frames in 2x2 with default names", "axis labels are text shapes"

`complete.test.ts`
- "name phase lists all commands for '#'"
- "prefix beats substring beats subsequence; recents first on ties"
- "accepting a name inserts canonical name and a space"
- "leading / is normalized to #"
- "args phase marks the active parameter in the signature"
- "active parameter accounts for skipped optionals" (`#swimlane Design, |` → names)
- "enum values are offered and filtered by prefix; insert adds ', '"
- "named-only params are offered as key= when the prefix matches"
- "caret inside key=value targets that parameter"
- "canRun and bounds are set for a valid line; errors block canRun"
- "unknown name returns a did-you-mean item"

`apps/web/src/app/engine/editor.test.ts` (additions)
- "withDescendants includes grandchildren of nested frames"
- "dragging a pool frame moves lane frames and the shapes inside them"
- "duplicating a pool copies lanes and their contents with remapped parents"
- "a child frame sorts above its parent even with a lower index" (MCP-style indexes)
- "frameAt returns the lane, not the pool"
- "deleting a pool deletes nested lane frames; non-frame contents return to the page"
- "a lane dragged out of its pool is reparented to the page"
- "withDescendants terminates on a parent cycle"

`apps/web/src/app/engine/textCommands.test.ts`
- "applyPlan writes shapes and bindings as one undo step" (undo removes all; redo restores)
- "selects the plan's select refs and switches to the select tool"
- "plan is centred on the anchor"
- "lanes get the pool as parent; pool has the lower index"
- "links become arrows with two precise bindings at the given sides"
- "top-level stickies dropped inside an existing frame become its children; top-level frames stay on the page"
- "geo with no geo prop takes editor.styles.geo; stickies take styles.stickyColor"
- "returns full and writes nothing when the board would pass MAX_RECORDS"
- "runCommandLine returns the first parse error message and writes nothing"
- "setCommandGhost stores the box and clears with null"

`apps/web/src/app/ui/commandbar/state.test.ts`
- "opens with '#' and the full list, first row active"
- "ArrowDown/ArrowUp wrap"
- "Tab accepts the active name"
- "Enter on an exact name with defaults runs"
- "Enter in args with no row highlighted runs when valid"
- "Enter in args with a highlighted enum row accepts it instead of running"
- "Enter with errors does nothing"
- "first Esc closes the list, second closes the bar"
- "clearing the input closes the bar"
- "typing / is shown as #"

`apps/web/src/app/ui/commandbar/CommandBar.test.tsx` (react-dom `createRoot` + `act`, as `collab/PresenterBar.test.tsx`)
- "input has combobox ARIA wiring and aria-activedescendant follows the active row"
- "errors render in the live region with the parameter name"
- "running a valid command creates shapes, closes, and refocuses the canvas"
- "handled keys do not reach window keydown listeners"
- "recent commands are stored after a run"

Keymap (in 01's test files, added by this plan)
- "create.command dispatches on '/' and on Shift+3 ('#'), not on Mod+/"
- "create.command does not fire while editing text or in an input"

`packages/mcp/test/commands.test.ts`
- "run_board_command builds a swimlane: pool, nested lane frames, right parents"
- "run_board_command flow creates bound arrows with side anchors"
- "default placement is right of existing content; x,y override it"
- "parentId puts top-level shapes in that frame"
- "parse errors return invalid_input with the same message as planCommand"
- "a failing command writes nothing"
- "undo_last_change reverts the whole command"
- "theme defaults apply to created shapes"
- "list_board_commands equals describeCommands()"
- "board.command and board.commands work in a script" (sandbox)
- "command respects maxWrites" (low limit → `limit_exceeded`, nothing saved)

## 10. Acceptance criteria

- [ ] `/` and `#` on the focused canvas open the bar; neither fires while editing text, in inputs, or with Ctrl/Cmd/Alt held. `Mod+/` still opens shortcuts.
- [ ] Main menu "Insert from command…" opens the bar; works on touch.
- [ ] Name completion, signature line with active parameter, enum value completion, inline errors and warnings behave as in section 3.
- [ ] All nine commands (or the six core ones if the last commit is cut, with the registry and docs matching) produce the geometry in section 3.6.
- [ ] `#swimlane vertical, Design, Build, Ship` creates a pool with three touching column lanes; a sticky dropped in a lane becomes its child; dragging the pool moves lanes and their contents; Ctrl/Cmd+Z removes everything in one step.
- [ ] Deleting the pool deletes the lanes and leaves their notes on the page.
- [ ] Ghost outline shows while the line is valid and disappears on close.
- [ ] Screen reader: combobox role, options announced, errors announced via the live region; focus returns to the canvas on close.
- [ ] No `innerHTML`, no `eval`/`new Function`, no new dependencies, no new external origins (CSP untouched).
- [ ] `/` (landing) bundle unchanged: `@open-board/schema/commands` is imported only under `apps/web/src/app/`.
- [ ] MCP: `run_board_command`, `list_board_commands`, `board.command`, `board.commands` work and are covered by tests.
- [ ] Shortcuts panel lists the trigger and the commands from the registry.
- [ ] `npm run typecheck && npm test && npm run build` pass.

## 11. Risks

- **Nested-frame fixes change shared engine paths** (`withDescendants`, z-order, delete). Mitigation: fixes are small, each has a direct test, and behaviour for boards without nested frames is unchanged (depth is 0 for every frame; recursion finds no grandchildren).
- **Stacked lane titles**: frame titles are a constant screen size, so at low zoom a row lane's title overlaps the lane above despite the 32px gutter. Same as any stacked frames today. If it reads badly, the follow-up is a header shape per lane or a "title inside" frame option (schema change, not in R3).
- **Shift handling for `#` and `/` in 01's dispatcher**: layouts differ. Mitigation: match on `e.key`, test both, fallback alias entry.
- **Forgiving inference can surprise** (`#swimlane 3` makes three lanes, not a lane called "3"). Mitigation: signature line shows where each argument lands; quoting forces text; rule is documented in the bar.
- **Wave-2 merge pressure** on `editor.ts`, `api.ts`, `tools.ts`, typings with 07 and 08. Mitigation: additive edits, land step 5 (engine fixes) as its own early commit.
- **Plan/adapter drift**: a builder emits a prop one adapter rejects. Mitigation: schema test fills defaults and parses every plan shape; web adapter pre-validates with `parseRecord` and writes nothing on failure; MCP write is staged.
- **Scope**: nine builders plus UI plus MCP is the largest W2 item. Cut order: mindmap/timeline/matrix, then ghost outline, then recents.
- **Large tables**: 200 rectangles in one write is fine for the store, but `indexAbove(200)` may trigger an index rewrite (editor.ts:697). It happens inside the same step only if called inside the transaction; call `indexAbove` before `beginStep` and confirm in the undo test that undo leaves no stray index changes that matter (a rewrite is harmless but must not split the undo step).

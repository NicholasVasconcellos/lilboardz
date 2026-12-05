# R3 research: text command shortcuts with autocomplete (`#swimlane ...`)

Scope: type a command such as `#swimlane vertical, 3, Design, Build, Ship` and get the structure built.
The input gets code-editor-style completion (command names, then argument hints, as in signature help) and comma-separated arguments.
Templates covered: swimlane, kanban, grid, table, flow, mindmap, timeline, and a few more.
This is research only. No source code was changed.

## 1. Competitors and prior art

| Product | Trigger | What it does | Takeaway |
|---|---|---|---|
| Miro | Shapes > Flowchart/BPMN/UML pack; drag a "swimlane". Older: Kanban/Columns widget (add swimlane from its context menu) | A native swimlane object, vertical or horizontal, with pools of lanes. Hover handles add lanes and resize. Content inside a lane can't be locked or aligned with the normal tools. Tables are a separate widget (grids became tables, with merged cells). Kanban is a widget that can switch to Table/Timeline views. | Users expect vertical and horizontal lanes, named lanes, and a way to add lanes later. Those are special widgets. We can get most of the value from frames we already have. |
| FigJam | Cmd/Ctrl+/ opens the "quick actions" menu (fuzzy search; Enter runs it). Shift+T adds a table. | Searches actions, widgets and plugins. It has no arguments: it inserts a default object, which you then edit. | A fuzzy palette for discovering commands is standard. Typed arguments are our differentiator. |
| Notion / Craft / ClickUp | `/` at the start of a block opens an inline filtered menu; Enter inserts it | Inserts a block type (table, board, timeline). Arguments are set later in the UI. | Users already know `/`-filter-Enter. The menu stays anchored to the caret. |
| Slack | `/command` with autocomplete | Each command has a short description and a "usage hint" (for example `[@user] [message]`) shown while you type. | Shows the argument hint inline, kept short. That is the simplest form of signature help. |
| Linear / Raycast / VS Code | Cmd+K or Ctrl+Shift+P command palette | Global fuzzy command list with shortcut labels. | We already have `?` for the shortcuts list. A palette could reuse the same registry later. |
| VS Code IntelliSense | Typing, a trigger character, or Ctrl+Space | Filtered list (substring and camelCase match). Enter or Tab accepts. A details pane shows docs. Optional "recently used" preselect. After a call opens, **parameter hints** show the signature with the active parameter bold; Ctrl+Shift+Space reopens them. | Copy two pieces: (a) name completion in a list, then (b) a signature line with the *active* argument highlighted. Value suggestions for enum arguments (`vertical|horizontal`) go in the same list. |

Sources: Miro help on swimlanes in diagramming (help.miro.com/hc/articles/4403634496402) and on the Columns/Kanban widget (…/360022846473); FigJam quick actions (help.figma.com/hc/en-us/articles/12583849250199); Slack usage hints (docs.slack.dev/interactivity/implementing-slash-commands); VS Code IntelliSense (code.visualstudio.com/docs/editor/intellisense); WAI-ARIA APG combobox with list autocomplete (w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/).

## 2. UX proposal

**Trigger: a floating command bar, not a parser inside shape text.**
- Press `#` or `/` while the canvas has focus (no text editing, not a typing target). A single-line input opens at the pointer, or at the viewport center if the pointer is off-canvas. It is prefilled with `#`.
- Also open it from a toolbar or "More" menu item ("Insert from command…") so mouse users can find it. Add it to the `?` list.
- Why not trigger inside sticky or text editing: people write `#tags` in notes, so parsing note text would create shapes by surprise. It would also put a shape-creating side effect into the text merge path (`TextEditor.remoteChanged`). A later phase could add an explicit "Run as command" (Ctrl+Enter) on a text shape whose whole content starts with `#name`. Not in v1.
- `#` and `/` both open it. `/` is easier to type on many layouts (`#` is Shift+3 on US and AltGr on some others). The command text always shows `#` so it matches the feature name. A leading `/` is accepted and normalized.

**The popup (one combobox, two modes):**
1. *Name mode* (the cursor is inside the command name): a listbox of commands, filtered by prefix, then substring, then fuzzy (camelCase-style initials, as in VS Code). Each row has the name, a one-line description, and the usage hint (`#swimlane [orientation], [lanes], [names…]`). The first row is preselected; recently used commands are ranked first (localStorage, like templates). Tab or Enter completes the name and adds a space.
2. *Args mode* (after the name): the signature line sits above the input, with the active argument bold (decided by how many top-level commas come before the caret). Below it, a description of the active argument and its default. For enum or boolean arguments, the listbox shows the allowed values (`vertical`, `horizontal`); Tab inserts one plus `, `. Errors are shown inline under the input, in red text with an icon (not color alone), naming the argument ("lanes: expected a number 1–20, got 'three'").
- **Enter** runs the command when it parses. If it doesn't parse, Enter does nothing and the error stays focused. **Esc** closes the list if it's open, otherwise the bar (APG behavior). **Up/Down** move through options and wrap.
- **Live preview (nice to have):** a ghost outline of the result's bounds at the anchor point, from the pure builder's bbox output. This is cheap because builders are pure.
- **After running:** everything is inserted as **one undo step** and the new top-level shapes are selected. Optionally, the first lane or cell label starts text editing (like `quickCreate`).

**A11y (APG "combobox with list autocomplete"):** `<input role="combobox" aria-autocomplete="list" aria-expanded aria-controls=listId aria-activedescendant=optId>` with a visible label (or `aria-label="Board command"`); `<ul role="listbox">` with `<li role="option" aria-selected>`. DOM focus stays in the input. The signature help and errors go in a `<div aria-live="polite">` linked with `aria-describedby`. Return focus to the canvas on close. All text is rendered as React text nodes. Nothing from the board goes in, and nothing uses `innerHTML`.

## 3. Grammar

```
line     := ws? ("#" | "/") name (ws+ args)? ws?
name     := [a-z][a-z0-9-]*            (case-insensitive; aliases allowed)
args     := arg ("," arg)*
arg      := ws? (quoted | bare) ws?  |  ws? key ws? "=" ws? (quoted | bare) ws?
bare     := any chars except "," (trimmed); "\," escapes a comma
quoted   := '"' ( [^"\\] | "\\" ["\\,n] )* '"'
```
- **Tokenizer:** a hand-written single-pass scanner (no regex `eval`, no `new Function`). It returns tokens with `start/end` offsets, so the UI can map the caret to the active argument and underline errors. It never throws: it returns `{ name, args: Token[], errors[] }` plus a partial state for completion (`{ phase: "name" | "arg", argIndex, prefix }`).
- **Positional and named arguments:** positional by default. `key=value` is also accepted for any parameter (`#grid rows=3, cols=4`). Named arguments may come after positional ones and fill the remaining slots.
- **Rest parameter:** the last parameter can be `rest: true` (lane names, column names, items). Extra positionals go there.
- **Smart inference (forgiving like Slack):** if an argument can't be the expected type but matches a *later* parameter's type, shift it. Then `#swimlane Design, Build, Ship` (no orientation or count) works: orientation keeps its default, and the count is inferred from the names. The rule is strict and documented: enum, then number, then text.
- **Argument types (small set, zod-backed):** `enum(values, aliases)` (`v`→vertical, `h`→horizontal), `int(min, max)`, `text(maxLen)`, `color` (palette name or `#rrggbb`, via `S.Color`), `bool` (`yes|no|true|false|on|off`), `list<text>` (the rest parameter). Each parameter has `name`, `type`, `default`, `doc`.
- **Defaults and derivation:** a count defaults to the length of the name list when names are given, and names default to `Lane 1..n` and so on. If both a count and names are given, the count wins: extra names are dropped with a warning, and missing names are filled with defaults.
- **Errors (never thrown to the UI):** unknown command (with a "did you mean" based on edit distance ≤2), wrong type, out of range, too many items (cap), text too long. Warnings don't block Enter; errors do.
- **Caps:** at most 20 lanes or columns, at most 30×30 table cells, at most 200 shapes per command, and every text at most `MAX_TEXT`. Check against `MAX_RECORDS` before writing (the web store already rejects records past the caps).

## 4. Initial command set

| Command | Signature | Builds |
|---|---|---|
| `#swimlane` (alias `#lanes`) | `[orientation=horizontal: vertical\|horizontal], [lanes=3: 1–20], [names…]`, `title=`, `size=` (lane length px) | An outer **frame** (the pool, named by `title` or "Swimlanes") containing N child **frames** (the lanes, named after `names`) laid edge to edge. Frames are used so that shapes dropped into a lane get it as their parent and move with it (`frameAt`). The lane name is the frame label. If frame labels read poorly, add a header geo inside each lane instead (open question). |
| `#kanban` (alias `#board`) | `[columns…=To do, Doing, Done]`, `cards=0..10` (starter stickies per column), `color=` | One frame per column side by side, an optional title frame around them, and empty or starter stickies stacked in each column. |
| `#grid` | `[rows=3], [cols=3], [kind=sticky: sticky\|rect\|ellipse]`, `gap=` | rows×cols empty shapes (generalizes `pasteLines` / `api.stickies`). |
| `#table` | `[rows=3], [cols=3], [headers…]` | A grid of geo rectangles touching edge to edge (no gap); the header row is filled and bold; grouped (`meta.groupId`). There is no real table record. A native table is out of scope (it would need a schema change). |
| `#flow` | `[direction=right: right\|down\|left\|up], [steps…=Start, Step, End]`, `kind=rect` | N shapes in a row, joined by bound arrows. The first and last are ellipses (terminators) if `kind=flow`. |
| `#mindmap` | `[root=Topic], [branches…]` | A root shape with branches spread left and right in a balanced layout, joined by curved bound arrows. |
| `#timeline` | `[items…=Q1, Q2, Q3, Q4]`, `orientation=horizontal` | A long line (an arrow, unbound) with milestone dots (small ellipses) and labels (text shapes) above and below, alternating. |
| `#matrix` (2×2) | `[x-label], [y-label], [quadrant names…]` | 4 frames in a 2×2 layout with axis labels. Common for brainstorming (impact/effort). |
| `#stickies` | `[items…]`, `color=`, `cols=` | One sticky per item (parity with `api.stickies`, but from the bar). |

Later: `#retro` (an alias of kanban with Went well / To improve / Actions), `#calendar`, `#journey`, `#bpmn-pool` (reuses the `bpmn-pool` shape at packages/shapes/src/builtins.ts:400), and user templates (`#tpl <name>` → `insertTemplate`, commands.ts:490).

## 5. Where the builders live (shared with MCP)

- **Pure package code:** `packages/schema/src/commands/` exported as `@open-board/schema/commands` (add to the `exports` map in packages/schema/package.json, as `./collab` is). It is pure, uses only zod, and has no DOM or Yjs. The schema package is already a dependency of both the web app and MCP, so this adds no new workspace package. Alternative: a new `packages/commands` workspace that depends on schema. That is more self-contained but needs extra wiring. Recommendation: the schema subpath.
  - `parse.ts`: tokenizer and parser (§3), plus `completions(line, caret) → { items, signature, activeArg, errors }`.
  - `registry.ts`: `defineCommand({ name, aliases, summary, params, build })` and `listCommands()`, `getCommand()`. The registry is static, not user-extensible, and contains no code strings.
  - `builders/*.ts`: `build(args, ctx) → Plan`.
- **The `Plan` format (independent of ids and of the backend):**
  ```ts
  type PlanShape = { ref: string; parent?: string /* ref */; type: ShapeType; x: number; y: number; props: Record<string, unknown>; meta?: {...} }
  type PlanLink  = { from: string; to: string; fromSide?: Side; toSide?: Side; props?: Partial<ArrowProps> }
  type Plan = { shapes: PlanShape[] /* parents before children */; links: PlanLink[]; bounds: {w,h}; select: string[] /* refs */ }
  ```
  Coordinates are relative to the plan's top-left, and each adapter positions the plan. Props are partial and the adapter fills them with defaults (theme defaults on MCP via `withThemeDefaults`, api.ts:22, and editor styles on the web), so builders don't depend on themes or the default-styles work. Validate the result with the existing zod shape schemas in tests.
- **Web adapter:** `apps/web/src/app/engine/textCommands.ts` (new). It works like `quickCreate`/`createFrame`: `baseShape` for ids and indexes, `indexAbove(n)`, `makeBinding` for links, one `store.transact` (one undo step), then `setSelection`, `setTool("select")`. It puts the plan's center at the anchor point. Optionally it reparents the plan into the frame under the anchor (`frameAt`). It could reuse `insertRecords` (editor.ts:1998), which already remaps ids and parentIds and copies bindings, if the adapter emits records with temporary ids. That is the least new code, but bindings would then need full records.
- **UI:** `apps/web/src/app/ui/CommandBar.tsx` (new), mounted in `App.tsx` next to `ShortcutsDialog`.

## 6. Integration points (file:line)

- `apps/web/src/app/engine/editor.ts:2345` `onKeyDown`. Plain keys go through `isTypingTarget` (2324) and `isCanvasTarget`. Open the bar for `e.key === "#" || e.key === "/"` **before** `if (e.shiftKey) return;` (around 2448), because `#` is Shift+3, and before the `toolKeys` map (2449). Emit a UI event (as for context menus) and don't render from the engine. Alternatively, handle it in `App.tsx:292`, next to the `?` handler, which already checks `isCanvasTarget`. That is simpler and keeps the engine UI-free. Recommended.
- `apps/web/src/app/engine/textEditor.ts:159` `onKeyDown`: no change in v1. A later "Run as command" (Ctrl+Enter on a text shape starting with `#`) would hook here, but Ctrl/Cmd+Enter currently means "stop editing" (line 165), so it needs another chord.
- `apps/web/src/app/engine/editor.ts:990` `quickCreate`: the pattern for shapes, bound arrows and one step (`beginStep` plus `transact` with `merge`).
- `apps/web/src/app/engine/editor.ts:1708` `baseShape`, `:817` `frameAt`, `:2041` `pasteLines` (grid layout precedent), `:1998` `insertRecords`.
- `apps/web/src/app/engine/commands.ts:265` `createFrame` (frame plus reparenting in one transact), `:288` `insertAt` (centering on a point), `:418–495` local templates (possible `#tpl`).
- `apps/web/src/app/ui/Shortcuts.tsx:6` `GROUPS`: add `["# or /", "Insert from command"]`.
- `packages/schema/package.json` exports: add `./commands`.
- MCP: `packages/mcp/src/tools.ts:312` (next to `create_shapes`), `packages/mcp/src/board/api.ts:271` `create`, `:385` `connect`, `:442` `stickies` (layout precedent), `packages/mcp/src/board/store.ts:340` `checkParent` (frames can nest; the parent must exist first, so apply the plan in order and map refs to ids), `packages/mcp/src/codemode/typings.ts:43` (expose to scripts).

## 7. MCP parity

- **New tool `run_board_command`**: `{ boardId, command: string /* "#swimlane vertical, 3, A, B, C" */, x?, y?, parentId? }`. It runs the same `parse` and `build`, then `api.applyPlan(plan, at)`: `create` each shape in order (parent refs mapped to real ids), then `connect` each link, all inside one `svc.write` (one remote transaction, so `undo_last_change` reverts the whole command). It returns `{ ids, refs: {ref: id}, warnings }`. Parse errors become `BoardError('invalid_input', message)` with the same text the UI shows.
- **Discovery tool `list_board_commands`** (read-only): names, aliases, summary, and parameters with types and defaults. It is generated from the registry, so agents and the UI never drift apart. Also add the list to the `run_board_command` description.
- **Code mode:** `board.command("#kanban To do, Doing, Done")` in the sandbox typings (`codemode/typings.ts`) and host bridge.
- Respects `Limits.maxWrites` (api.ts:45), since `spend` happens via `create`. The plan's shape count is checked before any write so the command is all-or-nothing.

## 8. Tests

- `packages/schema/src/commands/parse.test.ts`: tokenizer offsets, quotes and `\,`, named and positional arguments, rest parameters, type inference shift, aliases, did-you-mean, caps, the caret → `activeArg` mapping, and completion items for the name and enum phases. Optionally a fuzz test that the parser never throws on random input.
- `…/builders.test.ts`: each command, default and edge cases. Every `PlanShape` validates against the schema `ShapeRecord` after default filling. Parents come before children. Lanes tile with no gaps or overlaps. The count/names reconciliation works. Snapshot the plan bounds.
- `apps/web/src/app/engine/textCommands.test.ts`: applying a plan creates the expected records and bindings, makes a single undo step (`undoManager.undoStack.length` +1, and undo removes everything), selects the new top-level shapes, and respects the board caps.
- Command bar UI logic (pure state reducer): key handling (Tab, Enter, Esc, Up/Down), ARIA attributes present, errors announced. The suite is vitest (jsdom available for the UI).
- `packages/mcp/test/commands.test.ts`: `run_board_command` end to end (shapes, frames nested, arrows bound), errors map to `invalid_input`, `undo_last_change` reverts everything, `list_board_commands` matches the registry, and the sandbox `board.command`.

## 9. Conflicts and overlap with in-flight work

- **Fast build mode (R3, the same round):** both add creation shortcuts and touch `editor.ts onKeyDown`. Agree on keys: fast build uses Ctrl+Arrow-style chords, and this feature uses plain `#` and `/`. `#flow` and `#mindmap` overlap with fast-build "next node" layouts, so share the spacing constant (`QUICK_GAP`) and the binding helper.
- **Default styles (research.md):** adapters must take default styles from the same source new shapes use (the editor's `styles`, or theme defaults in MCP). Builders stay unstyled except for structural props (header fill, frame).
- **Themes may set a default node type (R3):** `#flow`, `#mindmap` and `#grid` should default `kind` to the theme's default node type when there is one.
- **Reference list of controls and shortcuts (R3) and the guided tutorial:** list the commands from the registry in that reference (one source of truth). The tutorial could have a "Try `#kanban`" step.
- **Bottom toolbar customization (merged):** a new "Command" toolbar item must be registered in `toolbarLayout.ts` if one is added.
- **Version history:** one transaction per command keeps history entries clean. No conflict.
- **Elbow arrows (`packages/schema/src/elbow.ts`):** `#flow` with `kind=elbow` links should use the side anchors that work best with the elbow routing changes. Use side midpoints (`EDGE_MIDPOINTS`).
- **Audience engagement (PR #56):** none, unless a `#poll` or `#vote` command is wanted later.

## 10. Open questions

1. Swimlane look: frames nested in a pool frame (lanes become containers, labels are frame names) versus one frame plus geo divider lines and header boxes (closer to Miro, but no containment). The recommendation is nested frames. Check that nested frames render, clip and drag well in the web engine (MCP allows nesting).
2. Should a lane resize or re-tile its siblings when one is resized? Not in v1. That would need a "lane group" concept (`meta.lanes`?) and a schema decision.
3. Trigger key: both `#` and `/`, or only one? Does `/` conflict with a planned search shortcut?
4. Should the bar stay open after running ("repeat last command", like the editor's ↑ history)? Keep a per-browser history of the last 20 commands?
5. Localized command names? v1 is English only. Aliases could carry translations later.
6. A text-shape "Run as command" path (after v1), and which chord to use for it.
7. A native table record (cell editing, row add) versus rectangles grouped together. Rectangles in v1. A real table is a bigger schema project.

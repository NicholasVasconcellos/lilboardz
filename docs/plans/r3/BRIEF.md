# R3 planning brief (shared by research and plan agents)

Repo: /home/claude/lilboardz, branch `r3-features` (off `round-1-fixes`). Read `CLAUDE.md` first; its rules are binding.
Do NOT edit source code, do NOT run git commands (commit/push/checkout). Write only your own output file.

Stack: React + custom canvas engine (`apps/web/src/app/engine/*`: editor.ts, tools.ts, render.ts, arrows.ts, commands.ts, theme.ts, snapping.ts, transform.ts), UI in `apps/web/src/app/ui/*` (Toolbar, ContextBar, Shortcuts.tsx, ContextMenu, StyleBar), Yjs-backed store (`apps/web/src/app/store`), zod schema (`packages/schema`, themes in `packages/schema/src/themes`), shapes (`packages/shapes`), MCP server (`packages/mcp`, tools.ts, board/api.ts). Tests: vitest (`*.test.ts` next to sources).

Project rules for every feature:
- MCP parity: every feature must also be exposed in `packages/mcp` (with tests), where it makes sense for an agent.
- Test suite must grow with each feature.
- Original look; Miro-inspired features only. Never use "miro" in names. No tldraw packages; no GPL/AGPL/BUSL deps.
- Security: never innerHTML board data; links via safeLinkHref(); CSP in vite.config.ts for new origins.

In-flight work that may conflict (other threads, not on this branch yet):
- Default styles setting (research: /mnt/project-files/default-styles/research.md) — per-board/user default style for new objects.
- Bottom toolbar customization (already merged into round-1-fixes: toolbarLayout.ts, toolbarDrag.ts).
- Board version history (plan: /mnt/project-files/version-history/plan.md).
- Elbow arrow segment drag / "keep arrow connection points fixed" (arrows.ts, packages/schema/src/elbow.ts).
- Audience engagement features (own branch, PR #56 plans; voting/reactions/join flow).
Note any overlap in your output.

Product context: /mnt/project-files/build/design-doc.md (design doc). `/mnt/project-files` is a network mount: use trailing slash, don't search it wholesale.

Original user ask (Nick, R3):
- Animation for edges to do a play-through of the flow (highlights edges and nodes sequentially downstream).
- Types of auto align on a selection, "embed gi" (cut off; Nick clarified: embed websites/iframes, GIFs already exist).
- Themes have on-hover effects for nodes; themes may set a default node type.
- Fast build mode: kb shortcuts with a modifier (like Ctrl) for an inline editing experience that creates nodes: next node right (arrow points right to new node), down, up, left; and branch, which creates a fork from the node (right/left/down/up); then you keep adding nodes and they connect from the node that originated the fork, until Esc or click away.
- Ctrl-click (Cmd on Mac) to multi-select + similar shortcuts.
- Selecting/clicking two nodes lets you connect them (figures out arrow direction); could also group.
- Text shortcuts like `#swimlane` with code-editor-style autocomplete, then type args (e.g. vertical, comma separated) and it creates it.
- Like the button on a shape to create an arrow to another shape, a button on an arrow to create a shape after it.
- A reference list of all controls and shortcuts.
- Guided interactive click-through tutorial per main section (placing shapes, connecting arrows, resizing, grouping selection, etc.); skippable any time; visuals and clear view of controls.

## Cross-plan decisions (binding for plan writers)

Shared code has ONE owner plan; other plans depend on it and must not re-implement it.
- `packages/schema/src/keymap.ts` keymap registry + single web dispatcher — owner: 01 shortcuts-reference. Every new R3 shortcut is registered there.
- Reduced-motion helper (move `motionOff()` out of `ui/toolbarDrag.ts` to `apps/web/src/app/prefs/motion.ts`) — owner: 04 theme-hover. Flow play-through uses it. If not landed yet, the first plan to execute creates it exactly there.
- Selection click-order tracking (`selectionOrdered`) + modifier matrix — owner: 02 multi-select.
- `facingSide` moved from `packages/mcp/src/board/store.ts` to `packages/schema`; shared `newArrowProps(styles)` helper (also fixes quickCreate's hardcoded black arrow) — owner: 03 connect-or-group.
- Pure graph helpers (`packages/schema/src/graph.ts`: outgoing/downstream/connected from binding records) — owner: 07 flow-playthrough. Multi-select "select connected/downstream" may ship after it.
- Pure placement `placeNext()` (step-and-skip, chain vs fork) in `packages/schema/src/placement.ts`, replacing duplicate `quickBox` (web) and `api.next` (MCP) — owner: 08 fast-build. 10 arrow-add-shape uses it.
- Shared layout math `packages/schema/src/layout.ts` — owner: 05 auto-align.
- Text-command parser/registry/builders in `packages/schema/src/commands/` — owner: 09 text-commands.
- New-object default resolution: precedence fallback < theme defaults < user/board default style (in-flight default-styles thread) < session last-used. Theme default node type plugs into that resolver — owner: 04 theme-hover (coordinate with default-styles).
- Keys chosen: fast build = Alt/Opt+Arrow (next), Alt/Opt+Shift+Arrow (branch), Tab = next in last direction during a session. Connect selected = `L`. Multi-select add = Shift-click or Cmd-click (Mac) / Ctrl-click (Win/Linux); Mac Ctrl-click stays right-click. Text commands open with `/` or `#` on focused canvas (not inside note text). Auto-align: Alt+Shift+T tidy, Alt+Shift+L / Alt+Shift+K layout right/down. Shortcuts panel: `?`, F1, Mod+/.
- Arrow add-shape: Mod+Enter on a selected arrow with a loose end (plan 10) — register in 01 keymap.
- Embed reading: Nick clarified "embed gi" = website/iframe embeds (YouTube, Figma, Loom, any https URL). GIFs already exist and are unchanged.
- Execution waves: W1 = 01, 02, 03, 04, 05, 06 (parallel). W2 = 07, 08, 09 (need 01/03). W3 = 10 (needs 08), 11 tutorial (last; lessons for shipped features).

Plan numbering/paths (docs/plans/r3/):
01-shortcuts-reference.md, 02-multi-select.md, 03-connect-or-group.md, 04-theme-hover-default.md, 05-auto-align.md, 06-web-embeds.md, 07-flow-playthrough.md, 08-fast-build.md, 09-text-commands.md, 10-arrow-add-shape.md, 11-guided-tutorial.md

Plan template (each plan):
1. Goal (2 lines) + Key decisions for Nick (max 5 plain bullets, user-facing, no jargon).
2. Scope: in / out (later).
3. UX spec (exact behavior, keys, states, edge cases, reduced motion, touch, a11y).
4. Decisions on research open questions (pick the recommended default; AFK, no waiting).
5. Dependencies (owner plans above, in-flight threads) and conflict handling.
6. Step-by-step implementation, file by file (paths, functions, signatures), small commits.
7. Schema/data changes (and migration/back-compat).
8. MCP parity (BoardApi, tools, codemode typings) or a justified N/A.
9. Tests (unit, editor jsdom, MCP) — named test cases.
10. Acceptance criteria (checklist), incl. `npm run typecheck && npm test && npm run build`.
11. Risks.

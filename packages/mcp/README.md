# Lil Boardz MCP server

Lets AI assistants read and edit Lil Boardz boards through the [Model Context Protocol](https://modelcontextprotocol.io).
Works today with MCP clients that run a local server: Claude Desktop, Claude Code, Gemini CLI, Cursor, VS Code Copilot, Codex, Windsurf and others. ChatGPT and claude.ai only accept remote servers; that mode is not usable yet (see the modes table below).

- **67 tools**: `list_boards`, `rename_board`, `star_board`, `list_spaces`, `create_space`, `rename_space`, `delete_space`, `move_board_to_space`, `get_board_summary`, `find_shapes`, `get_shape`, `list_shape_kinds`, `list_shortcuts`, `list_tutorials`, `create_shapes`, `update_shapes`, `delete_shapes`, `connect_shapes`, `connect_sequence`, `set_connection_anchor`, `get_flow` (walks a flowchart downstream in steps, like the app's Play flow), `add_next_shape` (`mode: "fork"` stacks siblings, the app's Branch), `add_shape_at_arrow_end` (a shape at a loose arrow end, attached), `build_flow` (a whole chain/branch run in one change, the app's fast build), `run_board_command`, `list_board_commands`, `organize_shapes`, `list_comments`, `add_comment`, `reply_comment`, `resolve_comment`, `move_comment`, `delete_comment`, `update_board`, `list_themes`, `set_board_theme`, `apply_theme_to_shapes`, `run_board_script`, `list_shape_packs`, `search_pack_shapes`, `add_pack_shapes`, `import_shape_pack`, `undo_last_change`, version history tools (below), plus live-session tools:
  - `get_session`: timer (with time left), presentation (current frame, slide n of total), vote (results, voter count, the AI's own ballot), poll (options with votes, `open`/`ended`, time left, `yourChoice`), `privateMode` `{active, by?, startedAt?}`, `privateHiddenCount` (shapes made in the current private session, any author), `boardNote` `{text, by, at}` and recent chat (`chatLimit`, default 20, max 100).
  - `send_chat_message` `{text}` and `send_reaction` `{emoji}` (👍 ❤️ 🔥 🤯 🎉 👋; 🎉 or `"celebrate"` throws confetti).
  - `timer` `{action: start|pause|resume|add|stop, minutes?}`.
  - `voting` `{action: start|vote|close|clear, title?, votesPerPerson?, shapeIds?}`: `vote` sets the AI's own ballot.
  - `poll` `{action: start|vote|close|clear, question?, options? (2-8), minutes? (1-10080, default 5), option? (index or null)}`: a single-choice poll that ends by itself; `vote` sets the AI's own choice (`null` withdraws). Results stay after it ends until `clear`.
  - `presentation` `{action: start|next|prev|goto|stop, frameId?}`: frames are slides in reading order; next/prev stop at the ends.
  - `capture_view` `{frameId?, limit?, offset?}`: what a screenshot would show, as data: the given frame, else the presented frame, else the whole board (bounds + shapes inside). Screenshots and screen recording themselves are device-only, on the app's presenter bar.
  - `private_mode` `{action: start|reveal}`: while on, every new shape (the AI's included, from create_shapes, connect_shapes and run_board_script) gets `meta.private = {session, key}` and is hidden from everyone but its author until reveal.
  - `set_board_note` `{text}`: replaces the shared board note (max 10000 chars, last writer wins; `""` clears).

  - Audience activities ("Engage"): people join on their phones with a join link (no account) and answer activity cards on the board.
    - `engage_session` `{action: start|end|status, title?}`: `start` returns the session with `joinUrl` (`https://lilboardz.com/join/#<engageId>`, or `OPENBOARD_APP_URL`), participant count and the board's activity cards; starting again returns the live session unchanged. The engage id is read from the board, never taken as input.
    - `create_activity` `{def, x?, y?, w?, h?, frameId?}`: adds a draft activity card. `def.kind` picks the kind; the tool description lists the kinds this server knows with examples. Staged and undoable like `create_shapes`.
    - `activity` `{id, action: start|stop|hide_results|show_results|reset|export_stickies|reveal|kind_op, payload?}`: `start` also starts a session when none is live; `reset` (stopped cards only) clears all answers; `export_stickies` puts the results in a new frame right of the card (undoable); `reveal` and `kind_op` are for kinds that define them.
    - `respond_activity` `{id, response, itemId?, retract?}`: answers as the AI itself (one answer per AI, validated by the kind).
    - `get_activity_results` `{id, includeResponses?, limit?}`: definition, results and rows; raw answers only for named (not anonymous) activities in a live session, with pseudonymous participants (`p1`, `p2`, ...), capped.
    The AI acts as a host: every engage call also refreshes the cards' results on the board. Sessions need `link` mode (peer to peer); a session the AI started stays connected while it is live, up to 4 hours. Scripts get `board.createActivity`, `activities`, `activity`, `activityResults` and `exportActivity` (board-side only).

  Session actions appear live for everyone as from the AI assistant (`OPENBOARD_AI_NAME` sets the name). They need `board:write` and editor access, and `undo_last_change` does not revert them. They are not available in code mode.

- **Version history** (saved inside the board, shared with everyone on it; the app keeps the last 30 unnamed and 40 named versions, about 6 MB in all):
  - `list_versions` `{namedOnly?, limit? (1-100, default 50)}` → `{versions, total, limits, note}`. Each version: `{id, at, kind (auto|manual|before-restore|restore), name?, by, editors?, records, bytes, restoredFrom?}`. Authors are shown as their peers claimed them.
  - `get_version` `{versionId, find?}` → `{version, summary, diff: {added, updated, removed, boardInfo}, shapes?, note}`. `diff` is what `restore_version` would change; `find` takes the `find_shapes` query and searches the version. The board is untouched.
  - `save_version` `{name (1-80)}` → `{id, at, name}`: a named version of the board as it is now.
  - `rename_version` `{versionId, name (0-80)}` → `{id, name}`: `""` removes the name, so the version can be pruned.
  - `restore_version` `{versionId, dryRun?}` → `{restored, dryRun, added, updated, removed, beforeVersionId?, newVersionId?, warning?}`. Puts back shapes, connections, board name, icon and theme; comments and session state stay. Saves the current board as a `before-restore` version first and the result as a `restore` version, all in one atomic change that `undo_last_change` reverts (the versions stay). Needs `board:delete`.

  Save and rename share a limit of 10 per board per minute; `get_version` 30 per board per minute (and at most 3 versions opened per call or script); restores 3 per board per minute (dry runs don't count) and charge at most 1,000 to the board's change budget. Saving and naming versions write the board directly and are not undone by `undo_last_change`. In code mode, `board.versions()` and `board.version(id, find?)` are read-only.

- Geo shapes cover basic, flowchart and BPMN kinds (`list_shape_kinds`).
- `type: 'node'` in `create_shapes` makes the board theme's default node (a sticky, or a shape of the theme's kind).
- **Embeds**: `create_shapes` with `{type: 'embed', props: {url}}` adds a video, Figma, Google doc or any https page as an embed card; the link is checked and stored as a validated source, never as a raw iframe URL.
- `find_shapes` filters by `groupId` (group members), `sameAs` (shapes of the same kind as a given id), `excludeIds` ("everything except") and `connectedTo` `{id, direction?, depth?}` (shapes linked by arrows).
- `organize_shapes` `tidy` snaps shapes into a grid keeping their order (optional `gap`, `cols`); `layout` arranges shapes joined by arrows along the flow (`direction: right|down`, optional `rankGap`, `nodeGap`).
- **Text commands**: `run_board_command` builds a ready-made structure from the same commands as the app's `/` bar, with the same parser and builders: `#swimlane`, `#kanban`, `#grid`, `#table`, `#flow`, `#stickies`, `#mindmap`, `#timeline`, `#matrix` (e.g. `#swimlane vertical, Design, Build, Ship`). One staged write, so `undo_last_change` reverts it all; it lands inside `parentId`'s frame, else right of existing content, unless `x`,`y` are given. `list_board_commands` lists every command and parameter. In code mode: `board.command(line, {x?, y?, parentId?})` and `board.commands()`.
- `list_shortcuts` lists the app's keyboard shortcuts and gestures (search, group, mac/windows key names), for explaining manual steps. Keys are the defaults: rows with `customizable: true` can be changed per device in Settings > Advanced, so a person's keys may differ.
- Per-device app preferences (mouse or trackpad, snapping, grid, minimap, alerts, reduced motion, high contrast) live in the browser's localStorage, not on the board, so there is nothing for an agent to read or change.
- **Shape packs**: the same icon packs as the app's Shapes panel (UML, Kubernetes, Lucide, Tabler, brand logos). `search_pack_shapes` finds shapes by words, `add_pack_shapes` places them as `icon` shapes, and `import_shape_pack` takes a pack the model wrote (JSON + SVG, cleaned with the app's sanitizer). Packs load from `https://lilboardz.com/packs/`; set `OPENBOARD_PACKS` to another https URL or a local folder (for example `apps/web/public/packs`). Icons take optional `fill`/`fillColor` (an opaque rounded background box) and `strokeColor` (its outline).
- **Code mode** (`run_board_script`): the model writes one short JavaScript program that chains many board calls and returns only what it needs. That uses far fewer tokens than dozens of tool calls. Scripts run in a QuickJS WebAssembly sandbox in a worker thread, against a staged copy of the board. Their changes save as one atomic edit, or not at all.
- **Undo**: every AI change can be reverted with `undo_last_change`.
- Protocol: MCP 2026-07-28 (stateless) plus 2025-era clients, through the official TypeScript SDK v2.

## Modes

| Mode | Use it for | Auth |
|---|---|---|
| `link` | The free hosted app (boards sync peer to peer). The AI joins your board as a live collaborator. | The board link is the key, same as in the app. |
| `http` | Self-hosted Lil Boardz with a sync server. A remote connector for ChatGPT, claude.ai and others. **Not usable yet** (see below). | OAuth 2.1 bearer tokens from the app. |
| `stdio` | Self-hosters who want a local process. **Not usable yet** (see below). | A personal access token (`OPENBOARD_TOKEN`). |
| `demo` | Trying it out. Uses an in-memory board, no network. | None. |

**What works today:** `link` (with the public app at lilboardz.com or a static self-host) and `demo`. `http` and `stdio` need a Hocuspocus sync server, an auth server that issues tokens, and the app's internal API ([docs/app-integration.md](docs/app-integration.md)). None of these are in this repo yet; the app syncs peer to peer only. The MCP side of those modes is built and tested against a test sync server (`test/hocuspocus.test.ts`). Clients that only accept remote servers (ChatGPT, claude.ai) need `http` mode, so they can't connect yet.

## Quick start (link mode, hosted app)

```bash
git clone https://github.com/NicholasVasconcellos/lilboardz && cd open-board
npm install && npm run build -w @open-board/mcp
# Absolute path to use below:
echo "$(pwd)/packages/mcp/dist/cli.js"
```

Open your board in the browser and keep the tab open. Peer-to-peer boards need at least one person online. Then add the server to your client, replacing `CLI` with the path above and `BOARD_LINK` with your board's link (add more links as extra arguments). For safety the AI can only open the boards you list. Add `--allow-any-board` if you want to paste other links into the chat instead.

**Claude Code**
```bash
claude mcp add open-board -- node CLI link BOARD_LINK
```

**Claude Desktop**: Settings → Developer → Edit config (`claude_desktop_config.json`)
```json
{ "mcpServers": { "open-board": { "command": "node", "args": ["CLI", "link", "BOARD_LINK"] } } }
```

**Cursor** (`~/.cursor/mcp.json`), **Windsurf** (`~/.codeium/windsurf/mcp_config.json`) and **Gemini CLI** (`~/.gemini/settings.json`) all use the same shape:
```json
{ "mcpServers": { "open-board": { "command": "node", "args": ["CLI", "link", "BOARD_LINK"] } } }
```

**VS Code (Copilot agent mode)** (`.vscode/mcp.json`)
```json
{ "servers": { "open-board": { "type": "stdio", "command": "node", "args": ["CLI", "link", "BOARD_LINK"] } } }
```

**OpenAI Codex CLI** (`~/.codex/config.toml`)
```toml
[mcp_servers.open-board]
command = "node"
args = ["CLI", "link", "BOARD_LINK"]
```

Then ask, for example: *"Summarize the stickies on my board and group them into frames by theme."*

Link-mode options (env): `OPENBOARD_BOARDS` (comma-separated links), `OPENBOARD_ALLOW_ANY_BOARD=1`, `OPENBOARD_SIGNALING` (wss:// only; must match the app), and `OPENBOARD_AI_NAME` (the name collaborators see). Room names and encryption follow the app's `roomOptions`: the room name is a hash, and the board id is the password, so signaling servers never see the link.

## Remote connector (self-hosted, `http` mode)

ChatGPT and claude.ai only accept remote HTTPS servers, so they need this mode and a server you host.

> Not usable yet: this mode needs a sync server, an auth server and the app API described in [docs/app-integration.md](docs/app-integration.md). This repo does not include them. The steps below are for when it does, or for your own server that implements that contract.

```bash
OPENBOARD_MCP_URL=https://board.example.com/mcp \
OPENBOARD_ISSUER=https://board.example.com \
OPENBOARD_JWKS_URL=https://board.example.com/api/auth/jwks \
OPENBOARD_APP_URL=https://board.example.com \
OPENBOARD_SYNC_URL=wss://board.example.com/sync \
OPENBOARD_SERVICE_SECRET=<32+ random chars, shared with the app> \
node packages/mcp/dist/cli.js http
```

- **ChatGPT**: Settings → Apps & Connectors → Advanced → Developer mode, then Create. Enter the URL and choose OAuth. Write tools ask you to confirm before they run. Read tools are marked `readOnlyHint`.
- **claude.ai / Claude Desktop**: Settings → Connectors → Add custom connector, then enter the URL.
- **Claude Code**: `claude mcp add --transport http open-board https://board.example.com/mcp`
- **Gemini CLI**: `{ "mcpServers": { "open-board": { "httpUrl": "https://board.example.com/mcp" } } }`
- **Cursor**: `{ "mcpServers": { "open-board": { "url": "https://board.example.com/mcp" } } }`
- **APIs**: the OpenAI Responses API (`tools: [{ type: "mcp", server_url }]`), the Anthropic Messages API (MCP connector) and Gemini SDKs (MCP sessions) can all call the same URL with a token.

Optional: `OPENBOARD_MCP_UNDO_DIR` keeps undo history across restarts. `OPENBOARD_MCP_LIBRARY_DIR` keeps each user's stars and spaces across restarts. `OPENBOARD_DEV_JWT_SECRET` (HS256) works only with `NODE_ENV=development`.

Scopes: `board:read`, `board:write`, `board:delete`, `board:script`. A token may also carry a `boards` claim that restricts it to specific board ids. What the app must implement is in [docs/app-integration.md](docs/app-integration.md).

## Security

See [docs/security.md](docs/security.md) for the threat model, the controls, and the results of the independent review.

## Development

```bash
npm test -w @open-board/mcp        # 67 tests: sandbox escapes, auth, roles, live sync (Hocuspocus and WebRTC)
npm run typecheck -w @open-board/mcp
node packages/mcp/dist/cli.js demo # stdio server with an in-memory board
```

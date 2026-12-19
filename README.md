# Lil Boardz

A free, open-source whiteboard I build in my spare time. You don't need an account, and there are no ads or paid plans. MIT licensed.

Try it at [lilboardz.com](https://lilboardz.com).

![A board with sticky notes in a frame and a small flowchart](docs/readme/hero.png)

## Why I made it

I wanted a brainstorming whiteboard I could open and share with a link without running into pricing tiers. Everything here is free. Boards live in your browser, and the whole app builds to static files you can host yourself.

## What it does

### The basics

- Infinite canvas with sticky notes, text, shapes, arrows, pen and frames.
- Arrows stick to shapes and stay attached when you move things. Straight, curved or elbow.
- Hover a shape to get dots on each side. Click one to add the next shape, already connected.
- Undo and redo, copy and paste, groups, locking, rotate and flip, snapping, minimap.
- Export PNG or SVG, or save the board as a `.openboard` file and open it later.

### Build fast from the keyboard

Select a shape and press Alt+Arrow (Option+Arrow on Mac). You get the next shape, connected, with the cursor in it. Alt+Shift+Arrow branches.

![Building a flow with Alt+Arrow](docs/readme/fast-build.gif)

Press `/` or `#` for text commands. Type `#flow Idea, Sketch, Build, Ship` and press Enter, and the boxes and arrows appear. There are also `#kanban`, `#swimlane`, `#grid`, `#table`, `#mindmap`, `#timeline`, `#matrix` and `#stickies`.

![Text command bar and the flow it builds](docs/readme/text-command.png)

Other helpers:

- Press L to connect the selected shapes in the order you clicked them.
- Tidy up or auto-lay out a messy flow from the Arrange menu.
- Click the + on a loose arrow end to drop a shape there.
- Play a flow through step by step, with arrows lighting up as it goes.
- Change any keyboard shortcut in Settings.

![A flow being played through](docs/readme/flow-playthrough.png)

### Shapes, icons and color

- About 80 built-in shapes, including flowchart and BPMN kinds, plus icon packs (UML, Kubernetes, Lucide, Tabler, brand logos). Everything is searchable.
- Full color picker with a color wheel, hex input, recent colors and an eyedropper.
- Emoji, stickers and GIFs on the board.
- Embed YouTube, Loom, Figma, Google Docs or any https page.
- Set any shape's style as the default for new ones, for your device or for the whole board.

![Shape picker](docs/readme/shapes.png)

![Color picker](docs/readme/color-picker.png)

### Themes

There are six themes: Classic, Dark, Glass, Paper (a ruled notebook with hand-drawn lines), 3D and Amorphous. A theme restyles the canvas and toolbars along with the shapes on it.

![The same board in all six themes](docs/readme/themes.gif)

### Work together

- Share the link and others join live. You see their cursors and can follow them around the board.
- Comment on any shape, @mention people, and resolve threads. An Updates panel collects comment activity across your boards.
- Session tools: timer, dot voting, quick polls, reactions, chat, a shared note, and private mode (everyone adds ideas hidden, then reveal together).
- Present frames as slides. Record the screen or take a screenshot from the presenter bar.

![A comment thread on a sticky note](docs/readme/comments.png)

### Live activities for an audience

Start a session and people join from their phones with a QR code. They don't need an account. The results show up on the board as they come in.

Activities: multiple choice, word cloud, open-ended answers, scales, ranking, 100 points, 2x2 matrix, Q&A with upvotes, pin on an image, and quizzes with a leaderboard.

![Word cloud on the board, and the phone view](docs/readme/engage-word-cloud.png)

### Version history

The board saves a version every 30 minutes while you work, and you can name versions yourself. You can browse them by day, preview one, and restore it. Restoring saves the current state first, and you can undo it.

![Version history with a preview](docs/readme/version-history.png)

### Learn it

There's a short tutorial on a practice board, with about 15 lessons of a minute each. New visitors also get a small welcome note the first time they open a board.

![Tutorial lesson list](docs/readme/tutorial.png)

## AI agents (MCP)

`packages/mcp` is an [MCP](https://modelcontextprotocol.io) server, so Claude, Cursor and other MCP clients that run a local server can read and edit boards. It can do what the app does, from shapes and comments to themes, versions and live activities. In code mode the model writes one short script instead of making dozens of tool calls. You can undo any change an AI makes.

Setup is in [packages/mcp/README.md](packages/mcp/README.md).

## How it works

- Boards are [Yjs](https://yjs.dev) documents, saved in your browser (IndexedDB). After the first load, the app works offline.
- Live sync is peer to peer over WebRTC, with an encrypted room per board. There's no server that stores your boards.
- At least one person needs the board open for others to sync. If everyone closes it, each person keeps their own copy.

## Limits

- Each board has caps on how many objects and pen points this browser loads (`MAX_RECORDS`, `MAX_TOTAL_POINTS` in `packages/schema`). A peer can still send more. It syncs and is saved, but anything over the caps isn't shown.
- The tablet layout works but is still rough. There's no native app.
- No import from other whiteboard tools yet.

## Host it yourself

It builds to static files:

```sh
npm install
npm run build
# serve apps/web/dist with any web server
```

The board app (`/app/`) won't start inside a frame from its own origin, so a page on the same site can't frame it. This stops web embeds that redirect back to the app from running it with same-origin access. To frame it, serve the app from a different origin than the page around it.

Live sync needs a signaling server, which helps browsers find each other. The default one (`wss://signal.lilboardz.com`) only accepts pages from lilboardz.com and localhost. On your own domain, deploy your own from [`apps/signaling`](apps/signaling/README.md) and build with `VITE_SIGNALING_URLS=wss://your-signal.example npm run build`.

Build settings (environment variables at build time):

- `BASE_PATH`: serve from a sub-path, for example `BASE_PATH=/whiteboard/`. Default `/`.
- `VITE_SIGNALING_URLS`: your own y-webrtc signaling servers, comma separated, `wss://` only. Default: `wss://signal.lilboardz.com` (see above). Also added to the CSP.
- `VITE_EMBED_ANY_URL=false`: web embeds open live only for built-in providers (YouTube, Vimeo, Loom, Figma, Google Docs); other links open in a new tab. Default: any https page can be embedded (sandboxed iframe).
- `VITE_GIPHY_API_KEY`: turns on GIF search (see below).

More in the [self-hosting page](https://lilboardz.com/self-hosted-whiteboard/).

## Develop

Use Node 22, the version CI uses (`.nvmrc`; `nvm use` picks it). Newer Node works too.

```sh
npm install
npm run dev
npm run typecheck && npm test && npm run build   # run before a PR
npm run e2e:version-sync   # opt-in: big version over real y-webrtc, two headless browsers (needs Playwright, see script header)
```

Layout:

- `apps/web`: landing page (`/`) and board app (`/app/`)
- `packages/schema`: record schema (zod), Y.Doc layout, themes, text commands, SVG sanitizer
- `packages/shapes`: built-in shape kinds
- `packages/mcp`: the MCP server
- `apps/signaling`: the signaling server (Cloudflare Worker) that helps browsers find each other
- `apps/web/public/packs`: bundled icon packs, built by `scripts/build-packs.ts` (see [docs/shape-packs.md](docs/shape-packs.md))

Emoji and stickers use each viewer's system emoji font. Names and keywords come from [emojibase](https://emojibase.dev) (MIT), generated by `npm run gen:emoji -w @open-board/web`. GIF search uses GIPHY and stays off unless the site is built with `VITE_GIPHY_API_KEY` (repo variable `GIPHY_API_KEY` for the Pages build). Boards store only the GIPHY media id.

## Contributing

Issues and pull requests are welcome. If you're new here, look for the "good first issue" label.

## License

[MIT](LICENSE).

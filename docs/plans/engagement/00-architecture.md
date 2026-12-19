# Audience engagement ("Engage"): shared architecture

Status: plan only. Every feature plan in this folder builds on the decisions here.
Feature plans must not contradict this file; if one needs to, change this file in the same PR and say why.

## 1. Feature list and order

| # | Plan | Depends on | Source tools |
|---|------|-----------|--------------|
| 01 | `01-engage-core-and-join.md`: session, join page, QR join card, activity framework, facilitator controls, export | none | Miro Engage "Join instructions", Mentimeter/Slido join |
| 02 | `02-multiple-choice.md` | 01 | Miro, Mentimeter, Slido |
| 03 | `03-open-ended.md` | 01 | Miro, Mentimeter, Slido "Open text"/"Ideas" |
| 04 | `04-word-cloud.md` | 01 | Miro, Mentimeter, Slido |
| 05 | `05-scales.md` | 01 | Miro "Scales", Mentimeter "Scales", Slido "Rating" |
| 06 | `06-ranking.md` | 01 | Miro, Mentimeter, Slido |
| 07 | `07-matrix-2x2.md` | 01 | Miro "2x2 matrix", Mentimeter "2 x 2 grid" |
| 08 | `08-quiz-leaderboard.md` | 01, 02 | Miro Quiz + Leaderboard, Mentimeter Quiz competition, Slido Quiz |
| 09 | `09-qa-upvotes.md` | 01 | Slido Q&A, Mentimeter Q&A |
| 10 | `10-hundred-points.md` | 01 | Mentimeter "100 points" |
| 11 | `11-pin-on-image.md` | 01 | Mentimeter "Pin on image" |

01 must merge first. 02 to 07 and 09 to 11 can run in parallel after it; they all add one member to the
same discriminated unions (`ActivityDef`, response parsers, MCP input), so expect small merge conflicts in those
union lists only. 08 starts after 02 (reuses its option UI and tally).

Out of scope for now (named so nobody re-adds them by accident): 6-digit join codes (need a server, see 3.4),
self-paced multi-activity "survey" mode, "guess the number", segmentation by an earlier answer, AI grouping.

## 2. What already exists (round 2): reuse, don't duplicate

All in `packages/schema/src/collab.ts` (`CollabDoc`) + `apps/web/src/sync/session.ts` (`BoardSession`) +
`apps/web/src/app/ui/collab/*` + MCP tools `timer`, `voting`, `poll`, `presentation`, `get_session` in
`packages/mcp/src/tools.ts`.

- `cleanText(v, max)`: use for every string from a participant.
- `Author`, the `KEY` regex (`/^[A-Za-z0-9_:-]{1,64}$/`), `randomId()`.
- Ballot pattern: one Y.Map key per voter, `${activityId}|${participantKey}`, whole JSON value, each client writes
  only its own keys, every read re-validated. Copy this exactly for responses.
- `Poll` timing pattern (`endsAt`, `closedAt`, `pollOpen(p, now)`, skew allowance, `schedulePollEnd`): reuse for
  any activity with a time limit (quiz).
- `tally()` for count-based results.
- Timer: facilitators can still run the shared timer next to any activity; don't build a second countdown UI
  except the quiz's per-question countdown.
- Presentation (frames as slides): an activity shape inside the current slide frame can be auto-sent to devices
  (01 defines the hook).
- Reactions: participants on the join page can send the existing `REACTION_EMOJIS` into the engage doc; 01 decides
  whether the board shows them.
- Existing quick `poll` (single choice, in the board doc) stays as is for board members. Multiple choice (02) is
  the audience version. Do not migrate or remove the `poll` tool.

## 3. Core decisions

### 3.1 Two docs: the board doc and a separate engage doc

The audience must not get the board link: the board id is the y-webrtc password, so anyone with it can read and
edit the whole board (`room.ts`). So each engage session gets its own Y.Doc and its own random id:

- `engageId = createBoardId()` (22 chars). Join link: `https://lilboardz.com/join/#<engageId>`.
- Room: new `engageRoomOptions(engageId)` in `packages/schema/src/room.ts` (same shape as `roomOptions`, hash
  prefix `"open-board:engage:v1:"`, room name prefix `"obe1-"`). Re-export from `apps/web/src/sync/room.ts`.
  Always `new WebrtcProvider(roomName, doc, { password, signaling })`. Never pass the id as room name.
- The board doc stores `engageId` (board members may join the engage doc; the audience never learns the board id).
- The engage doc contains only: session info, the activities that were opened, and responses. Nothing else from
  the board.

### 3.2 Where data lives

Board doc (durable, undoable, what MCP and board members see):
- New shape type `activity` in `ShapeRecord` (`packages/schema/src/index.ts`): `props = { w, h, def, results }`.
  - `def`: the activity definition (`ActivityDef`, discriminated union on `kind`). Edited on the canvas.
  - `results`: last results snapshot (`ActivityResults` for that kind, or null). Aggregated, capped.
- Collab map key `engage`: `EngageLink = { engageId, by: Author, startedAt }` or null. Outside undo scope.

Engage doc (live, participants write here):
- `doc.getMap("engage")`: `session -> EngageSession { id, title, by, startedAt, endedAt|null, current: activityId|null }`.
- `doc.getMap("activities")`: `activityId -> PublishedActivity { def, state: "open"|"closed", openedAt, closedAt|null,
  hideResults, revision }`. `revision` increments on reset; responses carry it, older ones are ignored.
- `doc.getMap("responses")`: `${activityId}|${participantKey}` -> `ResponseEnvelope { rev, at, name?, color?, data }`.
  `data` is validated by the kind's zod schema. `name` is omitted when the activity is anonymous.
  Kinds with many items per participant (open-ended, Q&A) use `${activityId}|${participantKey}|${itemId}` keys
  (cap items per participant); Q&A upvotes use `${activityId}|up|${questionId}|${participantKey}`.
- `doc.getArray("reactions")`: same `Reaction` schema and cap as the board.
- Awareness: participant count and "answered" indicators only. No cursors.

Bridge (runs in any board member's tab that has the session open, i.e. a facilitator):
- Board -> engage: on "Start" copy `def` into `activities` (publish). Edits while open republish.
- Engage -> board: compute `results` from responses and write them into the shape's `props.results`, throttled
  (1 per second while open; once more on close). Deterministic output, so two facilitators writing is harmless (LWW).
- Results snapshots are capped (each plan states its cap) so the board record stays small.

### 3.3 Activity framework (01 builds, others plug in)

One registry entry per kind, shared by web, join page and MCP (`packages/schema/src/engage/<kind>.ts`):

```ts
interface ActivityKind<D, R, S> {
  kind: string;                       // "choice" | "open" | "wordcloud" | "scale" | "ranking" | "matrix" | "quiz" | "qa" | "points" | "pin"
  def: z.ZodType<D>;                  // definition schema (settings included)
  response: z.ZodType<R>;             // one participant's data
  results: z.ZodType<S>;              // aggregated snapshot written to the board
  defaults(): D;
  aggregate(def: D, responses: Array<{ key: string; env: ResponseEnvelope<R> }>): S;  // pure, tested
  exportRows(def: D, results: S): Array<{ text: string; color?: Color }>;               // for stickies / CSV
}
```

Common settings in every def: `title` (question), `anonymous` (default true), `hideResults` (presenter toggle,
lives in the published activity), `presenterCanAnswer` (default false), `maxPerPerson` where it applies.

Common facilitator controls (01): Start (publish + send to devices), Stop, Hide/Show results, Reset (only when
stopped; bumps `revision`), Edit (draft or stopped), Export to stickies (in a new frame next to the card) and CSV
download. Duplicate works through normal copy/paste of the shape.

### 3.4 Join flow (mobile first)

- New Vite entry `apps/web/join/index.html` -> `src/join/main.tsx`. Must not import `src/app/engine` or the canvas
  bundle (add a test that checks the built join chunk graph, like the landing-page rule).
- Steps: open link or scan QR -> name screen (skip when every open activity is anonymous; name stored in
  localStorage) -> "Waiting for the host" -> current activity -> submit -> "Sent" + results when not hidden ->
  next activity arrives live.
- Participant key: random per browser per engage id (`localStorage`), `KEY` regex. Not linked to board identity.
- Join codes: none. A short numeric code would need a lookup server and is brute-forceable on public signaling.
  QR + link only. A self-hosted Hocuspocus code lookup can come later.
- Large touch targets (44 px), works at 320 px wide, no hover-only UI, respects `prefers-reduced-motion`,
  keyboard and screen reader usable. Offline: queue the submit and show "will send when back online".
- QR rendering: small MIT lib (`uqr` or `qrcode-generator`, check license and size), output built with DOM/SVG
  APIs, never `innerHTML`. No new CSP origins needed.

### 3.5 Scale and abuse

- y-webrtc re-broadcasts every update (gossip), so a mesh capped at `maxConns` (20 to 35) still reaches everyone.
  Target: 100 participants per session; read caps `MAX_RESPONDENTS = 200` per activity, `MAX_ACTIVITIES = 50`.
- Participants can technically overwrite any key (no auth in P2P). Treat as courtesy, like ballots: validate every
  read, ignore malformed data, cap sizes, strip control/bidi chars, never render as HTML.
- "Anonymous" means no name is written; the random participant key is still in the doc. Say this in the UI help.

### 3.6 MCP parity (required by project rules)

01 adds, in `packages/mcp/src/tools.ts`, with tests in `packages/mcp/test/engage.test.ts`:
- `engage_session`: start (returns join URL), end, status (participants, current activity).
- `create_activity`: kind + def (discriminated input built from the registry) + optional x, y, frameId.
- `activity`: start | stop | hide_results | show_results | reset | export_stickies, by shape id.
- `respond_activity`: answer as a participant (for agents running demos/tests), validated by the kind's schema.
- `get_activity_results`: def + results (+ raw responses when not anonymous, capped, marked untrusted).
Each feature plan adds its kind to these unions and adds tests. The MCP backend opens the engage doc with the
same backend as boards, keyed by `engageId`, through `engageRoomOptions`.

### 3.7 Tests every feature must ship

- Schema: zod defs/responses accept good and reject bad input (caps, control chars, bad indexes);
  `aggregate()` unit tests incl. stale `rev`, duplicate keys, respondent cap, deleted items.
- Two-doc sync: board doc + engage doc + 3 participant docs wired with `Y.applyUpdate` (no network); check
  publish, respond, results snapshot, hide, reset.
- Join page (jsdom + React Testing Library): renders the kind, validates, submits, shows sent state.
- Web canvas: card renders (render tests pattern in `engine/render.test.ts`), controls work.
- MCP: create, start, respond, results, reset, export via in-memory client (`test/collab.test.ts` pattern).
- Before PR: `npm run typecheck && npm test && npm run build`.

## 4. Rules (from CLAUDE.md) that bite here

- Product name only via `APP_NAME`. Never "miro" in names, ids, files, assets or copy (plan file names describe
  features generically for this reason).
- No `innerHTML`, no inline scripts, no eval. Links from participants are plain text (never linkified) unless they
  go through `safeLinkHref()`.
- Validate remote records with `parseRecord`; the new `activity` shape must go through it.
- Board caps (`MAX_RECORDS`, `MAX_TOTAL_POINTS`) apply to exported stickies.
- No GPL/AGPL/BUSL deps.

## 5. Resolutions after the feature plans (binding; overrides sections 1 to 4 where they differ)

The feature plans were written in parallel and each proposed changes to this file. Decided here so
executors don't have to:

1. **Plan 01's section 12 is accepted in full**: top-level record field `results` (snapshot envelope) instead
   of `props.results`; `EngageLink.sessionId`; `EngageSession.reactions`; new `joincard` shape; unknown kinds
   stored not dropped; closed means frozen; `createRoot` + `act` tests (no React Testing Library);
   `ActivityKind` gains `label`, `keys`, `maxItems?`, `canChange`, `examples`; `maxConns` host 64 /
   participant 8-11 / agent 10; QR via `lean-qr`.
2. **Stale revisions**: the core reader (`EngageDoc.collect`) drops stale `rev`, malformed envelopes and
   applies the respondent cap deterministically (sorted by key) **before** `aggregate`. Signature becomes
   `aggregate(def, entries, ctx: { revision, closedAt, full?: boolean })`. Every entry carries its key suffix
   (for multi-item kinds). Kinds test stale rev through `collect`.
3. **Edits while answers exist**: each kind declares `liveFields: (keyof Def)[]` (safe to edit while open;
   republished at once). Any other edit needs Stop + Reset. Replaces the contradiction between 3.2 and 3.3.
4. **Optional registry hooks** (01 declares the slots and calls them where they exist; the plan that needs a
   hook implements its logic):
   - `toPublic(def)`: redact before publishing (quiz correct answers, pin correct area). With
     `PublishedActivity.revealed` and an `activity` action `reveal`. (08, 11)
   - `kindAction`: kind-specific facilitator ops (hide/merge words, hide answer, Q&A approve/answer/highlight,
     pin display). MCP: `activity` action `kind_op` with `{ op, ...payload }` validated by the kind's zod
     schema. Facilitator state lives under the reserved key prefix `${activityId}|mod|...` in `responses`.
     (03, 04, 09, 11)
   - `exportPlan(def, results)`: positioned export (2x2 frame); falls back to `exportRows`. `csvRows` optional. (07, 05)
   - `input` / `fromInput`: MCP accepts plain texts, kind generates stable item ids. (06, 07, 10)
   - `check(def, data)`: def-aware response validation (budget, option count). Used by join page, MCP, aggregate. (10, 02)
   - `stamp` (bridge arrival time) and `derive` (results computed from other activities, for `leaderboard`). (08)
5. **Background activities**: an activity may set `background: true` (Q&A only for now). It stays open while
   other activities run; still one *foreground* activity on devices at a time. Phones show background
   activities as a tab. The bridge keeps aggregating moderation for background and closed Q&A. (09)
6. **Media**: pin-on-image adds media maps (`engageMedia` in the board doc, `media` in the engage doc), JPEG
   max 1280 px. Plan 11's step 0 spike (does a 150 KB doc sync over y-webrtc) decides 150 KB vs 48 KB cap.
7. **MCP parity**: per CLAUDE.md, engage features go into `BoardApi`, MCP tools **and** script typings. 01 adds
   the engage methods to `BoardApi` and the `run_board_script` typings; each kind adds its members there too.
8. **Integrity**: courtesy-level for v1 (anyone with the join link and dev tools can disturb a session). Help
   text says so. Signed responses are a later plan.
9. **Scale**: document a soft limit of about 50 people on public signaling; no TURN relay in v1, with a clear
   "can't reach this session" screen.
10. **Product-owner questions**: each plan's section 11 lists them with a recommendation. Executors use the
    recommendation unless the owner answered otherwise in the project thread.

## 6. As built in 01 (reference for plans 02 to 11)

Where 01's code differs in detail from the text above, the code wins. Signatures:

- `ActivityKind` (`packages/schema/src/engage/registry.ts`): required `kind`, `label`, `def`, `response`,
  `results`, `keys`, `canChange`, `liveFields`, `defaults`, `aggregate`, `exportRows`, `examples`; optional
  `maxItems`, `toPublic`, `kindAction` (`{ schema, apply(ctx, payload) }`, ctx has `setMod/getMod`),
  `exportPlan`, `csvRows`, `input`/`fromInput`, `check`, `stamp`, `derive`, `background`, `reservedKeys`.
- `aggregate(def, entries, ctx)` with `ctx = { revision, state, closedAt, revealed, sessionId, extra, full? }`.
  `entries` are already filtered by `collect` (stale rev, malformed, caps, `check`). `ctx.extra` holds raw values
  under reserved first key segments (`mod` always, plus the kind's `reservedKeys`), sorted by key; kinds validate them.
- `PublishedActivity.revealed` (default false). `EngageDoc.setRevealed`, `kindAction`, `setMod/getMod`,
  `setCurrent`. `EngageDoc.snapshot(id, { def, peers })`: kinds with `toPublic` aggregate from the board def.
- Bridge: `syncDefs`, `enforceOneOpen` (background activities exempt), `nextSnapshot`, `bridgeOnce`,
  `planExport` (uses `exportPlan` or the sticky grid), `activityCsv` (uses `csvRows` or `item,value`).
- Registries to append to (one line each): `packages/schema/src/engage/kinds.ts`,
  `apps/web/src/engage/kinds/join.ts`, `canvas.ts`, `editor.ts`.
- Test helpers: `createRig` and `kindContract` (`@open-board/schema/engage/testing`), `mountJoin`
  (`apps/web/src/join/testing.tsx`), `runKindContract` (`packages/mcp/test/engage-harness.ts`),
  `render/click/type` (`apps/web/src/test/render.tsx`).

# 01. Engage core and join flow

Status: plan only. Builds on `00-architecture.md` (binding). Differences from 00 are listed in section 12
("Proposed changes to 00"); apply them to 00 in the same PR as the first commit of this plan.

Reading order for the engineer: 1, 4, 5, 7, then the rest. Plans 02 to 11 read section 13 (checklist) first.

Terms: *host* = a board member whose tab has joined the engage doc and runs the bridge. *Participant* = someone
on the join page (or a board member answering through the participant panel). *Card* = the `activity` shape.

---

## 1. Summary and user stories

01 ships the framework every activity kind plugs into, with no real kind yet:

- Engage session start/end. The board doc stores a link to a separate engage doc with its own random id.
- `activity` shape: a card on the canvas (draft, open, closed, hidden states; resizable) with HTML overlay
  controls. `joincard` shape: "Join instructions" card with QR and link.
- Kind registry (`ActivityKind`), shared envelope and settings types, generic aggregation, the bridge.
- Join page at `/join/#<engageId>` (new Vite entry): name, waiting, activity host, sent, results, offline, reactions.
- Facilitator controls: Start (send to devices), Stop, Hide/Show results, Reset, Edit, Export to stickies, CSV.
- Presentation hook, board member as participant, participant count.
- MCP tools `engage_session`, `create_activity`, `activity`, `respond_activity`, `get_activity_results`.
- A no-op `test` kind, registered only in tests (and in `vite dev`), that proves the framework end to end.

Without a kind from 02 to 11, end users can start a session, show the join card, see people join and send
reactions. The "Add activity" list is empty in production until 02 merges. That is expected.

User stories:

| Who | Story |
|-----|-------|
| Facilitator | I add a join card and activity cards to my board before the meeting. In the meeting I press Start on a card; it appears on everyone's phone. I watch answers arrive on the card, hide them while people think, stop, and export the answers to stickies. |
| Facilitator | I present frames as slides. When I reach a slide with an activity, it starts by itself. |
| Participant | I scan a QR code with my phone. No account, no app. I type a name only if the host asks for names. I answer, see "Sent", and the next question arrives by itself. |
| Participant | My train enters a tunnel. My answer is kept and sent when I am back online. |
| Board viewer | I have the board open but I am not hosting. I see each card's live state and results, and I can answer from the board without picking up my phone. |
| AI agent (MCP) | I create activities, start a session, hand the join link to the user, read results, and export them to stickies. In demos and tests I can answer as a participant. |

---

## 2. Research

### 2.1 What competitors do

Miro Engage (help article, fetched 2026-12):
- "Join instructions" widget with a QR code and a 6-digit session code entered at a short URL. Only setting:
  "Hide QR code". No account or app for participants; they enter a name. Board collaborators can answer on
  the canvas.
- Activity context menu: Start/Stop, "Start activity & send to devices", "Hide responses" (toggle), Edit
  ("Finish editing"), Reset (only when stopped; clears responses, keeps type and settings), Export (to
  sticky notes or a table).
- States: not started, started, stopped. Votes can be changed until the activity stops.
- Per kind settings repeat: "Anonymous votes/answers", "Hide incoming answers", "Presenter can answer"
  (default off), "Limit answers per person".
- Slides: a "Join us" slide; starting a presentation starts the session; activities sit on slides.
- Limits in the docs: 2,000 participants per session, 50 per activity (not reconciled). Paid plans only.

Mentimeter (help center):
- Three ways in: participation link, QR code, temporary numeric join code typed at a short domain.
- Joining instructions bar per slide; can be hidden; hotkey `i` toggles the QR while presenting.
- Presentation menu: "Hide responses", "Turn off responding", "Clear results", "Show or hide joining
  instructions", countdown timer. Lower right corner shows responses versus joined participants.
- Presenter participation button (presenter answers from the same screen).

Slido (community help):
- QR code and event code in Present mode; QR can be switched off per event; QR can be downloaded ahead.
- Participant privacy has four modes: anonymous by default, always anonymous, named by default, always
  require a name. The name prompt appears at join only in the two named modes. Names can be changed later.
- Free plan: 100 participants per event (cumulative). Slightly exceeding is tolerated; a host banner shows.

### 2.2 What we copy

- QR + link join, no account, name only when needed (Slido's "anonymous by default").
- The control set and wording: Start, Stop, Hide results, Reset (only when stopped), Edit, Export.
- "Hide QR code" as the join card's only setting. A full-screen join view for the projector (Mentimeter's bar).
- "Presenter can answer" default off. Board members can answer on the board.
- "n answers" counter on the card; "n joined" on the join card.
- Activities on slide frames start when the slide is shown.
- 100 participants as the target, with a soft cap (read caps, not a join block).

### 2.3 What we skip, and why

- Numeric join codes: need a lookup server and are guessable on public signaling (00, 3.4).
- Accounts, plan gates, admin settings: the product is free and has no accounts.
- Export to a table: we have no table shape. CSV download covers it.
- Per-slide joining bar, remote control app, participant avatars, locale picker: not needed for v1.
- AI clustering or summaries: out of scope (00, section 1). MCP agents can read results and do it themselves.
- Self-paced surveys, segmentation: out of scope (00, section 1).

Sources:
- https://help.miro.com/hc/en-us/articles/31128769674130-Engage-activities
- https://help.mentimeter.com/en/articles/410537-how-to-vote
- https://help.mentimeter.com/en/articles/422273-hide-joining-instructions
- https://help.mentimeter.com/en/articles/375448-this-is-the-presentation-view
- https://community.slido.com/setting-up-a-slido-82/use-slido-with-a-qr-code-529
- https://community.slido.com/security-basics-224/participant-privacy-choose-anonymous-or-named-participation-1609
- https://community.slido.com/the-basics-205/how-many-participants-can-ask-questions-or-vote-in-polls-553
- y-webrtc 10.3.0 source (`src/y-webrtc.js`), read from the npm tarball. Findings in 9.2.
- https://gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/snowflake-webext/-/issues/71
  (Chromium's 500 RTCPeerConnection limit; the report says closing connections did not free the budget).
- npm registry metadata for the QR libraries (2.4).

### 2.4 QR library

Checked on the npm registry on 2026-12-05 (license, dependencies, size from the published tarball):

| Package | License | Deps | Size | Last publish | Notes |
|---------|---------|------|------|--------------|-------|
| `lean-qr` 2.7.4 | MIT | 0 | 6.9 KB min, 3.6 KB gzip | 2026-09 | ESM + types. `generate(text).get(x, y)`, `.size`. One maintainer, steady releases since 2021. |
| `uqr` 0.1.3 | MIT | 0 | 27 KB unminified, 7.8 KB gzip | 2026-04 | ESM + types. `encode(text).data` (boolean matrix). Port of Nayuki's generator. Pre-1.0. |
| `qrcode-generator` 2.0.4 | MIT | 0 | 555 KB unpacked (several builds) | 2025-08 | Older API, bigger. |
| `qrcode` 1.5.4 | MIT | 3 (`pngjs`, `yargs`, `dijkstrajs`) | 135 KB unpacked | 2024-08 | Node-oriented deps. Skip. |
| `qr` 0.7.2 | MIT OR Apache-2.0 | 0 | 539 KB unpacked | 2026-09 | Also a decoder. More than we need. |
| `qrcode.react` 4.2.0 | ISC | 0 | 115 KB unpacked | 2024-12 | React component only; we also draw on the canvas. Skip. |

Recommendation: **`lean-qr`**. Smallest, MIT, no dependencies, typed, recently released, and it returns a
module matrix, which is all we use (we draw the modules ourselves on the canvas and as one SVG `<path>`).
Fallback if it causes trouble: `uqr` (same usage shape). Both pass `scripts/check-licenses.mjs`.
We use only `generate()` and `correction`; never the library's DOM or string renderers.

---

## 3. UX spec

All copy below is final unless marked. No em dashes in copy. Product name only through `APP_NAME`.

### 3.1 Entry points in the app

- Collab menu (`CollabBar.tsx`, `CollabMenu`): new item "Engage" opens the Engage side panel (`Panel = "engage"`).
- Engage panel, no session:
  - Text: "Run live activities with people on their phones. They join with a QR code or a link. No account needed."
  - Button "Start session" (primary). Buttons "Add join card", "Add activity" (menu of registered kinds;
    when the registry is empty the menu shows "No activity types yet.").
- Engage panel, session live:
  - Header: "Session is live" + "N joined" (live, host only; other board members see no count).
  - Small QR (160 px) + link in a read-only field + "Copy link" (toast "Link copied").
  - "Show join screen" (opens the full-screen join view, 3.4).
  - Activities on this board: list of cards (title, kind label, state pill); click zooms to the card.
  - Settings: checkbox "Audience reactions" (default on); checkbox "Start activities when their slide
    is shown" (default on, stored per browser).
  - "End session" (danger). Confirm: "End the session? Everyone on the join page is disconnected. Results
    stay on the board." Buttons "End session" / "Cancel".
  - When the session link exists but no host is present (see 5.2): "The host is away." + button "Take over".
- Pressing Start on a card with no session starts a session first (no extra dialog) and opens the Engage panel.

### 3.2 Activity card on the canvas

Shape type `activity`. Drawn on the canvas (so zoom, PNG and SVG export work). Not rotatable. Resizable.

- Default size 480 x 360. Minimum 280 x 200 (clamped while resizing). Maximum from the schema (`dim`).
- Look: rounded rectangle using the active theme's geo surface (`fillSurface`, `ACTIVE_THEME.geo`), fill
  `PALETTE.white.semi`, border `OUTLINE`, text `INK`, accent `ACCENT`. No hardcoded hex values. Radius 16.
- Layout, top to bottom, padding 20:
  1. Header row: kind label (from the UI registry, 12 px, uppercase) left; state pill right.
  2. Title (the question): bold, auto-fit between 14 and 28 px, max 3 lines, ellipsis after that.
  3. Body: the kind's results drawing (`drawCard`), or a placeholder (table below).
  4. Footer (12 px): answers counter left; hint right.
- When the card is narrower than 120 screen px, draw only the surface, the kind label and the pill (LOD).

| State | When | Pill | Body | Footer |
|-------|------|------|------|--------|
| Draft | `results` is null | "Draft" (grey) | kind's preview of the empty chart (`drawCard` with `data = null`) | "Not started" |
| Open | snapshot `state = "open"` and it belongs to the live session | "Live" (accent, dot) | kind's chart | "N answers" |
| Hidden | open or closed, and `hidden = true` | "Live" or "Closed" + eye-off glyph | centered text "Results hidden" | "N answers" |
| Closed | snapshot `state = "closed"`, or `open` from a session that is no longer live | "Closed" (grey) | kind's chart | "N answers" |
| Unknown kind | `def.kind` not in this client's registry | "Update needed" | "This activity needs a newer version of the app." | empty |

"N answers" uses `respondents` from the snapshot: "No answers yet", "1 answer", "12 answers".
Reset returns the card to Draft (snapshot becomes null).

Editing rules:
- Double click on a draft or closed card opens the editor. On an open card it shows the toast "Stop the
  activity to edit it."
- Delete, move, resize, copy, lock and frame membership work like any shape. A pasted or duplicated card
  starts as Draft (its `results` field is dropped).
- The style bar and context bar show only the common section (lock, order, delete) for `activity` and
  `joincard`.

### 3.3 Overlay controls (HTML)

`ActivityOverlay` renders real buttons positioned over each visible activity card (follows the camera via
`editor.subscribeCamera`; at most 12 overlays, the selected card first; hidden when the card is under 220
screen px wide, and during a drag). The bar sits at the bottom edge inside the card.

| Card state | Primary button | Secondary | Menu ("More", `aria-haspopup="menu"`) |
|------------|----------------|-----------|----------------------------------------|
| Draft | "Start" | "Edit" | Edit, Duplicate, Delete |
| Open | "Stop" | "Hide results" / "Show results" (pressed state) | Answer here, Download CSV |
| Closed | "Reopen" | "Hide results" / "Show results" | Edit, Reset, Export to stickies, Download CSV, Answer here (disabled) |

- "Start" on a card whose results come from an earlier session: confirm "Start again? The current results
  on this card are cleared." Buttons "Start and clear" / "Cancel".
- "Reset": confirm "Clear all answers? This cannot be undone." Buttons "Clear answers" / "Cancel".
- "Answer here" opens the participant panel (3.6). Shown to every board member; for the person who started
  the session it is shown only when the activity's "Presenter can answer" is on.
- Buttons have `aria-label`s that include the title, for example "Start activity: Which option do we pick?".
- A visually hidden `role="status"` region per open card announces the answers counter, at most every 5 s.
- While presenting, the overlay of activities inside the current slide frame stays visible without selection.
- Starting one activity stops any other open activity (one activity on devices at a time, see 5.4).

### 3.4 Join card and full-screen join view

Shape type `joincard`. Default 360 x 420, minimum 200 x 200, not rotatable, resizable.

- Session live: title "Join in" (20 px bold); QR code (square, as large as fits, white quiet zone of 4
  modules, always black on white for scanners, whatever the theme); below it the link without scheme
  (`lilboardz.com/join/#...`, middle-ellipsized to fit, monospace 12 px); footer "N joined" on host tabs,
  nothing on other tabs.
- `hideQr = true`: no QR; the link is shown larger with the line "Open this link to join". (The link is
  long because there is no join code; it is meant for copy and paste into a meeting chat.)
- No session: QR area shows a dashed placeholder and "Start a session to show the join code."
- Overlay buttons: no session: "Start session". Live: "Copy link", "Full screen"; menu: "Hide QR code"
  (checkbox item), "End session".
- QR content: `${location.origin}${BASE_PATH}join/#${engageId}`. Error correction M. With the production
  origin that is 49 bytes, QR version 4 (33 x 33 modules).
- The card does not store the engage id. It reads the live link from the board's collab map at draw time,
  so the same card works for every future session.

Full-screen join view (`JoinFullscreen`, a modal overlay in the app, not a shape):
- Opens from the join card, the Engage panel, and a "Join" button in the presenter bar. `Esc`, click on the
  backdrop, or the "Close" button closes it. Focus is trapped while open and returns to the opener.
- Content: heading "Join in"; QR at `min(60vh, 60vw)`; the full link at 24 px with "Copy link"; "N joined".
- Background `var(--ob-panel)`, text `var(--ob-ink)`; the QR keeps its white tile.

### 3.5 Activity editor

Side panel (same shell as the other session panels), title "Edit activity". Changes apply as the user
types (one undo step per field commit, same as other shape edits); "Done" closes the panel.

Common fields (rendered by 01 for every kind, in this order):

| Field | Control | Default | Limits and validation |
|-------|---------|---------|------------------------|
| Question | textarea, 3 rows | "" | 1 to `MAX_ACTIVITY_TITLE` (200) code points after `cleanText`. Empty: inline error "Add a question", and Start is disabled. |
| (kind fields) | the kind's `Editor` component | kind `defaults()` | kind's own |
| Anonymous answers | checkbox | on | Help text: "Names are not saved with answers. Each device still has a random id in the session data." |
| Hide results until I show them | checkbox | off | Initial value of the live Hide/Show toggle. |
| I can answer too | checkbox | off | Maps to `presenterCanAnswer`. |

When the card is closed and has answers, the editor shows: "This activity has answers. Changes to the
question do not change answers already given. Reset to start clean."

### 3.6 Board member as participant

- "Answer here" opens `ParticipantPanel` (side panel, lazy chunk) that renders the same `ActivityHost` as
  the join page, connected to the engage doc as a participant.
- Name: prefilled from the board user name (editable there, not on the board). Participant key: the normal
  random per-browser key for this engage id, not the board user key (00, 3.4).
- The panel follows the session's current activity, like a phone.

### 3.7 Join page, step by step (mobile first)

URL `/join/#<engageId>`. One column, max width 480 px, centered. Every screen has one `<h1>`.

| # | Screen | Shown when | Content |
|---|--------|-----------|---------|
| J0 | Bad link | hash missing or not a valid id | h1 "This join link is not valid". Text "Ask the host for a new link, or scan the QR code again." |
| J1 | Connecting | valid id, session not yet received | Spinner, h1 "Connecting". After 8 s add: "Still looking for the session. Check your connection." |
| J2 | Cannot connect | 20 s without session data | h1 "Can't reach this session". Text "The host may have ended it, or your network blocks direct connections. Try another network (for example mobile data instead of office Wi-Fi) and try again." Button "Try again" (reconnects). |
| J3 | Name | the current activity is not anonymous and no name is stored | h1 "What's your name?". Input (label "Name", `autocomplete="nickname"`, `maxlength=32`, `enterkeyhint="done"`). Help "The host sees this name next to your answers." Button "Continue". Error "Enter a name". |
| J4 | Waiting | session live, `current` is null | h1 "You're in". Text "Waiting for the host to start an activity." Reactions bar. |
| J5 | Activity | current activity open, not yet answered (or editing) | h1 = question. Kind's `Participant` component. Line "Your answer is anonymous." or "Answering as NAME" (link "Change"). Button "Send" (disabled until the kind reports a valid value). |
| J6 | Sent | my response for the current revision exists | Check mark, h1 "Sent". If the kind allows changes and the activity is open: button "Change answer". Then results if not hidden (kind's `ParticipantResults`, or nothing when the kind has none), else "The host will show the results." Reactions bar. |
| J7 | Closed | current activity closed | h1 = question. Line "This activity is closed." Results if not hidden. |
| J8 | Ended | session `endedAt` set | h1 "This session has ended". Text "Thanks for joining." |

Banners (top, `role="status"`):
- Offline (`navigator.onLine === false` or no peers for 5 s): "You're offline. Your answer is saved and
  will be sent when you're back online." On J5 the Send button stays enabled.
- Host away (host not seen for 20 s, see 5.6): "Waiting for the host to come back."
- Reset while on J5/J6: toast "The host restarted this activity. Please answer again." and go to J5.
- Answer written offline, activity closed before reconnect: on J7 add "This activity closed while you
  were offline. Your answer may not be counted."

Header on J4 to J7: session title (or `APP_NAME`), and a round button with the participant's initials
(or a person glyph) that opens "Your name" (same form as J3, plus "Remove name").

Reactions bar: the six `REACTION_EMOJIS` as 44 px buttons, `aria-label` from `collab/labels.ts`. Hidden
when the session's `reactions` flag is off. Rate limit 6 per 3 s per device (same as the board).

Rules:
- A kind component never writes to the doc. It calls `onChange(value | null)`; the host component owns Send.
- After Send the value is written at once to the local doc (which persists in IndexedDB); "Sent" shows
  immediately. This is the offline queue: Yjs delivers the update when a peer is reachable.
- Reload at any point returns to the right screen (state is derived from the doc and local storage).

### 3.8 Accessibility

Join page:
- Touch targets at least 44 x 44 px; layout works at 320 px width; inputs use 16 px font (no iOS zoom).
- On every screen change, focus moves to the `<h1>` (`tabIndex={-1}`); one `aria-live="polite"` region
  announces state changes ("Sent", "Activity closed").
- Everything works with the keyboard; visible focus ring; no hover-only UI; labels on every input.
- `prefers-reduced-motion: reduce` removes the spinner rotation and reaction animation.
- Contrast: text and controls meet WCAG AA (4.5:1 text, 3:1 UI) in light and dark.
- `<html lang="en">`, `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`,
  safe-area padding.

App:
- Overlay controls are native buttons in DOM order after the canvas; menus follow the existing `MenuList`.
- Card text is drawn on canvas, so every card state is mirrored in the Engage panel list (title, kind,
  state, answers), which is the screen reader path.
- Dialogs: focus trap, `Esc`, focus return.

### 3.9 Theming

- Canvas cards use theme tokens only (3.2). Tests draw the cards under every theme in `THEMES`.
- App overlays and panels use `--ob-*` CSS variables only (extend the rule in `collab/theme.test.ts` with
  the new `.ob-engage*` selectors).
- Join page: its own small stylesheet with the same `--ob-*` variable names, light and dark sets chosen by
  `prefers-color-scheme`. It does not load board themes (the audience gets no board data).

---

## 4. Data model

All constants are exported from `packages/schema/src/engage/constants.ts`.

```ts
export const ENGAGE_MAP = "engage";            // engage doc: session info
export const ACTIVITIES_MAP = "activities";    // engage doc: published activities
export const RESPONSES_MAP = "responses";      // engage doc: responses
// reactions: REACTIONS_ARRAY ("reactions") from collab.ts, same schema and MAX_REACTIONS cap

export const MAX_ACTIVITY_TITLE = 200;
export const MAX_SESSION_TITLE = 80;
export const MAX_PARTICIPANT_NAME = 32;        // same as MAX_USER_NAME
export const MAX_ACTIVITIES = 50;              // published activities read per session
export const MAX_RESPONDENTS = 200;            // participants counted per activity
export const MAX_ITEMS_PER_PARTICIPANT = 20;   // upper bound for multi-item kinds
export const MAX_RESPONSE_BYTES = 4096;        // JSON length of one envelope
export const MAX_DEF_BYTES = 16_384;           // JSON length of a def
export const MAX_RESULTS_BYTES = 65_536;       // JSON length of snapshot.data
export const MAX_RESPONSE_KEYS_READ = 50_000;  // safety stop when scanning the responses map
export const MAX_REVISION = 1_000_000;
export const MAX_ENGAGE_DOC_BYTES = 5_000_000; // host warns above this
export const MAX_EXPORT_STICKIES = 200;
export const BRIDGE_INTERVAL_MS = 1000;
export const CLOSE_SETTLE_MS = 400;            // wait before the final snapshot after close
export const KIND_RE = /^[a-z][a-z0-9]{1,23}$/;
export const ACTIVITY_MIN_W = 280, ACTIVITY_MIN_H = 200;
export const JOINCARD_MIN = 200;
```

### 4.1 Shared types (`packages/schema/src/engage/types.ts`, no yjs import)

```ts
const key = z.string().regex(KEY);               // KEY from ./text (moved out of collab.ts, see 7.1)
const time = z.number().int().min(0).max(8.64e15);

/** Fields every def has. Kinds extend this object. */
export const CommonDef = z.object({
  title: z.string().min(1).max(MAX_ACTIVITY_TITLE),
  anonymous: z.boolean().default(true),
  hideResults: z.boolean().default(false),       // initial value of the live toggle
  presenterCanAnswer: z.boolean().default(false),
});
export type CommonDef = z.infer<typeof CommonDef>;

/** One participant's stored value. `data` is checked by the kind's `response` schema. */
export const ResponseEnvelope = z.object({
  rev: z.number().int().min(0).max(MAX_REVISION),
  at: time,                                       // participant clock: ordering only, never trusted
  name: z.string().min(1).max(MAX_PARTICIPANT_NAME).optional(),
  color: z.string().regex(HEX).optional(),
  data: z.unknown(),
});
export interface ResponseEnvelope<R = unknown> { rev: number; at: number; name?: string; color?: string; data: R }

export const EngageSession = z.object({
  id: key,                                        // session id (not the engage id)
  title: z.string().max(MAX_SESSION_TITLE),
  by: Author,
  startedAt: time,
  endedAt: time.nullable(),
  current: ShapeIdRef.nullable(),                 // activity on devices
  reactions: z.boolean().default(true),
});

export const PublishedActivity = z.object({
  def: z.unknown(),                               // checked with parseDef()
  state: z.enum(["open", "closed"]),
  openedAt: time,
  closedAt: time.nullable(),
  hideResults: z.boolean(),
  revision: z.number().int().min(0).max(MAX_REVISION),
});

/** What the bridge writes to the board record (`results` field of the activity shape). */
export const ActivitySnapshot = z.object({
  session: key,                                   // EngageSession.id the numbers came from
  rev: z.number().int().min(0).max(MAX_REVISION),
  state: z.enum(["open", "closed"]),
  hidden: z.boolean(),
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  data: z.unknown(),                              // kind's `results` schema, or null
});

/** Board doc, collab map key "engage". */
export const EngageLink = z.object({
  engageId: z.string().regex(BOARD_ID_RE),
  sessionId: key,
  by: Author,
  startedAt: time,
});
```

Activity ids: the activity's id in the engage doc is the shape id (`ShapeIdRef`). Shape ids are random and
say nothing about the board. Participant keys: `randomId()` (16 chars), must match `KEY` and so never
contain `|`.

### 4.2 Registry (`packages/schema/src/engage/registry.ts`, no yjs import)

```ts
export interface ExportRow { text: string; color?: Color; value?: number }

export interface ActivityKind<D extends CommonDef & { kind: string } = any, R = any, S = any> {
  kind: string;                                   // KIND_RE; equals the literal in def.kind
  label: string;                                  // "Multiple choice" (UI and MCP descriptions)
  def: z.ZodObject<any>;                          // CommonDef.extend({ kind: z.literal(...), ... })
  response: z.ZodType<R>;
  results: z.ZodType<S>;
  /** "single": key `${activityId}|${participantKey}`. "multi": `...|${participantKey}|${itemId}`. */
  keys: "single" | "multi";
  /** multi only: items one participant may have (<= MAX_ITEMS_PER_PARTICIPANT). */
  maxItems?(def: D): number;
  /** May a participant replace their answer while the activity is open? */
  canChange: boolean;
  defaults(): D;
  aggregate(def: D, responses: Array<{ key: string; env: ResponseEnvelope<R> }>): S;   // pure
  exportRows(def: D, results: S): ExportRow[];                                          // pure
  /** Small valid examples; used by the MCP tool description and by the contract tests. */
  examples: { def: D; responses: R[] };
}

export function registerKind(k: ActivityKind): () => void;   // returns unregister; throws on duplicate
export function getKind(kind: unknown): ActivityKind | undefined;
export function listKinds(): ActivityKind[];                 // registration order

/** A def this client understands, parsed (defaults applied), or null. */
export function parseDef(v: unknown): (CommonDef & { kind: string }) | null;
/** Loose check used by the record schema: known kind and valid, or unknown kind within MAX_DEF_BYTES. */
export function isStorableDef(v: unknown): boolean;
/** Snapshot data for a def: parsed by the kind, or null. */
export function parseResults(def: unknown, data: unknown): unknown | null;
```

- `packages/schema/src/engage/kinds.ts` registers the production kinds at import time. In 01 it registers
  nothing. Plans 02 to 11 each add one import and one `registerKind` call there.
- `packages/schema/src/engage/testkind.ts` exports `testKind` and does not register itself.

Test kind (also the reference implementation for plan authors):

```ts
export const TEST_OPTIONS = 3;
export const TestDef = CommonDef.extend({ kind: z.literal("test") });
export const TestResponse = z.object({ pick: z.number().int().min(0).max(TEST_OPTIONS - 1) });
export const TestResults = z.object({ counts: z.array(z.number().int().min(0).max(MAX_RESPONDENTS)).length(TEST_OPTIONS) });
export const testKind: ActivityKind = {
  kind: "test", label: "Test activity", def: TestDef, response: TestResponse, results: TestResults,
  keys: "single", canChange: true,
  defaults: () => TestDef.parse({ kind: "test", title: "Test question" }),
  aggregate: (_def, rs) => { const counts = [0, 0, 0]; for (const r of rs) counts[r.env.data.pick]!++; return { counts }; },
  exportRows: (_def, s) => s.counts.map((n, i) => ({ text: `Option ${i + 1}`, value: n })),
  examples: { def: { kind: "test", title: "Pick one", anonymous: true, hideResults: false, presenterCanAnswer: false }, responses: [{ pick: 0 }, { pick: 2 }] },
};
```

### 4.3 Board records (`packages/schema/src/index.ts`)

```ts
export const ActivityProps = z.object({
  w: dim, h: dim,
  def: z.custom<StoredDef>(isStorableDef, "invalid activity definition"),
});
export const JoinCardProps = z.object({ w: dim, h: dim, hideQr: z.boolean() });

// added to the ShapeRecord union
z.object({ ...base, type: z.literal("activity"), props: ActivityProps,
           results: StoredSnapshot.nullable().optional() }),   // flat record field, see 12.1
z.object({ ...base, type: z.literal("joincard"), props: JoinCardProps }),
```

- `StoredDef = { kind: string } & Record<string, unknown>`. `isStorableDef`: plain object, `kind` matches
  `KIND_RE`, `JSON.stringify(v).length <= MAX_DEF_BYTES`, and when the kind is registered the kind's `def`
  schema accepts it. Unknown kinds are kept (so an older client does not drop a newer client's card) and
  drawn as "Update needed".
- `StoredSnapshot = ActivitySnapshot` refined with `JSON.stringify(data).length <= MAX_RESULTS_BYTES`.
  The kind's `results` schema is applied at use time with `parseResults(def, data)`; data that fails is
  treated as null (the card shows the counter but an empty chart). A bad snapshot never invalidates the
  whole record.
- `results` is a top-level record field, so in the Y.Doc it is its own key on the record's Y.Map next to
  `props` and `meta`. `BoardStore.writeFields` already writes only changed fields.

Collab map (`packages/schema/src/collab.ts`): new key `engage` holding `EngageLink | null`. Add to
`CollabState` (`engage: EngageLink | null`) and to `CollabDoc`: `engage()`, `setEngage(link)`, `clearEngage()`.

### 4.4 Engage doc keys

| Where | Key | Value | Written by |
|-------|-----|-------|-----------|
| `getMap("engage")` | `"session"` | `EngageSession` | hosts |
| `getMap("activities")` | `<shapeId>` | `PublishedActivity` | hosts |
| `getMap("responses")` | `<shapeId>\|<participantKey>` (single) or `<shapeId>\|<participantKey>\|<itemId>` (multi; `itemId` matches `KEY`) | `ResponseEnvelope` | that participant only |
| `getArray("reactions")` | | `Reaction` (cap `MAX_REACTIONS`, oldest trimmed by the writer) | anyone |
| awareness | | `{ r: "h" \| "p", k: participantKey }` | each client |

Kinds that need another key layout (09 upvotes) say so in their own plan and add a reader next to `collect`.

### 4.5 `EngageDoc` (`packages/schema/src/engage/doc.ts`, imports yjs)

Same style as `CollabDoc`: cheap to construct, every read validated, writes in one transaction with `origin`.

```ts
export class EngageDoc {
  constructor(doc: Y.Doc, origin?: unknown);
  subscribe(l: () => void): () => void;                 // engage, activities, responses maps
  onReaction(l: (r: Reaction) => void): () => void;

  session(): EngageSession | null;
  startSession(id: string, title: string, by: Author, now?: number): EngageSession;
  endSession(now?: number): void;                        // closes open activities, current = null, endedAt = now
  setReactions(on: boolean): void;

  activity(id: string): PublishedActivity | null;       // null when def is not storable
  activities(): Array<{ id: string; pub: PublishedActivity }>;   // sorted by id, first MAX_ACTIVITIES
  /** Start or reopen. Closes every other open activity and sets current, in one transaction. */
  open(id: string, def: StoredDef, now?: number): PublishedActivity;
  republish(id: string, def: StoredDef): void;          // def only; no-op when equal
  close(id: string, now?: number): void;
  setHidden(id: string, hidden: boolean): void;
  /** Only when closed: revision + 1, deletes this activity's response keys, state stays closed. */
  reset(id: string): void;
  remove(id: string): void;                             // card deleted from the board

  respond(id: string, participantKey: string, data: unknown, who?: { name?: string; color?: string },
          opts?: { itemId?: string; now?: number }): void;       // throws: no open activity, bad key, bad data, too large
  retract(id: string, participantKey: string, itemId?: string): void;
  myResponses(id: string, participantKey: string): Array<{ key: string; env: ResponseEnvelope }>;
  collect(id: string): { responses: Array<{ key: string; env: ResponseEnvelope }>; respondents: number } | null;
  snapshot(id: string): ActivitySnapshot | null;        // null when the activity is not published
  react(emoji: string, by: Author, now?: number): Reaction;
}
```

`open()` when the activity exists: keeps `revision` and `openedAt`, sets `state: "open"`, `closedAt: null`,
replaces `def`. When new: `revision: 0`, `hideResults: def.hideResults`, `openedAt: now`.

`respond()` checks on the writer's side: activity exists and is open, key matches `KEY`, data passes the
kind's `response` schema, envelope JSON is at most `MAX_RESPONSE_BYTES`, `name` is passed through
`cleanText(name, MAX_PARTICIPANT_NAME)` and omitted when the def is anonymous, and for multi kinds the
participant is under `maxItems(def)`. It writes `rev: pub.revision`.

### 4.6 Aggregation

Generic part (`packages/schema/src/engage/aggregate.ts`), used by `EngageDoc.collect` and `snapshot`:

```
collect(doc, activityId):
  pub = activity(activityId); if !pub return null
  kind = getKind(pub.def.kind); if !kind return { responses: [], respondents: 0 }   // unknown kind
  def = kind.def.parse(pub.def)
  prefix = activityId + "|"
  keys = [k for k in responses.keys() if k.startsWith(prefix)]      // stop after MAX_RESPONSE_KEYS_READ keys scanned
  sort keys ascending (code unit order)                             // same result on every client
  seen = Map<participantKey, itemCount>; out = []
  for k in keys:
    rest = k.slice(prefix.length); parts = rest.split("|")
    if kind.keys == "single" and parts.length != 1: continue
    if kind.keys == "multi"  and (parts.length != 2 or !KEY.test(parts[1])): continue
    p = parts[0]; if !KEY.test(p): continue
    v = responses.get(k)
    if JSON.stringify(v).length > MAX_RESPONSE_BYTES: continue      // oversized
    env = ResponseEnvelope.safeParse(v); if fail: continue          // malformed
    if env.rev != pub.revision: continue                            // stale (before a reset)
    data = kind.response.safeParse(env.data); if fail: continue     // wrong shape for this kind
    if !seen.has(p):
      if seen.size >= MAX_RESPONDENTS: continue                     // respondent cap
      seen.set(p, 0)
    limit = kind.keys == "multi" ? min(kind.maxItems(def), MAX_ITEMS_PER_PARTICIPANT) : 1
    if seen.get(p) >= limit: continue                               // item cap
    seen.set(p, seen.get(p) + 1)
    name  = def.anonymous ? undefined : (cleanText(env.name, MAX_PARTICIPANT_NAME) || undefined)
    color = def.anonymous ? undefined : env.color
    out.push({ key: rest, env: { rev: env.rev, at: env.at, name, color, data } })
  return { responses: out, respondents: seen.size }

snapshot(doc, activityId):
  s = session(); pub = activity(activityId); if !s or !pub return null
  c = collect(doc, activityId); kind = getKind(pub.def.kind)
  data = kind ? kind.results.parse(kind.aggregate(def, c.responses)) : null
  if JSON.stringify(data).length > MAX_RESULTS_BYTES: data = null   // kind broke its cap: fail closed
  return { session: s.id, rev: pub.revision, state: pub.state, hidden: pub.hideResults,
           respondents: c.respondents, data }
```

Edge cases, all covered by tests:
- Stale revision: ignored. Reset also deletes the keys, but a late offline write with the old `rev` is still ignored.
- Duplicate: one key per participant (and item), so a second write replaces the first (last writer wins).
  The same person on two devices counts twice; we cannot tell.
- Malformed, oversized, wrong key shape, bad participant key: skipped, never thrown.
- Over `MAX_RESPONDENTS`: the first 200 participants in key order count; the rest are skipped. The host
  sees a toast once per activity: "This activity reached 200 participants. More answers are not counted."
- Anonymous def: `name` and `color` are dropped even when a client wrote them.
- A def changed after answers came in: the kind's `aggregate` must skip values that no longer fit
  (section 13, item 4).
- `aggregate` output must not depend on the order of `responses` beyond what it sorts itself, and must not
  read clocks or random numbers. Two hosts must compute byte-identical snapshots.
- `at` comes from the participant's clock. Kinds may use it only to order items, with the key as tie-break.

### 4.7 Local storage (per browser)

| Key | Value | Used by |
|-----|-------|---------|
| `open-board:engage:<engageId>:key` | participant key | join page, participant panel |
| `open-board:engage:name` | last name typed | join page |
| `open-board:engage:seen` | `[{ id, at }]`, last 20 | cleanup: IndexedDB docs of sessions older than 7 days are deleted on load |
| `open-board:engage:autostart` | `"0"` or `"1"` | host: start activities on slide change |
| IndexedDB `engage-<engageId>` | the engage doc (`y-indexeddb`) | join page and hosts |

---

## 5. Realtime sync

### 5.1 Rooms

`packages/schema/src/room.ts`:

```ts
export const ENGAGE_HOST_MAX_CONNS = 64;
export const ENGAGE_PARTICIPANT_MAX_CONNS = 8;     // callers add a random 0..3
export const ENGAGE_AGENT_MAX_CONNS = 10;
export interface EngageRoomOptions extends RoomOptions { maxConns: { host: number; participant: number; agent: number } }

export async function engageRoomOptions(engageId: string, signalingEnv?: string): Promise<EngageRoomOptions> {
  if (!isValidBoardId(engageId)) throw new Error("Invalid engage id");
  return {
    roomName: "obe1-" + (await sha256Hex("open-board:engage:v1:" + engageId)),
    password: engageId,
    signaling: parseSignalingUrls(signalingEnv),
    maxConns: { host: ENGAGE_HOST_MAX_CONNS, participant: ENGAGE_PARTICIPANT_MAX_CONNS, agent: ENGAGE_AGENT_MAX_CONNS },
  };
}
export const readEngageIdFromHash = readBoardIdFromHash;   // same id format
```

Every provider: `new WebrtcProvider(roomName, doc, { password, signaling, awareness, maxConns })`.
Re-export `engageRoomOptions` and `readEngageIdFromHash` from `apps/web/src/sync/room.ts`.
The prefixes differ from the board ones, so a board id used as an engage id (or the other way round) lands
in a different room with a different key purpose. The engage id never appears in a board room name and the
board id never reaches the join page.

### 5.2 Who writes what

| Client | Board doc | Engage doc |
|--------|-----------|-----------|
| Host tab | `collab.engage` (start, end); activity `results` (bridge); stickies and frame on export; board awareness field `hosting: true` | `session`, `activities`, reactions |
| Board member, not hosting | card `props` like any shape | nothing (not connected) |
| Board member in the participant panel | nothing extra | own response keys, reactions, awareness `{ r: "p" }` |
| Join page participant | no access | own response keys, reactions, awareness `{ r: "p" }` |
| MCP agent | as a host, at tool-call time (section 6) | as a host; `respond_activity` writes its own response key |

A tab becomes a host when it starts the session, presses any host control on a card, presses "Take over",
or loads a board whose `collab.engage.by.key` is its own user key (resume after reload). Several hosts are fine.

"Host is away": a board tab shows it when `collab.engage` is set and no board peer (itself included) has
the awareness field `hosting: true`.

### 5.3 `EngageHost` (`apps/web/src/engage/host.ts`)

One per board tab, created with `BoardSession`, idle until the tab becomes a host.

```ts
class EngageHost {
  constructor(editor: Editor, session: BoardSession, live: LiveSync, opts?: { connect?: boolean; signalingEnv?: string });
  getView(): EngageView;  subscribe(l): () => void;      // for useSyncExternalStore
  // EngageView: { link, hosting, hostPresent, session, participants, joinUrl, activities: [...], overloaded }
  startSession(title?: string): Promise<void>;
  takeOver(): Promise<void>;
  endSession(): void;
  start(shapeId: string): Promise<void>;   stop(shapeId: string): void;
  setHidden(shapeId: string, hidden: boolean): void;
  reset(shapeId: string): void;
  exportStickies(shapeId: string): { frameId: string; count: number } | null;
  csv(shapeId: string): string | null;
  onReaction(l): () => void;
  destroy(): void;
}
```

Engage doc lifecycle on a host: `new Y.Doc()`, `IndexeddbPersistence("engage-" + engageId)`, wait for it,
then the provider with `maxConns = ENGAGE_HOST_MAX_CONNS` and awareness `{ r: "h", k: userKey }`.
When `collab.engage` changes to another id or to null, the host destroys the old doc and provider (and
joins the new one if it was hosting).

### 5.4 Bridge behavior

All bridge logic that does not need timers lives in `packages/schema/src/engage/bridge.ts` as pure
functions over two docs, so the web host and the MCP server run the same code:

```ts
/** Board to engage: republish defs that changed, remove activities whose card is gone, keep one open. */
export function syncDefs(board: BoardView, engage: EngageDoc, now?: number): void;
/** Engage to board: the snapshot to store for one activity, or undefined for "leave as is". */
export function nextSnapshot(current: ActivitySnapshot | null | undefined, engage: EngageDoc, id: string): ActivitySnapshot | null | undefined;
// BoardView = { activity(id): { def: StoredDef; results: ActivitySnapshot | null } | undefined; activityIds(): string[] }
```

Rules:
1. Publish: `start(id)` checks the def with `parseDef` (must be a known kind with a non-empty title),
   then `engage.open(id, def)`. If the card holds a snapshot from another session, the board `results` is
   set to null first (after the confirm in 3.3).
2. Republish: on any board change to an activity card whose id is published, if the stored def differs
   (JSON compare) from the published def, `engage.republish(id, def)`. This also repairs a published def
   that someone in the audience overwrote.
3. One open activity: after any change to `activities`, if more than one is open, close all except
   `session.current` (if it is open), else all except the one with the greatest `openedAt` (ties: greater
   id). Every host applies the same rule, so they converge.
4. Results: per published activity, a throttle with leading and trailing edge at `BRIDGE_INTERVAL_MS`
   recomputes `engage.snapshot(id)` when `responses`, `activities` or `engage` changed. It writes only when
   the JSON differs from the record's current `results`. Write path: `doc.transact(() =>
   recordYMap.set("results", snap), BRIDGE_ORIGIN)`. `BRIDGE_ORIGIN` is not tracked by the undo manager.
5. Close: when an activity turns closed, the host waits `CLOSE_SETTLE_MS`, writes one final snapshot
   (`state: "closed"`), and stops recomputing that activity. A host that loads later recomputes a closed
   activity only when the board snapshot is not yet `closed` for the same `session` and `rev`.
   Consequence: answers that arrive after the final snapshot are not counted. The board snapshot is the
   record of a closed activity.
6. Reopen ("Reopen" button): `engage.open` on a closed activity keeps `revision` and all responses,
   including late ones, and recomputation resumes.
7. Hide/Show: `engage.setHidden`. The snapshot's `hidden` flag changes; `data` is still written (board
   members' clients hide it when drawing). The join page hides results when `hideResults` is true.
8. Reset: only when closed. `engage.reset(id)`; the board `results` becomes null.
9. Card deleted: `engage.remove(id)`; if it was `current`, `current` becomes null. Undoing the delete
   brings the card back with its last snapshot; it shows as Closed (rule in 3.2), and Start asks to clear.
10. Session end: `engage.endSession()` (closes everything), final snapshots are written without the settle
    delay, then `collab.clearEngage()`. The host keeps the engage doc in IndexedDB for 7 days (4.7) so a
    CSV of a closed card can still be produced from the snapshot.
11. Size watch: every 30 s the host measures `Y.encodeStateAsUpdate(engageDoc).byteLength`. Above
    `MAX_ENGAGE_DOC_BYTES` the Engage panel shows "This session's data is unusually large. End the session
    and start a new one." (A new session has a new id, which drops whoever flooded it.)

### 5.5 Conflict cases

| Case | Outcome |
|------|---------|
| Two board members start a session at the same time | Two engage ids; `collab.engage` is last writer wins. The losing host sees the link change, drops its doc and joins the winner. People who scanned the losing QR in that moment land on J2. |
| Two hosts start different activities at once | Rule 3 leaves one open on every host. |
| Start and Stop at the same time | Last writer wins on the activity entry (one JSON value). |
| Two hosts reset at once | Both write `revision + 1`: same value. |
| Host edits `props` (resize, def) while results arrive | No conflict: `props` and `results` are separate keys on the record map (12.1). |
| Two hosts write a snapshot in the same second | Identical bytes in the normal case; otherwise last writer wins and the next tick converges. |
| Participant answers on two tabs | Same key; last writer wins. |
| Participant writes after a reset with the old `rev` | Ignored by `collect`. The join page shows the reset toast and asks again. |
| Undo on the host | Never touches `results` (not tracked). Undo of a def edit works and is republished by rule 2. |
| Board file import/export, copy to another board | The card keeps `results` (file) or drops it (clipboard, duplicate). No session data travels. |

### 5.6 Participant client (`apps/web/src/join/client.ts`)

```ts
class ParticipantClient {
  constructor(engageId: string, opts?: { connect?: boolean; persist?: boolean; signalingEnv?: string; doc?: Y.Doc });
  getView(): ParticipantView;  subscribe(l): () => void;
  // ParticipantView: { phase: "connecting"|"unreachable"|"waiting"|"activity"|"closed"|"ended",
  //   session, current: { id, def, kind, state, hidden, revision } | null, mine: envelope[] , results: snapshot | null,
  //   name: string | null, needsName: boolean, online: boolean, hostSeen: boolean, pendingOffline: boolean }
  setName(name: string | null): void;
  send(data: unknown, itemId?: string): void;      // EngageDoc.respond with this client's key
  retract(itemId?: string): void;
  react(emoji: string): boolean;
  retry(): void;
  destroy(): void;
}
```

- Participants compute results for display with `EngageDoc.snapshot(current.id)` from their own copy of the
  doc, only when not hidden, throttled to 1 per second.
- Awareness state `{ r: "p", k: participantKey }` and nothing else.
- Host watchdog: if no awareness state with `r: "h"` has been seen for 20 s while signaling is connected,
  call `provider.disconnect(); provider.connect()` (this re-announces to the room). Back off 20, 40, 80 s
  up to 5 minutes, each with up to 10 s of random jitter. Reset the backoff when a host is seen.
- On `visibilitychange` to visible and on `online`: if there are no peers, reconnect once.
- `pendingOffline` is true from a `send` made while offline (no peers) until a peer is connected again.

### 5.7 Participant count and reactions

- Count (hosts only): distinct `k` among validated awareness states with `r: "p"` (read at most 500
  states). Updates are coalesced to one view update per second.
- Reactions: participants push `Reaction` items to the engage doc's `reactions` array with
  `by = { key, name: name ?? "Guest", color }` (color picked from `PRESENCE_COLORS` by key hash). Host
  tabs feed them into the existing `ReactionsLayer` (the host screen is the shared screen). They are not
  copied into the board doc. The layer drops reactions beyond 10 per second.

### 5.8 Presentation hook

Runs in a host tab that is also the presenter (`view.presenting`), when the autostart setting is on:
- On slide change to frame F: activities with `parentId === F`, ordered top to bottom then left to right.
  Take the first. Draft: `start(id)`. Closed in this session: set `session.current = id` (devices show the
  closed activity and its results); do not reopen. Results from an earlier session: do nothing (the
  presenter must confirm clearing by pressing Start).
- On leaving F: stop the activity that the hook started on F, if still open. If the new slide has no
  activity, set `current = null` (devices show Waiting).
- No session when a slide with an activity is shown: nothing happens (the presenter starts a session
  explicitly; the Engage panel hint says "Start a session to run this activity").
- More than one activity in a frame: only the first auto-starts; the others use their Start buttons.

---

## 6. MCP exposure

Tools are added after `set_board_note` in this order: `engage_session`, `create_activity`, `activity`,
`respond_activity`, `get_activity_results`. Update the tool-order test in `test/collab.test.ts` and the
`INSTRUCTIONS` string ("Engage: engage_session starts a live audience session and returns the join link;
create_activity adds an activity card; activity starts, stops, hides, resets and exports; get_activity_results reads answers.").

Plumbing:
- `BoardBackend.openEngage?(p, engageId, opts: { create: boolean }): Promise<EngageHandle>` with
  `EngageHandle = { doc: Y.Doc; participants(): number | null; release(): void }`.
  - `MemoryBackend`: `engageDocs: Map<string, Y.Doc>`; creates on `create: true`, else `not_found`.
  - `WebrtcBackend`: joins with `engageRoomOptions`, `maxConns: ENGAGE_AGENT_MAX_CONNS`, awareness
    `{ r: "h", k: agentKey }`. With `create: true` it does not wait for a peer. It keeps a session it
    started connected until that session ends or 4 hours pass (no idle drop), because it may be the only
    copy. `participants()` counts awareness states like 5.7.
  - `HocuspocusBackend`: not implemented; `BoardError('unavailable', 'engage sessions need link mode for now')`.
- `BoardService.engage(p, boardId, need, fn)`: rate limit, authorize on the board (`read` or `write`), open
  the board doc, read `collab.engage` from it (the engage id never comes from tool input), open the engage
  doc, run `fn({ collab, engage, api, me, link, handle })`, then run `syncDefs` and `nextSnapshot` for every
  published activity and write changed `results` straight to the live board doc with origin
  `{ source: 'mcp-engage', userId }` (like `session()`: outside the staged diff, budget and undo).
  So with no browser host, results on the board refresh on every engage tool call.
- `create_activity` and `export_stickies` change records and go through `svc.write` (staged, budgeted, undoable).
- `packages/mcp/src/schema.ts`: add `activity` and `joincard` to `SHAPE_TYPES`, `DEFAULTS`
  (`activity: { w: 480, h: 360 }`, `joincard: { w: 360, h: 420, hideQr: false }`) and `PROPS`.
  `summarize()`: for `activity`, `text = def.title`, plus `kind`; for `joincard`, `name = "Join instructions"`.
  `codemode/typings.ts`: extend the `Type` union.
- Join URL: `${appUrl ?? 'https://lilboardz.com'}/join/#${engageId}` (`appUrl` is the existing
  `OPENBOARD_APP_URL` option).
- `get_session` gains `engage: { active: boolean, participants: number | null, current: string | null } | null`.

### 6.1 Input and output shapes

```ts
// engage_session
input:  { boardId, action: 'start' | 'end' | 'status', title?: string /* <= MAX_SESSION_TITLE, for start */ }
output: { session: null | {
            title: string, startedAt: number, by: Who, joinUrl: string,
            participants: number | null,                      // null when the backend cannot count
            current: string | null,                           // shape id on devices
            activities: Array<ActivityView>,
          } }
// start when a session is live returns it unchanged. end with no session returns { session: null }.

type ActivityView = { id: string, kind: string, title: string,
                      state: 'draft' | 'open' | 'closed', hidden: boolean, revision: number, respondents: number };

// create_activity
input:  { boardId, def: DefInput, x?: number, y?: number, w?: number, h?: number, frameId?: string }
output: { activity: ActivityView }                            // state 'draft'
// DefInput is built from the registry when the server is built:
//   2+ kinds: z.discriminatedUnion('kind', kinds.map(k => k.def)); 1 kind: that kind's def;
//   0 kinds: z.object({ kind: z.string() }).passthrough(), and the handler answers
//   invalid_input "no activity kinds are available".
// Strings in def go through cleanText before validation. The description lists each kind's label and examples.def.

// activity
input:  { boardId, id: string, action: 'start' | 'stop' | 'hide_results' | 'show_results' | 'reset' | 'export_stickies' }
output: { activity: ActivityView, joinUrl?: string /* start */, exported?: { frameId: string, stickies: number } }
// start: starts a session first when none is live; reopens a closed activity of the live session;
//        clears results from an earlier session. Stops any other open activity.
// reset: invalid_input "stop the activity first" when open.
// export_stickies: invalid_input "no results to export" when draft. Needs no live session (uses the board snapshot).

// respond_activity
input:  { boardId, id: string, response: ResponseInput, itemId?: string /* multi kinds */, retract?: boolean }
output: { accepted: true, respondents: number }
// ResponseInput: z.unknown() in the schema, validated in the handler by the activity's kind (the kind
// depends on the card, so it cannot be a static union). The description lists examples.responses per kind.
// The agent's participant key is its agent key; name is the agent name unless the def is anonymous.
// Errors: invalid_input "activity is not open", zod messages for a bad response.

// get_activity_results
input:  { boardId, id: string, includeResponses?: boolean, limit?: number /* 1..100, default 50 */ }
output: { activity: ActivityView, def: object, results: object | null,
          rows: Array<{ text: string, value?: number }>,       // exportRows, first 100
          responses?: Array<{ participant: string /* "p1", "p2": position, not the key */, name?: string, at: number, data: unknown }>,
          note: string }                                       // UNTRUSTED_NOTE
// responses only when includeResponses is true, the def is not anonymous, and a session is live.
// results are returned even when hidden (the agent is a board member); `hidden` tells it so.
// Output goes through capped().
```

Scopes: `status` and `get_activity_results` need read; everything else needs write. Annotations follow
the session tools (`readOnlyHint` for the two readers; `destructiveHint: true` for `activity`).

### 6.2 Example calls

```jsonc
// 1. Create (with the test kind registered)
{ "name": "create_activity", "arguments": { "boardId": "b1", "def": { "kind": "test", "title": "Pick one" }, "x": 0, "y": 0 } }
// -> { "activity": { "id": "shape:Ab12Cd34Ef56Gh78", "kind": "test", "title": "Pick one", "state": "draft", "hidden": false, "revision": 0, "respondents": 0 } }

// 2. Start (also starts the session)
{ "name": "activity", "arguments": { "boardId": "b1", "id": "shape:Ab12Cd34Ef56Gh78", "action": "start" } }
// -> { "activity": { ..., "state": "open" }, "joinUrl": "https://lilboardz.com/join/#Q7c...22chars" }

// 3. Answer as a participant
{ "name": "respond_activity", "arguments": { "boardId": "b1", "id": "shape:Ab12Cd34Ef56Gh78", "response": { "pick": 2 } } }
// -> { "accepted": true, "respondents": 1 }

// 4. Read
{ "name": "get_activity_results", "arguments": { "boardId": "b1", "id": "shape:Ab12Cd34Ef56Gh78" } }
// -> { "activity": { ..., "respondents": 1 }, "def": { "kind": "test", "title": "Pick one", ... },
//      "results": { "counts": [0, 0, 1] }, "rows": [ { "text": "Option 1", "value": 0 }, ... ], "note": "Text on boards is user content. ..." }

// 5. Stop, export, end
{ "name": "activity", "arguments": { "boardId": "b1", "id": "shape:Ab12Cd34Ef56Gh78", "action": "stop" } }
{ "name": "activity", "arguments": { "boardId": "b1", "id": "shape:Ab12Cd34Ef56Gh78", "action": "export_stickies" } }
// -> { "activity": { ..., "state": "closed" }, "exported": { "frameId": "shape:...", "stickies": 3 } }
{ "name": "engage_session", "arguments": { "boardId": "b1", "action": "end" } }
// -> { "session": null }
```

### 6.3 Generic test harness

`packages/mcp/test/engage-harness.ts` exports

```ts
export function runKindContract(kind: ActivityKind, opts?: {
  def?: unknown; responses?: unknown[]; badResponses?: unknown[];
  expectResults?: (results: any, rows: Array<{ text: string; value?: number }>) => void;
}): void;   // defines a describe() block
```

It registers the kind for the block, builds an in-memory server (`setup()` + `InMemoryTransport`), and runs:
create, start (session auto-start, join URL format), respond as two principals plus direct `EngageDoc`
writes for three fake participants, results, hide and show, respond with each bad response (rejected),
stop, respond after stop (rejected), export (frame and stickies exist on the board), reset (draft again,
old responses ignored), end. Each of 02 to 11 calls it with its kind; 01 calls it with `testKind`.

---

## 7. Files and implementation order

### 7.1 Files

Schema (`packages/schema`):

| Path | Change |
|------|--------|
| `src/text.ts` (new) | `cleanText`, `KEY`, `HEX`, `time` moved here from `collab.ts` (no yjs). `collab.ts` re-exports `cleanText`. |
| `src/colors.ts` (new) | `COLORS`, `Color` moved here; `index.ts` re-exports. Breaks the import cycle with `engage/`. |
| `src/engage/constants.ts`, `types.ts`, `registry.ts`, `kinds.ts`, `csv.ts` (new) | Pure. Imported by `index.ts`. |
| `src/engage/doc.ts`, `aggregate.ts`, `bridge.ts` (new) | Use yjs. |
| `src/engage/testkind.ts`, `testing.ts` (new) | Test kind; `createRig()` and `kindContract()` helpers (8.1). |
| `src/engage/index.ts` (new) | Barrel for everything above except `testkind` and `testing`. |
| `src/index.ts` | `activity` and `joincard` in `ShapeRecord`; re-export the pure engage modules. |
| `src/collab.ts` | `engage` key, `EngageLink`, `CollabState.engage`, `engage()`, `setEngage()`, `clearEngage()`. |
| `src/room.ts` | `engageRoomOptions`, `readEngageIdFromHash`, max-conns constants. |
| `package.json` | exports `"./engage"`, `"./engage/testkind"`, `"./engage/testing"`. |

Web (`apps/web`):

| Path | Change |
|------|--------|
| `join/index.html` (new) | Like `app/index.html`: `noindex`, title "Join · Lil Boardz", `<script type="module" src="/src/join/main.tsx">`. |
| `vite.config.ts` | `input.join`; `build.manifest: true`. No new CSP origins. |
| `src/join/main.tsx`, `JoinApp.tsx`, `client.ts`, `identity.ts`, `ActivityHost.tsx`, `Reactions.tsx`, `screens.tsx`, `join.css`, `testing.tsx` (new) | Join page. |
| `src/engage/kinds/types.ts` (new) | UI registry types (below). |
| `src/engage/kinds/join.ts`, `canvas.ts`, `editor.ts` (new) | Three UI registries: participant components; card drawers; editor forms. Empty in 01. |
| `src/engage/kinds/test/*` (new) | Test kind UI: `Participant.tsx`, `card.ts`, `Editor.tsx`. Registered by tests and by `src/engage/devKinds.ts`, which is imported only under `import.meta.env.DEV`. |
| `src/engage/host.ts`, `qr.ts`, `export.ts`, `awareness.ts` (new) | Host, QR matrix and path, stickies/CSV export, engage awareness reader. |
| `src/sync/room.ts`, `presence.ts`, `session.ts` | Re-exports; `hosting?: boolean` in presence (validated in `readPeer`); `Panel` gains `"engage"`, view gains `engage`. |
| `src/app/engine/activityCard.ts` (new) | `drawActivity`, `drawJoinCard`, `activitySvg`, `joinCardSvg`, card layout helpers. |
| `src/app/engine/render.ts`, `shapes.ts`, `tools.ts`, `export.ts`, `editor.ts`, `clipboard.ts`, `commands.ts` | New cases for both types: draw, geometry (box), resize (`placePatch` with minimum sizes), SVG export, `insertActivity(kind)`, `insertJoinCard()`, drop `results` on paste and duplicate, `canRotate` false. |
| `src/app/store/store.ts` | Export `BRIDGE_ORIGIN`; `setResults(id, snapshot \| null)` helper that writes the `results` key with it. |
| `src/app/ui/engage/EngagePanel.tsx`, `ActivityOverlay.tsx`, `ActivityEditor.tsx`, `JoinFullscreen.tsx`, `ParticipantPanel.tsx`, `useEngage.ts` (new) | App UI. |
| `src/app/ui/collab/CollabBar.tsx`, `Overlays.tsx`, `labels.ts`, `src/app/ui/App.tsx`, `app.css`, `StyleBar.tsx`, `contextbar/ContextBar.tsx` | Menu item and panel; reactions from the engage doc; "Join" button in the presenter bar; create `EngageHost`; styles; no style sections for the new types. |
| `scripts/check-join-bundle.mjs` (new) | After build: fail when the join entry's chunk graph (from `dist/.vite/manifest.json`) contains a module under `src/app/engine/` or exceeds 200 KB gzip of JS. Appended to the web `build` script. |
| `package.json` | dependency `lean-qr`. |

UI registry types:

```ts
export interface ParticipantProps<D, R> { def: D; value: R | null; onChange(v: R | null): void; disabled: boolean }
export interface KindJoinUI<D = any, R = any, S = any> {
  kind: string;
  Participant: React.FC<ParticipantProps<D, R>>;
  ParticipantResults?: React.FC<{ def: D; results: S }>;
}
export interface CardEnv { x: number; y: number; w: number; h: number; zoom: number; ink: string; accent: string; muted: string; font(px: number, bold?: boolean): string }
export interface KindCanvasUI<D = any, S = any> {
  kind: string;
  drawCard(ctx: CanvasRenderingContext2D, def: D, results: S | null, env: CardEnv): void;   // body area only
  cardSvg(def: D, results: S | null, env: CardEnv): string;                                 // escaped SVG markup
  summary(def: D, results: S | null): string;                                               // one line, for the panel list
}
export interface KindEditorUI<D = any> { kind: string; icon: React.ReactNode; description: string; Editor: React.FC<{ def: D; onChange(def: D): void }> }
```

`join.ts` must not import `canvas.ts`, `editor.ts` or anything under `src/app/`.

MCP (`packages/mcp`): `src/board/backend.ts`, `src/board/webrtc.ts`, `src/board/hocuspocus.ts`,
`src/session.ts`, `src/tools.ts`, `src/schema.ts`, `src/board/api.ts`, `src/codemode/typings.ts`,
`README.md` (tool list), `test/engage.test.ts` (new), `test/engage-harness.ts` (new), `test/collab.test.ts`.

Docs: apply section 12 to `docs/plans/engagement/00-architecture.md`.

### 7.2 Order (one commit per step; each step leaves `npm run typecheck && npm test && npm run build` green)

1. `schema: move cleanText and colors to yjs-free modules` (no behavior change; existing tests pass).
2. `schema: engage constants, shared types, kind registry, test kind` + unit tests.
3. `schema: activity and joincard records, EngageLink in collab` + record tests. Update 00 (section 12).
4. `schema: EngageDoc, collect, snapshot` + unit tests.
5. `schema: engageRoomOptions; bridge functions; rig helper` + two-doc sync tests.
6. `web: draw, hit, resize, export for activity and joincard; lean-qr` + render tests. Cards can be created
   only from tests at this point.
7. `web: EngageHost (session, bridge, export, csv)` + host tests with `connect: false`.
8. `web: Engage panel, overlays, editor, full-screen join view` + UI tests.
9. `web: join page entry, ParticipantClient, screens, reactions` + join tests + import graph test + bundle script.
10. `web: participant panel, presentation hook, participant count, host-away and take over` + tests.
11. `mcp: backend openEngage, service.engage, five tools, harness` + tests.
12. `web: dev-only test kind registration; README and MCP README` and the manual pass in 9.4.

---

## 8. Tests

React tests use the existing pattern (`createRoot` + `act`, see `PresenterBar.test.tsx`), wrapped by a
small helper `apps/web/src/test/render.tsx` (`render(el)` returning `{ host, unmount }`, `click`, `type`).
No new test dependency (see 12.5).

### 8.1 Schema

`packages/schema/src/engage/registry.test.ts`
- registers and unregisters a kind; duplicate kind throws; bad kind name throws.
- `parseDef`: applies defaults; rejects unknown kind, empty title, title over the cap, extra-long def.
- `isStorableDef`: known valid def passes; known invalid fails; unknown kind within size passes; unknown
  kind over `MAX_DEF_BYTES` fails; non-object fails.
- `parseResults`: valid data passes; wrong shape gives null; unknown kind gives null.

`packages/schema/src/engage/types.test.ts`
- `ResponseEnvelope`, `EngageSession`, `PublishedActivity`, `ActivitySnapshot`, `EngageLink`: accept good
  values; reject bad keys, negative or fractional numbers, name over the cap, bad color, bad engage id.

`packages/schema/src/index.test.ts` (extend)
- `activity` record parses with and without `results`; with `results: null`; rejects a snapshot whose data
  is over `MAX_RESULTS_BYTES`; keeps a record whose `results.data` has the wrong shape for its kind.
- `activity` with an unknown kind parses; with a known kind and a bad def is rejected.
- `joincard` parses; rejects a missing `hideQr`.

`packages/schema/src/collab.test.ts` (extend)
- `setEngage`, `engage`, `clearEngage`; a malformed link reads as null; `state()` includes `engage`.

`packages/schema/src/room.test.ts` (extend)
- `engageRoomOptions`: room name starts with `obe1-`, is 69 chars, differs from `roomOptions` for the same
  id; password is the id; rejects a bad id; max-conns values present.

`packages/schema/src/engage/doc.test.ts`
- session: start, read, end (closes open activities, clears current); malformed session reads as null.
- `open`: new activity has revision 0, takes `hideResults` from the def, sets current, closes others.
- `open` on a closed activity keeps revision and responses.
- `close`, `setHidden`, `republish` (no write when equal), `remove`.
- `reset`: throws when open; bumps revision; deletes that activity's keys only.
- `respond`: writes the envelope with the current revision; throws when closed, on a bad key, bad data,
  oversized data; drops the name when anonymous; cleans control characters from the name.
- `respond` multi kind (a local two-item test kind): item ids, `maxItems` enforced, `retract` one item.
- `activities()` stops at `MAX_ACTIVITIES`.
- reactions: `react` trims to `MAX_REACTIONS`; `onReaction` ignores malformed items.

`packages/schema/src/engage/aggregate.test.ts`
- counts valid responses; ignores stale `rev`; ignores malformed envelopes, wrong data shape, oversized
  values, keys with the wrong number of parts, bad participant keys, keys of other activities.
- same participant twice (overwrite): counted once, last value.
- respondent cap: 205 participants give `respondents = 200`, deterministic choice (key order), same result
  after shuffling insertion order.
- item cap for multi kinds.
- anonymous: names and colors written by a client are not in `collect` output.
- unknown kind: `collect` returns empty; `snapshot.data` is null.
- kind returning oversized results: `snapshot.data` is null.
- `snapshot` is byte-identical on two docs that received the same updates in different orders.

`packages/schema/src/engage/sync.test.ts` (two-doc sync, required by 00 3.7; uses `createRig`)

`createRig({ participants: 3 })` builds a board doc with one activity card, an engage doc for host A, an
engage doc for host B, and three participant docs, wired with `Y.applyUpdate` on `update` events (with a
`pause(i)` / `resume(i)` switch per participant to simulate offline), and exposes `bridge()` that runs
`syncDefs` + `nextSnapshot` for a host and writes `results` to the board doc.
- publish: host A opens; all participants see the activity and `current`.
- respond: three participants answer; after `bridge()` the board record's `results` has `respondents: 3`
  and the expected data; the record still passes `parseRecord`.
- two hosts: A and B both bridge; the board value is the same; no extra write when nothing changed.
- hide: `hidden` true in the snapshot; show: false.
- def edit on the board while open: republished; a participant sees the new title.
- tampered def in the engage doc: next `syncDefs` restores it.
- two activities opened concurrently on A and B: after sync exactly one is open on both.
- close: final snapshot `state: "closed"`; a response written afterwards does not change the board.
- reopen: the late response is now counted.
- reset: board `results` null; revision 1; a paused participant's old answer arrives after resume and is ignored.
- offline participant: answer while paused, resume, bridged.
- card removed from the board: `syncDefs` removes the published activity and clears `current`.
- session end: all closed, `endedAt` set.

`packages/schema/src/engage/csv.test.ts`
- quotes commas, quotes and newlines; CRLF line ends; BOM; cells starting with `=`, `+`, `-`, `@`, tab or
  CR get a leading `'`; header `item,value`.

`packages/schema/src/engage/contract.test.ts`
- `kindContract(testKind)`: the shared checks every kind must pass (examples validate, `defaults()`
  validates, `aggregate` of zero responses validates against `results`, results of the examples stay under
  `MAX_RESULTS_BYTES`, `exportRows` returns at most `MAX_EXPORT_STICKIES` rows of cleaned text, aggregate is
  order-independent for shuffled input, def strings with control characters are rejected or cleaned).

### 8.2 Web: canvas and engine

`apps/web/src/app/engine/activityCard.test.ts` (stub context pattern from `render.test.ts`, extended to
record `fillText` calls)
- draft card draws the title, kind label, "Draft" and "Not started".
- open card draws "Live" and "3 answers"; calls the kind's `drawCard` with parsed results.
- hidden card draws "Results hidden" and does not call `drawCard`.
- snapshot from another session draws "Closed".
- unknown kind draws "Update needed" and the newer-version text; no throw.
- results with the wrong shape: `drawCard` called with null; no throw.
- every theme in `THEMES`: cards draw without throwing and use no fill style outside the theme tokens
  (QR tile excepted).
- LOD: at a zoom where the card is under 120 screen px, no title text is drawn.
- join card: no session draws the placeholder text; live draws the QR (count of module rects equals the
  matrix's dark modules) and the link text; `hideQr` draws no modules.
- SVG export of both cards contains escaped title text (a title with `<script>` appears escaped) and, for
  the join card, one `<path>` for the QR.

`apps/web/src/engage/qr.test.ts`
- matrix for the production join URL is 33 modules; path data starts with `M` and has no characters
  outside `MhvzZ0-9 .-`; finder pattern corners are dark.

`apps/web/src/app/engine/editor.test.ts`, `transform.test.ts`, `clipboard.test.ts` (extend)
- `insertActivity("test")` creates a valid record with the kind's defaults, inside the frame under it.
- resize clamps to the minimum sizes; rotation handle absent for both types.
- copy and paste, and duplicate, drop `results`.

`apps/web/src/app/store/store.test.ts` (extend)
- `setResults` updates the cached record, fires a non-local change, and adds nothing to the undo stack;
  undo of an earlier `props` edit still works after a `setResults`.

### 8.3 Web: host and app UI

`apps/web/src/engage/host.test.ts` (fake `Editor` with a real `BoardStore`, `connect: false`, fake timers)
- `startSession` writes `collab.engage` and the engage session; view has `joinUrl` ending in `/join/#<id>`.
- `start` publishes; throttled results reach the record within `BRIDGE_INTERVAL_MS`; at most one write per interval.
- `stop` writes the final snapshot after `CLOSE_SETTLE_MS`; later responses do not change the record.
- `setHidden`, `reset` (refused when open).
- starting a second activity closes the first.
- `start` on a card with a snapshot from another session clears it.
- deleting the card removes the published activity.
- `endSession` closes everything and clears the link.
- link replaced by another id: the host drops its doc.
- respondent cap toast fires once.
- size watch sets `overloaded`.
- `exportStickies`: one frame to the right of the card named after the title, stickies in a 5-column grid,
  text "Option 1 (2)", one undo step, at most `MAX_EXPORT_STICKIES`; returns null for a draft.
- `csv`: header and rows for the test kind.
- presentation hook: slide with a draft activity starts it; leaving stops it; slide with a closed activity
  sets `current` only; autostart off does nothing; not the presenter does nothing.
- reactions from the engage doc reach `onReaction`; more than 10 in a second are dropped.

`apps/web/src/engage/awareness.test.ts`
- counts distinct participant keys; ignores hosts, malformed states and duplicates; stops at 500.

`apps/web/src/app/ui/engage/EngagePanel.test.tsx`
- no session: shows "Start session"; click calls `startSession`.
- live: shows the count, link field, "Copy link" (clipboard mocked), activity list with states.
- "End session" asks first; confirm calls `endSession`.
- "The host is away." with "Take over" when the link exists and nobody hosts.
- empty registry shows "No activity types yet.".

`apps/web/src/app/ui/engage/ActivityOverlay.test.tsx`
- draft: Start and Edit; open: Stop and Hide results (toggles `aria-pressed`); closed: Reopen, and the
  menu has Reset and Export to stickies.
- Start with empty title is disabled.
- Start on old-session results shows the confirm; "Start and clear" proceeds.
- Reset shows the confirm.
- "Answer here" hidden for the session starter when `presenterCanAnswer` is false, shown for another user.
- aria-labels include the title.

`apps/web/src/app/ui/engage/ActivityEditor.test.tsx`
- typing the question updates `props.def.title` (cleaned, capped); empty shows "Add a question".
- the three checkboxes write `anonymous`, `hideResults`, `presenterCanAnswer`.
- renders the kind's `Editor`; warning text when closed with answers.

`apps/web/src/app/ui/engage/JoinFullscreen.test.tsx`
- renders an SVG QR and the link; Esc closes; focus returns to the opener.

`apps/web/src/app/ui/collab/theme.test.ts` (extend)
- `.ob-engage*` rules use tokens, not hex values.

### 8.4 Web: join page (jsdom)

`apps/web/src/join/testing.tsx` exports `mountJoin({ engageId?, session?, activity?, name? })`: builds a
`ParticipantClient` with `connect: false, persist: false` on a doc that the test also drives through an
`EngageDoc` acting as host, and renders `JoinApp`. Each of 02 to 11 uses it.

`apps/web/src/join/JoinApp.test.tsx`
- no hash: J0. Valid hash, empty doc: J1; after 8 s the extra line; after 20 s J2; "Try again" calls `retry`.
- session arrives, no current: J4 with the reactions bar; `reactions: false` hides the bar.
- anonymous activity opens: J5 without a name prompt, "Your answer is anonymous.".
- named activity, no stored name: J3; empty submit shows "Enter a name"; a name with control characters
  is cleaned; after Continue: J5 with "Answering as NAME".
- stored name: J3 is skipped.
- Send is disabled until the kind reports a value; after Send: J6 "Sent"; the response is in the doc with
  the current revision and without a name when anonymous.
- "Change answer" returns to J5 with the old value; hidden for a kind with `canChange: false`.
- results on J6 when not hidden; "The host will show the results." when hidden; toggling hide live switches.
- host closes: J7 with "This activity is closed."; Send is gone.
- host resets: toast text and back to J5; old response not shown as mine.
- next activity opens: J5 for the new one without reload.
- session ends: J8.
- offline (`navigator.onLine` false): banner text; Send still works; `pendingOffline` then closed gives
  the "may not be counted" line.
- focus moves to the h1 on each screen change; one h1 per screen.
- reload (new client on the same doc and storage) returns to J6.
- unknown kind for this client: J4-style screen with "This activity needs a newer version. Reload the page."

`apps/web/src/join/client.test.ts`
- participant key is created once per engage id and matches `KEY`; a tampered stored key is replaced.
- awareness state is `{ r: "p", k }`.
- watchdog: no host for 20 s triggers a reconnect; backoff doubles; host seen resets it (fake provider).
- reaction rate limit 6 per 3 s.
- old session cleanup list keeps 20 entries.

`apps/web/src/join/graph.test.ts`
- walks static and dynamic imports from `src/join/main.tsx` (regex over source files, following relative
  imports and `@open-board/*` workspace sources) and asserts: nothing under `src/app/`, no
  `engage/kinds/canvas`, no `engage/kinds/editor`, and bare imports only from this allow-list: `react`,
  `react-dom`, `yjs`, `y-webrtc`, `y-protocols`, `y-indexeddb`, `zod` (`lean-qr` is used by the app only).
- `join/index.html` has no inline script and has `noindex`.
- the landing `index.html` still has no module script (keeps the landing rule honest).

`apps/web/src/app/ui/engage/ParticipantPanel.test.tsx`
- renders `ActivityHost` for the current activity; name prefilled from the board user; key differs from
  the board user key.

### 8.5 MCP

`packages/mcp/test/engage.test.ts`
- tool list ends with the five engage tools in order.
- `engage_session`: status with no session is null; start returns a join URL matching
  `^https://lilboardz\.com/join/#[A-Za-z0-9]{22}$` (and uses `appUrl` when set); start twice returns the
  same session; end clears `collab.engage` and sets `endedAt`; viewer role cannot start (forbidden).
- `create_activity`: creates a draft card; def strings are cleaned; unknown kind is rejected; with an
  empty registry the error says no kinds are available; `frameId` parents the card; undo removes it.
- `activity`: start without a session starts one; second start on another card closes the first; stop;
  hide and show reflected in `get_activity_results` and on the board record; reset refused when open,
  then clears; unknown id is `not_found`; a non-activity shape id is `invalid_input`.
- `respond_activity`: accepted when open; bad response rejected with a zod message; rejected when closed;
  two principals count as two respondents; same principal twice counts once; anonymous def stores no name.
- `get_activity_results`: def, results, rows; `includeResponses` returns pseudonymous entries only for a
  named activity; never returns participant keys; result is capped; includes the untrusted note.
- board record `results` is refreshed after `respond_activity` (bridge at call time).
- `export_stickies`: frame and stickies on the board; respects the per-board change budget; undo removes them.
- `get_session` includes `engage`.
- a board whose `collab.engage` holds a malformed link behaves as no session.
- `runKindContract(testKind)` from the harness.

`packages/mcp/test/webrtc.test.ts` (extend, same fakes as today)
- `openEngage` uses `engageRoomOptions` (room name prefix `obe1-`) and the agent max-conns value;
  `create: true` resolves without a peer.

---

## 9. Security, abuse, performance

### 9.1 Security and abuse

- Capability split: the audience gets only the engage id. It is not derivable from the board id or the
  reverse (both random; room names are different hashes with different prefixes). The join page never
  loads board code or data.
- No authentication inside the engage room (00, 3.5). Anyone with the join link can write any key. What
  this plan guarantees regardless:
  - Board impact is bounded: the only path from the engage doc to the board doc is the snapshot, which is
    schema-checked, size-capped and written by a board member's client.
  - Every read is validated and capped (4.6). Malformed data is skipped, never thrown.
  - A tampered published def is repaired by the bridge (5.4, rule 2).
  - Not prevented: an audience member with developer tools can stop or switch the activity on other
    phones, overwrite or delete other people's answers, or flood the doc. The remedy is "End session" and
    a new session (new id). See open question 3.
- Text: every participant string goes through `cleanText` on write and again on read. On the canvas it is
  drawn with `fillText`; in the DOM it is a React text node. Never `innerHTML`. Participant text is never
  turned into links. SVG export escapes with the existing `esc`.
- QR: built from our own URL and the validated engage id. Drawn as canvas rects or one SVG path from the
  boolean matrix; the library's own renderers are not used.
- CSV: formula-injection guard (leading `'` on cells starting with `=`, `+`, `-`, `@`, tab, CR), RFC 4180 quoting.
- "Anonymous" means no name is stored. The random participant key stays in the session data, peers see
  each other's network addresses (WebRTC), and `at` timestamps are stored. The editor help text says so.
- Join page hygiene: CSP meta and `no-referrer` are injected by the existing build plugin for every HTML
  entry; `noindex`; the id sits in the URL fragment and is not sent to the web server; no third-party requests.
- MCP: the engage id is read from the board, never accepted as input. Raw responses are returned only for
  named activities, without participant keys, capped, with the untrusted note. Engage tools share the
  per-user rate limit. `respond_activity` cannot answer for anyone but the agent's own key.
- Local storage holds a random key and a name; nothing else. Session docs older than 7 days are deleted.
- Product naming: no competitor names in ids, file names, CSS classes, copy or assets.

### 9.2 y-webrtc 10.3 at about 100 peers

Read from `y-webrtc@10.3.0/src/y-webrtc.js` (not measured; the load script in 9.4 is the check):

1. `maxConns` (default `20 + floor(random * 15)`) limits only what a peer *initiates*: on an `announce`
   from someone else it opens a connection when `webrtcConns.size < maxConns`. Incoming offers are always
   accepted, so a peer can end up above its own `maxConns`.
2. A peer announces when its signaling socket connects (always), and again whenever one of its peer
   connections closes or errors (only while below `maxConns`). There is no periodic announce.
3. Every signaling message (announce, offer, answer, each ICE candidate) is published to the whole room
   topic and decrypted by every subscriber; non-addressees then drop it.
4. Doc updates and awareness updates are re-broadcast to all connected peers whatever their origin
   (gossip). Yjs and the awareness protocol emit nothing for already-known data, so the flood stops.
5. `simple-peer` defaults: public STUN only, no TURN.

Consequences:
- Topology: a newcomer is contacted by every peer that still has free slots. Peers fill up in arrival
  order, so with equal `maxConns` the mesh is a band (each peer linked to roughly `maxConns / 2` earlier
  and later arrivals). With the default 20 to 34, the first 21 to 35 peers form a full clique; if the host
  were one of them and full, it would never contact later arrivals itself and would reach them only
  through several hops.
- Fix: give the host a `maxConns` above the expected audience so it always has free slots and contacts
  every newcomer directly (star plus a thin mesh). Give participants a small `maxConns` to cut gossip.
- Proposed values: host `64`, participant `8 + random(0..3)`, MCP agent `10`.
  - Up to 64 participants are one hop from the host. From 65 to 100 they reach the host through recent
    arrivals (band half-width about 4 to 5, so up to about 8 hops, each hop a few tens of ms).
  - Why not host = 110: Chromium caps RTCPeerConnections at 500 per page, and one report says closed
    connections did not free the budget. A host reconnecting to phones that sleep and wake could burn
    through it in a long session. 64 leaves room. If the load test shows multi-hop latency above 2 s,
    raise the host value before lowering the target.
- Healing: when a connection drops, both ends re-announce and peers with free slots reconnect (point 2).
  The participant watchdog (5.6) covers the case where a group is cut off from the host and nobody in it
  drops a connection.
- Gossip cost per unique update: one copy per connection. A participant with 10 connections receives 10
  copies of every answer and every awareness update; the host with 64 receives 64.
  - Answers: 100 answers in 10 s is 100 messages/s at a phone for those 10 s. Fine.
  - Awareness: each client renews its state every 15 s (fixed in y-protocols). At 100 clients that is
    about 7 unique updates/s, so about 70 small messages/s at a phone (roughly 5 to 10 KB/s, 20 to 35 MB
    per hour) and about 430/s at the host. Acceptable for a session of an hour, but it is the main steady
    cost. Keep the state tiny (`{ r, k }`). Fallback in 12.4 if measurements are worse.
- Signaling load: about 500 connections at 100 peers, each needing roughly 10 to 15 signaling messages,
  all fanned out to 100 subscribers: on the order of 0.5 to 1 million deliveries during the join burst.
  The single public signaling server is a shared community resource with unknown limits. Sessions near
  100 people should use a self-hosted signaling server (`VITE_SIGNALING_URLS`). Say so in the README.
- NAT: without TURN, a phone behind a symmetric NAT (some mobile carriers, strict office Wi-Fi) cannot
  connect to peers behind port-restricted NATs. It still gets in if any reachable peer accepts it, but
  some people will land on J2. Screen J2 tells them to switch network. See open question 2.
- Phones that lock the screen lose their connections; on return the page reconnects (5.6).

### 9.3 Performance targets (100 participants, 10 cards, mid-range phone and laptop)

- Bridge: `collect` + `aggregate` for one activity with 200 respondents under 5 ms on a laptop; at most
  one board write per activity per second; no write when nothing changed.
- Board doc growth: one `results` value per second per open activity while answers change. Each kind
  states its snapshot cap; all must stay under `MAX_RESULTS_BYTES`. Yjs keeps only the latest value of a
  map key plus a small tombstone per overwrite.
- Canvas: a card redraws when its record changes (once a second at most) and during camera moves; kinds
  must cache layout per snapshot object (the store hands out the same object until the next write).
- Overlays: at most 12 DOM overlays; position updates in the camera callback without React re-render
  (set `style.transform` on refs).
- Join page: first render without waiting for the network; JS for the entry at most 200 KB gzip (checked
  by `check-join-bundle.mjs`); no canvas engine, no emoji data, no shape packs.
  As built (after kinds 02-06 and 10): "entry" means the static import graph. The activity screens
  (ActivityHost and every kind's participant UI) load as an on-demand chunk (`src/join/activitySlot.ts`),
  and the whole graph including on-demand chunks is capped at 260 KB gzip. The schema package declares
  `sideEffects` (only `engage/kinds.ts` registers on import), so the join page no longer ships board-only
  schema modules (svg, packs, library, themes). New kinds: keep participant UIs in the activity chunk
  (or their own lazy chunk); never import them from `JoinApp.tsx` or `main.tsx`.
- Participant results view recomputes at most once a second.
- Host count view updates at most once a second.

### 9.4 Manual checks before merge (not in CI)

- `scripts/engage-load.mjs` (dev script, needs `@roamhq/wrtc` and a local signaling server from
  `npx y-webrtc-signaling`): one host with `maxConns` 64 and N participant peers (default 100) in Node.
  Report: time until every peer has the session, connections per peer, time from the last of N answers to
  the host having all N. Pass: all peers have the session within 30 s; host has all answers within 5 s.
- Two phones (iOS Safari, Android Chrome) on mobile data and a laptop on Wi-Fi: join by QR, answer the
  dev test activity, lock and unlock a phone, toggle airplane mode around a Send, hide and show results, reset.
- Project the full-screen join view and scan it from 5 m.

---

## 10. Acceptance criteria and scope

### 10.1 Checklist (each item is covered by a named test or a manual check in 9.4)

- [ ] `npm run typecheck && npm test && npm run build` pass; `node scripts/check-licenses.mjs` passes with `lean-qr`.
- [ ] `/join/` is built as its own entry; `check-join-bundle.mjs` passes (no engine module, size budget).
- [ ] The landing page still loads no canvas code (`graph.test.ts`).
- [ ] `engageRoomOptions` is the only way engage providers get their room name and password; the room
      name starts with `obe1-`; the board id never appears in join page code paths.
- [ ] A board member can start and end a session; the link is in the board's collab map and is not undoable.
- [ ] A join card shows a scannable QR for `/join/#<engageId>` and the link; "Hide QR code" works; the
      full-screen view opens and closes with the keyboard.
- [ ] With the test kind: add card, edit, Start, three participants answer, card shows "3 answers" and the
      chart within 2 s, Hide results, Show results, Stop, Reopen, Stop, Export to stickies (frame next to
      the card, one undo step), Download CSV, Reset (card back to Draft).
- [ ] Starting one activity stops the other open one on every host.
- [ ] Undo and redo on the host never change `results`; resizing a live card does not lose results.
- [ ] Copy and paste of a card gives a Draft card.
- [ ] A client without a kind shows "Update needed" and keeps the record intact.
- [ ] Join page: screens J0 to J8 with the exact copy; works at 320 px; focus and live region behavior;
      name asked only for named activities; reload keeps state; offline answer is delivered after reconnect.
- [ ] Stale-revision, malformed, oversized and over-cap responses are ignored and do not throw.
- [ ] Two hosts produce identical snapshots and do not ping-pong writes.
- [ ] Participant count shows on host tabs; reactions from phones float on the host screen and can be turned off.
- [ ] Presenting: a slide with a draft activity starts it; leaving the slide stops it; the setting turns this off.
- [ ] "Answer here" lets a board member answer from the board with a separate participant key.
- [ ] "The host is away." and "Take over" work after the host tab closes.
- [ ] MCP: the five tools exist in order, with the shapes in 6.1; `runKindContract(testKind)` passes;
      `get_session` reports `engage`.
- [ ] The test kind is not registered in a production build (the string `Test activity` is absent from `dist/assets`).
- [ ] No "miro" in any new file name, id, class, asset or UI copy.
- [ ] 00 is updated with section 12.

### 10.2 Out of scope for 01

- Every real activity kind (02 to 11), quiz timing, leaderboard, Q&A upvote keys.
- Join codes, TURN relays, a sync server for engage docs (Hocuspocus), accounts, roles.
- Signed responses or any tamper-proofing against a hostile audience member (open question 3).
- Kicking a participant, profanity filters, moderation queues (09 may add moderation for Q&A).
- Table export, PDF or image reports of results (PNG/SVG board export already includes the cards).
- Showing audience reactions to board members who are not hosting.
- Translations of the join page.
- Results history across sessions (a new run on the same card replaces its results after a confirm).

---

## 11. Open questions for the product owner

1. **One activity on devices at a time?** This plan stops the open activity when another starts (like
   Mentimeter's one active slide). The data model allows several. Plan 09 (Q&A) may want a Q&A that stays
   open in the background all session.
   Recommendation: keep one at a time in 01; let 09 propose a "runs in the background" flag for its kind.

2. **No TURN relay means some phones cannot join** (strict NAT on mobile data or office Wi-Fi; typically a
   minority, but in a room of 100 it will be noticed). A relay costs money and is a server we operate.
   Recommendation: ship without it, with the clear J2 message and README advice; add an optional
   `VITE_ICE_SERVERS` build setting in a follow-up so self-hosters can plug in their own TURN.

3. **Is courtesy-level integrity enough for v1?** Anyone with the join link and developer tools can
   disturb a session (stop it on other phones, overwrite answers). Fixing this needs signed host state
   and per-participant signing keys (WebCrypto ECDSA; a longer QR is not needed).
   Recommendation: accept for v1, as boards already work this way; write a follow-up plan
   ("12-signed-engage") if sessions with untrusted audiences become a real use.

4. **Should every board member see the live participant count and reactions?** Today only host tabs do,
   because relaying them into the board doc costs writes and history.
   Recommendation: hosts only in v1. The host screen is the one being shared.

5. **Public signaling for big sessions.** At about 100 people the join burst puts real load on the one
   public y-webrtc signaling server, which we do not operate.
   Recommendation: document a soft limit ("works best up to about 50 people on the default setup; for
   more, self-host signaling") in the Engage panel help and README, rather than block joins.

---

## 12. Proposed changes to 00

Small, but they differ from the text of 00, so 00 must be edited in the same PR (commit 3).

1. **Results live in a top-level record field `results`, not in `props.results`** (00, 3.2).
   Why: `props` is one JSON value in the Y.Doc. With results inside it, the bridge's once-a-second write
   would (a) race with resize and def edits from another tab and overwrite them, and (b) make the host's
   undo of any `props` edit a silent no-op, because Yjs will not restore a map value that an untracked
   write replaced since. A separate key on the record map has neither problem, is still part of the
   record (deleted with it, validated by `parseRecord`, visible to MCP), and `BoardStore.writeFields`
   already writes per field. The bridge writes it with an origin outside the undo scope.
2. **The stored value is a snapshot envelope** `{ session, rev, state, hidden, respondents, data }`, not
   the bare kind results. Why: board members who are not in the engage doc need the card's state and
   counter, and the card must tell results of the live session from old ones.
3. **`EngageLink` gains `sessionId`; `EngageSession` gains `reactions: boolean`.** Why: (2) needs a
   session id that is not the engage id (snapshots are stored on shapes and travel in board files; the
   engage id is a join secret). The reactions switch is the 01 decision 00 left open.
4. **Awareness carries the participant count only** (`{ r, k }`). "Answered" indicators come from the
   responses, which are already in the doc. Fallback if the load test shows awareness traffic is too
   heavy on phones: participants set no awareness state and instead write one `joined` key each to a
   `participants` map; the card then shows "N joined" as a running total instead of a live count.
5. **Tests use the existing `createRoot` + `act` pattern**, not React Testing Library (00, 3.7), to avoid
   a new dev dependency. A helper in `src/test/render.tsx` keeps kind tests short.
6. **New shape type `joincard`** next to `activity` (00, 3.2 names only `activity`). It stores
   `{ w, h, hideQr }` and no session data.
7. **`ActivityKind` additions**: `label`, `keys`, `maxItems?`, `canChange`, `examples`; `def` is a
   `ZodObject` extending `CommonDef` with a literal `kind`; `exportRows` rows may carry `value?: number`
   (used for the CSV second column and the sticky text suffix).
8. **Unknown kinds are stored, not dropped.** The record schema accepts a def of an unregistered kind up
   to `MAX_DEF_BYTES` so mixed client versions do not delete each other's cards.
9. **Closed means frozen.** After the final snapshot, late answers are not folded in unless the host
   reopens. 00 says "once more on close"; this spells out the consequence.
10. **`maxConns`**: host 64, participants 8 to 11, agent 10 (00 says 20 to 35 for everyone). Reason in 9.2.
11. **QR library**: `lean-qr` instead of `uqr` / `qrcode-generator` (2.4).

---

## 13. How a kind plugs in (checklist for plans 02 to 11)

A kind is one schema file, three small UI files, registrations, and tests. It does not touch the bridge,
the join flow, the card chrome, the controls or the MCP tool handlers.

1. **Schema** `packages/schema/src/engage/<kind>.ts` (no yjs, no DOM):
   - `XDef = CommonDef.extend({ kind: z.literal("<kind>"), ... })`. Every string field has a named max
     constant and is cleaned with `cleanText` by the editor and by MCP before it is stored.
   - `XResponse`, `XResults` with named caps. State the worst-case JSON size of `XResults` in the plan; it
     must be under `MAX_RESULTS_BYTES` (aim for under 16 KB).
   - Export `xKind: ActivityKind` with `label`, `keys`, `canChange`, `defaults`, `aggregate`, `exportRows`,
     `examples`. Register it in `engage/kinds.ts`.
2. **`aggregate` rules**: pure and deterministic; sorts whatever order matters itself; no clocks, no
   randomness, no locale-dependent calls (`localeCompare` without a fixed locale, `toLocaleString`);
   tolerates responses that no longer match the def (removed option, changed range): skip, never throw;
   output always validates against `XResults`, including for zero responses.
3. **Names**: when `def.anonymous` is true the envelopes you receive have no `name`. Results may include
   names only when it is false, and must cap how many.
4. **Def edits after answers**: say in the plan what each edit does to existing answers.
5. **`exportRows`**: at most `MAX_EXPORT_STICKIES` rows, most important first; `text` is plain text;
   `value` when there is a number worth showing; `color` only from `COLORS`.
6. **Join UI** `apps/web/src/engage/kinds/<kind>/Participant.tsx`: implements `KindJoinUI`; controlled
   (`value`, `onChange(value | null)`, null means "not valid yet"); no doc access; 44 px targets; works
   at 320 px; labels; no imports from `src/app/`. Optional `ParticipantResults`. Register in `kinds/join.ts`.
7. **Card** `.../card.ts`: implements `KindCanvasUI` (`drawCard` for the body box only, with
   `results = null` as the empty preview; `cardSvg`; `summary`). Use `CardEnv` colors and fonts only.
   Cache layout per results object. Register in `kinds/canvas.ts`.
8. **Editor** `.../Editor.tsx`: implements `KindEditorUI` (fields below the common ones, `icon`,
   `description`). Register in `kinds/editor.ts`.
9. **MCP**: nothing to code. The def joins the `create_activity` union through the registry, and
   `respond_activity` validates with the kind's `response`. Check that `examples` read well in the tool
   description. Add kind-specific MCP tests only for behavior the contract does not cover.
10. **Tests to ship** (00, 3.7):
    - `packages/schema/src/engage/<kind>.test.ts`: def, response and results accept good and reject bad
      input (caps, control characters, bad indexes); `aggregate` cases incl. stale rev (through
      `EngageDoc.collect`), duplicates, respondent cap, def changed after answers; `kindContract(xKind)`.
    - Two-doc sync: one test with `createRig` for the kind (publish, respond x3, snapshot, hide, reset).
    - `apps/web/src/engage/kinds/<kind>/Participant.test.tsx` with `mountJoin`: renders, validates,
      sends, sent state, results view.
    - `.../card.test.ts`: draws empty and filled states under two themes; SVG escapes text.
    - `packages/mcp/test/engage-<kind>.test.ts`: `runKindContract(xKind, { ... })`.
11. **Kinds with a time limit** (08): reuse the `Poll` timing pattern from `collab.ts`; put `endsAt` in
    the kind's def or propose a field on `PublishedActivity` in that plan.
12. **Kinds with another key layout** (09 upvotes): describe the keys in the plan, add a reader beside
    `collect`, and keep "each client writes only its own keys".
13. **Merge conflicts** are expected only in `engage/kinds.ts`, `kinds/join.ts`, `kinds/canvas.ts`,
    `kinds/editor.ts` (one line each).

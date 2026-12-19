# 02 Multiple choice (kind `choice`)

Status: plan only. Depends on `01-engage-core-and-join.md`. Fits `00-architecture.md`; the two places where 00
needs a change are in section 12.

Plan 01 is being written in parallel. Where this plan names a 01 file, hook or helper it has not seen, the name is
marked **(01)**. Use whatever 01 actually ships; do not build a second copy.

## 1. Summary and user stories

A question with 2 to 12 written options. The audience answers from their phones on the join page; the card on the
board shows live bars. One pick per person by default, or up to N picks.

- Facilitator: "I drop a Multiple choice card on the board, type a question and options, press Start, and watch
  bars grow. I can hide the bars until everyone has answered, stop, reset and run it again, and export the result."
- Participant: "I scan the QR code, tap my answer, press Send. I can change it until the host stops. Afterwards I
  see how the room answered (unless the host hides it)."
- Board viewer (board member who is not running the session): "I see the same card with the same live results,
  and they stay on the board after the session ends."
- AI agent (MCP): "I create a choice activity, start it, read counts and percentages, answer as a participant in a
  demo, reset and export, with the same limits as the UI."

## 2. Research

| Tool | Behavior we looked at | Source |
|------|----------------------|--------|
| Miro Engage | Settings: "Show results as percentages", "Anonymous votes", "Allow up to 20 votes per person", "Hide incoming answers". Phone: check or uncheck options, then submit. On the canvas votes can change until the activity stops. Controls: Start/Stop, Hide responses, Reset (only after stop; keeps settings), Edit, Export to stickies or table. Quiz is a separate activity: per-option correct mark, timer 15 to 120 s, presenter can respond off by default. | https://help.miro.com/hc/en-us/articles/31128769674130-Engage-activities |
| Mentimeter | "Select multiple options" toggle plus a number. Counts by default, "Show results in percentage" toggle. With several picks, each percentage is the share of participants who picked that option, not the share of all picks. Layouts: bars (default), pie, donut, dots. Square option images. "Set correct answers" exists but multiple choice does not score. Up to 30 options live. | https://help.mentimeter.com/en/articles/410459-multiple-choice-questions , https://help.mentimeter.com/en/articles/465574-why-can-t-i-add-more-options |
| Slido | Percentages by default, switchable to number of votes; options sorted by popularity. Several selections allowed, with a warning that percentages can pass 100%. Results visible or hidden per poll. Participants can change a response while the poll is active; the host can only stop that by locking or deactivating the poll. | https://community.slido.com/poll-types-210/create-and-run-a-multiple-choice-poll-854 , https://community.slido.com/poll-display-settings-221/display-multiple-choice-results-in-number-of-votes-509 , https://community.slido.com/community-q-a-7/how-to-prevent-changing-participants-from-changing-answers-on-a-poll-4263 |
| Poll Everywhere | "Each person may respond up to X times" per activity. | https://support.polleverywhere.com/hc/en-us/articles/1260801546890-Responses-per-participant |

Copy:
- Four settings: several picks with a limit, counts or percentages, anonymous, hide incoming answers.
- Change the answer until the host stops. Explicit Send button on the phone (no send-on-tap).
- Percent = share of people who answered (Mentimeter rule). With several picks the bars can add up to more than
  100%; the card says so.
- Reset only when stopped. Options keep the order the facilitator wrote (no sort by popularity: bars that jump
  around are hard to read on a board, and the order often carries meaning).

Skip, and why:
- Option images: the board has no image storage (shapes are SVG icons, emoji and GIPHY ids). Images would travel as
  data URLs inside both docs over WebRTC to 100 phones. The option is an object, so an image field can be added
  later without a migration.
- Pie, dots: v1 ships bars, plus a donut for single-pick questions (see 3.3). Pie adds nothing over donut; dots
  only read well under about 30 answers.
- Correct answers and scoring: plan 08 (quiz). The option object is ready for it (4.1).
- Segmentation by an earlier answer, sort by popularity, "Other" free-text option, per-option colors.
- Repeat picks on one option (5 dots on the same answer): that is dot voting, covered by the board `voting` tool
  and by plan 10 (100 points). See open question 1.

## 3. UX spec

### 3.1 Relation to the existing quick poll

| | Quick poll (round 2, stays) | Multiple choice activity (this plan) |
|---|---|---|
| Who answers | Board members, in the Poll side panel | Audience on phones via the join link; board members on the card |
| Where it lives | Board doc `collab.poll`, one at a time, not a shape | An `activity` shape on the canvas; many per board; results stay on the card |
| Picks | One | 1 to N |
| Ends | By itself after a duration | When the facilitator presses Stop |
| Needs an Engage session | No | Yes |
| MCP | `poll`, `get_session` | `create_activity`, `activity`, `respond_activity`, `get_activity_results` |

- The `poll` tool, `CollabDoc` poll methods, the Poll panel and the poll chip keep working unchanged. No migration.
- Poll panel help text gains one sentence: "For an audience on phones, add a Multiple choice activity instead."
- Shared pieces (section 7, step 7): the per-option counting function and the result-bars React component are
  used by both. Poll behavior and its tests do not change.

### 3.2 Facilitator setup on the canvas

- Insert: Engage menu **(01)** -> "Multiple choice". Creates an `activity` shape with `ChoiceDef` defaults at the
  viewport center, selected, editor open.
- Default card size 420 x 320 page px. Min 260 x 180. Resizable like a geo shape; no rotation handle change.
- Editor (DOM panel from **(01)**, this plan supplies the fields component):

| Field | Control | Default | Limits / validation |
|-------|---------|---------|---------------------|
| Question | text input, autofocus | "" | 1 to 200 chars after `cleanText`. Empty: Start disabled, hint "Add a question". |
| Options | list of text inputs, "Add option" button, remove button per row, up/down buttons | two empty rows | 2 to 12 rows, 1 to 80 chars each. Empty rows are dropped on save. Fewer than 2 filled: hint "Add at least 2 options". Duplicate text (case-insensitive): hint "Two options are the same" (warning, not a block). Enter in the last row adds a row. |
| Allow several answers | switch | off | Off = one pick. |
| Answers per person | stepper, shown when the switch is on | 2 | 2 to number of options (hard max 20). Lowered automatically when options are removed. |
| Show results as | segmented: Counts / Percent | Counts | |
| Chart | segmented: Bars / Donut | Bars | Donut disabled while several answers are on, hint "Donut needs one answer per person". |
| Anonymous | switch **(01 common)** | on | Help: "No names are stored. A random device id still is." |
| Hide incoming answers | switch **(01 common)** | off | Start value of the live Hide toggle. |
| Presenter can answer | switch **(01 common)** | off | |

- While the activity is open, or stopped with at least one answer: Question, option text, Show results as and
  Chart stay editable (fix a typo live; republished at once). Adding, removing or reordering options and changing
  the answer limit ask first: "Changing the options clears the N answers so far." Confirm runs Reset **(01)**, then
  applies the edit. Reason: answers store option positions (4.1).

### 3.3 The card (canvas 2D, also in PNG/SVG export)

Layout, top to bottom: kind label "Multiple choice" + state pill; question (up to 3 lines, then ellipsis); rows;
footer.

- Row (bars): option text left, value right, bar under the text. Row height = clamp((free height) / rows, 22, 56)
  page px; font follows row height. If rows do not fit: draw as many as fit and a last line "+N more".
- Value: `12` (counts) or `40%` (percent). Percent = round(100 * count / respondents); 0 respondents = `0%`.
- Bar width = count / max(1, highest count). The leading option(s) are not styled differently (no color-only cue).
- Donut (one pick per person only): ring left, legend right with text and value; slices in option order, colors
  from the theme palette in `COLOR_ORDER` skipping white/black/grey. Share = count / total picks. Falls back to
  bars when the card is narrower than 320 px or the def allows several picks.
- Footer: "N answered" (singular "1 answered"). With several picks: "N answered · pick up to K". When
  `results.truncated`: "Showing the first 200 people".
- Colors: surface `FRAME_BG`, border `FRAME_BORDER`, text `INK`, muted text `FRAME_LABEL`, bar track `OUTLINE`
  at 0.25 alpha, bar fill `ACCENT`. All are live theme bindings from `engine/theme.ts`, so every theme (including
  Glass and dark ones) works with no per-theme code. Surface drawn with `rectSurfacePath` + `fillSurface` like
  frames. No hex literals in the card code.

States:

| State | When | Card shows |
|-------|------|-----------|
| Draft | never started (`results` null, not published) | Pill "Draft". Rows with empty tracks, no values. Footer "Not started". Incomplete def: "Add a question and at least 2 options". |
| Open | published, `state: "open"`, results shown | Pill "Live" (accent). Bars update at most once per second. |
| Open, hidden | open and `hideResults` | Pill "Live". Rows without bars or values; footer "N answered · results hidden". |
| Closed | `state: "closed"` | Pill "Ended". Final bars. Hidden toggle still applies ("Results hidden"). |
| Reset | closed, revision bumped, no answers | Same as Draft but pill "Ready" and footer "Answers cleared". |
| Session over | no engage link, `results` present | Pill "Ended", bars from the stored snapshot. |

- State comes from the engage doc when this client has it open **(01)**; otherwise from the snapshot alone
  (`results` null = Draft, else Ended).
- A snapshot whose `rev` is lower than the published `revision` is drawn as empty (reset happened, new snapshot
  not written yet).
- Controls (Start, Stop, Hide/Show results, Reset, Edit, Export) are the common DOM controls from **(01)**. This
  plan adds no control. Export rows: one sticky per option, text `"<option> · <count> (<percent>%)"`; CSV columns
  `option,count,percent`.
- Answering on the canvas: when the activity is open, a selected card shows an "Answer" button in the context bar
  for board members (for the presenter only when `presenterCanAnswer`). It opens a small popover with the same
  `ChoiceAnswer` component as the join page (3.4), writing through the same respond path **(01)**.
- "Who answered" (not anonymous only): context bar button "Answers" opens a popover listing, per option, the names
  read live from the engage doc (capped at 200 names). Not stored on the board. This popover is also the screen
  reader path to the results (a real list; the canvas itself is not readable).

### 3.4 Participant join page (mobile first)

Component `ChoiceAnswer` renders inside the 01 activity frame (01 owns the header, name screen, waiting screen,
offline banner and reactions).

Screen A, answer:
- `<fieldset>` with the question as `<legend>`.
- Hint line: one pick "Pick one"; several "Pick up to K"; K equals the number of options "Pick any that apply".
- Options: native `<input type="radio">` (one pick) or `<input type="checkbox">` inside a full-width `<label>`,
  min height 48 px, 8 px gap, whole row tappable, long text wraps (no truncation).
- Several picks: counter "2 of 3 picked" (`aria-live="polite"`). At the limit, unpicked rows get
  `aria-disabled="true"` and a tap shows "You can pick up to 3. Unpick one first." (inline, polite live region).
  Rows are not `disabled`, so they stay focusable.
- Button "Send answer": disabled until at least one pick. Sticky at the bottom above the safe-area inset.
- No pre-selected option.

Screen B, sent (activity still open):
- Status "Answer sent" (`role="status"`), the participant's picks listed with a check mark.
- Button "Change answer" -> screen A with the current picks filled in; the Send button reads "Update answer".
  A text button "Remove my answer" appears there (writes an empty answer, returns to A with nothing picked and the
  status "Answer removed").
- Results block when not hidden: the shared `ChoiceBars` component, own picks marked "(you)"; footer "N answered".
  Hidden: "The host is hiding the results for now."

Screen C, ended:
- Heading "Voting has ended". Results block (or the hidden text). If the participant never answered: "You did not
  answer this one." No inputs.

Other states:
- Reset while on B or C: back to A, nothing picked, notice "The host cleared the answers. You can answer again."
- Option text edited while on A: text updates in place, picks stay.
- Offline or no peers on Send: 01 queues it; this screen shows B with "Will send when you are back online" instead
  of "Answer sent". A queued answer is dropped (with the reset notice) if the revision changed before it could send.
- Invalid or missing def in the engage doc: 01's generic "This activity can't be shown" screen.
- Send is debounced: one write per tap, and the button is disabled for 500 ms after a write.

Accessibility:
- Native inputs give radio/checkbox semantics, arrow-key and space behavior for free. Visible focus ring
  (`outline: 2px solid var(--ob-accent)`).
- Results are an `<ol>`; each item's text is "Pizza: 12 answers, 40%". Bars are `aria-hidden`. The results list is
  not a live region (it changes every second); only the "N answered" line is, and it is updated at most every 5 s.
- Own pick is marked with a check icon and "(you)" text, never by color alone.
- `prefers-reduced-motion: reduce`: no bar width transition.
- Works at 320 px width and at 200% text zoom (rows grow, nothing clips).

Theming: `choice.css` uses only `--ob-*` tokens (`--ob-panel`, `--ob-ink`, `--ob-muted`, `--ob-line`, `--ob-accent`,
`--ob-accent-soft`, `--ob-on-accent`, `--ob-hover`, `--ob-radius`). The join page gets the tokens from 01. A test
checks the file has no hex colors (same rule as `ui/collab/theme.test.ts`).

## 4. Data model

File: `packages/schema/src/engage/choice.ts`. Imports `cleanText` from `../collab`, `MAX_RESPONDENTS`, `KEY`,
`ResponseEnvelope`, `ActivityKind` and the common def fields from the 01 engage module **(01)**.

### 4.1 Schemas and caps

```ts
export const MIN_CHOICE_OPTIONS = 2;
export const MAX_CHOICE_OPTIONS = 12;
export const MAX_CHOICE_OPTION_TEXT = 80;   // same as MAX_POLL_OPTION
export const MAX_CHOICE_TITLE = 200;        // same as MAX_POLL_QUESTION
export const MAX_CHOICE_VOTES = 20;         // picks per person; same as MAX_VOTES_PER_PERSON

/** Already-clean text: writers call cleanText first, readers reject anything else. */
const clean = (max: number) =>
  z.string().min(1).max(max * 2 /* UTF-16 units */).refine((s) => cleanText(s, max) === s, "unclean text");

/**
 * One option. An object (not a bare string) so plan 08 can extend it:
 *   QuizOption = ChoiceOption.extend({ correct: z.boolean() })
 * and a later plan can add an image field. Options have no id: answers store positions.
 */
export const ChoiceOption = z.object({ text: clean(MAX_CHOICE_OPTION_TEXT) });

export const ChoiceDef = z.object({
  kind: z.literal("choice"),
  title: clean(MAX_CHOICE_TITLE).or(z.literal("")),          // "" allowed in a draft; Start needs it filled
  options: z.array(ChoiceOption).max(MAX_CHOICE_OPTIONS),    // a draft may hold 0 or 1; Start needs >= MIN
  maxVotes: z.number().int().min(1).max(MAX_CHOICE_VOTES),   // 1 = single choice
  showAs: z.enum(["count", "percent"]),
  chart: z.enum(["bars", "donut"]),
  anonymous: z.boolean(),
  hideResults: z.boolean(),
  presenterCanAnswer: z.boolean(),
});
// defaults(): { kind: "choice", title: "", options: [], maxVotes: 1, showAs: "count", chart: "bars",
//               anonymous: true, hideResults: false, presenterCanAnswer: false }

/** One participant's data: 0-based option positions. Empty = answer removed. */
export const ChoiceResponse = z.object({
  picks: z.array(z.number().int().min(0).max(MAX_CHOICE_OPTIONS - 1)).max(MAX_CHOICE_VOTES),
});

/** Snapshot on the board shape (props.results). Counts only: no names, no keys. About 100 bytes. */
export const ChoiceResults = z.object({
  kind: z.literal("choice"),
  rev: z.number().int().min(0).max(1e9),
  respondents: z.number().int().min(0).max(MAX_RESPONDENTS),
  votes: z.number().int().min(0).max(MAX_RESPONDENTS * MAX_CHOICE_OPTIONS),
  counts: z.array(z.number().int().min(0).max(MAX_RESPONDENTS)).max(MAX_CHOICE_OPTIONS),  // by option position
  truncated: z.boolean(),   // more than MAX_RESPONDENTS people answered
});
```

Helpers (exported, pure):

```ts
/** Start is allowed. Returns a user-facing reason or null. */
choiceReady(def): string | null
  // "Add a question" | "Add at least 2 options" | null
/** Picks one person may make right now. */
choiceLimit(def) = Math.min(def.maxVotes, def.options.length)
/** Clean raw editor/MCP input into a valid def: cleanText on title and options, drop empty options,
 *  cut to MAX_CHOICE_OPTIONS, clamp maxVotes to 1..MAX_CHOICE_VOTES, chart "donut" -> "bars" when maxVotes > 1. */
cleanChoiceDef(raw): ChoiceDef
/** Count picks per option position. Shared with the round-2 poll (CollabDoc.pollResults). */
countPicks(ballots: Iterable<readonly number[]>, options: number): number[]
/** round(100 * n / respondents); 0 when respondents is 0. */
choicePercent(n, respondents): number
```

If 01 already defines the common def fields as a shared object (`title`, `anonymous`, `hideResults`,
`presenterCanAnswer`), spread it instead of repeating them; keep the `title` cap at `MAX_CHOICE_TITLE` or 01's
common cap, whichever 01 chose.

### 4.2 Y.Doc keys (all defined by 00/01; listed for the reviewer)

- Board doc: `records[shapeId].props = { w, h, def: ChoiceDef, results: ChoiceResults | null }`.
- Engage doc: `activities[activityId] = PublishedActivity { def: ChoiceDef, state, openedAt, closedAt, hideResults,
  revision }`; `responses["${activityId}|${participantKey}"] = ResponseEnvelope { rev, at, name?, color?, data:
  ChoiceResponse }`. One key per participant; a new answer overwrites it. No per-item keys for this kind.

### 4.3 Reading one answer

```ts
readChoicePicks(def, data): number[]
  r = ChoiceResponse.safeParse(data); if (!r.success) return []
  out = []
  for i of r.data.picks:
    if (i < def.options.length && !out.includes(i)) out.push(i)   // drop out-of-range and repeats
  return out.slice(0, choiceLimit(def))                           // over the limit: keep the first K
```

Same rule as `readBallot` in `collab.ts` (slice to the limit instead of rejecting), so an honest client that raced
a limit change still counts.

### 4.4 Aggregation

```ts
aggregate(def, responses, ctx /* { revision, closedAt } , see section 12 */): ChoiceResults
  byKey = new Map<string, number[]>()
  for { key, env } of responses:
    if (!KEY.test(key)) continue                       // malformed participant key
    if (env.rev !== ctx.revision) continue             // stale (before a reset) or from the future
    if (ctx.closedAt !== null && env.at > ctx.closedAt + TIMER_SKEW_MS) continue   // sent after Stop
    byKey.set(key, readChoicePicks(def, env.data))     // same key twice in the input: the later entry wins
  people = [...byKey].filter(([, p]) => p.length > 0)  // removed answers are not respondents
               .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))   // deterministic on every client
  truncated = people.length > MAX_RESPONDENTS
  kept = people.slice(0, MAX_RESPONDENTS)
  counts = countPicks(kept.map(([, p]) => p), def.options.length)
  return { kind: "choice", rev: ctx.revision, respondents: kept.length,
           votes: sum(counts), counts, truncated }
```

Edge cases, each with a test (section 8):
- Stale `rev`, future `rev`: ignored.
- Malformed `data` (not an object, picks not an array, floats, negatives, strings, more than 20 entries): ignored.
- Out-of-range position after an option was removed: that pick is dropped; a person whose picks all dropped is not
  a respondent.
- Repeated position: counted once.
- More picks than the limit: first K kept.
- More than 200 respondents: first 200 by key order counted, `truncated: true`.
- Anonymous or not: the result is identical (names are never read here).
- Empty input: `respondents 0`, `counts` all zero with one entry per option.
- Output has no timestamp and no dependence on input order, so two facilitator tabs write the same value.

`exportRows(def, results)`: one row per option in order, `text = "<option> · <count> (<percent>%)"`, no color.
Options past `results.counts.length` (def edited since) count as 0.

## 5. Realtime sync

| Who | Writes | When |
|-----|--------|------|
| Facilitator tab (bridge, 01) | engage `activities[id]` (publish, republish, stop, hide, reset) | on the control, and on a text/display edit while open |
| Facilitator tab (bridge, 01) | board `props.results` | at most 1 per second while open, once on close, `null` on reset |
| Participant (join page or card popover) | own `responses` key | on Send / Update / Remove only, never per tap |
| MCP `respond_activity` | the agent's own `responses` key | per call |

Bridge rules this kind relies on (01 implements; state them in the PR if 01 differs):
- Skip the board write when the new snapshot deep-equals the stored one (no doc growth while nobody answers).
- Write `props` as read-modify-write inside one transaction with an origin outside the undo scope; never touch
  `def` in that write.
- Do not write results while the activity is a draft or closed (except the final write on close and the `null` on
  reset). This keeps a concurrent `def` edit from being overwritten: `props` is one JSON value, last writer wins.

Conflict cases:
- Two facilitators press Start/Stop at once: last writer wins on `activities[id]`; both values are valid.
- Reset racing an answer: the answer carries the old `rev` and is ignored. The join page sees the new revision and
  shows "The host cleared the answers".
- Text edit of an option while people answer: positions do not change, answers stay valid.
- Structural edit (add/remove/reorder, limit change) always goes through Reset first (3.2), so no answer is ever
  read against a different option list.
- A participant writes after Stop (clock skew or a modified client): dropped by the `closedAt` rule in 4.4 when its
  `at` is late; a forged early `at` is a known courtesy limit (section 9). The board snapshot is not rewritten
  after the final close write either way.
- Participant overwrites someone else's key: possible in P2P (00 section 3.5). One fake answer replaces one real
  one; the respondent count does not grow.
- Join page results: computed locally with the same `aggregate()` from the engage doc, throttled to 1 per second
  with a trailing call, so phones and the board agree.

## 6. MCP exposure

No new tools. This plan adds the `choice` member to the registry-built unions of the 01 tools and tests them.

`create_activity` input member:

```jsonc
{ "boardId": "…", "kind": "choice",
  "def": { "title": "Where do we eat?",
           "options": [{ "text": "Pizza" }, { "text": "Salad" }, { "text": "Tacos" }],
           "maxVotes": 2,                 // optional, default 1
           "showAs": "percent",           // optional, default "count"
           "chart": "bars",               // optional, default "bars"
           "anonymous": true, "hideResults": false, "presenterCanAnswer": false },   // optional
  "x": 0, "y": 0 }
```

- Input schema: `ChoiceDef` with every field except `title` and `options` optional, `options` min 2. The handler
  fills defaults and runs `cleanChoiceDef`; then `choiceReady` must pass or the call fails with `invalid_input`
  ("Add at least 2 options").
- Description text added to the tool: "choice: 2-12 options, maxVotes 1-20 picks per person (capped at the number
  of options), showAs count|percent, chart bars|donut (donut only with maxVotes 1)."
- Output: `{ shapeId, kind: "choice", def }` (def as stored).

`respond_activity` input member:

```jsonc
{ "boardId": "…", "shapeId": "shape:abc123", "data": { "picks": [0, 2] } }   // [] removes the answer
```

- Errors (`invalid_input`): activity not open; a position out of range ("option must be 0 to 2"); repeats; more
  picks than the limit ("only 2 picks per person"). The MCP path rejects instead of slicing, like `setPollBallot`.
- Output: `{ shapeId, yourPicks: [0, 2], results }` with `results` as below (omitted while hidden).

`get_activity_results` output for this kind:

```jsonc
{ "shapeId": "shape:abc123", "kind": "choice",
  "state": "open",                    // draft | open | closed
  "hidden": false,
  "def": { /* ChoiceDef */ },
  "results": { "respondents": 31, "votes": 47, "truncated": false,
               "options": [ { "index": 0, "text": "Pizza", "votes": 20, "percent": 65 },
                            { "index": 1, "text": "Salad", "votes": 9,  "percent": 29 },
                            { "index": 2, "text": "Tacos", "votes": 18, "percent": 58 } ] },
  "yourPicks": [0, 2],
  "responses": [ { "name": "Ann", "picks": [0, 2], "at": 1790000000000 } ]   // only when not anonymous; capped by 01
}
```

- `percent` is always present (share of respondents), whatever `showAs` says.
- Results are returned even when `hidden` is true (the agent is a board member); `hidden` tells it not to announce
  them. Option text and names carry the existing `UNTRUSTED_NOTE`.
- `activity` (start, stop, hide_results, show_results, reset, export_stickies) needs no kind-specific input. Start
  fails with the `choiceReady` reason when the def is incomplete.
- CLAUDE.md requires MCP parity in `BoardApi`, tools and script typings. If 01 exposes activities on `BoardApi`
  (`packages/mcp/src/board/api.ts`) and in the `run_board_script` typings (`packages/mcp/src/codemode`), add the
  `choice` def, response and results types there in step 8, with a script test in `packages/mcp/test/script.test.ts`
  (create a choice activity from a script, read its results). `summarize()` for an `activity` shape of this kind
  returns `{ type: "activity", kind: "choice", text: title }`.
- The `poll` tool is untouched. Its description gains: "For an audience joining from phones use create_activity
  kind choice."

## 7. Files and implementation order

Paths under `apps/web/src/engage` and `apps/web/src/join` follow 01; move the files to wherever 01 put its
equivalents. One commit per step; each must pass `npm run typecheck && npm test`.

1. `packages/schema/src/engage/choice.ts`, `choice.test.ts`: constants, schemas, helpers, `aggregate`,
   `exportRows`, the `choiceKind: ActivityKind` entry. Register it in the 01 registry file and add `ChoiceDef` /
   `ChoiceResults` to the `ActivityDef` / `ActivityResults` unions (one line each).
2. `packages/schema/src/collab.ts`: `pollResults()` calls `countPicks` (moved to a small yjs-free file
   `packages/schema/src/tally.ts`, imported by both `collab.ts` and `engage/choice.ts`). No behavior change;
   existing `collab.test.ts` must pass untouched.
3. `apps/web/src/engage/ui/ChoiceBars.tsx`, `choice.css`, `ChoiceBars.test.tsx`: result list (bars, values,
   "(you)" marks, hidden text). Props: `{ options: string[]; counts: number[]; respondents: number; showAs; mine?:
   number[] }`. Imports nothing from `src/app`.
4. `apps/web/src/join/kinds/ChoiceAnswer.tsx`, `ChoiceAnswer.test.tsx`: screens A, B, C of 3.4; registered in the
   01 join-page kind map.
5. `apps/web/src/app/engine/activity/choiceCard.ts`, `choiceCard.test.ts`: `choiceCardLayout(def, results, box,
   state)` (pure: rows, values, bar widths, "+N more") and `drawChoiceCard(ctx, s, env, live)`; hooked into the
   `activity` case that 01 adds to `drawShape` in `engine/render.ts`, and into SVG export if 01 exports cards.
6. `apps/web/src/app/ui/engage/ChoiceEditor.tsx`, `ChoiceEditor.test.tsx`: fields of 3.2, the confirm-then-reset
   path for structural edits; registered in the 01 editor kind map. Engage menu entry "Multiple choice". Card
   popovers "Answer" and "Answers" (context bar section under `ui/contextbar/sections/`).
7. `apps/web/src/app/ui/collab/CollabBar.tsx`: `PollResults` renders `ChoiceBars` (bar scale changes from
   "relative to the top option" to the same rule, which is identical); remove the now unused `.ob-poll-row*` and
   `.ob-poll-bar` rules from `ui/app.css`; keep `.ob-poll-option` (the theme test requires it). Add the help
   sentence from 3.1.
8. `packages/mcp/src/tools.ts`, `packages/mcp/test/engage.test.ts`: union members, descriptions, the stricter
   `respond_activity` validation, results view (`choiceView`, next to `pollView`).
9. Two-doc sync test `apps/web/src/sync/engage.choice.test.ts` (uses the 01 test harness).
10. Donut chart in `choiceCard.ts` (last, so it can be cut without touching anything else; if cut, remove
    `"donut"` from the enum and the editor control in the same commit).
11. Docs: one paragraph in the README feature list or the FAQ page if 01 added an Engage entry there.

No new dependency. No CSP change. No new Vite entry.

## 8. Tests

`packages/schema/src/engage/choice.test.ts`
- def: accepts defaults; accepts 12 options; rejects 13; rejects option text of 81 chars; rejects text with a
  control char or a bidi override; rejects `maxVotes` 0, 21, 1.5; rejects unknown `showAs` / `chart`.
- `cleanChoiceDef`: trims, strips control chars, drops empty options, cuts to 12, clamps `maxVotes`, turns donut
  into bars when `maxVotes > 1`.
- `choiceReady`: empty title; one option; ok.
- response: accepts `[]`, `[0]`, 20 entries; rejects 21 entries, `-1`, `12`, `1.5`, `"0"`, missing `picks`.
- `readChoicePicks`: drops out-of-range, drops repeats, slices to the limit, single choice with two picks keeps
  the first.
- `aggregate`: empty; three people single choice; several picks (percent over 100 in total); stale rev ignored;
  future rev ignored; late `at` after `closedAt` ignored, within skew counted; malformed data ignored; bad key
  ignored; same key twice, later wins; removed answer (`[]`) not a respondent; option removed from def; 201
  respondents gives 200 and `truncated`; result equal for shuffled input; result equal with and without names;
  output passes `ChoiceResults.parse`.
- `countPicks`, `choicePercent` (0 respondents, rounding 1/3 and 2/3).
- `exportRows`: text format; def longer than counts.
- `parseRecord`: an `activity` shape with a valid choice def and results round-trips; with a bad def is rejected.

`packages/schema/src/collab.test.ts`: unchanged, must pass (poll regression).

`apps/web/src/sync/engage.choice.test.ts` (board doc + engage doc + 3 participant docs, `Y.applyUpdate`)
- publish copies the def; three participants answer; board `props.results` equals the expected snapshot.
- a participant changes the answer; snapshot follows; respondent count stays 3.
- hide: snapshot still written; published `hideResults` is true on every participant doc.
- stop: final snapshot written; an answer written afterwards with a late `at` does not change it.
- reset: revision bumped, `results` null, old answers ignored, a new answer counts alone.
- text edit while open republishes and keeps the counts.
- two bridges on two board docs produce byte-equal snapshots (no ping-pong: second write is skipped).

`apps/web/src/join/kinds/ChoiceAnswer.test.tsx` (jsdom + RTL)
- single choice renders radios with the question as legend and "Pick one"; Send disabled until a pick; Send writes
  `{ picks: [1] }` once.
- several picks: checkboxes, counter text, the limit message on an extra tap, no write over the limit.
- sent screen: "Answer sent", picks listed, results shown; hidden text when `hideResults`.
- Change answer refills the picks, button reads "Update answer"; Remove my answer writes `{ picks: [] }`.
- closed: no inputs, "Voting has ended", "You did not answer this one." when no answer.
- reset notice and empty selection.
- offline (01 hook reports queued): "Will send when you are back online".
- option text is rendered as text (a `<b>` in an option shows literally).

`apps/web/src/engage/ui/ChoiceBars.test.tsx`
- counts vs percent values; item text "Pizza: 12 answers, 40%"; bars `aria-hidden`; "(you)" on own picks; zero
  respondents renders 0 values without NaN widths.
- `choice.css` has no hex colors and uses `var(--ob-accent)` for the bar fill.

`apps/web/src/app/engine/activity/choiceCard.test.ts` (stub ctx pattern from `render.test.ts`)
- layout: 2, 6 and 12 options at the default size; "+N more" at the minimum size; bar widths 0 with no answers.
- text per state: Draft "Not started", Live values, hidden "results hidden" with no values drawn, Ended, reset
  "Answers cleared", stale `rev` snapshot drawn as empty, truncated footer.
- `drawShape` on an `activity` shape with a choice def does not throw for each state and uses the active theme's
  `ACCENT` after `setActiveTheme`.
- donut only with `maxVotes === 1` and width >= 320, else bars.

`apps/web/src/app/ui/engage/ChoiceEditor.test.tsx`
- defaults; add up to 12 then the Add button is gone; remove down to 2; empty rows dropped on save; duplicate
  warning; stepper max follows the option count; donut disabled with several answers; structural edit with answers
  asks, confirm calls reset then saves, cancel changes nothing; text edit with answers saves without asking.

`apps/web/src/app/ui/collab/*`: existing `theme.test.ts` and `PresenterBar.test.tsx` pass; add one test that the
poll results panel still lists every option with its count.

`packages/mcp/test/engage.test.ts` (in-memory client)
- `create_activity` choice: defaults filled; one option fails; 13 options fails; `maxVotes` 21 fails.
- start, then `respond_activity` `[0]`; a human participant doc answers `[1]`; `get_activity_results` shows votes,
  percent, `yourPicks`, respondents 2.
- respond errors: not open, out of range, repeat, over the limit; `[]` removes.
- not anonymous: `responses` lists names; anonymous: no `responses`.
- hide_results sets `hidden: true` and results are still returned; reset empties; export_stickies creates one
  sticky per option with the expected text and respects `MAX_RECORDS`.
- `packages/mcp/test/collab.test.ts`: unchanged; the tool list still contains `poll`.

Build check: the 01 join-chunk-graph test still passes (nothing from `src/app/engine` reachable from the join
entry after adding `ChoiceAnswer` and `ChoiceBars`).

## 9. Security, abuse, performance

Security and abuse:
- All text (question, options, names) is rendered as React text nodes or canvas `fillText`. No `innerHTML`, no
  linkifying.
- Every read of a def, envelope or snapshot goes through its zod schema; `parseRecord` covers the shape.
- Caps: 12 options x 80 chars, title 200, 20 picks per answer, 200 respondents counted, snapshot about 100 bytes.
- No auth in P2P: a participant can vote under many random keys (ballot stuffing), overwrite another key, or
  forge `at`. Same courtesy level as board votes; say so in the editor help ("Anyone with the link can answer, and
  could answer more than once").
- "Hide incoming answers" hides the display only. Every joined device holds all answers. Do not present it as
  secrecy.
- "Anonymous" writes no name; the random device key stays in the engage doc (00 section 3.5).
- An oversized or hostile def from a peer fails `ChoiceDef` and the card and join page show the generic invalid
  state; nothing is drawn from it.

Performance (target 100 participants):
- `aggregate` is O(responses x picks): at most 200 x 20 operations, under 1 ms. Run at most once per second on the
  bridge and on each phone, with a trailing call.
- Board writes: at most one small `props` write per second, skipped when unchanged. An idle open activity writes
  nothing.
- Participant writes: one envelope per Send (about 80 bytes). 100 people answering twice is about 200 small updates.
- Card redraw: only when the snapshot or state changes; text layout cached by (def, size) inside
  `choiceCardLayout`'s caller.
- Join page: 12 rows, no virtualization needed.

## 10. Acceptance criteria and out of scope

Acceptance (each is checked by a test or a manual step in the PR description):
- [ ] A choice card can be added, edited (2 to 12 options, 1 to N picks) and started from the canvas.
- [ ] Start is blocked with a clear reason when the question or options are missing.
- [ ] A phone on the join link can pick, send, change and remove an answer while the activity is open, and cannot
      after Stop.
- [ ] Picking over the limit is prevented on the phone and rejected over MCP; a forged over-limit answer counts
      only its first K picks.
- [ ] The card shows counts or percentages as set; percent is the share of people who answered.
- [ ] Hide shows the answered count but no bars on the card and on phones; Show brings them back.
- [ ] Reset (only when stopped) empties the card and lets everyone answer again; old answers never reappear.
- [ ] Results stay on the card after the session ends and after a reload, and render in PNG/SVG export.
- [ ] Anonymous activities store no name in the engage doc; non-anonymous ones list names in "Answers" and MCP.
- [ ] The card and the join screens follow the board theme (no hex colors in `choice.css` or the card code).
- [ ] Join screens work at 320 px, by keyboard and with a screen reader (radio/checkbox roles, status messages).
- [ ] MCP: create, start, respond, results, hide, reset and export work for `choice`.
- [ ] The quick poll (panel, chip, `poll` tool, `get_session`) behaves exactly as before.
- [ ] The join bundle does not include the canvas engine.
- [ ] `npm run typecheck && npm test && npm run build` pass.

Out of scope:
- Option images, per-option colors, pie and dots charts, sort by popularity, "Other" free-text option.
- Correct answers, scoring, per-question countdown (plan 08).
- Repeat picks on one option; converting a quick poll into an activity; segmentation; editing a def over MCP
  (unless 01 ships a generic update tool).
- Persisting who picked what on the board.

## 11. Open questions (with a recommendation)

1. Does "up to N votes" mean N different options, or may one person put several votes on one option?
   Recommend different options only (matches the check/uncheck phone UI in the tool we follow). The schema cap stays
   20 so repeat votes can be added later without a migration; today the limit is effectively the option count.
2. Donut chart in v1? Recommend yes, single-pick questions only, as the last commit (step 10) so it can be dropped
   if review time is short. Bars remain the default.
3. Option images. Recommend no until the board has image storage. An emoji typed into the option text already
   works and covers the common "visual options" case.
4. Should hidden results also be withheld from the board snapshot (so board members and agents cannot read them)?
   Recommend no: hiding is a display courtesy, every device already holds the answers, and withholding would need a
   "hidden" input to `aggregate`. MCP returns `hidden: true` so agents stay quiet.
5. Should board members who are not the presenter answer on the card by default? Recommend yes (they are part of
   the room), with the presenter gated by "Presenter can answer".

## 12. Proposed changes to 00

1. `aggregate` cannot know which revision is current. 00 section 3.3 gives it `(def, responses)` but section 3.7
   asks each kind to test stale `rev`. Taking the highest `rev` seen would let one forged answer wipe the results.
   Proposed signature:

   ```ts
   aggregate(def: D, responses: Array<{ key: string; env: ResponseEnvelope<R> }>,
             ctx: { revision: number; closedAt: number | null }): S;
   ```

   `closedAt` lets every kind drop answers sent after Stop the same way. If 01 instead filters envelopes by
   revision and close time before calling `aggregate`, this plan's checks in 4.4 become no-ops and `ChoiceResults.rev`
   is filled by the bridge; either is fine, but one of them must be written into 00.
2. 00 section 3.3 says Edit is for "draft or stopped" and section 3.2 says "edits while open republish". Proposed
   wording: each kind declares which def fields are safe to edit while answers exist (for `choice`: title, option
   text, `showAs`, `chart`); any other edit runs Reset first.

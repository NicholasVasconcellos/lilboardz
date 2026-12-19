# 08: Quiz + Leaderboard

Status: plan only. Depends on `01-engage-core-and-join.md` (session, join page, bridge, registry, MCP engage tools)
and `02-multiple-choice.md` (option model, option editor, option bars). Fits `00-architecture.md`, except for the
four small additions in section 12 ("Proposed change to 00"), which this feature cannot work without.

Two registry kinds ship together:

- `quiz`: one question, 2 to 6 options, one or more marked correct, optional time limit, points for correct answers
  (more for fast ones), answer lock, reveal step, per-player feedback on the phone.
- `leaderboard`: a card with no question. It sums quiz points of the current engage session and shows the top 10;
  each phone also shows its own rank.

## 0. Assumptions about 01 and 02 (written in parallel)

If the merged code differs, adapt names only; the behavior below stays.

- 01 exports from `packages/schema/src/engage/core.ts`: `ActivityKind`, `ResponseEnvelope`, `PublishedActivity`,
  `EngageSession`, `EngageDoc` (read/write helpers over the engage Y.Doc, like `CollabDoc`), `registerKind`,
  `MAX_RESPONDENTS = 200`, `MAX_ACTIVITY_TITLE`, and a participant name cap.
- 01's bridge calls `kind.aggregate(def, entries)` where `entries` are all valid response-map values whose key
  starts with `${activityId}|`, with `key` = the rest of the key (so `"<participantKey>"` or, for multi-part keys
  like Q&A's, `"up|<questionId>|<participantKey>"`). Entries with a stale `rev` are already dropped.
- The activity id used in the engage doc is the board shape id.
- 02 exports from `packages/schema/src/engage/choice.ts`: `ChoiceOption = { id: KEY string, text }`,
  `MAX_CHOICE_OPTION_TEXT`, `cleanOptions()`, and a count helper `tallyOptions(options, picks)`; from the web app an
  option list editor (`OptionListEditor`), canvas bar drawing (`drawOptionBars`) and the join-page option button
  (`OptionButton`). If 02 stores picks as indexes instead of ids, store `correct` and `option` as indexes too.

## 1. Summary and user stories

- Facilitator: "I add a quiz card, type a question and answers, tick the right one, set 20 seconds, press Start.
  The room answers on phones. Time runs out, answers lock, I press Reveal, then show the leaderboard."
- Participant: "I scan the QR, type a nickname, tap an answer before the countdown ends, see 'Correct! +967',
  then my rank and the top 10."
- Board viewer (board member, not hosting): "I see the card count answers live, then the bars, the correct answer
  and the leaderboard. I never see which option is correct before the reveal."
- AI agent (MCP): "I create three quiz cards and a leaderboard, start each, optionally answer as a player, reveal,
  and read scores."

## 2. Research

| Tool | Behavior (source) |
|------|-------------------|
| Kahoot | Points = `round(max * (1 - (t / limit) / 2))`, max 1000; under 0.5 s gives full points; wrong or none = 0; no streak bonus; a question can be set to no points or double. Multi-select is all-or-nothing. [1] |
| Mentimeter | "Time-based" scoring 1000 down to 500, or "Fixed" 1000. Time to respond from 15 s. Leaderboard is an optional slide, top 10, after any question or at the end. Nickname + avatar in a lobby, remembered per device. Phone shows right/wrong. Results show when the countdown ends or everyone voted. Host can rename an offensive nickname. [2][3] |
| Slido | Default 20 s timer, can be removed. Name required for every quiz player even without sign-in. Host steps: lock voting -> reveal answer -> next. Leaderboard top 5 on screen, ranked by correct answers then speed; phone shows final placing. Multiple-correct needs all selected. [4] |
| Miro Engage | Quiz: tick/cross per option, first option correct by default, timer on/off, 15 to 120 s, default 30, "more points the faster you answer" (formula not published), presenter answer off by default. Leaderboard is a separate activity that sums the quizzes run in the same deck, can be added later. Start/Stop, Reset (stopped only), Hide responses. [5] |

Sources:
1. https://support.kahoot.com/hc/articles/115002303908
2. https://help.mentimeter.com/en/articles/410463-mentimeter-quiz-competition
3. https://help.mentimeter.com/en/articles/4305015-how-to-play-the-quiz-competition
4. https://community.slido.com/poll-types-210/create-and-run-a-quiz-538
5. https://help.miro.com/hc/en-us/articles/31128769674130-Engage-activities

What we copy:
- Kahoot's published formula and 0.5 s rule (only one with an exact public formula; Mentimeter's range is the same).
- Timer on/off, default 30 s, max 120 s; leaderboard as its own card summing the session's quizzes.
- Slido's explicit lock -> reveal steps and required names; Mentimeter's top 10 and phone feedback.
- Minimum 5 s instead of 15 s (product owner's range; fine for quick-fire rounds).

What we skip, and why:
- Multi-select all-or-nothing, type-answer questions, double points, streaks: more settings than value for v1.
- Music, avatars, podium animation: assets and bundle weight on the join page.
- Host renaming or removing a player: needs a moderation model; see open question 4.
- "Close when everyone answered": no reliable participant count in a P2P mesh.
- Team mode: one device per team already works.

## 3. UX spec

### 3.1 Quiz card on the canvas (board)

Card chrome (title bar, kind badge, state pill, control row) comes from 01. Default size 360 x 300, min 280 x 220.
Body drawn by `drawQuizBody` (canvas), colors only from `ACTIVE_THEME` tokens used by 01/02 cards.

Editor fields (01's activity editor panel, DOM):

| Field | Control | Default | Limits |
|-------|---------|---------|--------|
| Question | text input | "" (placeholder "Which planet is the largest?") | 1 to `MAX_ACTIVITY_TITLE` |
| Answers | 02's `OptionListEditor` plus a "Correct" checkbox per row | 4 empty rows, first one correct | 2 to `MAX_QUIZ_OPTIONS` (6), text 1 to `MAX_CHOICE_OPTION_TEXT`; at least 1 correct, at most options - 1 |
| Time limit | switch + number input (seconds) | on, 30 | `MIN_QUIZ_SECONDS` 5 to `MAX_QUIZ_SECONDS` 120, integer |
| Speed bonus | switch (disabled when time limit is off) | on | - |
| Reveal answer | radio: "When I press Reveal" / "Automatically when answers lock" | manual | - |

- No "Anonymous" switch: replaced by fixed help text "Players need a nickname. Quiz answers are never anonymous."
- No "Presenter can answer" switch (the host can see the answers).
- Start is disabled until the def passes `quizReady(def)`; tooltip names the first problem
  ("Add a question", "Add at least 2 answers", "Mark a correct answer", "Not every answer can be correct").
- Options and correct marks can only be edited when the card has no results (draft or after Reset). With results:
  those fields are read-only with the note "Reset the quiz to change answers."
- The canvas card never draws correct marks before the reveal (the board may be on a projector). They show only
  inside the editor panel. Help text in the editor: "Anyone with the board link can open this panel. Share only the
  join link with players."

Live card states:

| State | Card body | Controls |
|-------|-----------|----------|
| Draft (never started or reset) | Question, options with letter chips A to F, footer "30 s, speed bonus" or "No time limit" | Start, Edit |
| Open | Question, options (no bars), large countdown "0:12" (or "No time limit"), "17 answered" | Stop |
| Locked (closed, not revealed) | Bars per option with counts (01's Hide results replaces bars with "17 answered"), "Answers locked" | Reveal answer, Hide/Show results, Reset |
| Revealed | Bars; correct option(s) get a check icon, bold label and solid fill, others a hollow/hatched bar (not color only); footer "9 of 17 correct" | Hide/Show results, Reset, Export, Start (runs it again = Reset + Start, asks to confirm) |
| Reset | Same as draft; `props.results = null` | Start, Edit |

- Countdown repaint: while a timed quiz is open, the engage controller calls `editor.requestRender()` once per
  second (one interval for all open quizzes, cleared when none is open). No second DOM countdown.
- Export (01): stickies are one per option "B: Jupiter (9) ✓" and CSV has one row per player
  (name, answer, correct, seconds, points).

### 3.2 Leaderboard card on the canvas

- Created from the same "Add activity" menu as "Leaderboard". Default 320 x 420. Editor: Title only
  (default "Leaderboard").
- Draft with no data: trophy icon and "Scores appear after the first quiz is revealed."
- Open ("shown on devices") or closed: rows `rank  color dot  name  points`, top `LEADERBOARD_TOP` (10), as many as
  fit the card height; footer "37 players, 3 quizzes". Ties share a rank.
- Controls: Start (send to devices), Stop, Export. Reset and Hide results are disabled with the tooltip
  "Reset the quizzes to clear scores."
- It updates when started and whenever a quiz of the session is revealed or reset.
- Several leaderboard cards are allowed; they all show the same standings.

### 3.3 Participant join page (mobile), step by step

1. Name screen (always shown when the current activity is a quiz or leaderboard and no name is stored):
   - Title "Pick a nickname". Input (autofocus, `maxlength` = `MAX_QUIZ_NAME` 24, `autocomplete="nickname"`),
     button "Join".
   - Validation after `cleanText`: empty -> "Enter a nickname to play."
   - Help text: "Your nickname and score are shown to everyone in this session."
   - Stored by 01's name storage; changing it later (01's header control) applies from the next question.
2. Waiting: "Get ready. The next question is coming."
3. Question (state open):
   - Question text (heading), countdown bar + "12 s" (hidden when no limit).
   - One full-width button per option (min height 56 px), each with letter chip + text. One tap = final answer
     (no separate submit; see open question 1).
   - Joined mid-question: same screen with the time left.
4. Answered: chosen option stays highlighted, others disabled. Text "Answer locked." then, until the host stamp
   arrives, "Sending..."; after it arrives a check icon and "Waiting for the others."
5. Time's up without an answer: buttons disabled, "Time's up. No answer this round."
6. Locked (closed, not revealed): "Answers are locked. Waiting for the host to reveal."
7. Revealed:
   - Correct: "Correct! +967 points" (success color + check icon).
   - Wrong: "Not quite. Correct answer: Jupiter" (several correct: "Correct answers: A, C").
   - No answer: "No answer. Correct answer: Jupiter".
   - Answer sent but not stamped: "Your answer arrived after time ran out."
   - Below: "Total: 2,410 points, rank 4 of 37". Option bars when results are not hidden.
8. Leaderboard (current activity is a leaderboard): top 10 list, own row highlighted and marked "You". When own
   rank is over 10, a pinned last row "23. You, 1,120 points". No scores yet: "No scores yet." Player without any
   answer: "Answer a quiz question to get on the leaderboard."

Error, empty and offline states:
- Offline at tap: the answer is stored locally with its measured time and written when the connection returns;
  screen shows "No connection. Your answer will send when you're back online." It scores only if the host receives
  it before answers lock.
- Host disconnected (no stamp 5 s after sending): "Waiting for the host's device..." (answer stays queued in the doc).
- Activity reset while on screen: back to step 2.
- Session ended: 01's end screen plus final "You finished 4th of 37 with 2,410 points" when the player has a score.
- Malformed or unknown def: 01's "This activity can't be shown on this device."

### 3.4 Accessibility

- Option buttons are real `<button>`s in DOM order; chosen one has `aria-pressed="true"`.
- Countdown: visual bar is `aria-hidden`; a visually hidden `role="timer"` text updates every second, and an
  `aria-live="polite"` region announces only "10 seconds left", "5 seconds left", "Time's up".
- Result is announced through `role="status"`. Correct/wrong uses icon + text, never color alone.
- Leaderboard is an `<ol>`; own row has `aria-current="true"`.
- `prefers-reduced-motion`: no bar animation, countdown bar steps once per second, no confetti.
- Works at 320 px wide; targets at least 44 px; contrast from theme tokens (AA).

### 3.5 Theming

- Canvas: only `ACTIVE_THEME` tokens. Add no hex values to `render.ts` for these cards.
- DOM (editor fields, join page): only `--ob-*` custom properties; new classes prefixed `ob-quiz-` and `ob-lb-`.
  Extend the regex in `apps/web/src/app/ui/collab/theme.test.ts` (or 01's equivalent for the join page) so these
  rules are checked for hardcoded colors.

## 4. Data model

New file `packages/schema/src/engage/quiz.ts` (both kinds). All text through `cleanText`.

### 4.1 Constants

```ts
export const MIN_QUIZ_OPTIONS = 2;
export const MAX_QUIZ_OPTIONS = 6;
export const MIN_QUIZ_SECONDS = 5;
export const MAX_QUIZ_SECONDS = 120;
export const DEFAULT_QUIZ_SECONDS = 30;
export const QUIZ_MAX_POINTS = 1000;
/** A correct answer faster than this gets full points. */
export const QUIZ_INSTANT_MS = 500;
/** Answers that reach the host this long after the limit still count (network delay). */
export const QUIZ_GRACE_MS = 1500;
/** How much faster than the host's own measurement a player's claimed time may be. */
export const QUIZ_LATENCY_ALLOWANCE_MS = 2000;
/** Longest elapsed time stored for a quiz without a limit. */
export const MAX_QUIZ_ELAPSED_MS = 24 * 60 * 60 * 1000;
export const MAX_QUIZ_NAME = 24;
export const LEADERBOARD_TOP = 10;
/** Rows kept in a leaderboard snapshot (= MAX_RESPONDENTS). */
export const MAX_LEADERBOARD_ROWS = 200;
export const STAMP_PREFIX = "stamp";
```

### 4.2 Schemas

```ts
export const QuizDef = z.object({
  kind: z.literal("quiz"),
  title: z.string().max(MAX_ACTIVITY_TITLE),
  options: z.array(ChoiceOption).max(MAX_QUIZ_OPTIONS),          // from 02
  /** Option ids that are correct. Empty in the copy published to the engage doc until the reveal. */
  correct: z.array(z.string().regex(KEY)).max(MAX_QUIZ_OPTIONS),
  /** null = no time limit (the host stops it). */
  timeLimitSec: z.number().int().min(MIN_QUIZ_SECONDS).max(MAX_QUIZ_SECONDS).nullable(),
  speedBonus: z.boolean(),
  reveal: z.enum(["manual", "auto"]),
  anonymous: z.literal(false),
  presenterCanAnswer: z.literal(false),
});

/** Two values share the activity's key prefix in the responses map. */
export const QuizAnswer = z.object({            // key: `${activityId}|${participantKey}`, written by the player
  t: z.literal("answer"),
  option: z.string().regex(KEY),
  /** Player-measured ms from the question appearing on the device to the tap. */
  elapsedMs: z.number().int().min(0).max(MAX_QUIZ_ELAPSED_MS),
});
export const QuizStamp = z.object({             // key: `${activityId}|stamp|${participantKey}`, written by a bridge
  t: z.literal("stamp"),
  option: z.string().regex(KEY),
  /** Elapsed ms used for scoring. */
  ms: z.number().int().min(0).max(MAX_QUIZ_ELAPSED_MS),
});
export const QuizResponse = z.discriminatedUnion("t", [QuizAnswer, QuizStamp]);

export const QuizScore = z.object({
  key: z.string().regex(KEY), name: z.string().min(1).max(MAX_QUIZ_NAME), color: z.string().regex(HEX).optional(),
  option: z.number().int().min(0).max(MAX_QUIZ_OPTIONS - 1),     // index into def.options
  correct: z.boolean(), ms: z.number().int().min(0), points: z.number().int().min(0).max(QUIZ_MAX_POINTS),
});
export const QuizResults = z.object({
  sessionId: z.string().regex(KEY), rev: z.number().int().min(0),
  answered: z.number().int().min(0).max(MAX_RESPONDENTS),
  /** Per option, same order as def.options. All zero while open. */
  counts: z.array(z.number().int().min(0)).max(MAX_QUIZ_OPTIONS),
  revealed: z.boolean(),
  correctCount: z.number().int().min(0),        // 0 until revealed
  /** Empty until revealed. Sorted by points desc, ms asc, key asc. */
  scores: z.array(QuizScore).max(MAX_RESPONDENTS),
});

export const LeaderboardDef = z.object({
  kind: z.literal("leaderboard"),
  title: z.string().max(MAX_ACTIVITY_TITLE),
  anonymous: z.literal(false), presenterCanAnswer: z.literal(false),
});
export const LeaderboardResponse = z.never();
export const LeaderboardRow = z.object({
  rank: z.number().int().min(1), key: z.string().regex(KEY), name: z.string().min(1).max(MAX_QUIZ_NAME),
  color: z.string().regex(HEX).optional(), points: z.number().int().min(0),
  correct: z.number().int().min(0), ms: z.number().int().min(0),
});
export const LeaderboardResults = z.object({
  sessionId: z.string().regex(KEY), quizzes: z.number().int().min(0), players: z.number().int().min(0),
  rows: z.array(LeaderboardRow).max(MAX_LEADERBOARD_ROWS),
});
```

`defaults()`: quiz = `{ title: "", options: 4 x { id: randomId(), text: "" }, correct: [first id], timeLimitSec: 30,
speedBonus: true, reveal: "manual", anonymous: false, presenterCanAnswer: false }`; leaderboard =
`{ title: "Leaderboard", ... }`.

`quizReady(def)`: title non-empty; at least `MIN_QUIZ_OPTIONS` options with non-empty text and unique ids; at
least one and fewer than all options correct; every `correct` id exists. The schema itself allows empty `correct`
because the published copy is redacted.

### 4.3 Y.Doc keys

Board doc:
- `activity` shape, `props.def: QuizDef | LeaderboardDef`, `props.results: QuizResults | LeaderboardResults | null`.

Engage doc (no new root maps):
- `activities[shapeId]`: `PublishedActivity` with `def = redactQuiz(def)` until `revealed`, then the full def.
- `responses["<shapeId>|<participantKey>"]`: envelope with `data: QuizAnswer`, `name` required.
- `responses["<shapeId>|stamp|<participantKey>"]`: envelope with `data: QuizStamp`, `name`/`color` copied from the
  answer. `KEY` has no `|`, so two-part and three-part keys can't collide (a participant key "stamp" is still a
  two-part key).
- Leaderboard: `activities[shapeId]` only; no responses.

### 4.4 Pure functions (all in `quiz.ts`, all unit tested)

```ts
quizPoints(def, ms):                       // caller checked the answer is correct
  if def.timeLimitSec === null or !def.speedBonus: return QUIZ_MAX_POINTS
  if ms < QUIZ_INSTANT_MS: return QUIZ_MAX_POINTS
  limit = def.timeLimitSec * 1000
  return round(QUIZ_MAX_POINTS * (1 - (min(ms, limit) / limit) / 2))        // 1000 .. 500

redactQuiz(def) = { ...def, correct: [] }

quizEndsAt(pub) = def.timeLimitSec === null ? null : pub.openedAt + def.timeLimitSec * 1000   // host clock
```

Stamping (bridge only; `arrival(key)` = ms on this bridge's monotonic clock between seeing the question open and
seeing that answer, or null when this bridge did not see the question open live):

```ts
stampQuiz(def, pub, entries, arrival, now) -> writes[]:
  if pub.state !== "open" and not the one-time close sweep: return []
  limit = def.timeLimitSec === null ? null : def.timeLimitSec * 1000
  for e in entries where key is a single KEY and env.data.t === "answer":
    pk = e.key
    if entries has "stamp|" + pk: continue                       // first answer is final
    if option id not in def.options: continue
    if cleanText(env.name, MAX_QUIZ_NAME) === "": continue       // nickname required
    claimed = env.data.elapsedMs
    seen = arrival(pk)
    if limit !== null and (seen ?? claimed) > limit + QUIZ_GRACE_MS: continue     // too late, never stamped
    ms = seen === null ? claimed : max(claimed, seen - QUIZ_LATENCY_ALLOWANCE_MS)
    ms = clamp(ms, 0, limit ?? MAX_QUIZ_ELAPSED_MS)
    writes.push({ key: "stamp|" + pk, env: { rev: pub.revision, at: now, name, color, data: { t: "stamp", option, ms } } })
  return writes (at most MAX_RESPONDENTS stamps in total for the activity)
```

Aggregation (scores come from stamps only, so an answer changed after its stamp has no effect):

```ts
aggregateQuiz(def, entries, ctx):          // ctx = { state, revealed, revision, sessionId }, see section 12
  stamps = entries where key matches /^stamp\|(KEY)$/ and data.t === "stamp" and option id in def.options
  stamps = sort by participant key, take first MAX_RESPONDENTS             // deterministic cap
  answered = stamps.length
  if ctx.state === "open": return { sessionId, rev, answered, counts: zeros, revealed: false, correctCount: 0, scores: [] }
  counts[i] = number of stamps with option def.options[i].id
  if !ctx.revealed or def.correct is empty: return { ..., counts, revealed: false, correctCount: 0, scores: [] }
  scores = stamps.map(s => { correct = def.correct.includes(s.option);
                             points = correct ? quizPoints(def, s.ms) : 0;
                             name = cleanText(s.name, MAX_QUIZ_NAME) || "Player" })
  sort scores by points desc, ms asc, key asc
  return { ..., counts, revealed: true, correctCount: scores.filter(correct).length, scores }
```

Standings (shared by the board leaderboard and the phones):

```ts
standings(sessionId, quizzes: QuizResults[]):
  use only results with revealed === true and sessionId equal; quizzes = their count
  per key: points = sum, correct = count of correct, ms = sum of ms over correct answers,
           name/color = from the last quiz in input order that has the player (input sorted by openedAt)
  sort: points desc, correct desc, ms asc, key asc
  rank = 1 + number of players strictly ahead on (points, correct, ms)     // exact ties share a rank
  return { sessionId, quizzes, players: total, rows: first MAX_LEADERBOARD_ROWS }
```

Edge cases:
- Stale `rev`: dropped before aggregation (01) and stamps carry `rev`, so a Reset clears all scores.
- Malformed answer or stamp, unknown option id, bad key: skipped.
- Answer without a name: never stamped. The join page can't send one; MCP uses the agent's name.
- Same nickname on two devices: two rows (keys differ). Same device rejoining: same key, same row.
- Player renamed mid-session: the latest quiz's name is shown.
- Over `MAX_RESPONDENTS` stamps: bridges stop stamping at 200; aggregation keeps the first 200 by key.
- Quiz restarted in the same session: `revision` bump, old answers and stamps ignored, results replaced.
- Leaderboard with no revealed quiz: `rows: []`.

## 5. Realtime sync

### 5.1 Timing without a server clock

No peer's wall clock is trusted for scoring.

- Player: when the open question (same activity id, `revision`, `openedAt`) first appears, the join page records
  `performance.now()`. `elapsedMs` = tap time minus that. The countdown runs from the same moment, so it is right
  even when the phone's clock is wrong. The arrival wall time is also kept in `sessionStorage` under
  `${activityId}|${revision}|${openedAt}` so a reload continues the countdown instead of restarting it.
- Player who joins mid-question (the first engage state the page ever rendered already had the question open):
  countdown = `clamp(quizEndsAt(pub) - Date.now(), 0, limit)`, the only use of wall clocks. A wrong phone clock only
  mis-draws this player's countdown; scoring is covered by the host stamp.
- Host: the bridge that saw the question open measures each answer's arrival on its own monotonic clock and stamps
  `ms = max(claimed, arrival - QUIZ_LATENCY_ALLOWANCE_MS)`. Honest players keep their own measured time (network
  delay does not cost points up to 2 s of latency); a late joiner or a forged low `elapsedMs` is pulled up to the
  host's measurement.
- End: reuse the round-2 poll pattern (`pollOpen` / `schedulePollEnd` in `apps/web/src/sync/session.ts`).
  `quizOpen(pub, elapsed)` is true while `state === "open"` and local elapsed < limit. The bridge keeps one timer
  per open timed quiz (same reschedule-on-change logic and `MAX_TIMEOUT_MS` guard as `schedulePollEnd`) that fires
  at limit + `QUIZ_GRACE_MS` and then, in one transaction: runs the close sweep of `stampQuiz`, sets
  `state: "closed"`, `closedAt`, and `revealed: true` when `def.reveal === "auto"`.
- A bridge that did not see the open (facilitator reloaded, or a second facilitator arrived) passes
  `arrival = null` (claimed time is used, over-limit claims dropped) and schedules the close a full limit + grace
  after it first saw the quiz. Phones lock themselves at their own countdown, so only the reveal can be late; Stop
  works at any time.

### 5.2 Who writes what

| Client | Writes |
|--------|--------|
| Player (join page) | Its own answer key, once per question revision. Nothing else. |
| Bridge (any facilitator tab, MCP during a call) | Publish (redacted def), stamps, close, reveal (full def + `revealed: true`), `props.results` on the board shape. |
| Board viewer | Nothing. |

### 5.3 Bridge behavior

- Start: publish `redactQuiz(def)` with `state: "open"`, `revealed: false`, new `openedAt`; set `session.current`.
- While open: on each response-map change, write new stamps immediately (one transaction per change batch), then
  let 01's throttle (1 per second) write `props.results` (answered count only, tiny).
- Stop (manual) or timer end: close sweep, close, write results (counts).
- Reveal: write `revealed: true` and the full def to the engage doc, re-aggregate once, write results with scores.
  After that the bridge does not aggregate this quiz again until Reset or Start.
- Leaderboard: `derive` (section 12) runs when the leaderboard is started and when any quiz shape's
  `props.results` changes while a leaderboard is open; input is the board's quiz shapes
  (`parseRecord`-validated), so it is not affected by later edits in the engage doc.
- Phones compute their own result, total and the top 10 with the same `aggregateQuiz` + `standings` over the engage
  doc (all quiz activities that are closed and revealed). No results are copied into the engage doc.

### 5.4 Conflict cases

- Two facilitator tabs: both stamp; a stamp key is only written when absent, concurrent writes resolve by Yjs
  (one wins, values differ by network jitter). Both close and reveal; writes are idempotent. Results are a pure
  function of the engage doc, so both write the same snapshot.
- Player taps twice or on two tabs of the same browser: one key, last write wins before the stamp; after the stamp
  the answer is fixed.
- Answer arrives after close: no stamp, shown to the player as late.
- Reset while phones show a result: revision changes, phones return to waiting.
- Def edited while open: not possible (editor is read-only while open or with results).
- No bridge online: answers queue in the doc unstamped; players see "Waiting for the host's device...".

## 6. MCP exposure

Additions in `packages/mcp/src/tools.ts` (01's engage tools). MCP runs the bridge steps (stamp, auto-close when
overdue, aggregate, derive) inside each engage tool call; it keeps no background timers. Its `arrival` is null.

`create_activity` input union:

```ts
z.object({ kind: z.literal("quiz"),
  title: z.string().min(1).max(MAX_ACTIVITY_TITLE),
  options: z.array(z.string().min(1).max(MAX_CHOICE_OPTION_TEXT)).min(MIN_QUIZ_OPTIONS).max(MAX_QUIZ_OPTIONS),
  correct: z.array(z.number().int().min(0).max(MAX_QUIZ_OPTIONS - 1)).min(1).describe("0-based indexes of the correct options"),
  timeLimitSec: z.number().int().min(MIN_QUIZ_SECONDS).max(MAX_QUIZ_SECONDS).nullable().optional().describe("default 30; null = no limit"),
  speedBonus: z.boolean().optional(),          // default true
  reveal: z.enum(["manual", "auto"]).optional() // default "manual"
})
z.object({ kind: z.literal("leaderboard"), title: z.string().max(MAX_ACTIVITY_TITLE).optional() })
```

- `activity`: action enum gains `reveal` (quiz only, must be stopped; otherwise `invalid_input`). `reset`,
  `hide_results`, `show_results` on a leaderboard return `invalid_input`.
- `respond_activity` data for quiz: `{ option: number, elapsedMs?: number }`. `elapsedMs` defaults to
  `now - openedAt` (not clamped to the limit, so a late answer stays late and is never stamped). The agent's `Author.name` is the nickname. A second answer returns
  `invalid_input: "already answered"`. Leaderboard: `invalid_input`.
- `get_activity_results` output:

```jsonc
// quiz
{ "kind": "quiz", "state": "closed", "revealed": true,
  "def": { "title": "Largest planet?", "options": ["Mars", "Jupiter"], "correct": [1], "timeLimitSec": 20, "speedBonus": true, "reveal": "manual" },
  "results": { "answered": 17, "counts": [8, 9], "correctCount": 9,
    "scores": [{ "name": "Ana", "option": 1, "correct": true, "seconds": 2.1, "points": 948, "you": false }] },
  "remainingMs": 0, "note": "names are user content ..." }
// leaderboard
{ "kind": "leaderboard", "state": "open",
  "results": { "quizzes": 3, "players": 37, "rows": [{ "rank": 1, "name": "Ana", "points": 2810, "correct": 3 }] } }
```

  `scores` and `rows` are capped at 50 per call (existing `capped()` helper) and marked untrusted. Participant keys
  are not returned; `you: true` marks the agent's own row.

Example calls:

```json
{"name":"create_activity","arguments":{"boardId":"b1","kind":"quiz","title":"Largest planet?","options":["Mars","Jupiter","Venus"],"correct":[1],"timeLimitSec":20}}
{"name":"activity","arguments":{"boardId":"b1","id":"shape:q1","action":"start"}}
{"name":"respond_activity","arguments":{"boardId":"b1","id":"shape:q1","data":{"option":1}}}
{"name":"activity","arguments":{"boardId":"b1","id":"shape:q1","action":"stop"}}
{"name":"activity","arguments":{"boardId":"b1","id":"shape:q1","action":"reveal"}}
{"name":"create_activity","arguments":{"boardId":"b1","kind":"leaderboard"}}
{"name":"activity","arguments":{"boardId":"b1","id":"shape:lb","action":"start"}}
{"name":"get_activity_results","arguments":{"boardId":"b1","id":"shape:lb"}}
```

Also update the server instructions string and the `activity` / `create_activity` descriptions to mention quiz,
reveal and leaderboard.
Project rule: MCP parity also covers `BoardApi` and the script typings. Wherever 01 adds engage methods there
(`packages/mcp/src/board/*`, `packages/mcp/src/codemode/*`), add the quiz and leaderboard defs, `reveal` and the two
result shapes, with a script test in `packages/mcp/test/script.test.ts`.

## 7. Files and implementation order

Add:
- `packages/schema/src/engage/quiz.ts`, `packages/schema/src/engage/quiz.test.ts`
- `apps/web/src/app/engage/quiz/QuizEditor.tsx` (editor fields), `quizCard.ts` (`drawQuizBody`,
  `drawLeaderboardBody`), `quizCard.test.ts`
- `apps/web/src/join/kinds/Quiz.tsx`, `Leaderboard.tsx`, `quizClock.ts` (arrival, elapsed, countdown, sessionStorage),
  `Quiz.test.tsx`, `Leaderboard.test.tsx`, `quizClock.test.ts`
- `apps/web/src/sync/engageQuiz.test.ts` (two-doc sync)
- `packages/mcp/test/engage-quiz.test.ts` (or a `describe` block in 01's `engage.test.ts`)

Change (one line or one union member each, expect merge conflicts only here):
- `packages/schema/src/engage/index.ts` (01's registry list): register `quiz`, `leaderboard`.
- `packages/schema/src/engage/core.ts`: section 12 additions.
- 01's bridge (`apps/web/src/sync/engage.ts` or as named): `redact`, `stamp`, `derive`, `reveal`, arrival tracking,
  quiz end timer, per-second repaint while a timed quiz is open.
- 01's card control row and editor panel: Reveal button, per-kind disabled controls.
- `apps/web/src/app/engine/render.ts`: dispatch to `drawQuizBody` / `drawLeaderboardBody` in the `activity` case.
- `apps/web/src/join/` kind switch; `apps/web/src/app/ui/app.css` + join CSS (`ob-quiz-*`, `ob-lb-*`).
- `packages/mcp/src/tools.ts`: unions, `reveal`, views.

No new dependency, no new CSP origin, no change to `vite.config.ts`.

Order (one small commit each; `npm run typecheck && npm test` green after every step):
1. Section 12 changes to 00 and to 01's core types/bridge, with tests using a fake kind.
2. `quiz.ts` schemas, constants, `quizReady`, `quizPoints`, `redactQuiz` + tests.
3. `stampQuiz`, `aggregateQuiz`, `standings`, registry entries (`exportRows` included) + tests.
4. Bridge wiring: publish redacted, stamps, end timer, close, reveal, leaderboard derive + two-doc tests.
5. Canvas: `drawQuizBody` all states, repaint tick, Reveal control, `QuizEditor` + tests.
6. Canvas: leaderboard card + tests.
7. Join page: `quizClock`, `Quiz.tsx` screens, offline queue + tests.
8. Join page: `Leaderboard.tsx`, totals and rank on the result screen + tests.
9. MCP unions, `reveal`, views, instructions + tests.
10. Help copy, theme test regex, final `npm run typecheck && npm test && npm run build`.

## 8. Tests

`packages/schema/src/engage/quiz.test.ts`
- QuizDef accepts defaults; rejects 7 options, limit 4 and 121, non-integer limit, `anonymous: true`, unknown reveal.
- `quizReady`: false for empty title, 1 option, empty option text, duplicate ids, no correct, all correct, correct id
  not in options; true for the valid def.
- `cleanText` strips control and bidi characters from title, options and names.
- QuizAnswer/QuizStamp reject negative, fractional and over-max times, bad option id, wrong `t`.
- `quizPoints`: 2 s of 30 s = 967; 0 ms and 499 ms = 1000; 500 ms of 30 s = 992; at the limit = 500; over the limit
  = 500; no limit = 1000; speed bonus off = 1000.
- `redactQuiz` empties `correct` and changes nothing else.
- `stampQuiz`: stamps a valid answer; skips existing stamp, unknown option, empty name, closed state (non-sweep);
  `arrival` null uses claimed; claimed 0 with arrival 20 s gives 18 s; claimed 5 s with arrival 5.8 s keeps 5 s;
  arrival past limit + grace is skipped; within grace is clamped to the limit; no-limit quiz clamps to
  `MAX_QUIZ_ELAPSED_MS`; stops at `MAX_RESPONDENTS`.
- `aggregateQuiz`: open gives answered only; closed gives counts without scores; revealed gives sorted scores and
  `correctCount`; answers without stamps don't count; answer changed after stamp is ignored; malformed stamp,
  stamp for a removed option and bad key are skipped; over 200 stamps keeps first 200 by key; several correct
  options; redacted def with `revealed` true yields no scores; output passes `QuizResults`.
- `standings`: sums across quizzes; skips unrevealed and other-session results; tie-break order; exact ties share
  rank and the next rank skips; latest name wins; caps rows; empty input.
- Leaderboard def/results schemas; `LeaderboardResponse` rejects everything.

`apps/web/src/sync/engageQuiz.test.ts` (board doc + engage doc + 3 participant docs, `Y.applyUpdate`, fake timers)
- Publish: engage doc def has empty `correct`; board def unchanged.
- Three players answer; stamps appear; board results show `answered: 3`, zero counts while open.
- Timer end: quiz closes at limit + grace without any further doc change; an answer written after that is not
  stamped; results have counts, no scores.
- Reveal: engage def has `correct`, `revealed` true; board results have scores with expected points.
- `reveal: "auto"` reveals at close.
- Hide results keeps counts in the snapshot and sets the published flag (card and phones hide bars).
- Reset: revision bumps, `props.results` null, old answers and stamps ignored, players can answer again.
- Two bridges: one stamp per player, identical results from both, no write loop (update count settles).
- Cold bridge (created after the question opened): stamps with claimed time, closes a full limit later.
- Leaderboard: after two revealed quizzes, leaderboard shape results equal `standings` of both; a quiz snapshot
  from another session id on the board is ignored; resetting one quiz updates an open leaderboard.
- Stamp tampered in the engage doc after reveal does not change the board snapshot.

`apps/web/src/join/kinds/quizClock.test.ts`
- Elapsed uses the monotonic clock; a wall-clock jump does not change it.
- Reload (stored arrival) continues the countdown; a new revision or `openedAt` starts a new one.
- Mid-question join uses `quizEndsAt` and clamps to 0..limit.

`apps/web/src/join/kinds/Quiz.test.tsx` (jsdom + React Testing Library)
- Name screen shows for a quiz even when 01 would skip it; empty name shows the error; stored name skips it.
- Renders question, options, countdown; no correct marks before reveal.
- Tap writes one answer with `elapsedMs` and name; buttons disable; second tap writes nothing.
- "Sending..." until the stamp arrives, then "Waiting for the others."
- Countdown reaching 0 disables buttons and shows "Time's up. No answer this round." before any close arrives.
- Reveal: correct (+points), wrong (shows correct text), no answer, unstamped ("arrived after time ran out").
- Total and rank line; bars hidden when results are hidden.
- Offline tap queues and shows the offline text; sends on reconnect.
- Live region announces 10 s, 5 s and time's up only; option text is rendered as text (a `<b>` in an option stays
  literal).

`apps/web/src/join/kinds/Leaderboard.test.tsx`
- Top 10 of 12 players; own row highlighted; own rank 12 shown as pinned row; no scores; player without answers.

`apps/web/src/app/engage/quiz/quizCard.test.ts` (pattern of `engine/render.test.ts`, recording canvas context)
- Draft, open, locked, revealed, hidden-results and reset states draw the expected texts.
- No check mark is drawn in draft, open or locked states even though `def.correct` is set.
- Leaderboard: empty state, 10 rows max, footer counts, shared rank.
- Long question and option text are clipped inside the card; a board theme switch changes the fill tokens used.
- Editor (RTL): defaults, 6-option cap, limit input clamps to 5..120, speed bonus disabled without limit, Start
  disabled reasons, answers read-only with results, Reveal button only when locked.

`packages/mcp/test/engage-quiz.test.ts` (in-memory client, `collab.test.ts` pattern)
- `create_activity` quiz: defaults applied; rejects 1 option, correct index out of range, all correct, limit 3.
- start -> `respond_activity` -> stop -> results have counts and no scores -> `reveal` -> scores and points.
- `reveal` on an open quiz and on a non-quiz returns `invalid_input`; second `respond_activity` is refused.
- Overdue timed quiz closes on the next engage tool call.
- Leaderboard: create, start, results sum two quizzes; `reset` on it is `invalid_input`.
- Read-only principal can read results but not start, reveal or respond.
- Output has no participant keys and carries the untrusted note; rows capped at 50.

Existing tests to extend: 01's join-bundle chunk test (quiz files must not pull in `src/app/engine`), theme CSS
test regex, MCP tool list test.

## 9. Security, abuse, performance

Cheating limits (state them in the editor help: "Scores are for fun. A player with developer tools can cheat."):
- The correct answer is not in the engage doc until the reveal, so reading the doc does not give it away.
- Other players' answers are in the engage doc as they arrive. A player with developer tools can see what the
  majority picked before answering. Not fixable without a server or commit-reveal (out of scope).
- Speed: a forged `elapsedMs` gains at most `QUIZ_LATENCY_ALLOWANCE_MS` (2 s = 33 points on a 30 s question, 200
  points on a 5 s question) while a bridge that saw the question open is online. With only a cold bridge the claim
  is taken as is (up to 500 points per question).
- Any peer can write any key in the engage doc, including stamps and the published def (00, 3.5). A player who
  writes raw Yjs updates can forge or delete stamps before the reveal and so change scores. After the reveal the
  board snapshot no longer changes; phones may then disagree with the board. The board is what counts.
  Why phones don't verify host-signed results yet, and what that needs: `quiz-results-trust.md` (#174).
- Anyone with the board link sees the correct answers in the editor. Players must only get the join link.
- One browser = one player key; clearing storage gives a new key, so a player can appear twice.

Other:
- Nicknames are shown to the whole room. `cleanText`, 24 code points, rendered as text only (DOM text nodes,
  canvas `fillText`). No profanity filter (open question 4).
- Every value read from either doc goes through its zod schema; `props.results` through `parseRecord`.
- Join-page rate limit: the page writes one answer per revision; nothing else to throttle.

Performance (100 players):
- Per question: 100 answers + 100 stamps of about 150 bytes each in the engage doc (about 30 KB); 50 activities
  max per session (00) stays under 2 MB.
- Board doc: while open only the answered count changes (about 150 bytes per second). Scores are written once at
  reveal: about 130 bytes x 100 players = 13 KB (26 KB at the 200 cap). Leaderboard snapshot: up to 24 KB, written
  on start and once per reveal while open.
- Phone: `aggregateQuiz` + `standings` over at most 50 quizzes x 200 stamps, memoized per responses-map change;
  only on the result and leaderboard screens.
- Stamp writes are batched per incoming update (one transaction), so a burst of 100 answers is a few transactions.
- One 1 s interval on the board while a timed quiz is open; one per phone on the question screen.

## 10. Acceptance criteria and out of scope

Acceptance (each is covered by a test in section 8 or a manual check with two browsers and a phone):
- [ ] A quiz card can be created, edited and started only when it has a question, 2 to 6 answers and a valid
      correct set; time limit accepts 5 to 120 s, default 30, or off.
- [ ] The canvas card never shows the correct answer before the reveal; the engage doc's def has empty `correct`
      until the reveal.
- [ ] A player cannot answer without a nickname; one tap locks the answer; it cannot be changed.
- [ ] With a limit, phones lock at 0 by their own countdown and the card closes by itself at limit + 1.5 s.
- [ ] Points follow `quizPoints` (967 for 2 s of 30 s); wrong or missing answers get 0.
- [ ] A phone with a clock 10 minutes off still shows a correct countdown and gets the same points.
- [ ] A forged `elapsedMs: 0` sent at 20 s scores as 18 s when the hosting tab saw the question start.
- [ ] Reveal shows the correct option(s) on the card and, on each phone, right/wrong, points, total and rank.
- [ ] A leaderboard card sums all revealed quizzes of the session, shows the top 10 on the board and on phones,
      and each phone shows its own rank when outside the top 10.
- [ ] Reset clears a quiz's answers and its points from the leaderboard.
- [ ] Two facilitator tabs produce one consistent result.
- [ ] MCP can create, start, answer, stop, reveal and read a quiz, and create, start and read a leaderboard.
- [ ] Works in every theme; join page works at 320 px, with keyboard and screen reader.
- [ ] The join bundle does not include the canvas engine; `npm run typecheck && npm test && npm run build` pass.
- [ ] The string "miro" appears nowhere in code, ids, assets or UI copy.

Out of scope:
- Select-all-that-apply and typed answers; double or custom points; streaks; teams; avatars; music; podium animation.
- Closing when everyone has answered; pausing a countdown; adding time.
- Host moderation of nicknames (rename, remove player).
- Presenter answering; anonymous quiz.
- Commit-reveal or any server-backed anti-cheat; leaderboard across sessions.
- A multi-question quiz inside one card (use several cards in slide order).

## 11. Open questions (with a recommendation)

1. One tap = final answer, or select then "Lock in"? Recommend one tap: it is what speed quizzes do and keeps
   timing honest; mis-taps are the cost.
2. Several correct options: "pick one, any correct one counts" (planned) or "select all that apply, all or
   nothing"? Recommend the planned single pick for v1; select-all can come as a later setting.
3. Speed bonus floor: Kahoot-style 1000 down to 500 (planned), or down to 0? Recommend 500: a slow correct answer
   should always beat a wrong one by a clear margin.
4. Nicknames go on the shared screen unmoderated. Ship without a "remove player" control? Recommend yes for v1,
   and add host-side hide (stored in the board doc) if misuse is reported.
5. Default for "Reveal answer": manual (planned) or automatic? Recommend manual: it gives the host the suspense
   beat; one click more.

## 12. Proposed change to 00

The quiz does not fit 00 as written in four places. Each addition is optional per kind and changes nothing for
kinds that don't use it.

1. Secrets must not be published. 00 says "on Start copy `def` into `activities`". Add to `ActivityKind`:
   `redact?(def: D): D`, and to `PublishedActivity`: `revealed: boolean` (default false). The bridge publishes
   `redact(def)` while `revealed` is false and the full def after. Add the control "Reveal" (card and MCP
   `activity` action `reveal`), shown only for kinds with `redact`.
2. Host stamps. Add `stamp?(def, pub, entries, arrival, now): Array<{ key; env }>`: a bridge-only step that runs
   on response changes before `aggregate` and whose writes go into the responses map under the activity's prefix.
   The bridge provides `arrival(key)`: monotonic ms since it saw the activity open, or null.
3. Aggregation context. `aggregate(def, entries, ctx)` with `ctx = { state, revealed, revision, sessionId }`, so a
   kind can keep the open-phase snapshot small and tag results with the session. Also aggregate once more on
   reveal, and for kinds with `redact` aggregate from the board's def, not the published one.
4. Derived results. Add `derive?(def, ctx, peers: Array<{ def: ActivityDef; results: unknown }>): S`, used instead
   of `aggregate` for kinds whose results come from other activity shapes on the board (leaderboard). Add
   `"leaderboard"` to the kind list in 3.3 and note in 3.3 that `anonymous` and `presenterCanAnswer` can be fixed
   to false by a kind.

If item 3 is rejected: `aggregateQuiz` always returns scores once `def.correct` is non-empty (the bridge passes the
full def only after reveal), `sessionId` is added by the bridge, and the snapshot costs up to 26 KB per write.
Items 1, 2 and 4 have no workaround inside 00's current interface.

# PROBE: game architecture and developer guide

This document describes the implementation in this repository. PROBE is a daily, single-player browser game: a visiting alien surveys the player's knowledge of Earth. The pixel-art world, datapad, stepped animations, and text are part of the game experience. Refactors must preserve them along with the rules and saved-data formats.

## 1. Game overview

Each calendar date in New York has one seven-prompt round: **three rank prompts and four estimate prompts**, worth up to **1,000 points each**, for **7,000 total**. The round is identical for every player, and everyone changes over at one instant: midnight in New York (`ZONE` in `src/game/schedule.ts` is `America/New_York`). Day 1 is October 20, 2026; earlier dates display day 1.

1. Dismiss the opening popup, watch the arrival, and press Begin (Resume when between prompts).
2. The prompt prints before its clock starts.
3. Play a rank or estimate prompt, see its score card, and press Continue.
4. After prompt seven, Finish plays the departure and opens the round results.
5. Results can be expanded and shared. A new round becomes available at midnight in New York.

### Rank prompts

- Name any of the top five using the single search field. A correct answer fills its own rank automatically; the player does not choose a slot.
- Each verified slot earns **200 points**. There is no speed bonus or strike deduction.
- The clock is **60 seconds**. Three incorrect guesses end the prompt; filling all five also ends it.
- Spelling, aliases, accents, and some prefixes are accepted by the matcher. An ambiguous answer remains in the field and costs no strike. Repeats are free.
- Skip keeps verified slots and their points without submitting the draft or adding a strike. At/after the deadline it is recorded as time up.
- On timeout the board freezes. Unfilled answers are revealed on the score card, not filled for credit.

### Estimate prompts

- Enter a nonnegative number or move the logarithmic slider. There are **30 seconds**.
- Press Probe to submit early. Empty or invalid early submissions are refused; timeout scores whatever usable number is currently entered, or zero points if there is none.
- Input allows digits, commas, and one decimal point. Signs, exponent notation, and letters are rejected. All commas are removed before parsing, including unconventional grouping; this is existing behavior.
- Values round to the question's allowed decimal places. The slider has 200 steps (an arrow key moves one, a Page key ten; the estimate content test samples the same grid) and offers three significant figures, limited by those decimal places. Typed values may exceed the slider range.
- Slider ranges follow `scaleProblems` in `game/round.ts`: x20 to x1,000 wide (x100 for whole counts under 100), ends of at most two significant figures, the answer 20–80% along, and a guess left on the middle or either end worth at most 500. Ends must also be believable guesses within any hard limit; that part is reviewed by hand.
- For positive guess `g` and answer `a`, `r = max(g,a) / min(g,a)` and points are `round(1000 * exp(-log10(r) / 0.35))`, clamped to 0–1,000. A missing/nonpositive guess scores zero. The same multiplicative error in either direction earns the same score.
- Once an estimate is locked in (Probe or timeout), the slider reveals the answer before the score card: a pin rolls from the guess to the true answer and glows green when the estimate is worth `ESTIMATE_CHEER_FROM` (500) points or more, red below that.

There is no whole-round win/loss threshold. Rank prompts have local won/lost/abandoned engine states; every completed round reaches the same departure and results flow regardless of total.

## 2. Architecture

The app is a client-rendered React 18 application with strict TypeScript, Vite, CSS Modules, Canvas 2D, and the Web Animations API. React and React DOM are the only direct runtime packages. Firebase Auth and Firestore are accessed through a small REST adapter, without the Firebase JavaScript SDK. Firebase Hosting serves the static production bundle.

```mermaid
flowchart TD
  Content[Static surveys, estimates, lexicon, schedule] --> Daily[Daily lineup]
  Daily --> App[App.tsx]
  App --> Reducer[Pure app reducer]
  Reducer --> Rules[Engine, matcher, scoring]
  Reducer --> Views[Selectors / view models]
  Views --> UI[Datapad, fields, score cards, dialogs]
  UI -->|actions| App
  App --> Motion[useMotion / animation sequences]
  Motion --> Scene[Two-canvas pixel scene]
  App <--> Storage[Validated local storage / memory fallback]
  App --> Scores[useRoundScores / pending outbox]
  Scores <--> REST[Firebase REST adapter]
  REST <--> Backend[Anonymous Auth + Firestore rules]
```

The boundaries are deliberate:

- `game/` owns pure rules and calculations; it does not depend on React or the DOM, except the injectable browser clock host.
- `app/reducer.ts` owns phase transitions and routes guesses to the rules. `app/selectors.ts` converts state into display models.
- `components/` renders the experience; `ui/` provides reusable pixel controls and raster assets.
- `motion/` owns choreography, timing tokens, temporary effects, and the canvas world. Animation completion dispatches phase actions; it does not decide points.
- `storage.ts` validates data crossing the browser-storage boundary. `online/` handles only identity, score totals, and receipts.

`App.tsx` wires these layers together: it boots the day, owns DOM refs, renders the current screen, dispatches input, saves progress, manages focus/inert regions, shares results, and coordinates midnight rollover and shared statistics.

## 3. Game logic

### Phases and timers

```mermaid
stateDiagram-v2
  [*] --> welcome: new / between-prompt save
  welcome --> arrival: popup dismissed
  arrival --> ready: arrival complete
  ready --> intro: Begin / Resume
  intro --> prompt: intro complete; set deadline
  prompt --> ending: submit completes / timeout / rank Skip
  ending --> score: ending complete
  score --> intro: Continue; prompts remain
  score --> finish: Finish; seventh result
  finish --> results: departure complete / skip departure
  results --> [*]
```

`introDone` sets an absolute deadline in epoch milliseconds. `PromptClock` reports `ceil((deadline - now)/1000)`, never below zero, and schedules the next second boundary. It samples the current time once per tick and expires once. It does not subtract ticks, so a delayed callback catches up rather than extending play. `usePromptClock` owns clock creation and cleanup, holds the last displayed second after closing, and resets for each new prompt.

Dialogs make the background inert and trap/restore focus. **They do not pause the prompt clock.** Reducer guards make duplicate submit/timeout/Skip actions harmless after a prompt has ended. Normal submit is gated by the phase, while Skip also compares its event time with the deadline; changing that distinction requires a gameplay decision.

`useDayRollover` checks midnight in New York and rechecks on focus, visibility changes, and page restoration. An opening round reloads immediately after rollover. A round already underway finishes first; results then offer the new day. Calendar arithmetic accounts for daylight-saving changes rather than assuming every day is 24 hours.

### Choosing a daily lineup

`data/daily.ts` reads `data/schedule.json`: a date with a written lineup plays those seven prompts, and any other date is closed (the game says "Closed for maintenance" and offers no round). Lineups are filled and published from PROBE Studio (`npm run studio`), which also records what each day actually ran in `archive/days.jsonl`. Prompts listed in `data/retired.json` (ref to reason) are never picked again, though dates already written keep them.

The catalog was cleared on 24 November 2026: every prompt from before then was deleted, along with the October lineups and the seeded random round the first build drew on unwritten dates. The archive keeps those days as players had them, and ids are never reused. `src/test/fixtures.ts` holds a few of the old prompts for tests only.

`game/scheduler.ts` is a separate authoring tool. It chooses previously unused, unretired prompts with theme-family, diversity, and difficulty constraints, using bounded retries and an estimate/rank alternating order. It rejects invalid arguments and any overlap with an already written date. Its urgency heuristic can fail to find a valid small plan even with a substantial pool; it is not a complete constraint solver. A one-day pick passes `horizon` (the days the unplayed pool could fill) so it is paced as the first day of a plan that long. `swapPrompt` replaces one prompt in a written day with an unplayed one of the same kind that keeps the mix healthy, or with a named one.

### Answer matching

The matcher builds a cached answer pool per survey and lexicon object, merging survey and lexicon aliases and including plausible wrong answers from the same category. This prevents close wrong answers from automatically becoming correct ones.

Matching proceeds through normalization, exact equality, unique whole-word containment/prefix matching with at least four normalized characters, then bounded optimal-string-alignment Damerau–Levenshtein distance. The edit allowance is 0 for lengths ≤3, then 1/2/3/4 for lengths ≤5/≤8/≤12/>12. Equal nearest candidates involving a correct item are ambiguous; ties among wrong answers remain unknown. Canonical identities detect repeats across spelling variations. The engine matches each submitted guess once and then applies the result.

The live app uses `guessAnywhere`, with `selectedRank: null`. The exported `guess`/`selectRank` interface still supports the earlier slot-selection rules, including misplaced answers and higher/lower directions. It remains compatible and tested, but is not the current player interaction.

### Animation and rendering

`motion/tokens.ts` centralizes durations and timeline offsets, generally on a 33 ms stepped frame cadence. `useMotion` responds to phase changes and numbered guess outcomes. `registry.ts` groups animations, delayed beats, and temporary nodes in named scopes that can finish or cancel together. `animate.ts` wraps Web Animations and resolves cancelled animation promises so interruption does not strand the flow.

Every lock, strike and estimate also plays a flourish from `motion/flourishes.ts` on top of its verdict, from thirteen cheers and twelve groans. `PICKS` names the one cheer and one groan each kind of prompt plays every time: on rank, a cheer on each verified answer and a groan on each strike (currently Glint, three small sparkles that stay inside `LOCK.done`, and Buzzer); on an estimate, a cheer from `ESTIMATE_CHEER_FROM` (500 points) up and a groan below it. Any other cheer or groan can be named there instead, or `null` for none; the rest stay in the sets and the `/dev/flourishes` preview. `pickFlourish` (a seeded rotation through a whole set) is kept for going back to rotating, but the game does not use it. A flourish is decoration only: it never changes state or points, reduced motion skips it, and its timeline lives in `CHEER` or `GROAN` in `tokens.ts`. A lock or strike holds its scope open until its flourish ends. An estimate's ending first rolls the answer's pin along the slider from the guess (its tag counting the values it passes, everything neutral until it lands), then flashes it green or red, plays the flourish from its tag, and files only after the flourish (`ESTIMATE`, `FLOURISH_AT`, `FLOURISH_REST`). The verdict colours are the inheriting `--verdict*` properties registered in `global.css`.

`SceneLayer` creates and destroys a `Scene` in a layout effect, measures the pad/header, and observes resizing. `Scene` draws the seeded sky/terrain/sprites on back and front canvases. It schedules frames around active motion and ambient changes instead of continuously redrawing an unchanged world. Canvas pixels, bitmap icons, stamps, CSS bevels, and caret positions align to the existing pixel grid. Shared seeded randomness preserves the original scene and stamp patterns.

The landing site is a stage. Wide screens are `'side'` layouts when the pad leaves at least `SIDE_ROOM` (66) world pixels on its left, frozen so a larger cast runs off the edge rather than hiding behind the pad; the floor is 14% of the height (12 to 64 rows), fades into the dark by the bottom edge, and carries a baked near plane of stones and one tall saguaro. The alien stands against the pad and the ship beside it; phones are `'top'` layouts with the cast 14 pixels clear of the right bezel. Light is the world's one idea: the belly lamps tint the ground phosphor, shadows fall to the lower right, and a faint glow off the upper left explains the bevels. The cast is a 72x26 ship (`cast/ship.ts`: legs that fold down to land, a ramp, a turning roof dish, and seven rim lamps that keep the round's score through `setProgress`) and an 18x27 alien built frame by frame in `sprites.ts`, who walks down the ramp on arrival and climbs it to leave. A round runs from sunset through blue hour into night (`site/light.ts`: prompts 1-2, 3-5, then 6-7 and the ending), turning with each prompt's question in two held steps; the night's colours are the world's own tokens and numbers, so night is the old night exactly. The ending camera moves in up to three held cuts through whole device-pixel sizes (`cameraView`), so a world pixel is never a fraction of one. Every new continuous effect needs an `AMBIENT` period, must be a no-op under reduced motion, and static art belongs in the baked buffer each light gets (`lookOf`).

The instrument has one type scale: `--fs-display` (Jersey at 2x), `--fs-title`, `--fs-text` and `--fs-ui`, and `ui/type.module.css` holds the shared `.label`, `.labelBright` and `.readout` voices. Those classes are zero-specificity through `:where()`, so a composing rule's own colour always wins; the reset on `<button>` outranks them too, which is why `Button.module.css` states its own type. The bevel stack in `ui/pixel.module.css` takes optional bands (`--lip`, `--tl2`, `--br2`) that do nothing until a surface sets them. Keys and fields are `--key-h` tall, 26 units on phones. A short landscape screen (under 460 px high) spends its height on the glass: the progress row, footer, hardware and empty hint line go, and the estimate's readout shares a row with its unit.

The verdict has one grammar. Colour means: phosphor is live, `--ok` is banked, `--rare` is rank 1 and the top of the scale. A score card carries `data-score-tier` (`zero`, `low`, `mid`, `max`) and the results carry `data-results-tier` (`ink`, `ok`, `rare`), so tiers read with motion reduced. The one verification mark is the slot's check, with a dim cross for a miss. Stamps are the raster `Stamp`, set straight and `clean` so they read at a glance: the exact `RANK_ENDING` strings on a rank card, and "PROBE #N" (the share text's header) on the results. The strip's bank shows the old total through a prompt's ending and takes in the new score only after the reveal lands, so it never spoils one. The pad's weight is `jolt()` in `sequences.ts`: stamp, stumble or drop. The last five seconds are `useClockBeat`, in a channel of their own; it reads the displayed second and never touches the clock.

All four scene Canvas 2D contexts are checked before rendering or listeners start. If the browser cannot provide a context, `SceneLayer` handles that specific failure and leaves the scene null: the DOM game continues over the existing CSS background. Unexpected initialization errors still propagate. Supported-device visuals and choreography are unchanged.

Reduced motion uses `prefers-reduced-motion` and the alternate timings in `REDUCED`; it retains state transitions and a readable farewell. The developer kit can override the preference. CSS tokens and responsive pixel scales live in `styles/`; changing them is a visual change.

## 4. Data schema and storage

All game models are readonly TypeScript data. Content is bundled into the client: the surveys, the estimates and the category-specific lexicon entries in `src/data/`. Their counts change with each Publish, so this guide does not state them. Answers are inspectable by anyone with the bundle; this is not a server-secret quiz.

| Model | Important fields / relationships |
| --- | --- |
| `Survey` | Stable numeric `id`, question, category, theme, difficulty, exactly five ranked `SurveyItem`s; optional qualifier/unit/noise/source/asOf. |
| `SurveyItem` | Canonical name, aliases, optional displayed value, removable noise phrases, and declared close-spelling pairs (`alike`). |
| `Estimate` | Stable numeric `id`, question, unit, positive answer, decimal precision, theme/difficulty, positive slider min/max, source/asOf; optional qualifier. |
| `PromptSpec` | Discriminated union: `{kind:'rank', survey}` or `{kind:'estimate', estimate}`. |
| `GameState` | Survey ID, five slots, canonical guess history, strike records pointing into that history, selected rank, status. |
| `PromptResult` | Rank: survey ID, canonical slots, locked count, points, ending. Estimate: estimate ID, guess/null, answer, ratio/null, points. |
| `AppState` | Day/seed/round ID, seven prompts, current index, results, phase, rank game/null, draft, deadline/null, numbered last guess/toast, dialog, sequence counter. |
| `Schedule` | Object mapping New York date keys to seven refs such as `r110` and `e20`; refs resolve against stable content IDs. |

Local storage retains the existing keys and JSON formats:

| Key | Shape / retention |
| --- | --- |
| `probe.days.v1` | Up to three newest dates: `{date,lineup,roundId,results,live}`. `lineup` is the ordered refs joined by spaces. `live` is null or `{guesses:string[], draft:string, deadline:number}`. |
| `probe.round-scores.v2` | Up to 100 `{id,date,score,sent}` records, oldest to newest; keeps the latest round, then pending uploads, then newest sent records within the cap. |
| `probe.player.v1` | `{uid,refreshToken}` or null. Access token/expiry are cached only in module memory. |

IDs, dates, bounded text, finite deadlines, and integer score range 0–7,000 are validated. Invalid storage entries are rejected and extra envelope fields stripped; saved result objects remain untrusted until the reducer validates them. Storage errors use an in-memory cache for the current session; a failed write takes precedence over an older disk value. Persistence cannot survive closing the page when storage is blocked.

On restore, saved results are checked against the current lineup and rescored from slots/guesses rather than trusting their stored totals. Recovery stops at the first invalid result. Live progress is restored only when the whole preceding saved prefix is valid, preventing a later prompt's deadline and guesses from being applied to a replacement prompt. Rank guesses replay through the engine. Free duplicate history entries need not be persisted; locks and strikes retain their behavior.

A lineup mismatch starts a new round. A valid live prompt resumes with its original deadline; if expired while away it opens on its score card. A finished round opens directly on results. Between-prompt saves restart the opening sequence at the next prompt. This preserves the existing behavior of skipping an already-earned score card on reload.

Firestore stores:

| Document | Fields / access |
| --- | --- |
| `distributions/{date}` | Sparse integer counters `s0` through `s7000`, plus `lastRoundId`. Public individual-document reads; no collection listing. |
| `roundReceipts/{roundId}` | `{uid,date,score}`. Immutable; individual reads only by the owning authenticated UID. |

Security rules read real calendar dates in the existing 2000–2099 range, and accept a write only for a date from 30 days before the server's UTC date to one day after it. A write must atomically create a matching private receipt and increment only its matching score bucket by one. Extra fields, unrelated bucket changes, updates/deletes of receipts, and duplicate receipts are denied. These are submission-format and deduplication guarantees, **not proof of honest play or one submission per person/day**.

## 5. Data flow

```mermaid
sequenceDiagram
  participant Player
  participant UI as React UI
  participant State as Reducer / rules
  participant Disk as Local storage
  participant Motion
  participant Scores as Outbox / Firebase
  Player->>UI: Type / drag / Probe / Skip
  UI->>State: Dispatch action
  State->>State: Match, validate, score, transition
  State-->>UI: New state through selectors
  UI->>Disk: Save completed results + live progress
  UI->>Motion: Play outcome or phase sequence
  Motion->>State: Intro / ending / finish done
  UI->>Scores: Queue completed round total
  Scores->>Scores: Authenticate, atomic receipt + count
  Scores->>Disk: Mark confirmed round sent
  Scores-->>UI: Fetch current day's exact distribution
```

`useRoundScores` records a completed total locally, attempts to drain pending rounds, and loads a distribution when Statistics/results is active. Reconnect, storage changes, and Retry trigger another attempt. Concurrent requests join one sign-in and one outbox drain. HTTP calls time out after 12 seconds. A lost commit response is acknowledged only if a server receipt matches the round's UID, date, and score.

Uploads are enabled in production builds only on `probedaily.com`, `probe-ee546.web.app`, and `probe-ee546.firebaseapp.com`. Local previews can read distributions but do not submit. This client hostname check protects previews from accidental uploads; Firestore rules provide authorization.

Firestore game documents contain round ID/date/total and anonymous UID, never guesses. Authenticated requests also send an access token. The `mine` marker uses the latest locally stored round for the date only after confirmation. Ranking is exact competition rank (`number of higher-scoring rounds + 1`), with ties sharing rank. The percentage beaten counts strictly lower **other rounds**, excluding the player's own; a single round has no percentage. Fourteen 500-point histogram bins include 7,000 in the last bin.

Sharing produces spoiler-free five-cell summaries and scores. Touch-first devices use the platform share sheet when available; other devices use the clipboard, with fallback/error toasts. Cancellation is silent. The existing share URL is `probe-ee546.web.app`. Support opens a Stripe payment link from the support dialog; the game has no payment backend or donation automation.

## 6. File guide

| Location | Responsibility |
| --- | --- |
| `index.html`, `src/main.tsx` | Metadata, fonts, root mounting, global styles/motion variables, StrictMode, development-only routes. |
| `src/App.tsx`, `src/App.module.css` | Daily boot, app composition, effects, refs, focus, responsive screen layout. |
| `src/app/reducer.ts`, `selectors.ts`, `copy.ts`, `keys.ts` | State transitions/save restoration, view models, player copy, Escape behavior. |
| `src/app/usePromptClock.ts`, `useDayRollover.ts` | Prompt timer and day-rollover lifecycle. |
| `src/app/useMotion.ts`, `useKeyboardViewport.ts` | Animation orchestration and mobile keyboard/viewport adaptation. |
| `src/app/useRoundScores.ts`, `shareResult.ts` | Score loading/retries/local marker and platform sharing. |
| `src/game/types.ts`, `engine.ts`, `match.ts` | Content/state types, rank engine, spelling/alias matching. |
| `src/game/round.ts`, `random.ts`, `clock.ts` | Prompt/round scoring, parsing/slider math, deterministic random helpers, deadline clock. |
| `src/game/schedule.ts`, `scheduler.ts` | Calendar utilities and separate offline lineup planner. |
| `src/game/distribution.ts`, `share.ts`, `stats.ts` | Shared standings/chart math, share text, retained legacy per-survey stats API. |
| `src/data/` | Authored surveys/estimates/lexicon, curated JSON schedule, daily resolution. |
| `src/components/` | Datapad, opening/ending, rank slots/strikes/input, estimate panels, score/results/distribution, header, modal/help/stats/support/toast. |
| `src/ui/` | Button/Panel/Field/Slider/Lamp/Stamp/Hardware, pixel art/icons, bitmap/raster helpers, shared type voices, class-name helper, CSS Modules. |
| `src/motion/` | Tokens, sequences, flourishes, scope registry, WAAPI runner, scene/sprites, reduced-motion preference, animation CSS. |
| `src/styles/`, `public/` | Design tokens/reset, licensed local fonts, favicon/touch icon/social image. |
| `src/storage.ts`, `src/online/` | Validated local persistence, anonymous authentication, Firestore REST transport, idempotent score outbox. |
| `src/dev/` | Isolated component/motion kit, flourish preview and support/icon previews; excluded from production branches. |
| `scripts/` | Emoji check, contrast check, protected-path check, merged-branch check, brand asset renderer, survey validator, the content pipeline (ideas, approvals, write-up, fact check, usage log, archive), the deploy script (`ship.mjs`), localhost-only Firestore rules tests and TypeScript declarations. |
| `**/*.test.ts` | Vitest unit and jsdom React interaction/lifecycle tests beside the modules they exercise. |
| `vite.config.ts`, `tsconfig.json` | Build/test/coverage setup and strict TypeScript options. |
| `firebase.json`, `firestore.rules`, `.firebaserc` | Static hosting/cache config, database security rules, default Firebase project. |
| `.githooks/commit-msg`, `post-checkout` | Typecheck and source emoji checks before a commit is accepted, and a warning when the main checkout leaves `main`. Configured by npm prepare. |
| `docs/STATS.md`, `docs/AUDIT.md` | Detailed statistics operations/limits, and the historical record of the October 2026 audit. |
| `.claude/`, `docs/SKILLS.md` | The agent workflow: project instructions, the seven skills, the hook that keeps the main checkout on `main`, and a cheat sheet for the skills. |
| `.coderabbit.yaml`, `.github/dependabot.yml` | Review instructions for CodeRabbit, and monthly dependency update pull requests. |
| `.github/workflows/ci.yml` | The checks every pull request and every push to `main` must pass: typecheck, emoji and contrast checks, survey validation, tests with coverage thresholds, the production build, and the Firestore rules tests on the emulator. |

`dist/`, `coverage/`, `node_modules/`, and `.firebase/` are generated/ignored, not source to edit.

## 7. Developer guide

### Install and run

Use Node **22.12+ in the 22.x line, or a current 24+ release** with npm; the installed Vite/Vitest packages specify their engine ranges. The October 2026 audit ran on Node 25.5.0/npm 11.8.0; CI runs Node 24. Install the committed dependency versions:

```sh
npm ci
npm run dev
```

`npm ci` also configures the local Git hook path through `prepare`. Use `npm ci --ignore-scripts` in environments that intentionally manage hooks separately. No `.env` file is required: the Firebase adapter contains public application identifiers; the API key is not a database access secret. Access is controlled by rules.

Developer routes:

- `/?day=YYYY-MM-DD` previews a date in development. Use a date that `src/data/schedule.json` holds: a date with no lineup shows "Closed for maintenance". It still uses that date's local save; use a separate browser profile when testing recovery.
- `/dev/kit` reviews components and motion at every pixel unit; `/dev/screens` holds the score cards (four tiers), round results (three tiers), the ready glass and the dialogs still, with `?unit=2` for one unit and `?dialog=howto` to open a dialog pinned to it; `/dev/flourishes` plays every cheer and groan over a rank guess or an estimate on the real scene and pad; `/dev/tipping` and `/dev/tip-icons` review support UI.
- Development exposes `window.probeScene` for scene inspection. These routes/branches are absent in production.

```sh
npm run build
npm run preview
```

The build typechecks and writes `dist/`. Preview serves that production output locally; its hostname does not allow score uploads.

### Checks

`npm run ci` runs the checks of the first CI job in one command: typecheck, the emoji check, survey validation, the contrast check, the tests with coverage, and the build. Run it before each push. The single commands are:

```sh
npm test
npm run coverage
npm run typecheck
npm run check:emoji
npm run validate:surveys
npm run build
npm audit
git diff --check
node scripts/check-contrast.mjs
sh scripts/check-protected.sh origin/main...HEAD
```

`check-contrast.mjs` fails on any text pair under 4.5:1, reading colours from `tokens.css` and key labels from `Button.module.css`. `check-protected.sh` prints any rule, storage, online or puzzle-data file a branch has touched and exits 1. It prints nothing and exits 0 when the branch is clean, and exits 2 with a message when Git cannot read the base. A listed file is not an error by itself: the pull request must explain the change.

There is no separate ESLint configuration. Strict compiler checks, the source emoji policy, content validation, and tests are the current checks. Vitest defaults to Node; DOM tests opt into jsdom. The configured test timezone is America/New_York so daylight-saving assertions are stable. Coverage enforces 100% statements/branches/functions/lines for the engine and matcher; the report covers selected game/app/storage/motion-token files, not every UI module.

CI is `.github/workflows/ci.yml`. It runs on every pull request and every push to `main`, in two jobs: "Typecheck, test and build" (the steps of `npm run ci`) and "Firestore rules" (the rules tests on the emulator). `npm run ci` does not run the second job.

For security rules, install a compatible Java runtime, then run the demo emulator project. `npm run test:rules:emulator` is the command CI uses; it fetches a pinned Firebase CLI with `npx`:

```sh
npm run test:rules:emulator
```

With the Firebase CLI already installed, the same run is:

```sh
firebase emulators:exec --only firestore --project demo-probe-score-rules 'npm run test:rules'
```

`test:rules` requires a localhost `FIRESTORE_EMULATOR_HOST` and clears only the demo emulator database. It tests atomicity, retries, concurrency, ownership, bounds, real dates, and rejected writes. A unit suite or production build does not replace this check.

### Safely edit content or code

- Add regression/characterization tests before changing matching, timers, scoring, persistence, schedules, or animation lifecycle. Keep the seed algorithms stable: the day number seeds each day's scene, and the scene fingerprint test in `src/motion/scene.test.ts` depends on the generators.
- Preserve content IDs and canonical names in released lineups. A lineup key records refs, not a content revision; editing answers under existing IDs can change restore/replay results.
- Run survey validation after editing survey names/aliases/noise or the lexicon. Estimate and daily-lineup tests validate their respective datasets. Sources/as-of fields are authoring metadata, not fetched during play.
- PROBE Studio (`npm run studio`, or the installed `PROBE Studio.app`) is the only place the schedule is edited. The installed app loads `studio/electron/main.mjs` by its absolute path: run `npm run studio:install` again after the repository folder moves. The editor says yes or no to ideas on its Ideas page, then picks which yeses to write up. The Studio writes up and fact-checks each picked idea (`studio/server/writer.mjs`); nothing is written by itself. Verified prompts go onto the next open day by themselves. Its Week page reorders and swaps the next 7 days, and its Publish button runs `npm run ship`, which keeps today's live puzzle when nothing is written for today. Past dates cannot change. Today can, at the editor's choice: deploying a new lineup for today restarts anyone partway through it, and `archive/days.jsonl` keeps the earlier lineup under `earlier`.
- Keep rules in pure modules and presentation in selectors/components. Retain public exported APIs and storage keys unless deliberately designing a migration.
- Review real browsers for focus, keyboard, reduced motion, resizing, loading/retry states, and a complete round. jsdom does not render actual Canvas/WAAPI pixels or mobile keyboards. Deterministic scene/raster fingerprints help detect changes to generated art but are not screenshot tests.
- When art changes the scene's fingerprints, `npm test` goes red on `scene.test.ts` hashes only. Review the world in the app at `--px` 2 and 1.6667, then run `npx vitest run src/motion/scene.test.ts -u` and commit the hashes with the art. Never update them as a reflex. New scene colours go in `readColors` as `#rrggbb` or `rgb()`, the two forms the fingerprint test reads.
- After changing the sprites, the logotype or the palette, run `node --experimental-transform-types --no-warnings scripts/render-brand.mjs` to redraw `og-image.png` and `apple-touch-icon.png`. `favicon.svg` is hand-drawn to match.

Firebase deployment remains an explicit operational action. The live site is deployed from `main` by `npm run ship` (`scripts/ship.mjs`), which PROBE Studio's Publish button runs; it deploys Hosting only. The security rules are deployed separately with the Firebase CLI. Test rules on the emulator before deploying them.

## 8. Remaining technical debt and risks

- **Score integrity and abuse:** totals are client-reported, answers ship in the bundle, anonymous identities can be created repeatedly, and rules do not enforce one identity/day or a genuine playthrough. Trusted scoring, rate limiting, or attestation requires a separate product/backend decision.
- **Multiple tabs:** progress uses last-write-wins storage. Different tabs can overwrite a day's save or create separate round IDs; read-modify-write of the outbox is not a cross-tab transaction. Singleflight prevents races only within one page.
- **Bounded/offline persistence:** three days and 100 scores are retained. More than 100 pending rounds can evict old uploads. Blocked storage falls back only for the current page session. There is no account-based cross-device restore.
- **Outbox/auth recovery:** a persistent failure for the first pending round blocks later uploads. A stored round whose receipt belongs to a lost identity cannot be acknowledged by a new one. Token refresh currently clears identity on any HTTP 400; classifying only permanent token failures needs a separate reviewed change.
- **Timing policy:** delayed submit callbacks are phase-gated rather than timestamp-judged, unlike Skip. System clock changes affect absolute deadlines. Preserve the existing policy until approved; do not silently introduce a stricter submission rule.
- **Content/scheduling:** curated exceptions, comma parsing, and prelaunch numbering are intentional or established behaviors. Source facts can age; update them with editorial review and save-compatibility consideration.
- **Duplicate lexicon entries:** the country pool repeats Soviet Union with different aliases; the island pool repeats Sicily. For survey items, the last matching entry supplies lexicon aliases, so the earlier Soviet Russia alias is inactive when Soviet Union is on the answer list. Off-list duplicates can make an otherwise recognized spelling unknown or ambiguous. Consolidation needs explicit matching-policy review and tests because it can change accepted answers and duplicate detection; the current validator does not check uniqueness across the whole lexicon.
- **Legacy interfaces:** selected-slot/misplaced engine rules, per-survey `stats.ts`, and some exported helpers have no current production consumers. They remain to honor existing interfaces. Remove them only in an intentional compatibility cleanup.
- **Browser/build verification:** mobile keyboard behavior and the complete browser/device matrix remain manual checks. The build currently emits an upstream PostCSS missing-`from` warning; generated assets compile successfully. There is no general-purpose style linter in this repository; CI is `.github/workflows/ci.yml`.
- **Operational limits:** Firestore dates stop at 2099; public aggregate reads are not rate-limited by these rules. Hot daily aggregate documents and unbounded private receipt retention should be monitored if traffic grows. No error telemetry or server-side monitoring is configured here.

See `docs/AUDIT.md` for the changes made and the validation performed during the October 2026 audit. It is a historical record, not a description of the repository today.

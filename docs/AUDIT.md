# Code quality and reliability audit

> **Historical record.** This is the record of the October 2026 audit, kept as it was written. The repository history was rewritten after the audit, so the baseline commit id below is not in the public history. The commands, counts and statements are those of that date: for example, the catalog was cleared on 24 November 2026, `npm run schedule` no longer exists, and CI now exists (`.github/workflows/ci.yml`). `GAME_ARCHITECTURE.md` describes the repository today.

Audit date: October 21, 2026. Baseline: commit `631d335`, with a clean working tree. Scope: all tracked application source, data, styles, assets/license references, tests, scripts, dependency manifests, hosting/security configuration, Git hooks, and existing documentation. Generated output and installed packages were inspected where relevant to validation, not treated as application source.

## Approach and preservation boundary

The initial audit mapped the rules, reducer, persistence, networking, rendering, and motion before editing. Existing boundaries were already useful and the baseline passed 1,069 tests. Changes therefore target reproduced defects, duplicated computation, and missing regression coverage rather than replacing working architecture.

No game constants, scoring curves, time limits, progression, curated lineups, content answers/aliases, production styles, public assets, animation tokens, or player-facing copy were changed. The only style edit corrects the development kit's pixel-scale indicator. Public exported interfaces and storage keys/formats remain compatible.

Observed maintainability issues included identical random generators in three modules, duplicate matching per guess, stale documentation, assertions that bypassed runtime checks, and insufficient interaction/transport lifecycle tests. These findings describe the code itself; code provenance cannot be established from such patterns.

## Fixed findings

| Finding | Evidence and fix | Verification |
| --- | --- | --- |
| A damaged result prefix reused a later prompt's live save | `initialState` previously replayed `saved.live` even when `restoreResults` had rejected an earlier result. Restore live data only when the full preceding prefix is valid. | Tests reproduce both unexpired and expired wrong-prompt restoration and preserve valid earlier results. |
| Free repeated guesses eventually stopped live saves | Every duplicate was serialized; storage rejects histories beyond 200 entries. Persist only state-changing rank history, so free repeats cannot exhaust the limit. | More than 200 repeats followed by a lock and miss survive storage/reload; duplicates remain free. |
| Schedule generation could overwrite existing dates | Only the requested first date was checked; a later generated date could overlap a written date when the CLI merged output. Reject any overlap in the requested date range and validate the exported arguments. | Overlap-after-first-day and invalid-input regressions fail before the fix; normal dry-run output still works. |
| Impossible dates passed Firestore rules | The date regex accepted February 30 and April 31 although the client rejects them. Validate month lengths and leap years within the existing 2000–2099 server range. | Official emulator rejects impossible dates and accepts valid leap/boundary dates. |
| Non-JSON HTTP error bodies lost their status | JSON decoding could throw before `RemoteError`, disabling missing-document and duplicate-receipt handling. Keep HTTP status on malformed failure bodies; still reject malformed success bodies. | Transport tests cover 400/403/409/404/503, JSON errors, malformed success, and network errors. |
| Disabled/lost-capture sliders continued dragging | `pointermove` ignored disabled state and capture loss never reset the drag. Guard movement and clear drag state on disable/capture loss. | Keyboard, pointer capture, cancellation, disabled/re-enabled dragging, quantization, and bounds tests. |
| Missing Canvas 2D contexts crashed the page | Four asserted contexts were used without checking availability. Validate before rendering/listeners/timers; handle only `CanvasUnavailableError` in `SceneLayer` so DOM gameplay remains usable over the existing background. | Each of the four missing-context cases, fallback mount/unmount, unexpected-error propagation, and unchanged supported-scene pixel fingerprints. |
| Clock display and expiration could use different times | Two `now()` samples could straddle a boundary. Use one reading for display, expiry, and scheduling. | Boundary-crossing clock regression; no timer constants changed. |
| Finite estimate rounding could overflow | Scaling a very large finite number by decimal precision could produce Infinity. Preserve the original finite number when scaling overflows. | Large finite positive/negative rounding tests plus existing scoring/parser tests. |
| Each free-form guess ran the matcher twice | `guessAnywhere` matched to choose a rank and then `guess` matched again. Share a private resolved-match application helper. | Characterization against the ranked engine for all active authored answers/aliases and representative misses/duplicates/ignored input; engine/matcher coverage remains 100%. |
| Seeded randomness was duplicated | Three byte-identical Mulberry32 implementations could drift. Reuse `game/random.ts`. | Scene/stamp pixel fingerprints recorded with the original implementations remain byte-identical after consolidation across representative seeds. |
| Offline authoring commands opened a WebSocket listener | Vite middleware mode with `hmr:false` still attempted to listen. Explicitly disable `server.ws` for both scripts. | Survey validation and schedule dry run complete without listener errors. |
| Unused SDK brought unnecessary vulnerable dependencies | No production source imported the Firebase SDK; the app uses REST. Remove the direct `firebase` dependency and regenerate the lockfile. | 85 installed packages removed; npm audit changes from four high-severity dependency findings to zero total findings. |

Additional tests cover modal focus trapping/restoration/dismissal, StrictMode timer ownership, prompt clock cancellation/callback freshness, and midnight recovery after page suspension. The survey catalog header and shared statistics documentation now describe the current implementation. `GAME_ARCHITECTURE.md` provides the complete current-system guide.

## Validation record

The baseline production build, typecheck, source emoji check, and all 123 survey validations passed. The baseline build emitted a PostCSS missing-`from` warning, and the offline validator attempted a blocked WebSocket listener; only the latter was an application configuration issue and was fixed.

| Check | Final result |
| --- | --- |
| `npm run coverage` (runs the complete Vitest suite) | **1,135 tests passed across 33 files**, 66 more than baseline; engine and matcher meet 100% statement/branch/function/line thresholds. |
| Configured coverage totals | Statements 84.18%, branches 81.72%, functions 89.73%, lines 84.07%; baseline statements 80.60%. Scope is the files selected by `vite.config.ts`, not the entire repository. |
| `npm run typecheck` | Passed with strict TypeScript and unused-code compiler checks. |
| `npm run check:emoji` | Passed. No separate ESLint configuration exists. |
| `npm run validate:surveys` | All 123 surveys passed; no WebSocket listener errors. |
| `npm run build` | Passed. Production CSS has the same generated hash and size as baseline (`index-D96ik6d3.css`, 38.39 kB). The pre-existing PostCSS warning remains. |
| Official Firestore emulator / `npm run test:rules` | **28 tests passed**, including atomic writes, retries, concurrency, ownership, real calendar dates, and rejected extra writes. Demo localhost project only; emulator stopped after verification. |
| `npm audit` | **0 vulnerabilities**, down from four high-severity dependency findings; no remaining package versions changed. |
| `npm ls --depth=0` | Clean dependency tree. React and React DOM are the only direct runtime packages. |
| `npm run schedule -- --days 30 --dry` | Passed; no schedule file written. |
| `git diff --check` | Passed. |
| Local browser walkthrough | Completed all seven prompts and verified opening/arrival, timeout, auto-fill, free repeats, live reload/deadline continuity, earned-point Skip, three strikes, typed/slider estimates, score cards, departure/Skip, expandable results, help/Escape, shared-count loading, and finished-day reload with the same seven scores and 2,346-point total. No score uploads from localhost. |

Unit tests use injected time, mocked transport, and jsdom where appropriate. Pixel fingerprints were captured before random-generator consolidation and verified unchanged afterward. The browser check exercises one local desktop browser, not the full supported-device matrix. Authentication and score writes were tested through mocks and the local emulator, not production writes.

## Deferred findings and decisions

- **Client-reported shared scores:** rules enforce shape, ownership, atomicity, and receipt uniqueness, but cannot prove real gameplay, prevent repeated anonymous identities, or enforce one result per person/day. Backend verification/rate limits require separate design work.
- **Cross-tab storage races:** saves and the score outbox use browser read-modify-write operations. Multiple tabs can overwrite progress or queue changes. Coordinating tabs would introduce new interaction/conflict policy.
- **Finite retention and ordered outbox:** three days and 100 scores are retained, with pending scores preferred within that limit. A permanent failure on the first pending round blocks later uploads. Clearing an identity can make its existing receipts unreadable. No automatic discard or identity migration was added.
- **Token refresh policy:** any HTTP 400 currently clears the saved anonymous identity. Narrowing this to permanent token failures needs a reviewed error-code policy; it was not silently changed.
- **Submission timing policy:** submit checks phase, while Skip also checks the event timestamp. Enforcing strict deadline rejection for late submits, changing clock sources, or pausing while dialogs are open would alter timing behavior.
- **Lexicon duplication:** Soviet Union and Sicily each have duplicate canonical entries. Last-entry alias lookup and duplicate off-list candidates affect accepted/canonical spellings; merging entries would change gameplay. Add whole-lexicon uniqueness/alias validation as part of an explicit content correction.
- **Scheduler limitations:** the current heuristic succeeds for the normal 30-day dry run but can fail on one-/two-day horizons despite a substantial pool. Replacing it could change future lineups. Curated dates and random fallback intentionally do not share all scheduler mix constraints.
- **Input/content compatibility:** comma grouping is permissive, prelaunch days clamp to day 1, and released content IDs do not include a content revision. Changing these requires compatibility decisions. Content facts/sources need ongoing editorial review.
- **Retained public APIs:** selected-slot/misplaced rules, legacy survey stats, and unused exported helpers remain compatible. Removing them would violate the requested interface preservation without an explicit removal plan.
- **Coverage and operations:** mobile keyboards, real device pointer capture, browser Canvas/WAAPI rendering, and the full browser matrix require manual checks. No CI/style-linter/telemetry system was introduced. The pre-existing upstream PostCSS warning remains. Firestore receipts have no retention policy, and a hot daily aggregate may need load/scaling work if usage grows.

No production deployment, live database write, payment, dependency major upgrade, or behavior-changing content correction was performed.

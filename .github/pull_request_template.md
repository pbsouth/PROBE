## What changed

<!-- One or two sentences a player or the editor would understand. -->

## Why

## How it was checked

- [ ] `npm run ci` passes (typecheck, emoji check, survey validation, contrast check, tests with coverage, build)
- [ ] `npm run test:rules:emulator` passes, if `firestore.rules`, `src/online/` or `scripts/score-rules.test.mjs` changed
- [ ] Played or looked at in a real browser, if anything on screen changed
- [ ] `sh scripts/check-protected.sh origin/main...HEAD` prints nothing, or each file it lists is explained above

## Review

<!-- CodeRabbit reviews each pull request. If it skipped this one or was rate limited, say so here. -->

- [ ] CodeRabbit reviewed the newest commit and every thread is resolved or answered, or the reason the review is missing is stated above

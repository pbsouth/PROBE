---
name: ship
description: Deploy PROBE to probedaily.com through the guarded script npm run ship, from the main folder on main only. Use when the owner says ship it, deploy, release or push live. Refuses to deploy code that is not on origin/main. Puzzle days are filled and published by the owner in PROBE Studio (its Publish button), which runs the same script.
---

# Ship PROBE

A deploy is public. Only code that is on `origin/main` goes live, and only through `npm run ship` (`scripts/ship.mjs`). That script refuses any branch but `main`, refuses uncommitted changes outside the puzzle data, updates the archive, keeps today's puzzle, checks approvals and fact checks, validates, tests, builds, commits the data, deploys and records the deploy. Do not replace it with a raw `firebase deploy --only hosting`: that skips every one of those gates.

"The main folder" is the primary checkout of the repository: the first line of `git worktree list`.

1. **Be in the right place.** Run every command in the main folder, never in a worktree. `git branch --show-current` must print `main`. If it does not, stop and tell the owner.
2. **Refuse unmerged code.** Run `git fetch origin`, then:
   - `git rev-list --count HEAD..origin/main` must print `0`. If not, the main folder is behind GitHub: follow the `pr-merged` skill's steps 2 and 3 first.
   - `git diff --name-only origin/main...HEAD` may list only paths under `archive/` and the five files Publish commits (`src/data/schedule.json`, `src/data/retired.json`, `src/data/surveys.ts`, `src/data/estimates.ts`, `src/data/lexicon.ts`). If it lists anything else, stop: that code is not on `origin/main` and must go through a pull request first. Name the files to the owner.
   - A change that is still on a branch or in a worktree is not shipped from here. Tell the owner it needs a merged pull request (`/feature`, then `/pr-merged`).
3. **Dry run.** `npm run ship -- --dry` runs every check and the build. It commits nothing and deploys nothing. Stop on any failure and report it. A dry run only warns about a retired, unapproved or unchecked prompt on a day ahead (lines that start with `Warning:` and name prompts), and it does not check the branch. Treat each such warning as a failure: report it and stop, because the real run stops there. The line `Warning: N of the next ... days are not filled` is not a gate: report it to the owner in step 4 and go on. Do not work around a gate.
4. **Confirm.** Tell the owner what will deploy in one or two lines, from the dry run's output, then wait for a yes.
5. **Deploy.** `npm run ship`. PROBE Studio's Publish button runs the same script, so do not run both at once.
6. **Rules.** `npm run ship` deploys Hosting only. If `firestore.rules` changed since the rules were last deployed (ask the owner if unsure), the rules need their own deploy. Do it only when all of these hold: the change is on `origin/main`, the "Firestore rules" CI job passed for it, and the owner said yes to a rules deploy. Then run `firebase deploy --only firestore:rules --project probe-ee546`.
7. **Smoke check.** `curl -sI https://probedaily.com | head -1` should say 200. Report it in one line.

`npm run ship` leaves its data commits on the local `main`. The `pr-merged` skill's step 4 says when to push them.

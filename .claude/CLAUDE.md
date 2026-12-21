# Working on PROBE

PROBE is live at probedaily.com and this repository is public. Treat every change as going to production. End each report with its state and the one thing the owner does next.

Two terms are used in this file and in every skill:

- **The owner** is the person who owns this repository. The owner describes the work, merges pull requests and publishes puzzles.
- **The main folder** is the primary checkout of the repository: the first line of `git worktree list`. PROBE Studio publishes from it, so it stays on `main`.

## How the owner works

| When | The owner types | What Claude does |
|---|---|---|
| A new feature or fix | `/feature <idea>` | Branch, build, commit often, open a pull request, fix CI and CodeRabbit findings, then say "ready to merge". |
| Claude said "ready to merge" | nothing | The owner clicks Merge on GitHub. |
| After a merge | `/pr-merged` | Update the main folder, delete the branch and worktree. |
| CI or a review needs a look | `/pr-check` | Read CI and CodeRabbit once, fix what is valid, push, and report the state. |
| Branches feel messy | `/tidy` | List old branches and worktrees, delete the safe ones after a yes. |

Puzzles are separate: PROBE Studio's Publish button, `/ideas`, `/add-prompts` and `/ship`. Those skills act on the main folder, not on a worktree.

`docs/SKILLS.md` is the cheat sheet for all seven skills.

## Code changes go through a pull request

- Work on a branch in a worktree under `.claude/worktrees/`. The main folder stays on `main`. A hook (`.claude/hooks/keep-main.mjs`) blocks the common branch switches there, and reports after a git command if the main folder is no longer on `main`. It is not a full shell parser, so do not rely on it: never switch branches in the main folder.
- `npm run ci` must pass before each push. It runs the checks of the first CI job: typecheck, emoji check, survey validation, contrast check, tests with coverage, and the build.
- CI has a second required job, "Firestore rules", that `npm run ci` does not run. If `firestore.rules`, a file in `src/online/` or `scripts/score-rules.test.mjs` changed, also run `npm run test:rules:emulator`. It needs Java. If Java is missing, say that the rules tests did not run locally.
- Claude pushes and opens pull requests without asking. The owner merges. Never merge a pull request or turn on auto-merge.
- A pull request is "ready to merge" only when CI is green and CodeRabbit reviewed the newest commit. The `pr-check` skill defines this and says what to do when CodeRabbit skips a review or is rate limited. If the review is missing, say so plainly: a merge without it is the owner's decision.
- Never commit code straight to `main`, and never force-push `main`.
- If you disagree with a review comment, say so plainly. Do not change code only to quiet it.

## The one exception: puzzle data

Publish runs `npm run ship`, which commits the puzzle data files in `src/data/` and the records in `archive/` to `main` in the main folder, and deploys. Those data commits skip pull requests. Do not make them by hand: a hand fix to a prompt stays uncommitted in the main folder until the next Publish. The owner wants `main` pushed after a Publish. Push it only when the unpushed commits touch nothing but those data files and `archive/` (the `pr-merged` skill, step 4).

Only code that is on `origin/main` goes live, and only through `npm run ship` (the `ship` skill). Never deploy from a branch or a worktree.

## Commits

- One plain sentence in the imperative, like the existing history ("Fix the final review's findings on notices and the Publish dialog").
- Commit after each step that works, so every commit typechecks.
- No co-author lines and no "generated with" footers, on commits, pull requests or review replies.
- The commit hook typechecks and rejects emoji in `src/`. Fix the cause; never skip the hook.

## Tests never name a catalog prompt

Each Publish adds prompts, records played days in `archive/days.jsonl` and can delete prompts. A test that names a prompt from `src/data/`, such as `e271`, breaks on a later deploy and stops Publish. Use `src/test/fixtures.ts`, or a made-up prompt with an id no day holds (`freshId`).

## Things that must not change by accident

Rules, scoring, timers, saved-data formats, the Firestore score format and `firestore.rules`. `sh scripts/check-protected.sh origin/main...HEAD` lists any such file a branch touched and exits 1; it prints nothing when the branch is clean. `GAME_ARCHITECTURE.md` section 7 says how to change them safely.

# Working on PROBE

PROBE is live at probedaily.com and this repository is public. Treat every change as going to production. The owner is not a programmer: report in plain words, with the one thing they do next.

## How the owner works

| When | The owner types | What Claude does |
|---|---|---|
| A new feature or fix | `/feature <idea>` | Branch, build, commit often, open a pull request, fix CI and CodeRabbit findings, then say "ready to merge". |
| Claude said "ready to merge" | nothing | The owner clicks Merge on GitHub. |
| After a merge | `/pr-merged` | Update the main folder, delete the branch and worktree. |
| CI or a review needs a look | `/pr-check` | Read CI and CodeRabbit once, fix what is valid, push. |
| Branches feel messy | `/tidy` | List old branches and worktrees, delete the safe ones after a yes. |

Puzzles are separate: PROBE Studio's Publish button, `/ideas`, `/add-prompts` and `/ship`.

## Code changes go through a pull request

- Work on a branch in a worktree under `.claude/worktrees/`. The main folder `/Users/peter/PROBE` stays on `main`, because PROBE Studio publishes from it. A hook blocks branch switches there.
- `npm run ci` runs every CI check. It must pass before each push.
- Claude pushes and opens pull requests without asking. The owner merges. Never merge a pull request or turn on auto-merge.
- Never commit code straight to `main`, and never force-push `main`.
- If you disagree with a review comment, say so plainly. Do not change code only to quiet it.

## The one exception: puzzle data

Publish runs `npm run ship`, which commits `src/data/` and `archive/` to `main`, deploys, and the owner wants `main` pushed after. Those data commits skip pull requests. Do not make them by hand.

## Commits

- One plain sentence in the imperative, like the existing history ("Fix the final review's findings on notices and the Publish dialog").
- Commit after each step that works, so every commit typechecks.
- No co-author lines and no "generated with" footers, on commits or pull requests.
- The commit hook typechecks and rejects emoji in `src/`. Fix the cause; never skip the hook.

## Tests never name a catalog prompt

Each Publish adds prompts, records played days in `archive/days.jsonl` and can delete prompts. A test that names a prompt from `src/data/`, such as `e271`, breaks on a later deploy and stops Publish. Use `src/test/fixtures.ts`, or a made-up prompt with an id no day holds (`freshId`).

## Things that must not change by accident

Rules, scoring, timers, saved-data formats, the Firestore score format and `firestore.rules`. `sh scripts/check-protected.sh origin/main...HEAD` lists any such file a branch touched. `GAME_ARCHITECTURE.md` section 7 says how to change them safely.

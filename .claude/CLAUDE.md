# Working on PROBE

PROBE is live at probedaily.com and this repository is public. Treat every change as going to production.

## Code changes go through a pull request

1. Work on a branch in a worktree under `.claude/worktrees/`. The main folder stays on `main`, because PROBE Studio publishes from it.
2. Before pushing, run what CI runs: `npm run typecheck`, `npm run check:emoji`, `npm run validate:surveys`, `node scripts/check-contrast.mjs`, `npm run coverage`, `npm run build`.
3. Push the branch and open a pull request against `main`, filling in the template. Give the owner the link and say in plain words what to do: wait for the green CI check and a clean CodeRabbit review, then click Merge.
4. Wait for CI (`.github/workflows/ci.yml`) and the CodeRabbit review. Fix what they find, push again, and repeat until both are clean. Say so plainly if you disagree with a review comment instead of changing code to quiet it.
5. The owner merges. Never merge a pull request or turn on auto-merge yourself.
6. When the owner says it is merged, check with `gh pr view`, then run `git pull --rebase --autostash` in the main folder so Publish runs the merged code. `npm run ship` commits puzzle data to the local `main` without pushing, so local and remote `main` can differ; the rebase puts those data commits on top of the merged code, and `--autostash` keeps uncommitted puzzle data. If the pull stops on a conflict, run `git rebase --abort`, stop, and tell the owner; do not go on to the cleanup. When the pull succeeds, remove the worktree and its branch.

The `pr-open`, `pr-check` and `pr-merged` skills do steps 2 to 6; the owner types them. Never commit code straight to `main`, and never force-push `main`.

## The one exception: puzzle data

PROBE Studio's Publish button runs `npm run ship`, which commits `src/data/` and `archive/` to `main` and deploys. Those data commits do not go through a pull request. Do not make them by hand; see the `ship`, `ideas` and `add-prompts` skills.

## Commits

- One plain sentence in the imperative, like the existing history ("Fix the final review's findings on notices and the Publish dialog").
- No co-author lines and no "generated with" footers, on commits or pull requests.
- The commit hook typechecks and rejects emoji in `src/`; fix the cause, never skip the hook.

## Tests never name a catalog prompt

Each Publish adds prompts, records played days in `archive/days.jsonl` and can delete prompts. A test that names a prompt from `src/data/`, such as `e271`, breaks on a later deploy and stops Publish. Use `src/test/fixtures.ts`, or a made-up prompt with an id no day holds (`freshId`).

## Things that must not change by accident

Rules, scoring, timers, saved-data formats, the Firestore score format and `firestore.rules`. `sh scripts/check-protected.sh` lists any such file a branch touched. `GAME_ARCHITECTURE.md` section 7 says how to change them safely.

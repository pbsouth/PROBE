---
name: feature
description: Build a PROBE feature or fix from idea to a pull request that is ready to merge - worktree and branch, small commits, CI checks, pull request, CodeRabbit and CI fixes. Use when the owner types /feature, or asks for a new feature, a fix or any code change to PROBE. Never merges.
---

# Build a feature

The owner's only jobs are to describe the idea, answer questions, and click Merge.

"The main folder" is the primary checkout of the repository: the first line of `git worktree list`. PROBE Studio publishes from it, so no code work happens there.

## 1. Start clean

- Pick a short kebab-case name. The branch is `feat/<name>` for something new, `fix/<name>` for a fix.
- If this session already runs in a worktree under `.claude/worktrees/` of the main folder, reuse it only when it is empty: `git fetch origin`, then check that `git status --porcelain` and `git log origin/main..HEAD` both print nothing, and that `git ls-remote --exit-code --heads origin "$(git branch --show-current)"` prints nothing and exits with code 2 (GitHub has no branch of that name, so the branch was never pushed). Do not test the upstream: a worktree cut from `origin/main` has `origin/main` as its upstream before any push. Then run `git branch -m <branch> && git reset --hard origin/main`. If any check fails, stop and ask the owner.
- Otherwise, from the main folder: `git fetch origin && git worktree add .claude/worktrees/<name> -b <branch> origin/main`, and work only in that folder.
- Run `npm ci` in the worktree if `node_modules` is missing.
- Never build, edit or commit code in the main folder itself.

## 2. Build in small steps

- For a feature that is more than a small change, agree on what it does with the owner first (superpowers:brainstorming).
- Write a failing test first where there is behaviour to test (superpowers:test-driven-development). Follow the test rules in `.claude/CLAUDE.md`.
- Commit after each step that works: `git add -- <files> && git commit -m "<one imperative sentence>"`. Stage files by name, never `git add -A`.
- Look at anything that changes on screen in the browser preview before you call it done.

## 3. Check

- `npm run ci` must pass. Fix the cause of each failure. It runs the checks of the first CI job: typecheck, emoji check, survey validation, contrast check, tests with coverage, and the build.
- `sh scripts/check-protected.sh origin/main...HEAD`. If it lists a file, the pull request must explain that change (`GAME_ARCHITECTURE.md` section 7). Exit code 2 means Git could not read the base: run `git fetch origin` and try again.
- CI has a second job, "Firestore rules", that `npm run ci` does not run. If `firestore.rules`, a file in `src/online/` or `scripts/score-rules.test.mjs` changed, run `npm run test:rules:emulator` (it needs Java). If Java is missing, say in the report that the rules tests did not run locally.
- If `origin/main` moved, `git rebase origin/main` and run `npm run ci` again.

## 4. Open the pull request

- `git push -u origin <branch>`.
- `gh pr create --base main` with a title in the commit style and a body that fills in `.github/pull_request_template.md`. No "generated with" footer.
- CodeRabbit may not start a review by itself. On a repository with fewer than 10 stars, it posts a notice that the repository does not receive automatic reviews. After the pull request opens, read the CodeRabbit state once, as the section "The CodeRabbit state" of the `pr-check` skill says. If no review started, that section posts the one `@coderabbitai review` request allowed for each push. Never post a second request for the same push.
- Call `mcp__ccd_pr__get_status`. If it does not show this pull request, call `mcp__ccd_pr__bind_pr` with its URL. Then turn on Auto-fix with `mcp__ccd_pr__set_monitor`, so the app wakes this session when CI fails or CodeRabbit comments.
- Tell the owner the link, and that CI and CodeRabbit take about 10 minutes. If CodeRabbit is rate limited, give the retry time instead.

## 5. Get to green

- When the app wakes you, or the owner types `/pr-check`, follow the `pr-check` skill: fix valid findings, run `npm run ci`, commit, push.
- Never poll CI or wait in a loop. If the app tools are missing, tell the owner to type `/pr-check` in about 10 minutes.
- Replies to review threads and pull request comments are plain sentences: no footer, no emoji and no tool attribution.
- After three fix pushes on one pull request, stop. Report the threads that are still open and let the owner decide whether to go on.
- "Ready to merge" has one definition, in the `pr-check` skill. When it holds, tell the owner: "Ready to merge: <link>. Click Merge, then type `/pr-merged`."
- If CodeRabbit did not review the newest commit, never say "ready to merge". Say that the review is missing and why, and that a merge without it is the owner's decision.

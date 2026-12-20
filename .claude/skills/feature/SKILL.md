---
name: feature
description: Build a PROBE feature or fix from idea to a pull request that is ready to merge - worktree and branch, small commits, CI checks, pull request, CodeRabbit and CI fixes. Use when the user types /feature, or asks for a new feature, a fix or any code change to PROBE. Never merges.
---

# Build a feature

The owner is not a programmer. Report in plain words. The owner's only jobs are to describe the idea, answer questions, and click Merge.

## 1. Start clean

- Pick a short kebab-case name. The branch is `feat/<name>` for something new, `fix/<name>` for a fix.
- If this session already runs in a worktree under `/Users/peter/PROBE/.claude/worktrees/`, use it: `git fetch origin && git branch -m <branch>`, and make sure it has no commits other than `origin/main`'s.
- Otherwise, from `/Users/peter/PROBE`: `git fetch origin && git worktree add .claude/worktrees/<name> -b <branch> origin/main`, and work only in that folder.
- Run `npm ci` in the worktree if `node_modules` is missing.
- Never work in the main folder `/Users/peter/PROBE` itself.

## 2. Build in small steps

- For a feature that is more than a small change, agree on what it does with the owner first (superpowers:brainstorming).
- Write a failing test first where there is behaviour to test (superpowers:test-driven-development). Follow the test rules in `.claude/CLAUDE.md`.
- Commit after each step that works: `git add -- <files> && git commit -m "<one imperative sentence>"`. Stage files by name, never `git add -A`.
- Look at anything that changes on screen in the browser preview before you call it done.

## 3. Check

- `npm run ci` must pass. Fix the cause of each failure.
- `sh scripts/check-protected.sh origin/main...HEAD`. If it lists a file, the pull request must explain that change (`GAME_ARCHITECTURE.md` section 7).
- If `origin/main` moved, `git rebase origin/main` and run `npm run ci` again.

## 4. Open the pull request

- `git push -u origin <branch>`.
- `gh pr create --base main` with a title in the commit style and a body that fills in `.github/pull_request_template.md`. No "generated with" footer.
- Ask CodeRabbit for a review: `gh pr comment <n> --body "@coderabbitai review"`. It does not review this repository by itself, because the repository has fewer than 10 stars.
- Call `mcp__ccd_pr__get_status`. If it does not show this pull request, call `mcp__ccd_pr__bind_pr` with its URL. Then turn on Auto-fix with `mcp__ccd_pr__set_monitor`, so the app wakes this session when CI fails or CodeRabbit comments.
- Tell the owner the link, and that CI and CodeRabbit take about 10 minutes.

## 5. Get to green

- When the app wakes you, or the owner types `/pr-check`, follow the `pr-check` skill: fix valid findings, run `npm run ci`, commit, push.
- Never poll CI or wait in a loop. If the app tools are missing, tell the owner to type `/pr-check` in about 10 minutes.
- When CI is green, CodeRabbit has posted a review (not only a "skipped" notice), and no CodeRabbit thread is open, tell the owner: "Ready to merge: <link>. Click Merge, then type `/pr-merged`."

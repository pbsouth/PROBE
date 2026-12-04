---
name: pr-open
description: Check a finished PROBE code change, commit it, push its branch and open a pull request against main. Use when the user types /pr-open or says the change is ready for a pull request. Never merges.
---

# Open a pull request

The user is not a programmer. Report in plain words, with the link and the one thing they do next.

1. **Find the change.** It must be on a branch in a worktree under `.claude/worktrees/`. If the change sits in the main folder `/Users/peter/PROBE` itself (apart from puzzle data in `src/data/` and `archive/`), stop and say so; do not move it without asking.
2. **Run what CI runs**, in the worktree: `npm run typecheck`, `npm run check:emoji`, `npm run validate:surveys`, `node scripts/check-contrast.mjs`, `npm run coverage`, `npm run build`. Run `npm ci` first if `node_modules` is missing. Fix any failure before going on.
3. **Check protected files** with `sh scripts/check-protected.sh origin/main...HEAD`. If it lists a file, the pull request body must explain that change (see `GAME_ARCHITECTURE.md` section 7).
4. **Commit and push.** One plain imperative sentence, no co-author line, never skip the hook. Base the branch on `origin/main`.
5. **Open the pull request** with `gh pr create --base main`, filling in `.github/pull_request_template.md`. No "generated with" footer.

Then tell the user: the link, that CI and CodeRabbit take about 10 minutes, and that they type `/pr-check` after that.

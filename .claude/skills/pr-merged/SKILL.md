---
name: pr-merged
description: After the owner merges a PROBE pull request, bring main into the main folder so Publish runs the merged code, then remove the worktree and branch. Use when the user types /pr-merged or says a pull request is merged.
---

# After a merge

The user is not a programmer. Report in plain words.

1. **Confirm the merge.** `gh pr view <n> --json state,mergedAt,headRefName`. If it is not `MERGED`, say so and stop.
2. **Update the main folder.** In `/Users/peter/PROBE`, confirm `git branch --show-current` is `main`, then run `git pull --rebase --autostash`. `npm run ship` commits puzzle data to the local `main` without pushing, so the rebase puts those commits on top of the merged code; `--autostash` keeps uncommitted puzzle data.
3. **If the pull stops on a conflict,** run `git rebase --abort`, check that `git status` shows the puzzle data again, stop, and tell the user. Do not go on to step 4.
4. **Clean up.** `git worktree remove .claude/worktrees/<name>` and `git branch -D <branch>`. Skip a worktree that has uncommitted work and say so.

Report: the main folder now has the change, and the user can click Publish in PROBE Studio when they want.

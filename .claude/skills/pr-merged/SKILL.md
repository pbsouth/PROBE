---
name: pr-merged
description: After the owner merges a PROBE pull request, bring main into the main folder so Publish runs the merged code, then remove the worktree and branch. Use when the user types /pr-merged or says a pull request is merged.
---

# After a merge

The owner is not a programmer. Report in plain words.

1. **Confirm the merge.** `gh pr view <n> --json state,mergedAt,headRefName`. If it is not `MERGED`, say so and stop.
2. **Update the main folder.** In `/Users/peter/PROBE`, confirm `git branch --show-current` is `main`, then run `git pull --rebase --autostash`. `npm run ship` commits puzzle data to the local `main` without pushing, so the rebase puts those commits on top of the merged code; `--autostash` keeps uncommitted puzzle data.
3. **Check for conflicts after every pull, even one that succeeded.** Run `git status`.
   - **The rebase stopped on a conflict** (`git status` says a rebase is in progress): run `git rebase --abort`, check that `git status` shows the puzzle data again, stop, and tell the owner.
   - **The pull finished, but files are still unresolved** (`git diff --name-only --diff-filter=U` lists any file; this catches every conflict code, such as `UU` and `DU`): restoring the uncommitted puzzle data clashed with the merged code. Do not run `git rebase --abort`, because no rebase is in progress. Do not drop the stash: `git stash list` still holds the puzzle data. Stop and tell the owner which files clash.
   - In both cases, stop here: no push, no cleanup, and no "ready to Publish" report.
4. **Push data commits.** If `git log --oneline origin/main..main` lists commits, they are Publish data commits: run `git push origin main`.
5. **Clean up, but keep later work.** Run `git fetch origin` first. The branch is safe to delete only if `git diff --quiet origin/main <branch> -- $(git diff --name-only $(git merge-base origin/main <branch>) <branch>)` exits 0. That check compares file contents, so it does not depend on GitHub's `headRefOid` or on commit dates: every file the branch changed must be the same on `main`. If it exits 1, the branch may hold work that `main` lacks, such as a commit pushed after the merge: keep the branch and its worktree, show the owner `git log --oneline origin/main..<branch>`, and ask before you delete it. Also keep a worktree that has uncommitted work, and say so. Otherwise: `git worktree remove .claude/worktrees/<name>`, `git branch -D <branch>`, and `git push origin --delete <branch>` if GitHub did not delete it.

Report: the main folder now has the change, and the owner can click Publish in PROBE Studio when they want.

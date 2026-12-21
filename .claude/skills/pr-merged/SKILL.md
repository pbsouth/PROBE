---
name: pr-merged
description: After the owner merges a PROBE pull request, bring main into the main folder so Publish runs the merged code, then remove the worktree and branch. Use when the owner types /pr-merged or says a pull request is merged.
---

# After a merge

"The main folder" is the primary checkout of the repository: the first line of `git worktree list`. PROBE Studio publishes from it.

1. **Confirm the merge.** `gh pr view <n> --json state,mergedAt,headRefName`. If it is not `MERGED`, say so and stop.
2. **Update the main folder.** In the main folder, confirm `git branch --show-current` is `main`, note the commit with `git rev-parse HEAD`, then run `git pull --rebase --autostash`. `npm run ship` commits puzzle data to the local `main` without pushing, so the rebase puts those commits on top of the merged code; `--autostash` keeps uncommitted puzzle data.
3. **Check for conflicts after every pull, even one that succeeded.** Run `git status`.
   - **The rebase stopped on a conflict** (`git status` says a rebase is in progress): run `git rebase --abort`, check that `git status` shows the puzzle data again, stop, and tell the owner.
   - **The pull finished, but files are still unresolved** (`git diff --name-only --diff-filter=U` lists any file; this catches every conflict code, such as `UU` and `DU`): restoring the uncommitted puzzle data clashed with the merged code. Do not run `git rebase --abort`, because no rebase is in progress. Do not drop the stash: `git stash list` still holds the puzzle data. Stop and tell the owner which files clash.
   - In both cases, stop here: no push, no cleanup, and no "ready to Publish" report.
   - **No conflict: install packages if a lockfile changed.** Run `git diff --name-only <commit from step 2> HEAD -- package-lock.json studio/package-lock.json`. If it lists `package-lock.json`, run `npm ci` in the main folder. Publish tests and builds with the installed packages, so they must match the lockfile that CI tested. If it lists `studio/package-lock.json`, ask the owner to quit PROBE Studio, then run `npm ci` in `studio/`.
4. **Push data commits, and only data commits.** Run `git fetch origin`, then `git diff --name-only origin/main...main`.
   - It prints nothing: there is nothing to push.
   - Every path is under `archive/`, or is one of the five files Publish commits (`src/data/schedule.json`, `src/data/retired.json`, `src/data/surveys.ts`, `src/data/estimates.ts`, `src/data/lexicon.ts`): these are Publish data commits. Run `git push origin main`.
   - Any other path is listed: do not push. A commit on the local `main` holds something that is not puzzle data, and code reaches `main` only through a pull request. Stop, show the owner `git log --oneline origin/main..main` and the other paths, and go no further.
5. **Clean up, but keep later work.** Run `git fetch origin` first. The branch is safe to delete only if `sh scripts/branch-on-main.sh <branch>` exits 0. That script checks that every file the branch changed (renames and odd file names included) is the same on `main`, so it works after a squash merge and does not trust GitHub's merge data or commit dates. If it exits with any other code, the branch may hold work that `main` lacks, such as a commit pushed after the merge: keep the branch and its worktree, show the owner `git log --oneline origin/main..<branch>`, and ask before you delete it. Also keep a worktree that has uncommitted work, and say so. Otherwise, from the main folder: `git worktree remove .claude/worktrees/<name>`, `git branch -D <branch>`, and `git push origin --delete <branch>` if GitHub did not delete it.

Report: the main folder now has the change, and the owner can click Publish in PROBE Studio when they want.

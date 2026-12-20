---
name: tidy
description: List PROBE's local and remote branches and worktrees, sort them into safe to delete, keep, and ask, and delete the safe ones after the owner says yes. Use when the user types /tidy or says the branches or worktrees are messy.
---

# Tidy branches and worktrees

The owner is not a programmer. Report in plain words. Run everything from the main folder `/Users/peter/PROBE`.

1. **Look.** `git fetch --prune origin`, `git worktree list`, `git branch -a`, and `gh pr list --state all --limit 50 --json number,state,headRefName`.
2. **Sort each branch** (with its worktree, if it has one):
   - **Keep, never touch:** `main`, `backup/*`, a branch with an open pull request, and a worktree that a running Claude session uses (`mcp__ccd_session_mgmt__list_sessions` shows each session's folder and state).
   - **Safe to delete:** all of its work is already on `main`, and its worktree has no uncommitted changes. Work is on `main` when `git cherry origin/main <branch>` shows no `+` lines, or when `git diff --quiet origin/main <branch> -- $(git diff --name-only $(git merge-base origin/main <branch>) <branch>)` exits 0. That check compares file contents, so it does not depend on GitHub's `headRefOid` or on commit dates: every file the branch changed must be the same on `main`. If neither check proves it, the branch goes in **Ask**. A merged or closed pull request alone is not proof: a closed one never reached `main`, and a merged one can have later commits.
   - **Ask:** anything else, such as a closed pull request, commits that were never pushed, or a worktree with uncommitted changes. List the commits that `main` lacks for each one (`git log --oneline origin/main..<branch>`), so the owner sees what a deletion throws away.
3. **Show the three lists** and ask the owner to approve the deletions. Delete nothing before a yes.
4. **Delete** what the owner approved: `git worktree remove .claude/worktrees/<name>` (`--force` only for a worktree the owner approved with its changes), `git branch -D <branch>`, and `git push origin --delete <branch>` if it is on GitHub. Then `git worktree prune`.

Report: what was deleted, what was kept and why.

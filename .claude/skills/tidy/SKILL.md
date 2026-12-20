---
name: tidy
description: List PROBE's local and remote branches and worktrees, sort them into safe to delete, keep, and ask, and delete the safe ones after the owner says yes. Use when the user types /tidy or says the branches or worktrees are messy.
---

# Tidy branches and worktrees

The owner is not a programmer. Report in plain words. Run everything from the main folder `/Users/peter/PROBE`.

1. **Look.** `git fetch --prune origin`, `git worktree list`, `git branch -a`, and `gh pr list --state all --limit 50 --json number,state,headRefName`.
2. **Sort each branch** (with its worktree, if it has one):
   - **Keep, never touch:** `main`, `backup/*`, a branch with an open pull request, and a worktree that a running Claude session uses (`mcp__ccd_session_mgmt__list_sessions` shows each session's folder and state).
   - **Safe to delete:** its pull request is merged or closed, or `git cherry origin/main <branch>` shows no `+` lines (no work that `main` lacks), and its worktree has no uncommitted changes.
   - **Ask:** anything else, such as commits that were never pushed or a worktree with uncommitted changes. Say what the work is in one line each (`git log --oneline origin/main..<branch>`).
3. **Show the three lists** and ask the owner to approve the deletions. Delete nothing before a yes.
4. **Delete** what the owner approved: `git worktree remove .claude/worktrees/<name>` (`--force` only for a worktree the owner approved with its changes), `git branch -D <branch>`, and `git push origin --delete <branch>` if it is on GitHub. Then `git worktree prune`.

Report: what was deleted, what was kept and why.

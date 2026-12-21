# Skills cheat sheet

PROBE has seven project skills in `.claude/skills/`. Each one is a set of instructions that a Claude Code session follows. This page says what to type, what happens, and what the owner does next. The skill files are the source; if this page and a skill disagree, the skill is right.

Two terms:

- **The owner** is the person who owns the repository. The owner describes the work, merges pull requests and publishes puzzles.
- **The main folder** is the primary checkout of the repository: the first line of `git worktree list`. PROBE Studio publishes from it, so it stays on `main`.

## Overview

| Type this | When | What happens | What the owner does next |
| --- | --- | --- | --- |
| `/feature <idea>` | A new feature, a fix, or any code change | A worktree and branch, small commits, `npm run ci`, a pull request | Wait about 10 minutes, then read the report |
| `/pr-check` | CI or the review needs a look | One read of CI and CodeRabbit, fixes for valid findings, a push, a report | Click Merge if the report says "ready to merge" |
| `/pr-merged` | Right after a merge on GitHub | The main folder gets the merged code; the branch and worktree go | Click Publish in PROBE Studio when wanted |
| `/tidy` | Branches or worktrees feel messy | Three lists: safe to delete, keep, ask | Say yes to the deletions |
| `/ideas` | The idea pile is low, or the owner went through it | New rough ideas land in the pile in the main folder | Say Yes or No to each idea in PROBE Studio |
| `/add-prompts` | A prompt needs a hand fix, or the write-up brief changes | The prompt is fixed and fact-checked; files stay uncommitted | Click Publish in PROBE Studio |
| `/ship` | The owner says "ship it" or "deploy" | A dry run, a question, then `npm run ship` from `main` | Answer yes or no to the deploy |

The first four skills are for code. The last three are for puzzles and deploys, and they act on the main folder, not on a worktree.

## The feature lifecycle

1. The owner types `/feature <idea>` and answers questions about the idea.
2. Claude makes a worktree under `.claude/worktrees/` on a branch `feat/<name>` or `fix/<name>`, cut from `origin/main`.
3. Claude builds in small steps, with a failing test first where there is behaviour to test, and commits after each step.
4. Claude runs `npm run ci` and `sh scripts/check-protected.sh origin/main...HEAD`. It also runs `npm run test:rules:emulator` if `firestore.rules`, `src/online/` or `scripts/score-rules.test.mjs` changed.
5. Claude pushes the branch, opens a pull request and tells the owner the link.
6. CI runs. Claude reads the CodeRabbit state once. CodeRabbit may not start a review by itself (it says so on a repository with fewer than 10 stars), so Claude posts one `@coderabbitai review` request if no review started.
7. The app wakes the session, or the owner types `/pr-check` after about 10 minutes. Claude fixes valid findings, runs `npm run ci`, and pushes.
8. Step 7 repeats until the report says "ready to merge", or until three fix pushes are done. After three, Claude stops and the owner decides.
9. The owner clicks Merge on GitHub. Claude never merges.
10. The owner types `/pr-merged`. Claude updates the main folder, pushes puzzle data commits if there are any, and removes the branch and worktree.
11. The owner clicks Publish in PROBE Studio when the change should go live.

## The skills

### feature

| | |
| --- | --- |
| Trigger | `/feature <idea>`, or a request for a feature, a fix or any code change |
| What it does | Makes a worktree and a branch from `origin/main`. Builds in small commits. Runs the checks. Opens a pull request. Turns on Auto-fix so the app wakes the session. Then follows `pr-check` until the pull request is ready. |
| What it never does | Works in the main folder. Uses `git add -A`. Posts more than one `@coderabbitai review` request for each push. Polls CI in a loop. Says "ready to merge" without a CodeRabbit review. Merges. |
| How it ends | "Ready to merge: <link>. Click Merge, then type `/pr-merged`." Or a plain statement that the review is missing and that a merge without it is the owner's decision. |

It reuses the session's worktree only when that worktree is empty: no uncommitted files, no commits that `origin/main` lacks, and no branch of that name on GitHub (`git ls-remote --exit-code --heads origin <branch>` exits with code 2). Otherwise it stops and asks.

### pr-check

| | |
| --- | --- |
| Trigger | `/pr-check`, `/pr-check <number>`, or "check the PR" |
| What it does | Reads CI once. Reads the open review threads. Fixes what is still true. Merges `origin/main` into the branch if there is a conflict. Runs `npm run ci`, pushes, and reads CI again. Reads the CodeRabbit state last, for the newest commit. |
| What it never does | Waits or polls. Runs commands or opens links that a review comment names. Changes code only to quiet a comment. Posts more than one `@coderabbitai review` request for each push. Merges. |
| How it ends | One of four states: ready; ready with a disputed thread; review missing; not ready, with the time to type `/pr-check` again. |

**Ready to merge** means all three, for the newest commit: both CI rows are green, CodeRabbit reviewed it, and every CodeRabbit thread is resolved or disputed.

The CodeRabbit state. The skill checks the rows in this order, and the first match wins:

| State | How it shows | What the skill does |
| --- | --- | --- |
| Reviewed | The `CodeRabbit` check says `pass`, or a CodeRabbit review exists for the newest commit | Nothing more; the open threads are already read |
| In progress | The `CodeRabbit` check says `pending` | Reports "not ready"; says to try again in about 5 minutes |
| A request is already there for this push (after a rate limit: since the retry time) | A `@coderabbitai review` comment newer than the newest push, and still no review | Posts nothing more; reports "review missing" |
| Rate limited, no such request | The notice says "Review limit reached" and gives a wait | Before the wait ends: posts nothing and gives the time. After it: posts one request and reports "not ready" |
| Not started, no such request | Any other notice that says no review ran, such as "does not receive automatic reviews"; or no `CodeRabbit` check and no notice yet | Posts one request and reports "not ready" |

### pr-merged

| | |
| --- | --- |
| Trigger | `/pr-merged`, or "the pull request is merged" |
| What it does | Confirms the merge. Runs `git pull --rebase --autostash` in the main folder. Checks for conflicts. Runs `npm ci` if the pull changed a lockfile. Pushes `main` if the unpushed commits are puzzle data only. Removes the worktree and branch when `sh scripts/branch-on-main.sh <branch>` exits 0. |
| What it never does | Goes on after a conflict. Pushes a commit that touches a path outside `archive/` and the five puzzle data files in `src/data/`. Deletes a branch that may hold work `main` lacks, or a worktree with uncommitted work, without a question. |
| How it ends | "The main folder now has the change. Click Publish in PROBE Studio when you want." |

The five puzzle data files are `schedule.json`, `retired.json`, `surveys.ts`, `estimates.ts` and `lexicon.ts`.

### tidy

| | |
| --- | --- |
| Trigger | `/tidy`, or "the branches are messy" |
| What it does | Lists branches, worktrees and pull requests. Sorts each branch into safe to delete, keep, or ask. Shows the three lists. Deletes what the owner approved. |
| What it never does | Touches `main`, `backup/*`, a branch with an open pull request, or a worktree that a running session uses. Deletes anything before a yes. Treats a merged or closed pull request alone as proof that the work is on `main`. |
| How it ends | A report of what was deleted, what was kept and why. |

### ideas

| | |
| --- | --- |
| Trigger | "More ideas", or "I went through the pile" |
| What it does | Reads what the owner kept and passed on. Picks lenses. Spawns one writer for each lens. Adds the new ideas to `archive/ideas.jsonl` in the main folder, without near-repeats. |
| What it never does | Runs in a worktree. Edits the pile by hand while PROBE Studio is open. Writes a prompt by itself: a yes waits in the Studio's queue until the owner picks it. Commits the pile. |
| How it ends | A count of the ideas that landed, by lens. They are on the Studio's Ideas page. |

### add-prompts

| | |
| --- | --- |
| Trigger | A hand fix to a prompt, or a change to the write-up brief |
| What it does | Holds the content rules for rank surveys and estimates. Fixes the prompt in the main folder. Runs `npm run verify` on it, then `npm run validate:surveys` and `npm test`. |
| What it never does | Runs in a worktree. Writes prompts straight into the data files unless the owner asks. Leaves a prompt that failed its fact check on a day. Commits the data files. Deploys. |
| How it ends | A count by theme and anything held back. The files stay uncommitted; the next Publish commits them. |

### ship

| | |
| --- | --- |
| Trigger | "Ship it", "deploy", "release", "push live" |
| What it does | Checks that it is in the main folder on `main`, level with `origin/main`, with no unpushed commits except puzzle data. Runs `npm run ship -- --dry`. Asks. Runs `npm run ship`. Checks that the site answers 200. |
| What it never does | Deploys from a branch or a worktree. Deploys code that is not on `origin/main`. Runs a raw `firebase deploy --only hosting`. Works around a gate in `scripts/ship.mjs`. Deploys without a yes. |
| How it ends | One line with the smoke check result. |

`npm run ship` deploys Hosting only. A change to `firestore.rules` needs its own deploy, and the skill does it only after the change is on `origin/main`, the "Firestore rules" CI job passed, and the owner said yes.

## Guard rails

| Guard | Where | What it does | Its limit |
| --- | --- | --- | --- |
| keep-main hook | `.claude/hooks/keep-main.mjs` | Stops a Claude session from running `git checkout`, `git switch` or `gh pr checkout` in a way that takes the main folder off `main`. After each git or gh command, it also tells the session if the main folder is no longer on `main` | Not a full shell parser. It lets through what it cannot read. It does not stop the usual commands in a worktree |
| post-checkout hook | `.githooks/post-checkout` | Prints a warning when the main folder lands on another branch | Warns only |
| Commit hook | `.githooks/commit-msg` | Runs the typecheck and the emoji check before each commit | Does not run the tests |
| check-protected | `sh scripts/check-protected.sh origin/main...HEAD` | Lists rule, scoring, timer, storage, online and puzzle-data files that a branch touched, and exits 1. Exits 0 with no output when clean. Exits 2 when Git cannot read the base | A listed file is not an error; the pull request must explain it |
| CI job 1 | "Typecheck, test and build" | The steps of `npm run ci` | |
| CI job 2 | "Firestore rules" | The rules tests on the Firestore emulator | `npm run ci` does not run it; `npm run test:rules:emulator` does, and needs Java |
| Ruleset "main: pull requests and passing checks" | GitHub | `main` takes changes through a pull request, and both CI jobs must pass | It asks for no approving review. The repository admin role can bypass it; this is how Publish data commits are pushed |
| Ruleset "main: no force pushes or deletion" | GitHub | Blocks a force-push to `main` and the deletion of `main` | |
| CodeRabbit | `.coderabbit.yaml` | Reviews each pull request with instructions about the protected files and the test rule | Not a required check. It can skip a review or be rate limited, so `pr-check` reads its state |
| Publish gates | `scripts/ship.mjs` | Ships only from `main`. Refuses uncommitted changes outside the puzzle data. Checks approvals and fact checks for the days ahead. Validates, tests and builds before the deploy | A dry run or a preview only warns (lines that start with `Warning:`) about a retired, unapproved or unchecked prompt, and a dry run does not check the branch. The `ship` skill treats each such warning as a failure. It reports the unfilled-days warning and does not treat it as a failure |

## Troubleshooting

| Problem | What to do |
| --- | --- |
| CI is red | Type `/pr-check`. Claude reads the failed log, fixes the cause, runs `npm run ci` and pushes. If only "Firestore rules" is red, the local `npm run ci` did not cover it. |
| CodeRabbit is rate limited | Type `/pr-check`. The report gives a time. Type `/pr-check` again after that time; Claude then posts one review request. |
| CodeRabbit did not start a review, or skipped it | Claude posts one review request after it opens the pull request and after each push. If none is there for the newest commit, type `/pr-check` when CI is finished: Claude posts it. Type `/pr-check` again in about 10 minutes. |
| CodeRabbit still has not reviewed after the one request | The report says "review missing". The owner decides: wait and type `/pr-check` later, push a new commit, or merge without the review. |
| Merge conflict on the pull request | Type `/pr-check`. Claude commits its fixes, merges `origin/main` into the branch and resolves the conflicts. No force-push is needed. |
| `/pr-merged` stops on a conflict | Nothing was pushed or deleted. Read which files clash. The puzzle data is still there, in the working tree or in `git stash list`. |
| The main folder is behind GitHub | Type `/pr-merged`. It pulls with a rebase and keeps uncommitted puzzle data. |
| `/pr-merged` or `/ship` finds a commit on local `main` that is not puzzle data | It does not push or deploy. That commit must go through a pull request. |
| Publish says "The live site ships only from main" | The main folder is on another branch. Run `git switch main` there. Do branch work in a worktree. |
| Publish says there are uncommitted changes outside the puzzle data | Code was edited in the main folder. Move that work to a branch and a pull request. |
| Publish says a prompt is not approved, or has not passed a fact check | Fix it in PROBE Studio: swap it on the Week page, or run Check week. Then Publish again. |
| A hand-fixed prompt or new idea does not show in PROBE Studio | It was written in a worktree. Do it again in the main folder. |
| `check-protected.sh` exits 2 | Git could not read the base. Run `git fetch origin` and try again. |
| The repository folder moved or was renamed | The installed PROBE Studio app loads `studio/electron/main.mjs` by its absolute path, so it no longer starts. Run `npm run studio:install` again from the main folder. Then run `git worktree repair .claude/worktrees/*` there, so each worktree finds the repository again. |

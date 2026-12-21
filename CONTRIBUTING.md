# How changes land

PROBE is live at [probedaily.com](https://probedaily.com). Every change to `main` can reach players, so every code change follows the same route.

The source is public to be read. [LICENSE](LICENSE) grants no right to copy, modify or reuse it, and this document does not change that. The repository has one maintainer, who merges every pull request.

## Code changes

1. **Branch.** Work on a branch named `feat/<name>` or `fix/<name>`, cut from `origin/main`. Never commit code to `main` directly.
2. **Check locally.** Run `npm run ci`. It runs typecheck, the emoji check, survey validation, the contrast check, the tests with coverage, and the build. If `firestore.rules`, a file in `src/online/` or `scripts/score-rules.test.mjs` changed, also run `npm run test:rules:emulator` (it needs Java).
3. **Check the protected files.** Run `sh scripts/check-protected.sh origin/main...HEAD`. It lists rule, scoring, timer, storage, online and puzzle-data files that the branch touched. A listed file is allowed only when the pull request explains the change. [GAME_ARCHITECTURE.md](GAME_ARCHITECTURE.md) section 7 says how to change those files safely.
4. **Open a pull request** against `main` and fill in the template.
5. **CI and review.** CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) must pass both jobs: "Typecheck, test and build" and "Firestore rules". CodeRabbit reviews the pull request ([.coderabbit.yaml](.coderabbit.yaml)). Fix what is valid. If you disagree with a review comment, say why; do not change code only to quiet it.
6. **The maintainer merges.** Nobody else merges, and auto-merge stays off.

## Commits

- One plain sentence in the imperative, such as "Fix the final review's findings on notices and the Publish dialog".
- No co-author lines and no "generated with" footers.
- The commit hook runs the typecheck and rejects emoji in `src/`. Fix the cause; do not skip the hook.

## Tests

- Write a failing test first where there is behaviour to test.
- A test never names a prompt from `src/data/` and never depends on the catalog size or on today's date. Each Publish adds and can delete prompts, so such a test breaks later and stops Publish. Use `src/test/fixtures.ts` or a made-up prompt.

## The one exception: puzzle data

Puzzle data does not go through a pull request. The editor publishes it from PROBE Studio. The Publish button runs `npm run ship` (`scripts/ship.mjs`) on `main`. That script checks that every prompt in the days ahead came from an approved idea and passed its fact check, runs validation, the tests and the build, commits the data files in `src/data/` and the records in `archive/`, and deploys. Do not make those commits by hand.

## Security

See [SECURITY.md](SECURITY.md). Report a security problem privately, not in a public issue.

## Agent workflow

The maintainer runs this workflow with Claude Code skills. [docs/SKILLS.md](docs/SKILLS.md) is the cheat sheet, and [.claude/CLAUDE.md](.claude/CLAUDE.md) holds the project rules for agent sessions. The hooks in [.claude/settings.json](.claude/settings.json) assume that the primary checkout stays on `main` and that branch work happens in a worktree under `.claude/worktrees/`. In a clone whose primary checkout is on another branch, the keep-main hook reports that after each git or gh command.

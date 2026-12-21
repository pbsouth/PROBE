# PROBE

A daily browser game. A visiting alien has a survey about Earth: seven prompts a day, the same seven for everyone on the same date, and a new round at midnight in New York.

**Play it at [probedaily.com](https://probedaily.com).**

![A pixel-art flying saucer beside the word PROBE](public/og-image.png)

## How a round works

Each round has three rank prompts and four estimate prompts, worth up to 1,000 points each.

- **Rank.** Name any of a real top five from one search field. A right answer drops into its own rank; three wrong guesses or 60 seconds end the prompt.
- **Estimate.** Guess a number on a logarithmic slider in 30 seconds. The score depends on how many times off you are, so being double and being half cost the same.

A finished round shows where your total sits among everyone who played that date, and gives you a result to share. There is no account and no install.

## How it is built

- React 18, strict TypeScript, Vite and CSS Modules. React and React DOM are the only runtime packages.
- The world is pixel art drawn to two canvases, animated with the Web Animations API. Every sequence has a reduced-motion variant.
- Game rules are pure modules in `src/game/`, state transitions live in one reducer, and neither depends on the DOM.
- Scores go to Firestore through a small REST adapter with anonymous sign-in. `firestore.rules` is the only thing that guards the data, and it has its own emulator test suite.
- Firebase Hosting serves the static build.

[GAME_ARCHITECTURE.md](GAME_ARCHITECTURE.md) is the full developer guide: rules, data flow, storage formats, a file-by-file map and known risks. [PRODUCT.md](PRODUCT.md) says who the game is for and what must not change. [docs/STATS.md](docs/STATS.md) covers the shared score statistics.

## Repository layout

| Path | What is there |
| --- | --- |
| `src/` | The game: rules, reducer, components, motion, styles and the puzzle data |
| `scripts/` | Checks, the content pipeline, and the deploy script |
| `studio/` | PROBE Studio, the desktop tool the editor uses to review ideas, plan the week and publish |
| `archive/` | The record of every day played, every fact check and every deploy |
| `docs/` | Statistics notes, the skills cheat sheet, and the October 2026 code audit (a historical record) |
| `.claude/` | The agent workflow: project instructions, skills and a hook |

## Run it locally

Node 22.12 or newer.

```sh
npm ci
npm run dev
```

No `.env` file is needed. The Firebase identifiers in `src/online/firebase.ts` are public by design; access is decided by the security rules, not by the key.

PROBE Studio has its own packages: run `npm ci` in `studio/` once. `npm run studio` starts it, and `npm run studio:install` builds a macOS app for it. The installed app loads `studio/electron/main.mjs` by its absolute path, so run `npm run studio:install` again after the repository folder moves. Linked Git worktrees also need `git worktree repair` after a move.

## Checks

`npm run ci` runs all six of these in one command:

```sh
npm run typecheck
npm run check:emoji
npm run validate:surveys
node scripts/check-contrast.mjs
npm run coverage
npm run build
```

The same steps run in CI on every pull request and every push to `main` ([.github/workflows/ci.yml](.github/workflows/ci.yml)). CI also runs the Firestore rules tests on the emulator in a second job; `npm run test:rules:emulator` runs them locally and needs Java. Coverage must stay at 100% for the rank engine and the answer matcher.

## How changes land

Code changes go through a pull request: a branch, the CI checks, an automated review by CodeRabbit ([.coderabbit.yaml](.coderabbit.yaml)), then a merge by the maintainer. Puzzle data is the one exception. The editor publishes it from PROBE Studio, which fact-checks every prompt, runs the tests and the build, commits the data and deploys.

[CONTRIBUTING.md](CONTRIBUTING.md) gives the steps. [docs/SKILLS.md](docs/SKILLS.md) is a cheat sheet for the seven agent skills that run this workflow. To report a security problem, see [SECURITY.md](SECURITY.md).

## Where the puzzles come from

Every prompt starts as an idea the editor approves by hand. An approved idea is written up with its source, then fact-checked against the web before it can be scheduled; an edit to a prompt makes it need checking again (`scripts/verify.mjs`). Nothing unchecked can be deployed to the live site (`scripts/ship.mjs`).

## License

Copyright © 2026 Peter South. All rights reserved. The source is public to be read, not reused; see [LICENSE](LICENSE). The Jersey 10 and Tiny5 fonts in `public/fonts/` are under the SIL Open Font License 1.1.

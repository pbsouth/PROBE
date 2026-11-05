---
name: add-prompts
description: The content rules for PROBE prompts (rank surveys and estimates), and how to hand-fix one. Prompts are now made only by writing up kept ideas in PROBE Studio; use this when fixing a prompt by hand or changing the write-up brief.
---

# Prompt content rules

Since 4 November 2026 every prompt is made from an idea the user kept, with the Write up button in PROBE Studio's Review (see `/ideas`). That job follows `scripts/writeup-brief.md`, which carries the rules below: change both together. Do not write prompts straight into the data files unless the user asks for it. If they ask for more puzzles, refill the idea pile with `/ideas` instead.

A date with nothing scheduled shows "Closed for maintenance" in the game: there is no random fallback any more, and every prompt from before the reset is retired.

The user schedules days in PROBE Studio (`npm run studio`), which picks from prompts never played or retired: three rank prompts and four estimates a day. More prompts mean more days and better mixes. The Studio's Prompts page shows what is left, filtered by status, kind and theme.

## Before writing

- Start from what the user has already picked. `/ideas` holds the slush pile, and ideas they kept there come before anything you invent. Write fresh prompts only to fill the gap.
- Read `src/data/retired.json`. Each entry is a prompt the user rejected and why. Do not repeat those problems. Skip entries whose reason is "reset 2026-11-04: starting fresh from the idea pile": those are not judgments.
- Write mostly for themes with the fewest unplayed prompts. Themes: geography, space, science, nature, body, history, culture, sports, everyday, records. Every day needs something fun (culture, sports, everyday), some science (space, science, nature, body) and some world (history, geography, records), plus at least one easy prompt.
- Search the existing questions so you don't write near-duplicates.
- Ids are permanent. New ones continue from the highest id in each file; never reuse or renumber.

## Rank surveys (`src/data/surveys.ts`)

- Players see only the `question`, never the `qualifier`. The question alone must say what is ranked, by what measure where it matters, and what goes in slot #1: "Biggest countries by land area", "Faces on US bills, $1 to $20", "Last states to join the US, latest first". A superlative ("Biggest", "First", "Oldest") already says #1; a list with no natural top ("Faces on US paper money") needs its direction spelled out. Do not give an answer away in the question ("Zodiac signs, from Aries" hands over #1; "from March 21" does not).
- `question`: 1 to 44 characters, plain ASCII. `qualifier`: at most 39 characters, the exact measure for reviewers, e.g. "by land area".
- Exactly five `items` in rank order, each with a canonical `name`, survey-specific `aliases`, and an optional display `value` with the survey's `unit`.
- `category` picks the lexicon pool of plausible wrong answers in `src/data/lexicon.ts`. Every item name must be there, plus near misses a player might type. A new category means adding it to `Category` in `src/game/types.ts` and to the lexicon.
- `theme`, `difficulty` (easy: most people know it; hard: few will), `source` a reviewer can check, `asOf`.
- `npm run validate:surveys` catches clashing spellings and typo-distance collisions. Fix them with aliases, `noise` words, or `alike` for intentional near pairs.

## Estimates (`src/data/estimates.ts`)

- `question` under 72 characters, plain ASCII, with a `qualifier` for the exact measure and a `unit` that keeps the answer a short typed number. Players see the question and "In {unit}" only, so anything the answer depends on goes in the question: "How many legs does a lobster have, claws included?", "How long is a football field, end zones included?".
- `answer` greater than 0; `decimals` 0 for anything counted whole.
- `min` and `max` set a log-scale slider. Each end must be a guess a person might actually make, and never past a hard limit the thing has: pH stops at 14, Russia cannot have more time zones than Earth has, Africa cannot hold more than the world's 195 countries. A 1-to-1,000 slider for time zones is the mistake to avoid.
- `scaleProblems` in `src/game/round.ts` checks the rest, and `npm test` runs it on every estimate:
  - Width: max over min from x20 to x1,000, and at most x100 for whole counts under 100. Use x20 to x50 for small counts and everyday sizes, x50 to x300 for most prompts, and up to x1,000 only for magnitudes nobody has a feel for (Earths in the Sun, lightning's heat).
  - Round ends: two significant figures at most (1, 14, 30, 150, 2,500), and no more decimals than `decimals` allows.
  - The answer sits 20-80% along, and a guess left on the middle or on either end scores at most 500 (the answer is at least x1.75 from each).
- Vary which side of the middle the answer falls on. The pool test wants each of 20-30%, 30-50%, 50-70% and 70-80% to hold at least 15% of answers, and each side at least 35%. Believable ends pull answers to the right, so put the answer left of the middle wherever a high end about 10x the answer is still a fair guess (distances, heat, ages).
- `theme`, `difficulty`, `source`, `asOf`.

## Facts

Use only facts you are confident in, from a stable, citable source. Prefer things that do not change month to month. Use web search to verify anything uncertain when it is available. Leave a prompt out rather than guess.

## Fact check

Every new prompt must pass the fact check before it is committed. It has Claude research each prompt on the web and report on the answer (and a rank list's full order), whether the units make sense, and whether the slider is a fair size:

```bash
npm run verify -- r201 r202 e250   # the refs you just wrote
```

Reports go to `archive/checks.jsonl`. For each failure, fix the prompt as the report says (its `correct` and `suggestion` fields) and check it again, or remove the prompt if the facts cannot be settled. Never commit a prompt that has not passed. Live deploys also refuse any day holding a prompt without a current pass, and editing a prompt means checking it again.

## Finish

1. `npm run validate:surveys`, then `npm test`. Both must pass.
2. Every new prompt has passed `npm run verify`.
3. Tell the user how many were added per theme, and anything held back after a failed check. Only prompts written up from kept ideas are in Ready; a hand-written prompt also needs a yes in `archive/approvals.json`.
4. Commit the content files and `archive/checks.jsonl` with a message like "Add 24 prompts to the pool". The user judges each prompt when they arrange a week in the Studio. Do not deploy: the next deploy from the Studio carries them.

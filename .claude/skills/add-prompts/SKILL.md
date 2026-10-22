---
name: add-prompts
description: Write new PROBE prompts (rank surveys and estimates) into the pool that the daily pick draws from, following the content rules and passing validation. Use when the user asks for more prompts, questions or puzzles, or when /tomorrow says the pool is running low.
---

# Add prompts to the pool

`npm run tomorrow` picks each day from prompts never played or retired: three rank prompts and four estimates a day. More prompts mean more days and better mixes. Check what is left with `npm run tomorrow -- --pool` (add a theme, or `rank` / `estimate`, to narrow it).

## Before writing

- Read `src/data/retired.json`. Each entry is a prompt the user rejected and why. Do not repeat those problems.
- Write mostly for themes with the fewest unplayed prompts. Themes: geography, space, science, nature, body, history, culture, sports, everyday, records. Every day needs something fun (culture, sports, everyday), some science (space, science, nature, body) and some world (history, geography, records), plus at least one easy prompt.
- Search the existing questions so you don't write near-duplicates.
- Ids are permanent. New ones continue from the highest id in each file; never reuse or renumber.

## Rank surveys (`src/data/surveys.ts`)

- `question`: 1 to 31 characters, plain ASCII, e.g. "Biggest countries". `qualifier`: at most 39 characters, the exact measure, e.g. "by land area".
- Exactly five `items` in rank order, each with a canonical `name`, survey-specific `aliases`, and an optional display `value` with the survey's `unit`.
- `category` picks the lexicon pool of plausible wrong answers in `src/data/lexicon.ts`. Every item name must be there, plus near misses a player might type. A new category means adding it to `Category` in `src/game/types.ts` and to the lexicon.
- `theme`, `difficulty` (easy: most people know it; hard: few will), `source` a reviewer can check, `asOf`.
- `npm run validate:surveys` catches clashing spellings and typo-distance collisions. Fix them with aliases, `noise` words, or `alike` for intentional near pairs.

## Estimates (`src/data/estimates.ts`)

- `question` under 72 characters, plain ASCII, with a `qualifier` for the exact measure and a `unit` that keeps the answer a short typed number.
- `answer` greater than 0; `decimals` 0 for anything counted whole.
- `min` and `max` set a log-scale slider. The answer must sit between 0.2 and 0.8 of the way along it, and at least 0.08 from the middle. Vary which side.
- `theme`, `difficulty`, `source`, `asOf`.

## Facts

Use only facts you are confident in, from a stable, citable source. Prefer things that do not change month to month. Use web search to verify anything uncertain when it is available. Leave a prompt out rather than guess.

## Finish

1. `npm run validate:surveys`, then `npm test`. Both must pass.
2. Tell the user how many were added per theme and the new pool runway (`npm run tomorrow -- --dry` prints it).
3. Commit the content files with a message like "Add 24 prompts to the pool". The nightly review is where individual prompts get judged. Do not deploy: the next nightly ship carries them.

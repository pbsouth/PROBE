---
name: add-prompts
description: The content rules for PROBE prompts (rank surveys and estimates), and how to hand-fix one. Prompts are made only from ideas the owner said yes to, which PROBE Studio writes up when the owner picks them; use this when fixing a prompt by hand or changing the write-up brief.
---

# Prompt content rules

Since 4 November 2026 every prompt is made from an idea the owner kept. PROBE Studio writes up the yeses the owner picks from its queue (see `/ideas`), following `scripts/writeup-brief.md`, which carries the rules below: change both together. Do not write prompts straight into the data files unless the owner asks for it. If they ask for more puzzles, refill the idea pile with `/ideas` instead.

## Where this runs

Run every command here in the main folder: the primary checkout of the repository, the first line of `git worktree list`. PROBE Studio reads and writes the puzzle data there. A worktree holds its own copy of `src/data/` and `archive/`, so a prompt fixed in a worktree never reaches the Studio. Do not commit the data files: Publish commits them (see Finish).

A date with nothing scheduled shows "Closed for maintenance" in the game: there is no random fallback, and every prompt from before 24 November 2026 has been deleted (the archive keeps the days players had).

PROBE Studio (`npm run studio`) puts verified prompts onto the next open day by itself, three rank prompts and four estimates a day, and the owner can rearrange them on its Week page. More prompts mean more days and better mixes. The Ready tab of the Ideas page shows what is on no day yet.

## Before writing

- Start from what the owner has already picked. `/ideas` holds the slush pile, and ideas they kept there come before anything you invent. Write fresh prompts only to fill the gap.
- Read `src/data/retired.json`. Each entry is a prompt the owner rejected and why. Do not repeat those problems.
- Write mostly for themes with the fewest unplayed prompts. Themes: geography, space, science, nature, body, history, culture, sports, everyday, records. Every day needs something fun (culture, sports, everyday), some science (space, science, nature, body) and some world (history, geography, records), plus at least one easy prompt.
- Search the existing questions, and the played ones in `archive/days.jsonl`, so you don't write near-duplicates.
- Ids are permanent. New ones continue from the highest id in each file; never reuse or renumber.

## Rank surveys (`src/data/surveys.ts`)

- Players see only the `question`, never the `qualifier`. The question alone must name its source and say what is ranked, by what measure where it matters, and what goes in slot #1: "According to the CIA World Factbook, the biggest countries by land area", "According to the US Treasury, faces on US bills, $1 to $20", "According to the US Census Bureau, the last states to join the US, latest first". A superlative ("Biggest", "First", "Oldest") already says #1; a list with no natural top ("Faces on US paper money") needs its direction spelled out. Do not give an answer away in the question ("Zodiac signs, from Aries" hands over #1; "from March 21" does not).
- `question`: 1 to 80 characters (the opening included), plain ASCII. `qualifier`: at most 39 characters, the exact measure for reviewers, e.g. "by land area".
- Exactly five `items` in rank order, each with a canonical `name`, survey-specific `aliases`, and an optional display `value` with the survey's `unit`.
- `category` picks the lexicon pool of plausible wrong answers in `src/data/lexicon.ts`. Every item name must be there, plus near misses a player might type. A new category means adding it to `Category` in `src/game/types.ts` and to the lexicon.
- `theme`, `difficulty` (easy: most people know it; hard: few will), `source` a reviewer can check, `asOf`.
- `npm run validate:surveys` catches clashing spellings and typo-distance collisions. Fix them with aliases, `noise` words, or `alike` for intentional near pairs.

## Estimates (`src/data/estimates.ts`)

- `question` 110 characters at most (the opening included), plain ASCII, with a `qualifier` for the exact measure and a `unit` that keeps the answer a short typed number. Players see the question and "In {unit}" only, so anything the answer depends on goes in the question: "According to NOAA, how many legs does a lobster have, claws included?", "According to the NFL, how long is a football field, end zones included?".
- `answer` greater than 0; `decimals` 0 for anything counted whole.
- `min` and `max` set a log-scale slider. Each end must be a guess a person might actually make, and never past a hard limit the thing has: pH stops at 14, Russia cannot have more time zones than Earth has, Africa cannot hold more than the world's 195 countries. A 1-to-1,000 slider for time zones is the mistake to avoid.
- `scaleProblems` in `src/game/round.ts` checks the rest, and `npm test` runs it on every estimate:
  - Width: max over min from x20 to x1,000, and at most x100 for whole counts under 100. Use x20 to x50 for small counts and everyday sizes, x50 to x300 for most prompts, and up to x1,000 only for magnitudes nobody has a feel for (Earths in the Sun, lightning's heat).
  - Round ends: two significant figures at most (1, 14, 30, 150, 2,500), and no more decimals than `decimals` allows.
  - The answer sits 20-80% along, and a guess left on the middle or on either end scores at most 500 (the answer is at least x1.75 from each).
  - So a percent answer can be about 54 at most, the slider stopping at 100: for a bigger share, ask for the share that does not ("what share ... were NOT fully electric?").
  - A write-up whose ends break these rules has them moved to the nearest round ends that fit (`fitSlider` in `studio/server/studio.mjs`), before any fix-up run.
- Vary which side of the middle the answer falls on. The pool test wants each of 20-30%, 30-50%, 50-70% and 70-80% to hold at least 15% of answers, and each side at least 35%. Believable ends pull answers to the right, so put the answer left of the middle wherever a high end about 10x the answer is still a fair guess (distances, heat, ages).
- `theme`, `difficulty`, `source`, `asOf`.

## Every question names its source and leaves nothing open

Since 25 November 2026 every new question opens "According to <source>, ", naming one original authority with a short name (40 characters at most), never Wikipedia: "According to Box Office Mojo, Christopher Nolan's top films by worldwide gross". The answer must be what that source says, and `source` holds the full citation, including that authority. The opening counts toward the question's character limit. The Studio refuses a write-up without the opening (`scripts/according.mjs`), and puts back one a fix-up dropped; the fact check fails a prompt whose named source does not back the answer. Prompts played before then do not open this way; leave them as they are.

The question also says everything the answer depends on: where (worldwide, which country), when (which year), how money is counted (that year's dollars, or adjusted for inflation to a named year), and the exact measure (nominal GDP or PPP, by population or by area, worldwide or US gross). The fact check fails a question that leaves one open where it matters.

## Facts

Use only facts you are confident in, from a stable, citable source. Prefer things that do not change month to month. Use web search to verify anything uncertain when it is available. Leave a prompt out rather than guess.

## Fact check

Every new prompt must pass the fact check before it can be published. It has Claude research each prompt on the web and report on the answer (and a rank list's full order), whether the units make sense, and whether the slider is a fair size:

```bash
npm run verify -- r201 r202 e250   # the refs you just wrote
```

Reports go to `archive/checks.jsonl`. For each failure, fix the prompt as the report says (its `correct` and `suggestion` fields) and check it again, or remove the prompt if the facts cannot be settled. Never leave a prompt that has not passed on a day. Publish (`npm run ship`) also refuses a live deploy while a day ahead holds a prompt without a current pass, and editing a prompt means checking it again.

## Finish

1. `npm run validate:surveys`, then `npm test`. Both must pass.
2. Every new prompt has passed `npm run verify`.
3. Tell the owner how many were added per theme, and anything held back after a failed check. Only prompts written up from kept ideas are in Ready; a hand-written prompt also needs a yes in `archive/approvals.json`.
4. Leave the content files and `archive/checks.jsonl` uncommitted in the main folder. Do not commit them by hand and do not deploy: the owner's next Publish from the Studio commits and carries them.

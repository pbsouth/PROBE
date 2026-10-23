---
name: tomorrow
description: Show tomorrow's PROBE puzzle (picking it from the unplayed prompt pool first if it is not written yet), then swap, retire or fix prompts on request and ship the result. Use when the user asks to see, review, change or ship tomorrow's or any upcoming day's puzzle, and for the daily 4pm review.
---

# Tomorrow's puzzle

Each day is seven prompts (three rank prompts, four estimates) written into `src/data/schedule.json`. `npm run tomorrow` picks the next day from prompts that have never been played or retired, so the mix stays healthy and each prompt is used once. The user reviews it the evening before and anything not up to par gets swapped or retired. A date that never gets written falls back to a random draw.

## 1. Show it

```bash
npm run tomorrow                         # tomorrow, picked now if not written
npm run tomorrow -- --date 2026-10-30    # another date
```

The output has each prompt's ref (`r12` = survey 12, `e40` = estimate 40), the question, the answer or ranked five, theme, difficulty and source, then a mix check and how many days of unplayed prompts are left.

Present it to the user as a numbered list, 1 to 7 in play order. Give each prompt one or two lines: the question, then the answer (for a rank prompt, the five in order). Show refs small, since the user refers to prompts by number. Then flag only real concerns:
- facts that look wrong or out of date for their `asOf`
- wording a player could read two ways
- a difficulty that looks mislabeled
- a prompt too close to one from the last few days (check them with `--date`)
- an estimate slider with an end nobody would guess, or one past a hard limit (more time zones than Earth has, pH above 14)

If the pool line says it is running low, say so in one line and suggest `/add-prompts`.

## 2. Edit, only as asked

Map "swap 3" to the ref in slot 3 of the list you showed.

```bash
npm run tomorrow -- --swap r73                     # replace with an unplayed prompt that keeps the mix healthy
npm run tomorrow -- --swap r73 --for r12           # replace with a specific one
npm run tomorrow -- --retire r73 --why "too obscure"   # never use again; swapped out of every day not yet live
npm run tomorrow -- --pool sports                  # browse unplayed prompts by theme, or rank / estimate
npm run tomorrow -- --dry ...                      # preview any of the above without writing
```

- **Not up to par** means retire it, with the user's reason in `--why`. `/add-prompts` reads those reasons.
- **Fine, just not for this day** means swap it.
- **Want something specific** ("a sports one"): use `--pool` to find candidates, offer two or three, then `--swap ... --for ...`. The command reports any mix rule a named swap breaks. Pass that on and let the user decide.
- **Fix a fact or wording**: edit the entry in `src/data/surveys.ts` or `src/data/estimates.ts` under the same id. If the ref already appears on a date up to today in `schedule.json`, players have seen it. Retire it and write a corrected prompt with a new id instead. Never renumber ids.

The command refuses to change today or earlier: players may already be on it. Tomorrow is live early in timezones ahead of the user's (Eastern); by their afternoon it is morning in Asia and Australia, so an edit restarts any player there who has begun it.

## 3. Ship

The user has approved deploying puzzle changes made through this workflow without asking again (chosen on 21 October 2026). That covers the daily pick and any swap, retire or content fix made here. It covers nothing else.

1. **Guard.** Run `git branch --show-current` and `git status --porcelain`. Ship only from `main` and only when every changed or untracked file is one of `src/data/schedule.json`, `src/data/retired.json`, `src/data/surveys.ts`, `src/data/estimates.ts`, `src/data/lexicon.ts`. Anything else is someone's unfinished work, and building would deploy it. In that case stop: list those files, say the puzzle is written but not live, and ask the user to commit or stash and then say "ship it".
2. `npm test`, then `npm run build`. If either fails, stop and report the failure.
3. Commit only the data files you changed, e.g. `git add src/data/schedule.json src/data/retired.json`. Use a message like "Pick the 24 October puzzle" or "Swap r73 out of the 24 October puzzle: too obscure". The commit hook typechecks.
4. `firebase deploy --only hosting --project probe-ee546`
5. Say it is live, in one line. Do not push unless asked.

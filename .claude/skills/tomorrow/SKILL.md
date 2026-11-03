---
name: tomorrow
description: Show tomorrow's PROBE puzzle (picking it from the unplayed prompt pool first if it is not written yet), then swap, retire or fix prompts on request and ship the result. Use when the user asks to see, review, change or ship tomorrow's or any upcoming day's puzzle, and for the daily 4pm review.
---

# Tomorrow's puzzle

Each day is seven prompts (three rank prompts, four estimates) written into `src/data/schedule.json`. The schedule is kept 7 days ahead, and every ship puts all of them on the site, so one missed night costs nothing. `npm run tomorrow` picks from prompts never played or retired, so the mix stays healthy and each prompt is used once. A date that never gets written falls back to a random draw. What actually ran each day, random draws included, is recorded in `archive/days.jsonl`.

The user can also do all of this by hand in PROBE Studio (`npm run studio`): drag prompts between days, edit them, and deploy. Studio and these commands write the same files.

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
npm run tomorrow -- --fill                         # write every missing day through a week ahead
npm run tomorrow -- --dry ...                      # preview any of the above without writing
```

- **Not up to par** means retire it, with the user's reason in `--why`. `/add-prompts` reads those reasons.
- **Fine, just not for this day** means swap it.
- **Want something specific** ("a sports one"): use `--pool` to find candidates, offer two or three, then `--swap ... --for ...`. The command reports any mix rule a named swap breaks. Pass that on and let the user decide.
- **Fix a fact or wording**: edit the entry in `src/data/surveys.ts` or `src/data/estimates.ts` under the same id. If the ref already appears on a date up to today in `schedule.json`, players have seen it. Retire it and write a corrected prompt with a new id instead. Never renumber ids.

The command refuses to change today or earlier: players may already be on it. Every player's day starts at midnight New York time (`src/game/schedule.ts`), so tomorrow can be changed freely until then.

## 3. Ship

The user has approved deploying puzzle changes made through this workflow without asking again (chosen on 21 October 2026). That covers the daily pick and any swap, retire or content fix made here. It covers nothing else.

Run `npm run ship -- --message "<message>"`, with a message like "Pick the 24 October puzzle" or "Swap r73 out of the 24 October puzzle: too obscure". It does every step and stops at the first problem:

1. **Guard.** Ships only from `main`, and only when every changed file is puzzle data (`src/data/schedule.json`, `retired.json`, `surveys.ts`, `estimates.ts`, `lexicon.ts`, `archive/`). Changes under `.claude/` and `studio/` never reach the build, so they do not block it. Anything else is someone's unfinished work.
2. **Archive.** Reads the live site, records any day that has started, and corrects `schedule.json` for a past day that never went live.
3. `validate:surveys`, `npm test`, `npm run build`.
4. Commits only the data files, then deploys, then reads the live site back to confirm the next 7 days are on it.

If it stops at the guard, list the files it names, say the puzzle is written but not live, and ask the user to commit or set them aside and then say "ship it". `npm run ship -- --dry` runs every check without committing or deploying. Say the result in one line. Do not push unless asked.

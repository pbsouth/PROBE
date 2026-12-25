---
name: ideas
description: Run the PROBE idea pile, the rough puzzle ideas the user says yes or no to in PROBE Studio. Refill it with new batches and read what the user kept or passed on. A yes waits in the Studio's queue until the user picks it to be written up; nothing is written by itself. Use when the user asks for more ideas or says they went through the pile.
---

# The idea pile

AI cannot judge which puzzles are fun, so it writes far more rough ideas than the game needs and the user picks. The user reviews them one at a time on PROBE Studio's Ideas page (`npm run studio`): Yes keeps an idea, No passes on it. That yes or no is the user's whole job: the Studio does the rest.

The pile is `archive/ideas.jsonl` in the repo, one idea per line. Read and change it with `scripts/ideas.mjs`, never by hand while the Studio is open (it writes the same file):

```bash
node scripts/ideas.mjs stats                # counts by status and kind
node scripts/ideas.mjs list keep            # the kept ideas, as JSON
```

| Field | Meaning |
| --- | --- |
| `id` | permanent id |
| `kind` | `rank`, `estimate`, or `raw` (a line the user typed, with no answer yet) |
| `q`, `five` or `answer`, `hook` | the idea, its draft answer, and why it might be fun |
| `theme`, `difficulty` | as in the game |
| `lens` | the angle it came from, e.g. `scale-shock`, `mine` |
| `status` | `new`, `keep`, `nope`, or `promoted` |
| `note` | legacy: notes are no longer used |
| `failed` | why the last write-up failed |
| `picked` | the Studio said yes to it for the user (Pick a day for me) |
| `reason` | why it was passed on (only on ideas from the old page) |
| `shaky` | the writer was unsure of the facts |
| `ref` | set on promotion: the prompt it became, e.g. `r201` |

Since 25 November 2026 every idea's question opens "According to <source>, " and says where, when, whether money is adjusted for inflation, and the exact measure (see [brief.md](brief.md)). The pile was cleared that day apart from the yeses then waiting and the ideas behind prompts still in the catalog, so older ideas without the opening may still be in the queue: the write-up adds it. Because only surviving yeses/promoted ideas remained from before that reset, do **not** read the apparent 73% vs. 30% yes gap for non-"According to" ideas as a preference for dropping the opening — that is survivorship bias from the 25 November pile reset.

Answers in the pile are unverified sketches. Nothing reaches players without being written up and fact-checked (see **Write up** below).

## Refill

1. Read the taste signal first: `node scripts/ideas.mjs list keep` and `list nope`. Note which lenses, shapes and subjects get kept and which get passed on. Aim for **~60% estimates / ~40% ranks** (matching daily 4:3 demand and the 55% vs. 24% keep rate), and bias ranks toward `easy`.
2. Choose the lenses. Lenses are subjects, and themes stay the game's ten: animals go under nature, economy and money under everyday, history or geography, tech under science or everyday, pop culture under culture. Strong lenses include `world-not-us`, `brands-and-stuff`, `sports-and-play`, `then-and-now`, `found-in-the-wild`, and `brands-and-money`. Give most of the batch to what is being kept, and add one or two new angles each time so the pile keeps surprising the user. Dial back streaming/songs/films/awards, opinion polls (YouGov/Gallup/Pew/NRF), weak `rank` themes (`records`, `body`, `space`, `history`, `culture`), and paywalled or flaky sources (TEA, Circana, Girl Scouts cookie rankings, Wards Auto, live Instagram counts). Drop a lens that keeps getting passed on.
3. List what exists and the real lexicon categories for ranks, so writers do not repeat prompts or pick missing categories:
   ```bash
   node .claude/skills/ideas/prepare.mjs existing <scratchpad>/existing.txt
   node .claude/skills/ideas/prepare.mjs categories <scratchpad>/categories.txt
   ```
4. Write `<scratchpad>/idea-brief.md` from [brief.md](brief.md), filling in the three paths and adding a short "the editor likes / dislikes" section with real examples from step 1. Then spawn one subagent per lens, each pointed at the brief and given its lens, a count (about 80), the ~60/40 estimate/rank target, and the output file `<scratchpad>/ideas/<lens>.json`. Tell writers to pick open, non-paywalled primary sources, minimize `shaky: true`, keep phrasing short and readable, avoid obscure/unguessable names, and stay within the categories in `categories.txt` for ranks. Rank lists of top countries collide with each other in the next step, so tell writers to avoid them.
5. When they finish, add them to the pile. This drops malformed ideas (including a question without the "According to <source>, " opening, or over 80 characters for rank or 110 for estimates) and anything close to the game's prompts, to a question players have had, or to an idea already in the pile. It compares questions without their opening, so a shared source never makes two ideas look alike. Run it with `--dry` first to see the counts and any unknown-category warnings:
   ```bash
   node .claude/skills/ideas/prepare.mjs add <scratchpad>/ideas --dry
   ```
6. Tell the user how many landed, by lens. They appear on the Studio's Ideas page straight away.

## Write up (the user picks, the Studio does it)

Prompts are made only from kept ideas. Since 24 November 2026 nothing is written by itself, because each write-up costs Claude usage: a yes sits in the Queue on the Ideas page until the user ticks it and presses Write up selected. The Studio's server (`studio/server/writer.mjs`) then writes the picked ideas up, three at a time, and the page shows them under In progress, Complete or Failed.

Each write-up is `writeUp` in `scripts/writeup.mjs`: `researcher` drafts from web research following `scripts/writeup-brief.md` -> `factcheck` checks answer, units, and slider on the web -> `review` applies mechanical repairs (`repairIdeaDraft` / `fitSlider`), runs `checkIdeaDraft`, and combines mechanical and fact-check findings -> up to two `fix` rounds (each receiving both mechanical problems/advice and the fact-check report, followed by `review` and a fresh fact-check when changed) -> `READY` or `FAILED`. `createFromIdea` in `studio/server/studio.mjs` saves the prompt and marks the idea `promoted` **only after** it passes both mechanical review and fact-check. The writer sees only the idea's question, kind, theme and difficulty: it finds the answer itself, since the pile's draft answers are unchecked sketches.

What happens next, with no step for the user:

- A prompt that passes review and fact-check goes onto the next open day (`fill({ auto: true })`). Days get a good mix; the day that opens next takes the best seven there are rather than stay closed.
- An idea that fails review/fact-check (after up to two fix rounds, or right away when no lexicon category fits) is **not** saved or promoted: it stays kept, with why in its `failed` field, under "Failed" (Try again or Drop).
- Every Claude run is logged in `archive/usage.jsonl` with its tokens, web searches and API-price cost; the Ideas page lists them. That file stays on this computer (it is in `.gitignore`). Sonnet writes and Fable checks (`scripts/usage.mjs`).

The Ideas page also has **Pick a day for me**: the Studio says yes to enough ideas for one more day (about 11, on the themes Ready is short of) and marks them `picked`. Picked ideas only join the queue.

When the user asks you to write up keeps in chat, tell them to tick the ideas in the Queue on the Ideas page and press Write up selected. Run `node scripts/writeup.mjs <id>...` yourself only if they ask you to, and never while the Studio is open: it would write the same ideas twice.

Every prompt from before 24 November 2026 was deleted, so the catalog holds only prompts written up from kept ideas. `archive/days.jsonl` still lists the questions players have had: do not suggest those again.

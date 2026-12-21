---
name: ideas
description: Run the PROBE idea pile, the rough puzzle ideas the owner says yes or no to in PROBE Studio. Refill it with new batches and read what the owner kept or passed on. A yes waits in the Studio's queue until the owner picks it to be written up; nothing is written by itself. Use when the owner asks for more ideas or says they went through the pile.
---

# The idea pile

AI cannot judge which puzzles are fun, so it writes far more rough ideas than the game needs and the owner picks. The owner reviews them one at a time on PROBE Studio's Ideas page (`npm run studio`): Yes keeps an idea, No passes on it. That yes or no is the owner's whole job: the Studio does the rest.

Run every command here in the main folder: the primary checkout of the repository, the first line of `git worktree list`. PROBE Studio reads and writes the pile there. A worktree holds its own stale copy, so ideas added in a worktree never reach the Studio. If this session runs in a worktree, `cd` to the main folder in each command. Do not commit the pile: Publish commits `archive/`.

The pile is `archive/ideas.jsonl` in the main folder, one idea per line. Read and change it with `scripts/ideas.mjs`, never by hand while the Studio is open (it writes the same file):

```bash
node scripts/ideas.mjs stats                # counts by status and kind
node scripts/ideas.mjs list keep            # the kept ideas, as JSON
```

| Field | Meaning |
| --- | --- |
| `id` | permanent id |
| `kind` | `rank`, `estimate`, or `raw` (a line the owner typed, with no answer yet) |
| `q`, `five` or `answer`, `hook` | the idea, its draft answer, and why it might be fun |
| `theme`, `difficulty` | as in the game |
| `lens` | the angle it came from, e.g. `scale-shock`, `mine` |
| `status` | `new`, `keep`, `nope`, or `promoted` |
| `note` | legacy: notes are no longer used |
| `failed` | why the last write-up failed |
| `picked` | the Studio said yes to it for the owner (Pick a day for me) |
| `reason` | why it was passed on (only on ideas from the old page) |
| `shaky` | the writer was unsure of the facts |
| `ref` | set on promotion: the prompt it became, e.g. `r201` |

Since 25 November 2026 every idea's question opens "According to <source>, " and says where, when, whether money is adjusted for inflation, and the exact measure (see [brief.md](brief.md)). The pile was cleared that day apart from the yeses then waiting and the ideas behind prompts still in the catalog, so older ideas without the opening may still be in the queue: the write-up adds it.

Answers in the pile are unverified sketches. Nothing reaches players without being written up and fact-checked (see **Write up** below).

## Refill

1. Read the taste signal first: `node scripts/ideas.mjs list keep` and `list nope`. Note which lenses, shapes and subjects get kept and which get passed on.
2. Choose the lenses. Lenses are subjects, and themes stay the game's ten: animals go under nature, economy and money under everyday, history or geography, tech under science or everyday, pop culture under culture. The 25 November refill used animals, economy-money, tech-internet, pop-culture, sports-games, food-brands, space-science, human-body and history-places. Give most of the batch to what is being kept, and add one or two new angles each time so the pile keeps surprising the owner. Drop a lens that keeps getting passed on.
3. List what exists, so writers do not repeat it:
   ```bash
   node .claude/skills/ideas/prepare.mjs existing <scratchpad>/existing.txt
   ```
4. Write `<scratchpad>/idea-brief.md` from [brief.md](brief.md), filling in the two paths and adding a short "the owner likes / dislikes" section with real examples from step 1. Then spawn one subagent per lens, each pointed at the brief and given its lens, a count (about 80) and the output file `<scratchpad>/ideas/<lens>.json`. Rank lists of top countries collide with each other in the next step, so tell writers to avoid them and ask for extra ranks.
5. When they finish, add them to the pile. This drops malformed ideas (including a question without the "According to <source>, " opening, or over 80 characters for rank or 110 for estimates) and anything close to the game's prompts, to a question players have had, or to an idea already in the pile. It compares questions without their opening, so a shared source never makes two ideas look alike. Run it with `--dry` first to see the counts, then without it to add them:
   ```bash
   node .claude/skills/ideas/prepare.mjs add <scratchpad>/ideas --dry
   node .claude/skills/ideas/prepare.mjs add <scratchpad>/ideas
   ```
6. Tell the owner how many landed, by lens. They appear on the Studio's Ideas page straight away.

## Write up (the owner picks, the Studio does it)

Prompts are made only from kept ideas. Since 24 November 2026 nothing is written by itself, because each write-up costs Claude usage: a yes sits in the Queue on the Ideas page until the owner ticks it and presses Write up selected. The Studio's server (`studio/server/writer.mjs`) then writes the picked ideas up, three at a time, and the page shows them under In progress, Complete or Failed.

Each write-up is `writeUp` in `scripts/writeup.mjs`: Claude researches the idea on the web following `scripts/writeup-brief.md` (the `/add-prompts` content rules), the Studio's own checks catch anything mechanical (up to two fix-up rounds; a second only when the first one leaves different problems), `createFromIdea` in `studio/server/studio.mjs` saves the prompt and marks the idea `promoted`, and the fact check (`runCheck`) runs on it. The writer sees only the idea's question, kind, theme and difficulty: it finds the answer itself, since the pile's draft answers are unchecked sketches.

What happens next, with no step for the owner:

- A prompt that passes its fact check goes onto the next open day (`fill({ auto: true })`). Days get a good mix; the day that opens next takes the best seven there are rather than stay closed.
- A prompt that fails its fact check stays in Ready, off every day, under "Needs a look" on the Ideas page.
- An idea that cannot be written stays kept, with why in its `failed` field, under "Failed" (Try again or Drop).
- Every Claude run is logged in `archive/usage.jsonl` with its tokens, web searches and API-price cost; the Ideas page lists them. That file stays on this computer (it is in `.gitignore`). Sonnet writes and Fable checks (`scripts/usage.mjs`).

The Ideas page also has **Pick a day for me**: the Studio says yes to enough ideas for one more day (about 11, on the themes Ready is short of) and marks them `picked`. Picked ideas only join the queue.

When the owner asks you to write up keeps in chat, tell them to tick the ideas in the Queue on the Ideas page and press Write up selected. Run `node scripts/writeup.mjs <id>...` yourself only if they ask you to, and never while the Studio is open: it would write the same ideas twice.

Every prompt from before 24 November 2026 was deleted, so the catalog holds only prompts written up from kept ideas. `archive/days.jsonl` still lists the questions players have had: do not suggest those again.

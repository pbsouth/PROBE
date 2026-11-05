---
name: ideas
description: Run the PROBE idea pile, the rough puzzle ideas the user says yes or no to in PROBE Studio. Refill it with new batches and read what the user kept or passed on. Kept ideas are written up as prompts with the Studio's Write up button. Use when the user asks for more ideas or says they went through the pile.
---

# The idea pile

AI cannot judge which puzzles are fun, so it writes far more rough ideas than the game needs and the user picks. The user reviews them one at a time in PROBE Studio's Review section (`npm run studio`): Yes keeps an idea, No passes on it.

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
| `reason` | why it was passed on (only on ideas from the old page) |
| `shaky` | the writer was unsure of the facts |
| `ref` | set on promotion: the prompt it became, e.g. `r201` |

Answers in the pile are unverified sketches. Nothing reaches players without being written up and fact-checked (see **Write up** below).

## Refill

1. Read the taste signal first: `node scripts/ideas.mjs list keep` and `list nope`. Note which lenses, shapes and subjects get kept and which get passed on.
2. Choose the lenses. Give most of the batch to what is being kept, and add one or two new angles each time so the pile keeps surprising the user. Drop a lens that keeps getting passed on.
3. List what exists, so writers do not repeat it:
   ```bash
   node .claude/skills/ideas/prepare.mjs existing <scratchpad>/existing.txt
   ```
4. Write `<scratchpad>/idea-brief.md` from [brief.md](brief.md), filling in the two paths and adding a short "the editor likes / dislikes" section with real examples from step 1. Then spawn one subagent per lens, each pointed at the brief and given its lens, a count (about 80) and the output file `<scratchpad>/ideas/<lens>.json`. Rank lists of top countries collide with each other in the next step, so tell writers to avoid them and ask for extra ranks.
5. When they finish, add them to the pile. This drops malformed ideas and anything close to the game's prompts or to an idea already in the pile. Run it with `--dry` first to see the counts:
   ```bash
   node .claude/skills/ideas/prepare.mjs add <scratchpad>/ideas
   ```
6. Tell the user how many landed, by lens. They appear in the Studio's Review section straight away.

## Write up (in the Studio)

Since 4 November 2026 prompts are made only from kept ideas, and the user does it in PROBE Studio: Review has three stages, **Inbox** (new ideas: the question only, Y / N), **Approved** (kept ideas: tick some and click Write up) and **Ready** (written prompts, dragged into days on the Week page).

Write up runs `scripts/writeup.mjs <ideaId>...` in the background. For each idea, Claude researches it on the web following `scripts/writeup-brief.md` (the `/add-prompts` content rules), the Studio's own checks catch anything mechanical (one fix-up round), `createFromIdea` in `studio/server/studio.mjs` saves the prompt and marks the idea `promoted`, and the fact check (`runCheck`) runs on it. The writer sees only the idea's question, kind, theme and difficulty: it finds the answer itself, since the pile's draft answers are unchecked sketches. An idea that cannot be written stays kept, with why in its `failed` field, shown in Approved.

When the user asks you to write up keeps in chat, point them at the Write up button rather than doing it by hand. Run `node scripts/writeup.mjs <id>...` yourself only if they ask you to, and never while they have a write-up running in the Studio.

Every prompt written before the reset is retired with the reason "reset 2026-11-04: starting fresh from the idea pile". That is not a judgment of the prompt: do not learn from those reasons.

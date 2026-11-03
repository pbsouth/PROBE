---
name: ideas
description: Run the PROBE idea pile, the rough puzzle ideas the user says yes or no to in PROBE Studio. Refill it with new batches, read what the user kept or passed on, and turn kept ideas into real prompts in the pool. Use when the user asks for more ideas, says they went through the pile, or wants their keeps written up.
---

# The idea pile

AI cannot judge which puzzles are fun, so it writes far more rough ideas than the game needs and the user picks. The user reviews them one at a time in PROBE Studio's Review section (`npm run studio`): Yes keeps an idea, No passes on it.

The pile is `archive/ideas.jsonl` in the repo, one idea per line. Read and change it with `scripts/ideas.mjs`, never by hand while the Studio is open (it writes the same file):

```bash
node scripts/ideas.mjs stats                # counts by status and kind
node scripts/ideas.mjs list keep            # the kept ideas, as JSON
node scripts/ideas.mjs promote <id> <ref>   # mark one written up as prompt <ref>
```

| Field | Meaning |
| --- | --- |
| `id` | permanent id |
| `kind` | `rank`, `estimate`, or `raw` (a line the user typed, with no answer yet) |
| `q`, `five` or `answer`, `hook` | the idea, its draft answer, and why it might be fun |
| `theme`, `difficulty` | as in the game |
| `lens` | the angle it came from, e.g. `scale-shock`, `mine` |
| `status` | `new`, `keep`, `nope`, or `promoted` |
| `note` | what the user wants changed; it overrides the draft |
| `reason` | why it was passed on (only on ideas from the old page) |
| `shaky` | the writer was unsure of the facts |
| `ref` | set on promotion: the prompt it became, e.g. `r201` |

Answers in the pile are unverified sketches. Nothing reaches players without passing **Promote** below.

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

## Promote

Run this when the user says they have been through the pile or asks for their keeps to be written up.

1. `node scripts/ideas.mjs list keep`. Read each `note`, because it overrides the draft.
2. For each idea, find a real source and check every fact and the full order of a rank list. A `shaky` idea needs particular care. For a `raw` idea, work out the prompt the user means first.
3. Write it as a real prompt following `/add-prompts`, which has the content rules, lexicon and slider checks. Reword as needed to fit the limits, keeping what the user liked.
4. If the facts do not hold up or no source settles them, do not write it. Add what went wrong to its `note` (through `updateIdea` in `scripts/ideas.mjs`) and leave it kept, so the user can decide.
5. Finish as `/add-prompts` says: fact check (`npm run verify`), validate, test, commit. A kept idea that fails its check and cannot be fixed stays kept, with the reason added to its note. Then run `promote <id> <ref>` for each idea that made it, and commit `archive/ideas.jsonl` with the prompts.
6. Report what was written and what was held back. A prompt promoted from a kept idea counts as approved, so it goes straight into the Studio's pool, ready to drag into a day.

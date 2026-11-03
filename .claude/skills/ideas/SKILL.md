---
name: ideas
description: Run the PROBE slush pile, the page of rough puzzle ideas the user browses by hand. Refill it with new batches, read what the user kept or noped, and turn kept ideas into real prompts in the pool. Use when the user asks for more ideas, says they went through the pile, or wants their keeps written up.
---

# The slush pile

AI cannot judge which puzzles are fun, so it writes far more rough ideas than the game needs and the user picks. The pile is a private page: https://claude.ai/artifact/J61jpDttEzgJegat53Ec1S

Ideas are documents in its `ideas` collection, reached with the `ArtifactData` tool (load it with ToolSearch). The page saves every tap there, so reading the collection shows what the user did.

| Field | Meaning |
| --- | --- |
| `kind` | `rank`, `estimate`, or `raw` (a line the user typed, with no answer yet) |
| `q`, `five` or `answer`, `hook` | the idea, its draft answer, and why it might be fun |
| `theme`, `difficulty` | as in the game |
| `lens` | the angle it came from, e.g. `scale-shock`, `riff`, `mine`, `topic:airports` |
| `status` | `new`, `keep`, `nope`, or `promoted` |
| `reason`, `note` | why it was noped, and what the user wants changed |
| `riffed` | the user asked for more like this, so it is a strong signal of taste |
| `shaky` | the writer was unsure of the facts |
| `ref` | set on promotion: the prompt it became, e.g. `r201` |

Answers in the pile are unverified sketches. Nothing reaches players without passing **Promote** below.

## Refill

1. Read the taste signal first. Query `status == keep` and `status == nope` with `out_dir` so it lands in files. Note which lenses, shapes and subjects get kept, and the common `reason`s.
2. Choose the lenses. Give most of the batch to what is being kept, and add one or two new angles each time so the pile keeps surprising the user. Drop a lens that keeps getting noped.
3. List what exists, so writers do not repeat it:
   ```bash
   node .claude/skills/ideas/prepare.mjs existing <scratchpad>/existing.txt
   ```
4. Write `<scratchpad>/idea-brief.md` from [brief.md](brief.md), filling in the two paths and adding a short "the editor likes / dislikes" section with real examples from step 1. Then spawn one subagent per lens, each pointed at the brief and given its lens, a count (about 80) and the output file `<scratchpad>/ideas/<lens>.json`.
5. When they finish, check the files and split them into one document each. This drops malformed ideas and anything close to the game's prompts or to the pile. `<pile>` is the folder the step 1 reads wrote to; also dump `status == new` and `promoted` there so nothing already in the pile repeats.
   ```bash
   node .claude/skills/ideas/prepare.mjs docs <scratchpad>/ideas <scratchpad>/docs <pile>
   ```
6. Load them with `ArtifactData` `batch`, 50 at a time, each write `{op: "set", collection: "ideas", doc_id, file_path}`. Use the `doc_id` and `file_path` printed in `<scratchpad>/docs/index.json`.
7. Tell the user how many landed, by lens, and give the link.

## Promote

Run this when the user says they have been through the pile or asks for their keeps to be written up.

1. Query `status == keep`. Read each `note`, because it overrides the draft.
2. For each idea, find a real source and check every fact and the full order of a rank list. A `shaky` idea needs particular care. For a `raw` idea, work out the prompt the user means first.
3. Write it as a real prompt following `/add-prompts`, which has the content rules, lexicon and slider checks. Reword as needed to fit the limits, keeping what the user liked.
4. If the facts do not hold up or no source settles them, do not write it. Update its `note` with what went wrong and leave it in Kept, so the user can decide.
5. Finish as `/add-prompts` says: validate, test, commit. Then set `status: "promoted"` and `ref` on each idea that made it, in `batch` writes pinned with `if_version`.
6. Report what was written and what was held back. The nightly review is still where each prompt gets its final look.

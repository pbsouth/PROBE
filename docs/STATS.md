# Shared round statistics

PROBE is one seven-prompt round a day: everyone on the same local date plays the same prompts (`src/data/daily.ts`), and a new round unlocks at local midnight. Each finished round is recorded once, under its date, and compared only with that date's other rounds, with higher totals ranking better on the 0–7,000 scale. Each device-day gets an independent round ID.

`src/game/distribution.ts` computes exact competition ranks and the percentage of **other rounds** scored strictly lower. Equal scores share a rank. One round has no percentile. Fourteen 500-point bins display the real score counts; they do not approximate a normal distribution.

## Persistence and transport

- The browser queues `{id, date, score, sent}` in `probe.round-scores.v2`. No guesses are uploaded. The day's latest confirmed round supplies the **You** marker, including after a reload.
- Today's progress (finished prompts, plus a live prompt's guesses and deadline) is kept in `probe.days.v1` for the three most recent dates, so a reload resumes the round with its clock still running and a finished day reopens on its results.
- Anonymous Firebase Auth identifies the submitting browser. Its refresh token stays in `probe.player.v1`; there is no sign-in screen.
- A Firestore batch atomically creates `roundReceipts/{id}` (`uid`, `date`, `score`) and increments `s{score}` in `distributions/{date}`. Receipts are immutable and readable only by their owner. Rules reject extra writes, invalid scores or dates, increments on another date's distribution, and increments without a new matching receipt.
- A failed response is retried with the same ID. Only a matching server receipt can acknowledge an already-committed request; permission or network errors remain pending.
- Stats opening, reconnecting, and a completed round retry the outbox. Blocked browser storage falls back to memory for the current session.
- Development and local production previews only read shared counts. Submissions are enabled on the production hostnames in `canSubmitScores()`: `probedaily.com` and the two Firebase hostnames. A new domain must be added there, or its players' rounds stay queued and never rank.

The aggregate starts empty; no historical scores or sample population are invented. Both the header Statistics dialog and final results use the same chart. Private receipts validate submission format and deduplicate writes; scores remain reported by the game client.

## Checks and deployment

`npm test` covers distribution math, storage failures, hook lifecycle and mocked backend behavior. `npm run build` checks TypeScript and produces the client. Deploy with `firebase deploy --only firestore:rules,hosting --project probe-ee546`.

Security scenarios run only against a localhost Firestore emulator and a `demo-` project. With Java installed, use:

```sh
firebase emulators:exec --only firestore --project demo-probe-score-rules 'npm run test:rules'
```

The CLI supplies `FIRESTORE_EMULATOR_HOST`; the test refuses any non-localhost address. It clears only the emulator's demo database before checking atomicity, concurrency, retries, validation and receipt privacy.

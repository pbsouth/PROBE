# Shared round statistics

PROBE records each finished seven-prompt round once. Every replay has an independent round ID; a day or random seed is not an identity. The comparison includes all recorded rounds, with higher totals ranking better on the 0–7,000 scale.

`src/game/distribution.ts` computes exact competition ranks and the percentage of **other rounds** scored strictly lower. Equal scores share a rank. One round has no percentile. Fourteen 500-point bins display the real score counts; they do not approximate a normal distribution.

## Persistence and transport

- The browser queues `{id, score, sent}` in `probe.round-scores.v1`. No guesses are uploaded. The latest confirmed round supplies the **You** marker, including after a reload or during a replay.
- Anonymous Firebase Auth identifies the submitting browser. Its refresh token stays in `probe.player.v1`; there is no sign-in screen.
- A Firestore batch atomically creates `roundReceipts/{id}` and increments `s{score}` in `distributions/round-v1`. Receipts are immutable and readable only by their owner. Rules reject extra writes, invalid scores, and increments without a new matching receipt.
- A failed response is retried with the same ID. Only a matching server receipt can acknowledge an already-committed request; permission or network errors remain pending.
- Stats opening, reconnecting, and a completed round retry the outbox. Blocked browser storage falls back to memory for the current session.
- Development and local production previews only read shared counts. Submissions are enabled on the two existing Firebase production hostnames in `canSubmitScores()`.

The aggregate starts empty; no historical scores or sample population are invented. Both the header Statistics dialog and final results use the same chart. Private receipts validate submission format and deduplicate writes; scores remain reported by the game client.

## Checks and deployment

`npm test` covers distribution math, storage failures, hook lifecycle and mocked backend behavior. `npm run build` checks TypeScript and produces the client. Deploy with `firebase deploy --only firestore:rules,hosting --project probe-ee546`.

Security scenarios run only against a localhost Firestore emulator and a `demo-` project. With Java installed, use:

```sh
firebase emulators:exec --only firestore --project demo-probe-score-rules 'npm run test:rules'
```

The CLI supplies `FIRESTORE_EMULATOR_HOST`; the test refuses any non-localhost address. It clears only the emulator's demo database before checking atomicity, concurrency, retries, validation and receipt privacy.

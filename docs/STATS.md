# Shared round statistics

PROBE is one seven-prompt round a day: everyone plays the same prompts on the same date (`src/data/daily.ts`). The date is the date in New York, and a new round unlocks at midnight there (`ZONE` in `src/game/schedule.ts`). Each finished round is recorded once, under its date, and compared only with that date's other rounds, with higher totals ranking better on the 0–7,000 scale. Each device-day gets an independent round ID.

`src/game/distribution.ts` computes exact competition ranks and the percentage of **other rounds** scored strictly lower. Equal scores share a rank. One round has no percentile. Fourteen 500-point bins display the real score counts; they do not approximate a normal distribution.

## Persistence and transport

- The browser queues `{id, date, score, sent}` in `probe.round-scores.v2`. No guesses are uploaded. The day's latest recorded round supplies the **You** marker once the server acknowledges it, including after a reload. Up to 100 rounds are retained, prioritizing the latest result and pending uploads; if pending uploads alone exceed that limit, the oldest are dropped.
- Today's progress (finished prompts, plus a live prompt's guesses and deadline) is kept in `probe.days.v1` for the three most recent dates, so a reload resumes the round with its clock still running and a finished day reopens on its results.
- Anonymous Firebase Auth identifies the submitting browser. Its refresh token stays in `probe.player.v1`; there is no sign-in screen.
- A Firestore batch atomically creates `roundReceipts/{id}` (`uid`, `date`, `score`) and increments `s{score}` in `distributions/{date}`. Receipts are immutable and readable only by their owner. Rules reject extra writes, invalid scores or calendar dates, increments on another date's distribution, and increments without a new matching receipt. Reads accept any real date in the server's existing 2000–2099 range. A write is accepted only for a date from 30 days before the server's UTC date to one day after it: the day either side covers every time zone, and the 30 past days allow for a late upload from the outbox.
- A failed response is retried with the same ID. Only a matching server receipt can acknowledge an already-committed request; permission or network errors remain pending.
- Stats opening, reconnecting, and a completed round retry the outbox. Blocked browser storage falls back to memory for the current session.
- Development and local production previews only read shared counts. Submissions are enabled on the production hostnames in `canSubmitScores()`: `probedaily.com` and the two Firebase hostnames. A new domain must be added there, or its players' rounds stay queued and never rank.

The aggregate starts empty; no historical scores or sample population are invented. Both the header Statistics dialog and final results use the same chart.

Private receipts validate submission format and deduplicate writes; scores remain reported by the game client. The rules cannot prove that a round was played, enforce one round per person or date, or prevent someone from creating more anonymous identities. The hostname guard prevents ordinary development submissions; it is client code and is not a security boundary. Stronger score integrity or abuse limits would require a trusted server and a separate product decision.

Progress and the score queue use browser storage with a memory fallback for the current session. Clearing browser data removes the saved round and anonymous identity. Multiple tabs can overwrite the same day's progress because saves use the last completed write; cross-tab storage events refresh the score display but do not merge gameplay. The outbox uploads in order and stops on an error, so a permanently conflicting receipt can leave later rounds pending. A round dated outside the days the rules accept is not such a case: the outbox passes over it, so it never holds back a later round. The outbox compares the round's date with the device's UTC date and offers a round from 29 days before that date up to that date. That is one day short of the rules at both edges, so a device clock up to a day slow or a day fast cannot offer a round the rules refuse. A round is filed under New York's date, which is never ahead of the UTC date, so the newer edge passes over no round from a correct clock. A passed-over round is not deleted: it stays in `probe.round-scores.v2` as unsent, counts toward the 100-round limit, and is offered again only if the device's date puts it back inside those days. A round the rules refuse inside those days still stops the outbox, because a refusal can also be a configuration error; a device clock wrong by more than a day can cause this until it is corrected. Refresh failures with HTTP 400 currently discard the saved anonymous identity; restricting this to confirmed invalid-token errors is a future hardening task.

## Checks and deployment

`npm test` covers distribution math, storage failures, hook lifecycle, anonymous authentication and mocked backend behavior, including non-JSON HTTP error responses. `npm run build` checks TypeScript and produces the client. The site is deployed from `main` by `npm run ship` (`scripts/ship.mjs`), which deploys Hosting only. The rules are deployed separately: `firebase deploy --only firestore:rules --project probe-ee546`.

Security scenarios run only against a localhost Firestore emulator and a `demo-` project. With Java installed, use `npm run test:rules:emulator`, the command CI runs. With the Firebase CLI installed, the same run is:

```sh
firebase emulators:exec --only firestore --project demo-probe-score-rules 'npm run test:rules'
```

The CLI supplies `FIRESTORE_EMULATOR_HOST`; the test refuses any non-localhost address. It clears only the emulator's demo database before checking atomicity, concurrency, retries, validation and receipt privacy.

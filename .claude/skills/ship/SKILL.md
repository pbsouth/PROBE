---
name: ship
description: Check, build and deploy PROBE to probedaily.com (Firebase Hosting, plus Firestore rules when they changed). Use when the user says ship it, deploy, release or push live for code or content changes. Puzzle days are filled and published by the user in PROBE Studio (its Publish button), not here.
---

# Ship PROBE

1. **Know what goes out.** `git status --porcelain` and `git log origin/main..HEAD --oneline`. The build uses the working tree, so uncommitted changes ship too. If any exist, list them and ask whether to commit them first or stash them.
2. **Check.** `npm test` (includes survey validation), then `npm run build` (typecheck and production bundle). Stop on any failure and report it.
3. **Rules.** If `firestore.rules` changed since the last deploy (`git log -1 --format=%H -- firestore.rules` against what the user last shipped; ask if unsure), the rules tests need the Firestore emulator. See `test:rules` in `GAME_ARCHITECTURE.md`. Run them, or tell the user they were skipped.
4. **Confirm.** Tell the user what will deploy in one or two lines, then wait for a yes. A deploy is public.
5. **Deploy.** `firebase deploy --only hosting --project probe-ee546`, or `--only firestore:rules,hosting` when the rules changed.
6. **Smoke check.** `curl -sI https://probedaily.com | head -1` should say 200. Report it in one line.

Do not push to GitHub unless asked.

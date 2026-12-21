# Security

## Report a problem privately

Do not open a public issue for a security problem.

Report it through GitHub's private vulnerability reporting:

1. Open the **Security** tab of this repository.
2. Select **Report a vulnerability**.
3. Describe the problem, the steps to reproduce it, and what it lets someone do.

The report is visible only to the maintainer. There is no other contact route for security reports.

## What is in scope

- `firestore.rules`. These rules are the only guard on the live database.
- The score upload path in `src/online/`.
- The site at `probedaily.com` and the build that Firebase Hosting serves.
- The scripts and workflows in this repository, such as `.github/workflows/ci.yml` and `scripts/ship.mjs`.

## What is known and by design

- The Firebase identifiers in `src/online/firebase.ts` are public. Access is decided by the security rules, not by the key.
- Answers ship in the client bundle, and scores are reported by the client. The rules cannot prove that a round was played. `docs/STATS.md` and `GAME_ARCHITECTURE.md` section 8 describe these limits.

A report about these points is useful only if it shows an effect that those documents do not describe.

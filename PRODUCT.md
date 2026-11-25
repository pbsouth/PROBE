# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person, once a day, playing a short knowledge round in a browser. Phone and desktop carry equal weight (confirmed 2026-11-24): a spare minute on a phone with a thumb and an on-screen keyboard, or a browser tab on a laptop with a real keyboard. Many arrive from a friend's shared result and have never seen the game.

## Product Purpose

PROBE is a daily single-player browser game. A visiting alien surveys the player's knowledge of Earth: seven prompts a day, the same seven for everyone on the same local date, each worth up to 1,000 points for a round out of 7,000. Success is a round that is quick to start, clear while the clock runs, satisfying to finish, and worth sharing, so the player comes back tomorrow.

## Positioning

Two prompt kinds no neighbouring daily game pairs: "rank" prompts (name any of a real top five from one search field; a right answer drops into its own rank) and "estimate" prompts (guess a number on a logarithmic scale, scored by how many times off you are, not by absolute error). The round is the same for every player on a date, and the result compares against that day's real score distribution.

## Operating Context

- Played at `probedaily.com` (Firebase Hosting; also `probe-ee546.web.app`). No install, no account: an anonymous identity is created silently for score upload.
- A round is seven timed prompts (today 60 s for rank, 30 s for estimate), a score card after each, then a results screen with a share action and a countdown to the next round at local midnight.
- Progress is saved in the browser and resumes mid-round. A date with no written lineup shows "Closed for maintenance".
- Content is written and scheduled by one editor in PROBE Studio, a separate desktop tool that is not part of this redesign.

## Capabilities and Constraints

- Client-rendered React 18, strict TypeScript, Vite, CSS Modules, Canvas 2D and the Web Animations API. React and React DOM are the only runtime packages; Firebase is reached through a small REST adapter.
- Rules live in pure modules (`src/game/`), phase transitions in `src/app/reducer.ts`, presentation in `src/components/`, `src/ui/`, `src/motion/` and `src/styles/`.
- Redesign scope (confirmed 2026-11-24): the world art is redrawn (alien, ship, sky, landscape, a new setting, more animation), the datapad is restyled to match it, and the usability problems found in the 2026-11-24 playthrough are fixed. Rules, timers, scoring, saved-data formats (`probe.days.v1`, `probe.round-scores.v2`, `probe.player.v1`), the Firestore score format and the share text do not change.
- Answers ship in the bundle and scores are client-reported; this is not a competitive-integrity product.
- Undecided: whether sound is in scope (the October plan excluded it).

## Brand Commitments

- The name PROBE, the day number ("PROBE #36"), and the premise that an alien is surveying Earth.
- The space-alien theme is binding (confirmed 2026-11-24): an alien visitor, its ship, and the datapad it hands the player.
- Pixel art on one shared pixel grid is binding (confirmed 2026-11-24): the world and the datapad use the same pixel unit, with no smooth or vector art and no second pixel size.
- Not binding: the night-desert setting, the current alien and saucer drawings, and the current datapad colours. The setting is open to change.

## Evidence on Hand

- Real content: the surveys, estimates and lexicon in `src/data/`, and the dated lineups in `src/data/schedule.json`.
- Real behaviour: a full played round captured on 2026-11-24 at 1440x900 and 390x844 in `.redesign-shots/2026-11-24-before/` (not committed).
- Real score distributions exist per date in Firestore once rounds are played; a new date starts empty. Do not fabricate player counts, rankings or testimonials.
- `GAME_ARCHITECTURE.md` describes the current implementation; `VISUAL_REDESIGN_PLAN.md` is the executed October plan.

## Product Principles

1. The question is the star. Whatever surrounds it exists to make the prompt, the clock and the player's answer unmistakable.
2. Every outcome is felt. A lock, a strike, a near miss and a perfect score must each read differently at a glance and in motion.
3. The finish is the payoff. The end of a round should summarise the player's own performance first and make sharing the obvious next step.
4. One game on two devices. Phone and desktop are both first-class; neither is a scaled copy of the other.
5. Respect the daily minute. Nothing ornamental may stand between a returning player and their first prompt.

## Accessibility & Inclusion

- Text contrast of at least 4.5:1 is already enforced by `scripts/check-contrast.mjs`; the redesign keeps that floor.
- Every animated sequence has a reduced-motion variant today (`prefers-reduced-motion`); the redesign keeps one for every sequence it adds.
- Full keyboard play, live regions for outcomes, and a tested focus trap in dialogs exist today and must survive.

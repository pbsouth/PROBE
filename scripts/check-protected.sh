#!/bin/sh
# Prints any protected path changed against a base and fails; prints nothing when clean.
# Usage: sh scripts/check-protected.sh [base], default main...HEAD. See VISUAL_REDESIGN_PLAN.md section 5.3.
! git diff --name-only "${1:-main...HEAD}" | grep -E '^src/(game|online|data)/|reducer\.ts|keys\.ts|usePromptClock|useDayRollover|useRoundScores|shareResult|storage\.ts|firestore'

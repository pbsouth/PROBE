#!/bin/sh
# Prints any protected path changed against a base and exits 1; prints nothing and exits 0 when clean.
# Exits 2 with a message when git cannot read the base, so a bad base is never reported as clean.
# Usage: sh scripts/check-protected.sh [base], default origin/main...HEAD.
base=${1:-origin/main...HEAD}
files=$(git diff --name-only "$base") || {
  echo "check-protected: git diff failed for $base. Nothing was checked." >&2
  exit 2
}
! printf '%s\n' "$files" | grep -E '^src/(game|online|data)/|reducer\.ts|keys\.ts|usePromptClock|useDayRollover|useRoundScores|shareResult|storage\.ts|firestore'

#!/bin/sh
# Exits 0 when every file a branch changed is the same on origin/main, so deleting
# the branch loses no work. Exits 1 when any of them differs, or on any error.
# It compares file contents, so it works after a squash merge and does not trust
# GitHub's merge data or commit dates. Used by the tidy and pr-merged skills.
# Usage: sh scripts/branch-on-main.sh <branch>
set -eu
branch=$1
base=$(git merge-base origin/main "$branch") || exit 1
# A branch that changed no files has nothing to lose.
git diff --quiet --no-renames "$base" "$branch" && exit 0
# --no-renames lists both sides of a rename; -z and --literal-pathspecs keep any file name whole.
git diff --no-renames --name-only -z "$base" "$branch" |
  xargs -0 git --literal-pathspecs diff --quiet --no-renames origin/main "$branch" -- || exit 1

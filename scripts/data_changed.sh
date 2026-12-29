#!/usr/bin/env bash
# Prints changed=true when the refreshed data is worth a deploy. Headlines change all day long: on their own they are
# only published when the last commit is at least six hours old. Run from the repository root.
set -euo pipefail
data=backend/data/published
real=$(git status --porcelain --untracked-files=all -- "$data" | grep -vE '/(news|manifest|coverage)\.json"?$' || true)
news=$(git status --porcelain -- "$data/news.json")
age=$(( $(date +%s) - $(git log -1 --format=%ct) ))
if [ -n "$real" ] || { [ -n "$news" ] && [ "$age" -ge 21600 ]; }; then
  echo "changed=true"
else
  echo "changed=false"
fi

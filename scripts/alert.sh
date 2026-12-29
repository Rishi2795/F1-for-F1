#!/usr/bin/env bash
# alert.sh <title> <ok: true|false> <what it means>: keeps one open GitHub issue per problem, and closes it on recovery.
# GitHub e-mails whoever watches the repository. Needs GH_TOKEN with issues: write.
set -euo pipefail
title=$1 ok=$2 meaning=$3
run="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
# only issues this workflow opened: anyone can open one with the same title on a public repository
number=$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --author "app/github-actions" --limit 100 \
  --json number,title | jq -r --arg t "$title" 'map(select(.title == $t)) | .[0].number // empty')
if [ "$ok" = "true" ]; then
  if [ -n "$number" ]; then gh issue close "$number" --repo "$GITHUB_REPOSITORY" --comment "Working again: $run"; fi
elif [ -z "$number" ]; then
  gh issue create --repo "$GITHUB_REPOSITORY" --title "$title" --body "$meaning

First failing run: $run

This issue closes itself when the check passes again."
fi
[ "$ok" = "true" ] || echo "::warning::$title"

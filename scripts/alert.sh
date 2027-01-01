#!/usr/bin/env bash
# alert.sh <title> <ok: true|false> <what it means>: keeps one open GitHub issue per problem, and closes it on recovery.
# GitHub e-mails whoever watches the repository. Needs GH_TOKEN with issues: write.
set -euo pipefail
title=$1 ok=$2 meaning=$3
run="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
# only issues this workflow opened: anyone can open one with the same title on a public repository
numbers=$(gh api "repos/$GITHUB_REPOSITORY/issues?state=open&per_page=100" | jq -r --arg t "$title" \
  '.[] | select(.title == $t and .user.login == "github-actions[bot]" and .pull_request == null) | .number')
if [ "$ok" = "true" ]; then
  for number in $numbers; do gh issue close "$number" --repo "$GITHUB_REPOSITORY" --comment "Working again: $run"; done
elif [ -z "$numbers" ]; then
  gh issue create --repo "$GITHUB_REPOSITORY" --title "$title" --body "$meaning

First failing run: $run

This issue closes itself when the check passes again."
fi
[ "$ok" = "true" ] || echo "::warning::$title"

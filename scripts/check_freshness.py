#!/usr/bin/env python3
"""Is the live site showing current data?  python scripts/check_freshness.py https://your-api.onrender.com

Standard library only. Exit code 0 = up to date, 1 = something is stale, 2 = the API could not be read.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.request
from datetime import UTC, datetime, timedelta

RESULT_DUE = timedelta(days=2)  # sources publish a race within hours; two days means something is broken
NEWS_DUE = timedelta(days=2)
SEASON_STARTS_IN_MONTH = 3


def problems(seasons: list[int], races: list[dict], news_fetched: str | None, now: datetime) -> list[str]:
    """What is out of date, in plain words. Pure."""
    found = []
    if not seasons or (max(seasons) < now.year and now.month >= SEASON_STARTS_IN_MONTH):
        found.append(f"no {now.year} season yet: the latest is {max(seasons, default='none')}")
    for race in races:
        ended = datetime.fromisoformat(race["date"]).replace(tzinfo=UTC) + timedelta(days=1)
        if race["data_status"] in ("scheduled", "missing") and now - ended > RESULT_DUE:
            found.append(f"{race['event_name']} ({race['date']}) has no result")
    if news_fetched is None or now - datetime.fromisoformat(news_fetched) > NEWS_DUE:
        found.append(f"headlines were last collected {news_fetched or 'never'}")
    return found


def _get(url: str, tries: int = 3):
    for attempt in range(tries):  # a sleeping free-tier host can need a second try
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "f1-freshness-check/1.0"})  # noqa: S310
            with urllib.request.urlopen(request, timeout=90) as response:  # noqa: S310
                return json.loads(response.read())
        except (OSError, ValueError):
            if attempt == tries - 1:
                raise
            time.sleep(10)
    raise AssertionError("unreachable")


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].startswith("https://"):
        sys.stderr.write(f"{__doc__}\n")
        return 2
    api = sys.argv[1].rstrip("/") + "/api"
    try:
        seasons = _get(f"{api}/seasons")["seasons"]
        races = _get(f"{api}/seasons/{max(seasons)}/races")["races"]
        news = _get(f"{api}/news").get("fetched_at")
    except (OSError, ValueError, KeyError) as exc:
        sys.stdout.write(f"FAIL  could not read the API ({type(exc).__name__})\n")
        return 2
    found = problems(seasons, races, news, datetime.now(UTC))
    for line in found:
        sys.stdout.write(f"STALE {line}\n")
    if not found:
        sys.stdout.write("OK    the live data is up to date\n")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())

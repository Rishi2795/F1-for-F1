"""One-lap pace shown in practice: an input the forecast can use before qualifying.

For each driver: in every practice session, how far their best clean lap was from the quickest (percent); the
smallest of those is kept. One small file per race, `practice/{season}_{round}.json`, so the forecast can be
trained and run without the lap archive. Upcoming races are rewritten as more sessions arrive.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path

from .errors import F1DataError
from .export import Publisher, dumps, write_if_changed
from .logging_setup import get_logger
from .sources.tracinginsights import Lap, TracingInsightsSource

log = get_logger("practice")

MAX_GAP_PCT = 5.0  # an installation run or a broken session should not swamp the feature
MIN_DRIVERS = 10  # fewer timed drivers than this (rain, red flags) says nothing about the field
SETTLED_AFTER_DAYS = 2  # a race this far in the past has all the practice data it will ever have


def best_gaps(sessions: list[dict[str, list[Lap]]]) -> dict[str, float]:
    """driver code -> smallest gap (percent) to the quickest lap across the sessions. Pure."""
    best: dict[str, float] = {}
    for session in sessions:
        fastest: dict[str, float] = {}
        for code, laps in session.items():
            times = [
                lap.time_s for lap in laps
                if lap.time_s and not lap.pit_in and not lap.pit_out and not lap.deleted
            ]
            if times:
                fastest[code] = min(times)
        if len(fastest) < MIN_DRIVERS:
            continue
        top = min(fastest.values())
        for code, value in fastest.items():
            gap = min((value / top - 1) * 100, MAX_GAP_PCT)
            best[code] = min(best.get(code, gap), gap)
    return {code: round(gap, 3) for code, gap in sorted(best.items())}


def path_for(publisher: Publisher, season: int, rnd: int) -> Path:
    return publisher.root / "practice" / f"{season}_{rnd}.json"


def load(publisher: Publisher, season: int, rnd: int) -> dict[str, float]:
    path = path_for(publisher, season, rnd)
    if not path.exists():
        return {}
    try:
        return {str(k): float(v) for k, v in json.loads(path.read_text(encoding="utf-8"))["gaps"].items()}
    except (OSError, ValueError, KeyError, AttributeError, TypeError):
        log.warning("unreadable %s: ignored", path.name)
        return {}


def _event_for(events: dict[str, str], race_date: str) -> str | None:
    """The weekend whose first practice fell in the days up to this race."""
    day = date.fromisoformat(race_date)
    for back in range(0, 5):
        folder = events.get((day - timedelta(days=back)).isoformat())
        if folder:
            return folder
    return None


def _wanted(publisher: Publisher, season: int, today: date) -> list[tuple[int, str]]:
    """(round, date) of races whose practice file is missing or may still change."""
    index = publisher.load_index(season)
    out: list[tuple[int, str]] = []
    for entry in index.races if index else []:
        day = date.fromisoformat(entry.date)
        if day > today + timedelta(days=3):
            continue  # that weekend has not started
        settled = day < today - timedelta(days=SETTLED_AFTER_DAYS)
        if settled and path_for(publisher, season, entry.round).exists():
            continue
        out.append((entry.round, entry.date))
    return out


def refresh_practice(
    publisher: Publisher,
    seasons: list[int],
    tracing: TracingInsightsSource | None = None,
    today: date | None = None,
) -> int:
    """Write the missing or still-changing practice files. Returns how many files changed."""
    tracing = tracing or TracingInsightsSource()
    today = today or datetime.now().date()
    written = 0
    for season in seasons:
        wanted = _wanted(publisher, season, today)
        if not wanted:
            continue
        try:
            tracing.sync_year(season, refresh=True)
        except F1DataError as exc:
            log.warning("%d: practice laps unavailable (%s)", season, exc)
            continue
        events = tracing.practice_events(season)
        for rnd, race_date in wanted:
            folder = _event_for(events, race_date)
            gaps = best_gaps(tracing.practice(season, folder)) if folder else {}
            if not gaps and date.fromisoformat(race_date) >= today - timedelta(days=SETTLED_AFTER_DAYS):
                continue  # not published yet: try again next run
            written += write_if_changed(
                path_for(publisher, season, rnd), dumps({"season": season, "round": rnd, "gaps": gaps})
            )
    return written

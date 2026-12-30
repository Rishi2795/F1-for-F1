"""One-lap pace shown before qualifying: what the forecast knows about a weekend once the cars have run.

Per driver, in percent off the quickest:
- `one_lap`: from sprint qualifying when the weekend has one (everybody pushes, so it beats any practice time),
  otherwise the best practice session. A practice lap is the driver's best three sectors put together, because the one
  clean lap that counts is often spoiled by traffic.
- `last`: the same, in the latest practice session alone.

One small file per race, `practice/{season}_{round}.json`, so the forecast can be trained and run without the lap
archive. Upcoming races are rewritten as more sessions arrive.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import NamedTuple

from .errors import F1DataError
from .export import Publisher, dumps, write_if_changed
from .logging_setup import get_logger
from .sources.tracinginsights import Lap, TracingInsightsSource

log = get_logger("practice")

VERSION = 2
MIN_SECTOR_S = 5.0  # anything shorter is a timing glitch
MAX_GAP_PCT = 5.0  # an installation run or a broken session should not swamp the feature
MIN_DRIVERS = 10  # fewer timed drivers than this (rain, red flags) says nothing about the field
SETTLED_AFTER_DAYS = 2  # a race this far in the past has all the practice data it will ever have


class Weekend(NamedTuple):
    one_lap: dict[str, float]
    last: dict[str, float]


def _best_lap(laps: list[Lap], sectors: bool) -> float | None:
    counted = [lap for lap in laps if lap.time_s and not lap.deleted]
    clean = [lap.time_s for lap in counted if not lap.pit_in and not lap.pit_out]
    if not clean:
        return None
    best = min(clean)
    if sectors:
        parts = [[lap.sectors[n] for lap in counted if (lap.sectors[n] or 0) > MIN_SECTOR_S] for n in range(3)]
        if all(parts):
            best = min(best, sum(min(p) for p in parts))
    return best


def session_gaps(session: dict[str, list[Lap]], *, sectors: bool) -> dict[str, float]:
    """driver code -> percent off the quickest; empty when too few drivers set a time. Pure."""
    times = {code: t for code, laps in session.items() if (t := _best_lap(laps, sectors)) is not None}
    if len(times) < MIN_DRIVERS:
        return {}
    top = min(times.values())
    return {code: min((t / top - 1) * 100, MAX_GAP_PCT) for code, t in times.items()}


def weekend_pace(practice: list[dict[str, list[Lap]]], sprint_qualifying: dict[str, list[Lap]]) -> Weekend:
    """What the weekend has shown so far. Pure."""
    sessions = [g for g in (session_gaps(s, sectors=True) for s in practice) if g]
    one_lap = session_gaps(sprint_qualifying, sectors=False)
    if not one_lap:
        for gaps in sessions:
            for code, gap in gaps.items():
                one_lap[code] = min(one_lap.get(code, gap), gap)
    return Weekend(_rounded(one_lap), _rounded(sessions[-1] if sessions else {}))


def _rounded(gaps: dict[str, float]) -> dict[str, float]:
    return {code: round(gap, 3) for code, gap in sorted(gaps.items())}


def path_for(publisher: Publisher, season: int, rnd: int) -> Path:
    return publisher.root / "practice" / f"{season}_{rnd}.json"


def load(publisher: Publisher, season: int, rnd: int) -> Weekend:
    path = path_for(publisher, season, rnd)
    if not path.exists():
        return Weekend({}, {})
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        return Weekend(*({str(k): float(v) for k, v in doc[name].items()} for name in ("one_lap", "last")))
    except (OSError, ValueError, KeyError, AttributeError, TypeError):
        return Weekend({}, {})  # unreadable, or written before these fields existed: the next refresh rewrites it


def _current(path: Path) -> bool:
    try:
        return json.loads(path.read_text(encoding="utf-8")).get("version") == VERSION
    except (OSError, ValueError, AttributeError):
        return False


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
        if settled and _current(path_for(publisher, season, entry.round)):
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
            pace = Weekend({}, {})
            if folder:
                pace = weekend_pace(tracing.practice(season, folder), tracing.sprint_qualifying(season, folder))
            if not pace.one_lap and date.fromisoformat(race_date) >= today - timedelta(days=SETTLED_AFTER_DAYS):
                continue  # not published yet: try again next run
            doc = {"version": VERSION, "season": season, "round": rnd, "one_lap": pace.one_lap, "last": pace.last}
            written += write_if_changed(path_for(publisher, season, rnd), dumps(doc))
    return written

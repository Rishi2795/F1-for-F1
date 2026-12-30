"""The chance of a wet race, from Open-Meteo's free rain forecast (no key; non-commercial use, credit required).

What a forecast is worth was measured on 73 races from 2024 to 2026: how often teams really needed wet-weather tyres, by
how much rain had been forecast for the race hours one and three days earlier. The published chance is that record,
not the weather service's own probability.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

from . import config
from .errors import F1DataError
from .export import Publisher, dumps, write_if_changed
from .http import HttpClient
from .logging_setup import get_logger
from .sources.jolpica import JolpicaSource

log = get_logger("weather")

LOOK_AHEAD = timedelta(days=7)
HOURS_BEFORE, HOURS_AFTER = 1, 2  # around the start: rain just before the race matters too
# forecast rain over the race hours (mm) -> share of races that needed wet tyres (144 forecasts, 2024 to 2026)
RECORD = ((0.5, 0.05), (2.0, 0.45), (float("inf"), 0.7))


def chance_of_wet_race(mm: float) -> float:
    return next(share for limit, share in RECORD if mm < limit)


def race_hours_rain(times: list[str], rain: list[float | None], start: datetime) -> float | None:
    """Forecast rain (mm) over the hours of the race; None when the forecast does not cover them. Pure."""
    first = start.replace(minute=0, second=0, microsecond=0) - timedelta(hours=HOURS_BEFORE)
    wanted = {first + timedelta(hours=n) for n in range(HOURS_BEFORE + HOURS_AFTER + 1)}
    found = [
        mm for t, mm in zip(times, rain, strict=False)
        if mm is not None and datetime.fromisoformat(t).replace(tzinfo=UTC) in wanted
    ]
    return round(sum(found), 1) if len(found) == len(wanted) else None


def load(publisher: Publisher, season: int, rnd: int) -> dict | None:
    path = publisher.root / "weather" / f"{season}_{rnd}.json"
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        return {"chance": float(doc["chance"]), "mm": float(doc["mm"]), "updated": str(doc["updated"])}
    except (OSError, ValueError, KeyError, TypeError):
        return None


def refresh_weather(
    publisher: Publisher,
    season: int,
    jolpica: JolpicaSource,
    http: HttpClient | None = None,
    now: datetime | None = None,
) -> int:
    """Update the rain chance of races in the coming week. Returns how many files changed."""
    now = now or datetime.now(UTC)
    index = publisher.load_index(season)
    soon = []
    for entry in index.races if index else []:
        start = next((s.starts for s in entry.sessions if s.name == "Race"), None)
        if start and entry.data_status == "scheduled":
            begins = datetime.fromisoformat(start.replace("Z", "+00:00"))
            if now < begins <= now + LOOK_AHEAD:
                soon.append((entry.round, begins))
    if not soon:
        return 0
    http = http or HttpClient("open-meteo", config.OPEN_METEO_BASE)
    places = {e.round: (e.latitude, e.longitude) for e in jolpica.schedule(season, ttl=config.CURRENT_SEASON_TTL)}
    changed = 0
    for rnd, begins in soon:
        latitude, longitude = places.get(rnd, (None, None))
        if latitude is None or longitude is None:
            continue
        day = begins.date().isoformat()
        try:
            data = http.get_json("forecast", {
                "latitude": round(latitude, 2), "longitude": round(longitude, 2), "hourly": "precipitation",
                "start_date": day, "end_date": day, "timezone": "GMT",
            }, ttl=3 * 3600)
            mm = race_hours_rain(data["hourly"]["time"], data["hourly"]["precipitation"], begins)
        except (F1DataError, KeyError, TypeError, ValueError) as exc:
            log.warning("%d R%d: rain forecast unavailable (%s)", season, rnd, type(exc).__name__)
            continue
        old = load(publisher, season, rnd)
        if mm is None or (old and old["mm"] == mm):
            continue
        doc = {"season": season, "round": rnd, "mm": mm, "chance": chance_of_wet_race(mm),
               "updated": now.isoformat(timespec="minutes")}
        changed += write_if_changed(publisher.root / "weather" / f"{season}_{rnd}.json", dumps(doc))
    return changed

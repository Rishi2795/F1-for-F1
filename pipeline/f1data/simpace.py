"""What the strategy simulator learns from published races rather than from single laps: how fast each car is now, and
which tyre strategies teams really run at a circuit.

Both were chosen by replaying past races (`npm run sim:backtest`) and by predicting later seasons from earlier ones.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from statistics import fmean

from .derive import slugify
from .export import Publisher
from .models import RaceDoc

# Car pace. The browser applies the same recipe when it replays a past race (frontend/src/lib/sim/pace.ts).
HALF_LIFE = 3.0  # races: a result this old counts half
MEMORY = 24  # races looked back on
QUALI_SHARE = 0.4  # qualifying against race pace
SPREAD = 1.2  # race pace gaps are squeezed by drivers managing their cars; this stretches them back
TEAM_WEIGHT = 1.5  # a driver with few races leans on their team
MAX_GAP = 4.0

# Tyre strategies
PLAN_HALF_LIFE = 2.0  # seasons
SAME_CIRCUIT = 15.0  # a race here counts as much as this many elsewhere
# When a stop comes varies less by circuit and changes slowly, so its timing is learned from more races.
TIMING_HALF_LIFE = 5.0
TIMING_SAME_CIRCUIT = 4.0
PLANS_KEPT = 5
DRY = {"SOFT": "S", "MEDIUM": "M", "HARD": "H"}


def current_pace(races: list[RaceDoc], base_lap_s: float) -> dict[str, float]:
    """Seconds a lap against the average car (negative = quicker) for every driver of the latest race. Pure."""
    recent = races[-MEMORY:]
    if not recent:
        return {}
    latest = recent[-1]

    def gaps(field: str) -> dict[str, float]:
        total: dict[str, float] = defaultdict(float)
        weight: dict[str, float] = defaultdict(float)
        team_total: dict[str, float] = defaultdict(float)
        team_weight: dict[str, float] = defaultdict(float)
        for age, doc in enumerate(reversed(recent)):
            values = [(d, min(v, MAX_GAP)) for d in doc.drivers if (v := getattr(d, field)) is not None]
            if not values:
                continue
            mean = fmean(v for _, v in values)
            w = 0.5 ** (age / HALF_LIFE)
            for d, v in values:
                total[d.driver_code] += w * (v - mean)
                weight[d.driver_code] += w
                if doc.season == latest.season:
                    team_total[d.team] += w * (v - mean)
                    team_weight[d.team] += w
        out = {}
        for d in latest.drivers:
            team = team_total[d.team] / team_weight[d.team] if team_weight[d.team] else 0.5
            out[d.driver_code] = (total[d.driver_code] + TEAM_WEIGHT * team) / (weight[d.driver_code] + TEAM_WEIGHT)
        return out

    race, quali = gaps("pace_gap_s"), gaps("quali_gap_pct")
    lap = base_lap_s / 100
    return {c: SPREAD * ((1 - QUALI_SHARE) * race[c] + QUALI_SHARE * quali[c] * lap) for c in race}


def dry_strategies(doc: RaceDoc) -> list[tuple[int, str, list[float]]]:
    """(finish, compounds such as "MH", stops as shares of the distance) for cars that ran a full dry race. Pure."""
    total = doc.derived.total_laps
    if not total or (doc.weather and doc.weather.rainfall) or doc.derived.red_flag:
        return []
    rows = []
    for d in doc.drivers:
        stints = d.stints or []
        if not d.classified or not d.finish or not stints or any(s.compound not in DRY for s in stints):
            continue
        if sum(s.laps for s in stints) >= total - 2:
            sequence = "".join(DRY[s.compound] for s in stints)  # type: ignore[index]
            if len(set(sequence)) > 1:
                rows.append((d.finish, sequence, [s.lap_end / total for s in stints[:-1]]))
    return rows


def usual_plans(races: list[RaceDoc], slug: str, season: float, slow: dict[tuple[int, int], set[int]]) -> list[dict]:
    """The strategies most used at this circuit, best supported first, with the usual moment of each stop. Pure.

    `slow` holds each race's laps under a safety car: a stop taken then says nothing about when teams plan to stop.
    """
    votes: Counter[str] = Counter()
    stops: dict[tuple[str, int], list[tuple[float, float]]] = defaultdict(list)
    for doc in races:
        age = season - (doc.season + doc.round / 24)
        weight = 0.5 ** (max(age, 0.0) / PLAN_HALF_LIFE) * (SAME_CIRCUIT if slugify(doc.location) == slug else 1.0)
        here = slugify(doc.location) == slug
        timing = 0.5 ** (max(age, 0.0) / TIMING_HALF_LIFE) * (TIMING_SAME_CIRCUIT if here else 1.0)
        neutral = slow.get((doc.season, doc.round), set())
        total_laps = doc.derived.total_laps or 1
        for finish, sequence, at in dry_strategies(doc):
            votes[sequence] += weight * (2.0 if finish <= 3 else 1.0 if finish <= 10 else 0.3)
            if finish <= 10:
                for i, share in enumerate(at):
                    if not neutral & {round(share * total_laps) + n for n in (-1, 0, 1)}:
                        stops[sequence, i].append((share, timing))
    total = sum(votes.values())
    plans = []
    for sequence, vote in votes.most_common():
        seen = [stops[sequence, i] for i in range(len(sequence) - 1)]
        if not all(seen):
            continue
        at = [_weighted_median(s) for s in seen]
        if at != sorted(at):
            continue  # too few races to say
        plans.append({"tyres": sequence, "share": round(vote / total, 3), "stops": [round(x, 3) for x in at]})
        if len(plans) == PLANS_KEPT:
            break
    return plans


def _weighted_median(values: list[tuple[float, float]]) -> float:
    ordered = sorted(values)
    half, seen = sum(w for _, w in ordered) / 2, 0.0
    for value, weight in ordered:
        seen += weight
        if seen >= half:
            return value
    return ordered[-1][0]


def check_plans(races: list[RaceDoc], slow: dict[tuple[int, int], set[int]], seasons: int = 2) -> dict | None:
    """How the suggestions would have done: each race predicted from the races before it, over the last seasons."""
    if not races:
        return None
    first = races[-1].season - seasons + 1
    count = tyres = listed = 0
    off: list[float] = []
    for i, doc in enumerate(races):
        rows = dry_strategies(doc) if doc.season >= first else []
        won = next((s for f, s, _ in rows if f == 1), None)
        plans = usual_plans(races[:i], slugify(doc.location), doc.season + doc.round / 24, slow) if won else []
        if won and plans:
            count += 1
            tyres += set(plans[0]["tyres"]) == set(won)
            listed += won in [p["tyres"] for p in plans[:3]]
            timing = {p["tyres"]: p["stops"] for p in plans}
            total = doc.derived.total_laps or 1
            neutral = slow.get((doc.season, doc.round), set())
            for finish, sequence, at in rows:
                for real, said in zip(at, timing.get(sequence, []), strict=False):
                    if finish <= 10 and not neutral & {round(real * total) + n for n in (-1, 0, 1)}:
                        off.append(abs(real - said) * total)
    if not count:
        return None
    return {"races": count, "same_tyres": round(tyres / count, 3), "winner_in_top3": round(listed / count, 3),
            "stop_laps_off": round(fmean(off), 1) if off else None}


def all_races(publisher: Publisher) -> list[RaceDoc]:
    docs = []
    for season in sorted(publisher.published_seasons()):
        for path in (publisher.root / "seasons" / str(season)).glob("race_*.json"):
            doc = publisher.load_race(season, int(path.stem.split("_")[1]))
            if doc and doc.drivers:
                docs.append(doc)
    return sorted(docs, key=lambda d: (d.season, d.round))

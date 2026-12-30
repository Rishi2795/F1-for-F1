"""What a pit stop costs and when an undercut works, learned from the real gaps between cars.

- `stop_losses`: seconds a stop costs at each circuit, measured against the cars that stayed out.
- `fit_undercut`: the chance that stopping before the car ahead gets you past it.
- `check`: both, judged on the latest seasons using earlier races only. The site publishes these figures.

Only green-flag racing counts. Under a safety car the place a stop drops you in was right one time in five, so the site
does not offer it there.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from statistics import fmean, median

import numpy as np

from .derive import slugify
from .export import Publisher
from .models import LapDoc, RaceDoc

MIN_STOPS = 8  # fewer than this at a circuit and the general pit-lane figure is used
PLAUSIBLE = (10.0, 45.0)
MAX_GAP_S = 12.0
MAX_TYRE_AGE = 35
NEW_TYRE = {"SOFT": 1.0, "MEDIUM": 0.5}
RIDGE = 0.5


@dataclass(frozen=True)
class Stop:
    when: tuple[int, int]
    circuit: str
    before: float  # gap to the leader on the lap before the stop
    after: float  # and on the lap after it
    drift: float  # how much the cars that stayed out moved relative to the leader meanwhile
    field: tuple[float, ...]  # the gap of every other car after the stop, whether or not it stopped too


@dataclass(frozen=True)
class Attempt:
    when: tuple[int, int]
    features: tuple[float, ...]
    worked: bool


def undercut_features(gap: float, laps: int, tyre_age: int, new_tyre: str | None) -> tuple[float, ...]:
    """The browser builds the same list (frontend/src/lib/pitwindow.ts)."""
    near = min(max(gap, 0.0), MAX_GAP_S) / 3
    age = min(tyre_age, MAX_TYRE_AGE) / 10
    return (1.0, near, laps - 1.0, age, NEW_TYRE.get(new_tyre or "", 0.0), near * (laps - 1))


def observe(race: RaceDoc, laps: LapDoc) -> tuple[list[Stop], list[Attempt]]:
    """Every green-flag stop and undercut attempt of one dry race. Pure."""
    if (race.weather and race.weather.rainfall) or race.derived.red_flag:
        return [], []
    gaps = {d.code: d.gap for d in laps.drivers}
    stints = {d.driver_code: d.stints or [] for d in race.drivers}
    pits = {code: [s.lap_end for s in ss[:-1]] for code, ss in stints.items()}
    when, circuit = (race.season, race.round), slugify(race.location)

    def gap(code: str, lap: int) -> float | None:
        row = gaps.get(code, [])
        return row[lap - 1] if 0 < lap <= len(row) else None

    def green(first: int, last: int) -> bool:
        return last <= len(laps.status) and all(laps.status[n - 1] == "G" for n in range(max(1, first), last + 1))

    stops = []
    for code, ends in pits.items():
        for lap in ends:
            before, after = gap(code, lap - 1), gap(code, lap + 1)
            if lap < 4 or not green(lap - 1, lap + 2) or before is None or after is None:
                continue
            stayed = [
                (a, b) for o in gaps
                if o != code and not any(lap - 1 <= p <= lap + 1 for p in pits.get(o, []))
                and (a := gap(o, lap - 1)) is not None and (b := gap(o, lap + 1)) is not None
            ]
            close = [b - a for a, b in stayed if a < 60]
            field = tuple(b for o in gaps if o != code and (b := gap(o, lap + 1)) is not None)
            if len(stayed) >= 8 and close:
                stops.append(Stop(when, circuit, before, after, median(close), field))

    attempts = []
    for u in laps.undercuts:
        a, d = gap(u.attacker, u.attacker_lap - 1), gap(u.defender, u.attacker_lap - 1)
        if a is None or d is None or not green(u.attacker_lap - 1, u.defender_lap + 1):
            continue
        mine = stints.get(u.attacker, [])
        old = next((s for s in mine if s.lap_end >= u.attacker_lap), None)
        new = next((s for s in mine if s.lap_end > u.attacker_lap), None)
        age = u.attacker_lap - (old.lap_end - old.laps) if old else 0
        features = undercut_features(a - d, u.defender_lap - u.attacker_lap, age, new.compound if new else None)
        attempts.append(Attempt(when, features, u.success))
    return stops, attempts


def stop_losses(stops: list[Stop]) -> dict[str, float]:
    by_circuit: dict[str, list[float]] = defaultdict(list)
    for s in stops:
        lost = s.after - s.before - s.drift
        if PLAUSIBLE[0] < lost < PLAUSIBLE[1]:
            by_circuit[s.circuit].append(lost)
    return {c: round(median(v), 2) for c, v in sorted(by_circuit.items()) if len(v) >= MIN_STOPS}


def fit_undercut(attempts: list[Attempt]) -> list[float] | None:
    """Logistic regression with a light ridge; None when there is too little to learn from."""
    if len(attempts) < 100:
        return None
    x = np.array([a.features for a in attempts])
    y = np.array([a.worked for a in attempts], dtype=float)
    w = np.zeros(x.shape[1])
    for _ in range(30):
        p = 1 / (1 + np.exp(-x @ w))
        hessian = (x * (p * (1 - p))[:, None]).T @ x + RIDGE * np.eye(len(w))
        w += np.linalg.solve(hessian, x.T @ (y - p) - RIDGE * w)
    return [round(float(v), 4) for v in w]


def check(stops: list[Stop], attempts: list[Attempt], typical: float, seasons: int = 2) -> dict | None:
    """How often we would have been right over the last seasons, knowing only what came before each of them."""
    if not stops:
        return None
    first = max(s.when[0] for s in stops) - seasons + 1
    off = []
    for season in range(first, first + seasons):
        known = stop_losses([s for s in stops if s.when[0] < season])
        for s in (s for s in stops if s.when[0] == season):
            predicted = s.before + known.get(s.circuit, typical) + s.drift
            off.append(abs(sum(g < predicted for g in s.field) - sum(g < s.after for g in s.field)))
    if not off:
        return None
    out: dict = {
        "stops": len(off), "exact": round(fmean(o == 0 for o in off), 3),
        "within_one": round(fmean(o <= 1 for o in off), 3), "undercuts": 0,
    }
    past, later = [a for a in attempts if a.when[0] < first], [a for a in attempts if a.when[0] >= first]
    weights = fit_undercut(past)
    if weights and later:
        said = [1 / (1 + np.exp(-np.dot(a.features, weights))) for a in later]
        out |= {
            "undercuts": len(later),
            "undercut_right": round(fmean((p > 0.5) == a.worked for p, a in zip(said, later, strict=True)), 3),
            "undercut_worked": round(fmean(a.worked for a in later), 3),
        }
    return out


def load_laps(publisher: Publisher, race: RaceDoc) -> LapDoc | None:
    path = publisher.root / "laps" / str(race.season) / f"{race.round}.json"
    try:
        return LapDoc.model_validate_json(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None

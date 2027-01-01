"""The published driver and car ratings: one fit over every result, recent ones counting most.

`model.py` updates a rating race by race, which the forecasts use. That is a poor way to compare drivers: a loss to a
rookie who later turned out to be quick is never forgiven. Here every qualifying session and race so far is explained at
once: each driver has one skill, each car one strength per season, and the log-odds that A finishes ahead of B are the
difference between their skill + car.

Rules:
- teammates share a car, so only they separate driver from car, and drivers who change teams tie the teams together;
- a result loses weight with age; how fast, how strongly unknown drivers are pulled to average, and how much qualifying
  counts are chosen on 2021-2023 only, on how well teammate battles are called in races not yet seen;
- where memory lengths cannot be told apart (within one standard error of the best) the shortest wins: the rating is
  meant to describe drivers now.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

import numpy as np

from .data import RaceRecord, Starter

FIELD = 20.0  # every driver meets about this many rivals per session: keeps one race worth about one result per driver
CAR_PULL = 0.1


@dataclass(frozen=True)
class SkillParams:
    memory: float  # races until a result counts about a third
    driver_pull: float  # how strongly a driver with few results is held at average
    quali_weight: float  # one qualifying session, in races


GRID = [
    SkillParams(memory, pull, weight)
    for memory in (8.0, 10.0, 12.0, 15.0, 20.0, 25.0, 35.0)
    for pull, weight in ((0.15, 2.0), (0.3, 2.0), (0.6, 4.0))
]
SCALES = [x / 100 for x in range(40, 161)]


class Pairs:
    """Every "ahead of" comparison of the data, as arrays. Sessions of one race share its index."""

    def __init__(self, races: list[RaceRecord]) -> None:
        self.races = races
        self.drivers = {c: i for i, c in enumerate(sorted({s.code for r in races for s in r.starters}))}
        cars = sorted({(r.season, s.key) for r in races for s in r.starters})
        self.cars = {c: i + len(self.drivers) for i, c in enumerate(cars)}
        self.size = len(self.drivers) + len(self.cars)
        rows: list[tuple[int, int, int, int, int, int]] = []
        for t, race in enumerate(races):
            finish = sorted((s for s in race.starters if s.classified and s.finish), key=lambda s: s.finish or 0)
            quali = sorted((s for s in race.starters if s.quali is not None), key=lambda s: s.quali or 0)
            for session, order in ((0, finish), (1, quali)):
                ids = [(self.drivers[s.code], self.cars[(race.season, s.key)]) for s in order]
                rows += [(t, session, *ids[i], *ids[j]) for i in range(len(ids)) for j in range(i + 1, len(ids))]
        table = np.array(rows, dtype=np.int64).reshape(-1, 6)
        self.race, self.session, self.dw, self.cw, self.dl, self.cl = table.T

    def until(self, t: int) -> int:
        """How many rows belong to races before index `t`."""
        return int(np.searchsorted(self.race, t))

    def gap(self, x: np.ndarray, rows) -> np.ndarray:
        return x[self.dw[rows]] + x[self.cw[rows]] - x[self.dl[rows]] - x[self.cl[rows]]


def fit(
    pairs: Pairs, upto: int, p: SkillParams, start: np.ndarray | None = None, race_weight: np.ndarray | None = None
) -> np.ndarray:
    """Skills and car strengths from the races before index `upto` (penalised maximum likelihood, Newton's method)."""
    rows = slice(0, pairs.until(upto))
    fade = np.exp(-(upto - 1 - pairs.race[rows]) / p.memory)
    w = fade * np.where(pairs.session[rows] == 1, p.quali_weight, 1.0) / FIELD
    if race_weight is not None:
        w = w * race_weight[pairs.race[rows]]
    n = pairs.size
    pull = np.full(n, CAR_PULL)
    pull[: len(pairs.drivers)] = p.driver_pull
    index = ((pairs.dw[rows], 1), (pairs.cw[rows], 1), (pairs.dl[rows], -1), (pairs.cl[rows], -1))
    x = np.zeros(n) if start is None else start.copy()

    def loss(v: np.ndarray) -> float:
        return float((w * np.logaddexp(0, -pairs.gap(v, rows))).sum() + 0.5 * (pull * v * v).sum())

    now = loss(x)
    for _ in range(50):
        chance = 1 / (1 + np.exp(-np.clip(pairs.gap(x, rows), -30, 30)))
        g, h = w * (1 - chance), w * chance * (1 - chance)
        gradient, hessian = pull * x, np.zeros(n * n)
        for a, sa in index:
            gradient = gradient - sa * np.bincount(a, weights=g, minlength=n)
            for b, sb in index:
                hessian += np.bincount(a * n + b, weights=sa * sb * h, minlength=n * n)
        step = np.linalg.solve(hessian.reshape(n, n) + np.diag(pull), gradient)
        size = 1.0
        while size > 1e-4 and loss(x - size * step) > now + 1e-9:
            size /= 2
        x = x - size * step
        before, now = now, loss(x)
        if abs(before - now) < 1e-7:
            break
    return x


def predict(pairs: Pairs, seasons: tuple[int, ...], p: SkillParams) -> tuple[np.ndarray, np.ndarray]:
    """Log-odds given to what really happened in `seasons`, from earlier races only: (teammates, every pair)."""
    mates, everyone = [np.zeros(0)], [np.zeros(0)]
    x = None
    for t, race in enumerate(pairs.races):
        if race.season not in seasons or t == 0:
            continue
        x = fit(pairs, t, p, x)
        rows = np.arange(pairs.until(t), pairs.until(t + 1))
        rows = rows[pairs.session[rows] == 0]
        gap = pairs.gap(x, rows)
        everyone.append(gap)
        mates.append(gap[pairs.cw[rows] == pairs.cl[rows]])
    return np.concatenate(mates), np.concatenate(everyone)


def losses(z: np.ndarray) -> np.ndarray:
    return np.logaddexp(0, -z)


def _score(z: np.ndarray) -> dict:
    if not len(z):
        return {"log_loss": None, "accuracy": None, "pairs": 0}
    right = float(((z > 0) + 0.5 * (z == 0)).mean())
    return {"log_loss": round(float(losses(z).mean()), 4), "accuracy": round(right, 4), "pairs": len(z)}


def tune(pairs: Pairs, seasons: tuple[int, ...]) -> tuple[SkillParams, float]:
    """The settings, and the scale that makes the log-odds honest. Looks at `seasons` and nothing later."""
    tried = {p: predict(pairs, seasons, p) for p in GRID}
    if not len(tried[GRID[0]][0]):
        return GRID[9], 1.0
    best = min(GRID, key=lambda p: losses(tried[p][0]).mean())
    chosen = best
    for memory in sorted({p.memory for p in GRID}):
        rival = min((p for p in GRID if p.memory == memory), key=lambda p: losses(tried[p][0]).mean())
        worse = losses(tried[rival][0]) - losses(tried[best][0])
        if worse.mean() <= worse.std() / math.sqrt(len(worse)):
            chosen = rival
            break
    mates, everyone = tried[chosen]
    scale = min(SCALES, key=lambda k: losses(k * mates).mean() + losses(k * everyone).mean())
    return chosen, scale


@dataclass
class Skill:
    """Everything the site publishes about drivers and cars, on the log-odds scale."""

    params: SkillParams
    scale: float
    driver: dict[str, float]
    car: dict[str, float]  # this season's cars, around the field's average
    rank_range: dict[str, tuple[int, int]]
    history: dict[str, list[tuple[int, int, float, float]]]
    teammates: dict
    everyone: dict

    def card(self) -> dict:
        return {
            "settings": asdict(self.params),
            "scale": self.scale,
            "teammates": self.teammates,
            "everyone": self.everyone,
        }


def _split(
    pairs: Pairs, x: np.ndarray, starters: tuple[Starter, ...], season: int, scale: float
) -> dict[str, tuple[float, float]]:
    """Driver skill and car strength of one race's line-up. Cars are measured from that field's average car."""
    cars = {s.key: x[pairs.cars[(season, s.key)]] for s in starters}
    mean = sum(cars.values()) / len(cars)
    return {s.code: (scale * float(x[pairs.drivers[s.code]]), scale * float(cars[s.key] - mean)) for s in starters}


def _rank_range(
    pairs: Pairs, p: SkillParams, codes: list[str], full: np.ndarray, draws: int = 200
) -> dict[str, tuple[int, int]]:
    """Where each driver ranks when the set of races is redrawn with replacement: the middle 80% of the places."""
    rng = np.random.default_rng(2027)
    n = len(pairs.races)
    places: dict[str, list[int]] = {c: [] for c in codes}
    for _ in range(draws):
        weight = np.bincount(rng.integers(0, n, n), minlength=n).astype(float)
        x = fit(pairs, n, p, full, weight)
        for place, code in enumerate(sorted(codes, key=lambda c: -x[pairs.drivers[c]]), start=1):
            places[code].append(place)
    edges = {c: np.percentile(v, (10, 90), method="nearest") for c, v in places.items()}
    return {c: (int(lo), int(hi)) for c, (lo, hi) in edges.items()}


def rate(races: list[RaceRecord], tune_seasons: tuple[int, ...], test_seasons: tuple[int, ...]) -> Skill:
    pairs = Pairs(races)
    params, scale = tune(pairs, tune_seasons)
    mates, everyone = predict(pairs, test_seasons, params)
    history: dict[str, list[tuple[int, int, float, float]]] = {}
    x = np.zeros(pairs.size)
    for t, race in enumerate(races):
        x = fit(pairs, t + 1, params, x)
        for code, (skill, car) in _split(pairs, x, race.starters, race.season, scale).items():
            history.setdefault(code, []).append((race.season, race.round, skill, car))
    last = races[-1]
    now = {s.code: s for r in races if r.season == last.season for s in r.starters}
    keys = {s.key for s in last.starters}
    mean = sum(x[pairs.cars[(last.season, k)]] for k in keys) / len(keys)
    return Skill(
        params=params,
        scale=scale,
        driver={c: scale * float(x[pairs.drivers[c]]) for c in now},
        car={k: scale * float(x[pairs.cars[(last.season, k)]] - mean) for k in {s.key for s in now.values()}},
        rank_range=_rank_range(pairs, params, sorted(now), x),
        history=history,
        teammates=_score(scale * mates),
        everyone=_score(scale * everyone),
    )

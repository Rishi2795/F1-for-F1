"""Past races as the model saw them before the start, for the "mystery race" game on the site.

Each race carries the grid, each driver's recent results and championship place, and the chances the model would have
given with the weights it had learned from earlier seasons only. The result is deliberately not in the file: the site
looks it up once the visitor has locked in a podium."""

from __future__ import annotations

import random
from itertools import permutations

from ..export import Publisher
from ..models import RewindDoc, RewindDriver, RewindRace
from . import evaluate as ev
from . import plackett

TRIALS = 4000
FORM = 3


def _score(picks: list[str], podium: list[str]) -> int:
    """The game's scoring: 3 for the right driver in the right place, 1 for a podium finisher in the wrong one."""
    return sum(3 if podium[i] == c else 1 if c in podium else 0 for i, c in enumerate(picks))


def best_podium(strength: list[float], p_dnf: list[float], seed: int) -> tuple[list[int], list[float], list[float]]:
    """The three picks that score most on average in this game, and every driver's chance of a win and of a podium."""
    rng = random.Random(seed)
    n = len(strength)
    places = [[0, 0, 0] for _ in range(n)]
    for _ in range(TRIALS):
        order, finished = plackett.finishing_order(strength, p_dnf, rng)
        for place, i in enumerate(order[: min(3, finished)]):
            places[i][place] += 1
    podium = [sum(p) for p in places]
    likely = sorted(range(n), key=lambda i: -podium[i])[:6]
    picks = max(permutations(likely, 3), key=lambda trio: sum(podium[i] + 2 * places[i][k] for k, i in enumerate(trio)))
    return list(picks), [p[0] / TRIALS for p in places], [p / TRIALS for p in podium]


def _podium(race) -> list[str]:
    home = sorted((d for d in race.starters if d.classified and d.finish), key=lambda d: d.finish or 0)
    return [d.code for d in home[:3]]


def _table(round_doc) -> dict[str, int]:
    return {d.code: i for i, d in enumerate(sorted(round_doc.drivers, key=lambda d: -d.points), start=1)}


def build_rewind(publisher: Publisher, tl: ev.Timeline) -> RewindDoc:
    recent: dict[str, list[int]] = {}
    before: dict[tuple[int, int], dict[str, list[int]]] = {}
    for race in tl.races:
        before[(race.season, race.round)] = {c: v[-FORM:] for c, v in recent.items()}
        for s in race.starters:
            recent.setdefault(s.code, []).append((s.finish or 0) if s.classified else 0)  # 0: did not finish
    tables: dict[int, dict[int, dict[str, int]]] = {}
    for season in ev.TEST_SEASONS:
        doc = publisher.load_standings(season)
        tables[season] = {r.round: _table(r) for r in (doc.rounds if doc else [])}

    out: list[RewindRace] = []
    mine, grid_copy = 0, 0
    for samples, weights in ev.expanding_groups(tl, ev.POST):
        for s in samples:
            race = s.race
            if sum(1 for d in race.starters if d.grid is not None) < len(race.starters) - 3:
                continue
            podium = _podium(race)
            if len(podium) < 3:
                continue
            strength, p_dnf = ev.strengths(s, ev.POST, weights)
            best, win, top3 = best_podium(strength, p_dnf, race.season * 100 + race.round)
            picks = [race.starters[i].code for i in best]
            earlier = [r for r in tables[race.season] if r < race.round]
            table = tables[race.season][max(earlier)] if earlier else {}
            form = before[(race.season, race.round)]
            drivers = [
                RewindDriver(
                    code=d.code, name=d.name, team=d.team, team_color=d.color, grid=d.grid, form=form.get(d.code, []),
                    standing=table.get(d.code), win=round(win[i], 3), podium=round(top3[i], 3),
                )
                for i, d in enumerate(race.starters)
            ]
            drivers.sort(key=lambda d: (d.grid is None, d.grid or 0))
            out.append(
                RewindRace(
                    season=race.season,
                    round=race.round,
                    event_name=race.event,
                    date=race.date,
                    model=picks,
                    drivers=drivers,
                )
            )
            mine += _score(picks, podium)
            grid_copy += _score([d.code for d in drivers[:3]], podium)
    n = len(out) or 1
    return RewindDoc(races=out, model_average=round(mine / n, 2), grid_average=round(grid_copy / n, 2))

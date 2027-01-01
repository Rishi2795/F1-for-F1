"""Build the forecast documents the website reads: next races, championship odds, model card, track record."""

from __future__ import annotations

import hashlib
import json
from dataclasses import replace
from typing import Any

from ..export import Publisher
from ..models import (
    ForecastDriver,
    ForecastFactor,
    ForecastReviewRow,
    NextForecasts,
    RaceForecast,
    TitleConstructor,
    TitleDriver,
    TitleForecast,
    TitleRace,
)
from ..practice import load as load_practice
from ..ratings.model import Params
from ..ratings.report import params_from_card_or_default
from ..weather import load as load_rain
from . import championship as ch
from . import evaluate as ev
from . import plackett
from .rewind import build_rewind
from .state import PStarter, load_timeline

VERSION = "forecast-v2"
FORECAST_TRIALS = 20000
SPRINT_ALLOWANCE = ch.SPRINT_ALLOWANCE


def _car_ranks(tracker, starters: tuple[PStarter, ...]) -> dict[str, int]:
    keys = sorted({s.key for s in starters}, key=lambda k: tracker.model.car.get(k, 0.0), reverse=True)
    return {k: i + 1 for i, k in enumerate(keys)}


def _pace_ranks(feats_by_key: dict[str, float | None]) -> dict[str, int]:
    have = sorted((g, k) for k, g in feats_by_key.items() if g is not None)
    return {k: i + 1 for i, (_, k) in enumerate(have)}


def _grid_for(publisher: Publisher, season: int, rnd: int, lineup: tuple[PStarter, ...]) -> tuple[PStarter, ...] | None:
    """The lineup with qualifying results filled in, if qualifying has happened and covers the whole lineup."""
    path = publisher.root / "grids" / f"{season}_{rnd}.json"
    if not path.exists():
        return None
    grid = {g["code"]: g for g in json.loads(path.read_text(encoding="utf-8"))["grid"]}
    if sum(1 for s in lineup if s.code in grid) < len(lineup) - 2:
        return None  # qualifying data does not match the cars we expect: do not guess
    slots = len(lineup) + 1
    return tuple(
        PStarter(
            s.code, s.name, s.team, s.key, s.color,
            grid[s.code]["position"] if s.code in grid else slots,
            None, False, None, grid[s.code]["gap_pct"] if s.code in grid else None, s.practice_gap, s.last_gap,
        )
        for s in lineup
    )


# Plain names for the model's inputs, in the order of `Feat.vector`.
FACTOR_NAMES = {
    False: ["Driver and car rating", "Recent car pace", "Recent results", "Pace this weekend", "Pace this weekend",
            "Championship points", "Recent qualifying"],
    True: ["Driver and car rating", "Grid position", "Qualifying gap", "Recent car pace", "Recent results",
           "Pace this weekend", "Pace this weekend", "Championship points", "Recent qualifying"],
}


def factors_for(variant: str, weights: list[float], feats) -> list[list[ForecastFactor]]:
    """Each driver's strength split into what produced it, relative to the average driver in this race."""
    with_grid, idx = ev.VARIANTS[variant]
    vectors = [[f.vector(with_grid)[i] for i in idx] for f in feats]
    means = [sum(column) / len(column) for column in zip(*vectors, strict=True)]
    out = []
    for vector in vectors:
        parts: dict[str, float] = {}
        for i, weight, x, mean in zip(idx, weights, vector, means, strict=True):
            name = FACTOR_NAMES[with_grid][i]
            parts[name] = parts.get(name, 0.0) + weight * (x - mean)
        out.append([ForecastFactor(name=n, value=round(v, 3)) for n, v in parts.items()])
    return out


def stage_of(mode: str, practice: bool) -> str:
    return "grid" if mode == "post_qualifying" else "practice" if practice else "form"


def previous_forecasts(publisher: Publisher) -> tuple[str, dict[tuple[int, int], RaceForecast]]:
    """What is published now, so the new forecast can say what changed."""
    path = publisher.root / "predictions" / "next.json"
    if not path.exists():
        return "", {}
    try:
        doc = NextForecasts.model_validate_json(path.read_text(encoding="utf-8"))
    except ValueError:
        return "", {}
    return f"{doc.as_of_season}:{doc.as_of_round}", {(r.season, r.round): r for r in doc.races}


def next_races(
    publisher: Publisher, tl: ev.Timeline, weights: dict[str, list[float]], season: int
) -> NextForecasts:
    assert tl.tracker is not None
    last = tl.races[-1]
    tracker = tl.tracker
    if season != last.season:  # a new season before its first race: apply the winter carry-over
        tracker = tracker.clone()
        tracker.start_season(season)
    index = publisher.load_index(season)
    upcoming = [r for r in (index.races if index else []) if r.data_status == "scheduled"]
    car_rank = _car_ranks(tracker, last.starters)
    before_as_of, before = previous_forecasts(publisher)
    as_of = f"{last.season}:{last.round}"
    races: list[RaceForecast] = []
    for race in upcoming:
        weekend = load_practice(publisher, season, race.round)
        lineup = tuple(
            replace(s, practice_gap=weekend.one_lap.get(s.code), last_gap=weekend.last.get(s.code), quali_gap=None)
            for s in last.starters
        )
        gridded = _grid_for(publisher, season, race.round, lineup)
        starters = gridded or lineup
        practice = gridded is None and ev.PRE_PRACTICE in weights and any(s.practice_gap is not None for s in starters)
        variant = ev.POST if gridded else ev.PRE_PRACTICE if practice else ev.PRE
        with_grid, idx = ev.VARIANTS[variant]
        mode = "post_qualifying" if gridded else "pre_qualifying"
        feats = tracker.features(starters, grid_known=with_grid)
        w = weights[variant]
        strength = [sum(a * f.vector(with_grid)[i] for a, i in zip(w, idx, strict=True)) for f in feats]
        p_dnf = [f.p_dnf for f in feats]
        pace_rank = _pace_ranks({s.key: f.team_pace_gap for s, f in zip(starters, feats, strict=True)})
        odds = plackett.race_odds(strength, p_dnf, FORECAST_TRIALS, season * 100 + race.round)

        # What to compare with: the last forecast that was built from different information.
        old = before.get((season, race.round))
        previous_stage, win_before = None, {}
        if old is not None:
            if old.mode == mode and old.practice == practice and before_as_of == as_of:
                previous_stage = old.previous_stage
                win_before = {d.code: d.win_before for d in old.drivers}
            else:
                previous_stage = stage_of(old.mode, old.practice)
                win_before = {d.code: d.win for d in old.drivers}

        drivers = [
            ForecastDriver(
                code=s.code, name=s.name, team=s.team, team_color=s.color,
                win=round(o["win"], 4), podium=round(o["podium"], 4), top10=round(o["top10"], 4),
                dnf=round(o["dnf"], 4), exp_pos=round(o["exp_pos"], 2), exp_points=round(o["exp_points"], 2),
                car_rank=car_rank[s.key], pace_rank=pace_rank.get(s.key),
                pace_gap=None if f.team_pace_gap is None else round(f.team_pace_gap, 3),
                avg_finish=None if f.avg_finish is None else round(f.avg_finish, 1),
                grid=s.grid if gridded else None,
                pos_lo=o["pos_lo"], pos_hi=o["pos_hi"],
                quali_gap=s.quali_gap if gridded else None,
                practice_gap=s.practice_gap,
                factors=why,
                win_before=win_before.get(s.code),
            )
            for s, f, o, why in zip(starters, feats, odds, factors_for(variant, w, feats), strict=True)
        ]
        drivers.sort(key=lambda d: d.win, reverse=True)
        races.append(
            RaceForecast(
                season=season, round=race.round, event_name=race.event_name, date=race.date,
                mode=mode, drivers=drivers, practice=practice, previous_stage=previous_stage,
                rain=load_rain(publisher, season, race.round),
            )
        )
    return NextForecasts(version=VERSION, as_of_season=last.season, as_of_round=last.round, races=races)


def title(
    publisher: Publisher, tl: ev.Timeline, weights: list[float], season: int, sigma: tuple[float, float]
) -> TitleForecast | None:
    standings = publisher.load_standings(season)
    index = publisher.load_index(season)
    tracker = tl.tracker
    if standings is None or not standings.rounds or index is None or tracker is None:
        return None
    last = tl.races[-1]
    remaining = [r for r in index.races if r.data_status == "scheduled"]
    now = standings.rounds[-1]
    points = {d.code: d.points for d in now.drivers}
    team_points = {c.name: c.points for c in now.constructors}
    colors = {d.code: d.team_color for d in now.drivers}
    names = {d.code: (d.name, d.team or "") for d in now.drivers}
    team_colors = {c.name: c.team_color for c in now.constructors}
    feats = tracker.features(last.starters, grid_known=False)
    columns = ev.VARIANTS[ev.PRE][1]
    strength = [sum(w * f.vector(False)[i] for w, i in zip(weights, columns, strict=True)) for f in feats]
    lineup = ch.lineup_from(last.starters, strength, [f.p_dnf for f in feats])
    for s in last.starters:
        points.setdefault(s.code, 0.0)
        names.setdefault(s.code, (s.name, s.team))
        colors.setdefault(s.code, s.color)
    sprints = ch.sprint_rounds(publisher, season)
    sprints_left = sum(1 for r in remaining if r.round in sprints)
    sim = ch.simulate_title(
        points,
        team_points,
        lineup,
        len(remaining),
        trials=FORECAST_TRIALS,
        seed=season,
        team_sigma=sigma[0],
        driver_sigma=sigma[1],
        sprints_left=sprints_left,
    )
    ranked = sorted(points, key=lambda c: points[c], reverse=True)
    drivers = [
        TitleDriver(
            code=c,
            name=names[c][0],
            team=names[c][1],
            team_color=colors.get(c),
            points=points[c],
            champion=round(sim["drivers"][c]["champion"], 4),
            top3=round(sim["drivers"][c]["top3"], 4),
            exp_points=round(sim["drivers"][c]["exp_points"], 1),
            positions=[round(v, 4) for v in sim["drivers"][c]["positions"]],
            points_lo=round(sim["drivers"][c]["points_lo"], 1),
            points_hi=round(sim["drivers"][c]["points_hi"], 1),
        )
        for c in ranked
        if sim["drivers"][c]["top3"] > 0.0005 or points[c] > 0
    ]
    drivers.sort(key=lambda d: (-d.champion, -d.points))
    t_ranked = sorted(team_points, key=lambda t: team_points[t], reverse=True)
    constructors = [
        TitleConstructor(
            name=t,
            team_color=team_colors.get(t),
            points=team_points[t],
            champion=round(sim["constructors"][t]["champion"], 4),
            exp_points=round(sim["constructors"][t]["exp_points"], 1),
        )
        for t in t_ranked
    ]
    constructors.sort(key=lambda c: (-c.champion, -c.points))
    per_weekend = 25 + SPRINT_ALLOWANCE
    lead = points[ranked[0]] - points[ranked[1]] if len(ranked) > 1 else 0.0
    t_lead = team_points[t_ranked[0]] - team_points[t_ranked[1]] if len(t_ranked) > 1 else 0.0
    return TitleForecast(
        version=VERSION,
        season=season,
        as_of_round=now.round,
        races_left=len(remaining),
        sprints_left=sprints_left,
        remaining=[TitleRace(round=r.round, event_name=r.event_name, date=r.date) for r in remaining],
        clinched_driver=ranked[0] if lead > len(remaining) * per_weekend else None,
        clinched_constructor=t_ranked[0] if t_lead > len(remaining) * (per_weekend + 18 + 7) else None,
        drivers=drivers,
        constructors=constructors,
    )


LIMITATIONS = [
    "The forecast is made before qualifying, so the grid is not an input. Once the grid is known, results are far more predictable.",
    "'Current car condition' is measured from recent race pace and results. Upgrades, damage and set-up changes are invisible until they show up in a race.",
    "Retirements are close to a coin-flip per car: the model barely beats a fixed average.",
    "Weather, safety cars, strategy and penalties are not modelled; they are part of the uncertainty, not the forecast.",
    "Sprints still to come are simulated with the same strengths as the Grand Prix, at a third of its retirement risk.",
    "Driver and car strengths come from finishing orders alone; see the ratings model's limits.",
    "Practice pace is one-lap pace: fuel loads and engine settings in practice are not known.",
    "Before the first race of a season the line-up is last season's final one: moves and newcomers are not yet known.",
    "Test seasons are few (2024 to 2026), so small differences between variants are within noise.",
]


def _data_hash(races) -> str:
    """A fingerprint of the results the model was trained on, so a published model can be traced to its data."""
    digest = hashlib.sha256()
    for r in races:
        digest.update(f"{r.season}:{r.round}:".encode())
        for s in r.starters:
            digest.update(f"{s.code},{s.finish},{int(s.classified)},{s.grid};".encode())
    return digest.hexdigest()[:16]


def build(publisher: Publisher, trials_backtest: int = 800) -> dict[str, Any]:
    card_path = publisher.root / "ratings" / "model.json"
    params = (
        Params(**json.loads(card_path.read_text(encoding="utf-8"))["params"])
        if card_path.exists()
        else params_from_card_or_default(None)
    )
    races = load_timeline(publisher)
    config, config_search = ev.tune_config(races, params)
    tl = ev.build_timeline(races, params, config)
    evaluation = ev.evaluate(tl)
    last = races[-1]
    pre_w = evaluation.final_weights[ev.PRE]

    tune = [s for s in tl.samples if s.race.season in ev.TUNE_SEASONS]
    tune_w = ev.fit_variant(tune, ev.PRE)
    sigma, leader_rate, sigma_losses = ch.tune_sigma(publisher, tl, tune_w)
    rows: list[dict] = []
    for season in (s for s in ev.TEST_SEASONS):
        past = [s for s in tl.samples if s.race.season < season]
        if past:
            rows += ch.backtest(
                publisher,
                tl,
                ev.fit_variant(past, ev.PRE),
                (season,),
                trials=trials_backtest,
                sigma=sigma,
                step=1,
            )

    upcoming_seasons = [s for s in publisher.published_seasons() if s >= last.season]
    next_doc = next_races(publisher, tl, evaluation.final_weights, max(upcoming_seasons, default=last.season))
    title_doc = title(publisher, tl, pre_w, last.season, sigma)
    review = [ForecastReviewRow(**r) for r in evaluation.review]

    variants = {}
    for name, (with_grid, idx) in ev.VARIANTS.items():
        if name not in evaluation.metrics:
            continue
        metrics = {k: v for k, v in evaluation.metrics[name].items() if not k.startswith("_")}
        variants[name] = {
            "uses": [ev.FEATURE_NAMES[with_grid][i] for i in idx],
            "weights": [round(x, 3) for x in evaluation.final_weights[name]],
            **metrics,
        }
    baselines = evaluation.metrics[ev.PRE]["_baselines"]
    practice_comparison = None
    if ev.PRE_PRACTICE in evaluation.metrics:
        # the same races, with and without practice: the only fair way to say what the input is worth
        groups = []
        for season in ev.TEST_SEASONS:
            test = ev.usable([s for s in tl.samples if s.race.season == season], ev.PRE_PRACTICE)
            past = [s for s in tl.samples if s.race.season < season]
            if test and past:
                groups.append((test, ev.fit_variant(past, ev.PRE)))
        same = ev.score(groups, ev.PRE, evaluation.base_dnf)
        with_it = evaluation.metrics[ev.PRE_PRACTICE]
        keys = ("races", "winner_log_loss", "winner_top1", "podium_brier")
        practice_comparison = {"without": {k: same[k] for k in keys}, "with": {k: with_it[k] for k in keys}}
    card = {
        "version": VERSION,
        "as_of": {"season": last.season, "round": last.round},
        "method": [
            "Each driver gets a strength from their rating (driver skill plus car strength), championship points, recent qualifying, results and race pace.",
            "Once the cars have run, the weekend's own pace takes over from recent form: sprint qualifying, or each driver's best three practice sectors.",
            "Strengths turn into odds with a Plackett-Luce model fitted on past finishing orders; a temperature step fixes the front of the field.",
            "A retirement chance per driver (from the driver's and the team's recent record) is mixed in, then the race is simulated 20,000 times.",
            "Championship odds simulate the remaining races, with a shared shift per team and driver so the cars can change between rounds.",
        ],
        "tuning": {
            "seasons": list(ev.TUNE_SEASONS),
            "races": evaluation.tune_races,
            "title_uncertainty": {"team": sigma[0], "driver": sigma[1]},
            "title_uncertainty_search": sigma_losses,
        },
        "test": {"seasons": list(ev.TEST_SEASONS), "races": evaluation.test_races},
        "uniform_winner_log_loss": evaluation.uniform_log_loss,
        "retirement_rate": evaluation.base_dnf,
        "baselines": baselines,
        "variants": variants,
        "forecast_variant": ev.PRE,
        "post_qualifying_variant": ev.POST,
        "practice_variant": ev.PRE_PRACTICE if ev.PRE_PRACTICE in evaluation.metrics else None,
        "practice_comparison": practice_comparison,
        "training": {
            "races": len(races),
            "through": f"{last.season} R{last.round}",
            "data_hash": _data_hash(races),
            "memory": {"form_window": config.form_window, "pace_window": config.pace_window, "retirement_prior": config.prior_weight},
            "memory_search": config_search,
            "rating_params": {k: round(v, 4) for k, v in vars(params).items()},
        },
        "title_backtest": ch.summarise(rows, leader_rate),
        "limitations": LIMITATIONS,
    }
    return {"next": next_doc, "title": title_doc, "review": review, "card": card, "rewind": build_rewind(publisher, tl)}

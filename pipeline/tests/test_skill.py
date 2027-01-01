import numpy as np
import pytest
from f1data.ratings.data import RaceRecord, Starter
from f1data.ratings.skill import GRID, Pairs, fit, predict, rate, tune

from tests.ratings_helpers import pearson, simulate

P = GRID[9]


def with_quali(races):
    """The simulated grid is a qualifying session with its own luck."""
    return [RaceRecord(r.season, r.round, tuple(Starter(s.code, s.name, s.team, s.key, s.finish, s.classified, s.grid, s.grid) for s in r.starters)) for r in races]


def test_recovers_the_true_skills_and_cars():
    races, skill, car = simulate(seasons=(2020, 2021, 2022, 2023), seed=11)
    pairs = Pairs(with_quali(races))
    x = fit(pairs, len(races), P)
    codes, teams = sorted(skill), sorted(car[2023])
    assert pearson([skill[c] for c in codes], [x[pairs.drivers[c]] for c in codes]) > 0.6
    assert pearson([car[2023][t] for t in teams], [x[pairs.cars[(2023, t)]] for t in teams]) > 0.9


def test_a_loss_to_someone_who_turns_out_quick_is_forgiven():
    # X loses to Y in the first races; whether Y then beats or loses to everybody decides how bad that was
    def season(y_good):
        out = []
        for rnd in range(1, 21):
            if rnd <= 5:
                order = [("Y", "A"), ("X", "A"), ("M", "B"), ("N", "B")]
            else:  # Y moves next to M and N's old benchmark
                order = [("Y", "B"), ("M", "B"), ("X", "A"), ("N", "A")] if y_good else [("M", "B"), ("Y", "B"), ("X", "A"), ("N", "A")]
            out.append(RaceRecord(2021, rnd, tuple(Starter(c, c, t, t, i + 1, True, i + 1) for i, (c, t) in enumerate(order))))
        pairs = Pairs(out)
        return fit(pairs, len(out), P)[pairs.drivers["X"]]

    assert season(True) > season(False)


def test_a_prediction_never_sees_its_own_race_or_later_ones():
    races = with_quali(simulate(seasons=(2020, 2021), teams=5, races=8)[0])
    cut = 11
    changed = races[:cut] + [RaceRecord(r.season, r.round, tuple(Starter(s.code, s.name, s.team, s.key, len(r.starters) + 1 - s.finish, True, s.grid, s.quali) for s in r.starters)) for r in races[cut:]]
    a, b = fit(Pairs(races), cut, P), fit(Pairs(changed), cut, P)
    assert np.allclose(a, b)


def test_settings_are_chosen_without_the_test_seasons():
    races = with_quali(simulate(seasons=(2020, 2021, 2022, 2023, 2024), teams=4, races=5)[0])
    wrecked = [r if r.season < 2024 else RaceRecord(r.season, r.round, tuple(reversed(r.starters))) for r in races]
    assert tune(Pairs(races), (2021, 2022, 2023)) == tune(Pairs(wrecked), (2021, 2022, 2023))


def test_teammate_battles_are_called_better_than_a_coin_and_ranges_hold_the_rank():
    races = with_quali(simulate(seasons=(2020, 2021, 2022, 2023, 2024), teams=6, races=10)[0])
    out = rate(races, (2021, 2022, 2023), (2024,))
    assert out.teammates["log_loss"] < 0.693 and out.teammates["pairs"] == 60
    order = sorted(out.driver, key=lambda c: -out.driver[c])
    inside = sum(out.rank_range[c][0] <= i <= out.rank_range[c][1] for i, c in enumerate(order, start=1))
    assert inside >= 0.8 * len(order)
    assert all(lo <= hi for lo, hi in out.rank_range.values())
    assert sum(out.car.values()) == pytest.approx(0, abs=1e-6)  # cars are measured from the average car
    assert len(predict(Pairs(races), (2024,), out.params)[1]) == 10 * 12 * 11 / 2

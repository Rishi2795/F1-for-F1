import random
from types import SimpleNamespace as N

import pytest
from f1data.pitwall import Attempt, check, fit_undercut, observe, stop_losses, undercut_features

CODES = [f"D{i:02d}" for i in range(12)]
LOSS = 21.0


def race(season=2026, rnd=1, stopper=0, lap=15, status=None, rain=False, undercuts=()):
    """Twelve cars two seconds apart; one stops and falls `LOSS` seconds."""
    total = 30
    laps, drivers = [], []
    for i, code in enumerate(CODES):
        gap = [i * 2.0 + (LOSS if i == stopper and n >= lap else 0.0) for n in range(1, total + 1)]
        ends = [lap, total] if i == stopper else [total]
        start, stints = 0, []
        for end in ends:
            stints.append(N(lap_end=end, laps=end - start, compound="MEDIUM" if end == lap else "HARD"))
            start = end
        laps.append(N(code=code, gap=gap))
        drivers.append(N(driver_code=code, stints=stints))
    doc = N(season=season, round=rnd, location="Monza", drivers=drivers, weather=N(rainfall=rain),
            derived=N(red_flag=False, total_laps=total))
    return doc, N(status=status or ["G"] * total, drivers=laps, undercuts=list(undercuts))


def test_the_cost_of_a_stop_is_read_from_the_gaps():
    stops = [s for n in range(10) for s in observe(*race(rnd=n + 1, stopper=n % 8))[0]]
    assert len(stops) == 10 and stop_losses(stops) == {"monza": LOSS}
    assert stop_losses(stops[:3]) == {}  # too few to trust


def test_only_green_flag_dry_racing_counts():
    assert observe(*race(rain=True)) == ([], [])
    assert observe(*race(status=["G"] * 13 + ["SC"] * 4 + ["G"] * 13))[0] == []


def test_the_check_predicts_a_season_from_the_ones_before_it():
    past = [s for n in range(10) for s in observe(*race(2024, n + 1, n % 8))[0]]
    now = [s for n in range(6) for s in observe(*race(2026, n + 1, n))[0]]
    result = check([*past, *now], [], typical=5.0)
    assert result == {"stops": 6, "exact": 1.0, "within_one": 1.0, "undercuts": 0}


def test_an_undercut_is_likelier_from_close_behind():
    rng = random.Random(4)
    tries = []
    for n in range(400):
        gap = rng.uniform(0, 6)
        tries.append(Attempt((2024, n % 20 + 1), undercut_features(gap, 2, 20, "HARD"), rng.random() < (0.8 if gap < 1.5 else 0.1)))
    w = fit_undercut(tries)

    def chance(gap):
        return 1 / (1 + 2.718281828 ** -sum(a * b for a, b in zip(w, undercut_features(gap, 2, 20, "HARD"), strict=True)))

    assert chance(0.5) > 0.5 > chance(5.0)
    assert fit_undercut(tries[:20]) is None


def test_attempts_carry_the_gap_and_the_tyres():
    u = N(attacker="D03", defender="D02", attacker_lap=15, defender_lap=17, success=True)
    _, attempts = observe(*race(stopper=3, undercuts=[u]))
    assert attempts[0].worked and attempts[0].features == pytest.approx(undercut_features(2.0, 2, 15, "HARD"))

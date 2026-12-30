from types import SimpleNamespace as N

import pytest
from f1data.simpace import check_plans, current_pace, dry_strategies, usual_plans


def driver(code, finish, stints, pace=0.0, quali=0.0, team="T"):
    laps, end = [], 0
    for compound, n in stints:
        end += n
        laps.append(N(compound=compound, laps=n, lap_end=end))
    return N(driver_code=code, team=team, finish=finish, classified=True, stints=laps, pace_gap_s=pace, quali_gap_pct=quali)


ONE = [("MEDIUM", 20), ("HARD", 30)]
TWO = [("SOFT", 10), ("HARD", 20), ("HARD", 20)]


def race(season, rnd, location="Monza", winner=ONE, others=ONE, rain=False, **pace):
    drivers = [driver("AAA", 1, winner, pace.get("a", 0.0), pace.get("a", 0.0), "X"), driver("BBB", 2, others, pace.get("b", 0.5), 0.5, "Y")]
    return N(season=season, round=rnd, location=location, drivers=drivers, weather=N(rainfall=rain),
             derived=N(total_laps=50, red_flag=False))


def test_recent_races_say_most_about_a_cars_pace():
    was_slow = [race(2026, n, a=2.0) for n in range(1, 9)]
    pace = current_pace([*was_slow, *[race(2026, n, a=0.0) for n in range(9, 15)]], 90.0)
    assert pace["AAA"] < pace["BBB"]
    assert sum(pace.values()) == pytest.approx(0.0, abs=0.01)  # measured against the average car
    assert current_pace([], 90.0) == {}


def test_only_full_dry_races_teach_strategy():
    assert [s for _, s, _ in dry_strategies(race(2026, 1))] == ["MH", "MH"]
    assert dry_strategies(race(2026, 1, rain=True)) == []
    assert dry_strategies(race(2026, 1, winner=[("MEDIUM", 20)], others=[("INTERMEDIATE", 50)])) == []


def test_the_circuits_own_habit_outweighs_the_rest_of_the_calendar():
    history = [race(2025, n, "Elsewhere") for n in range(1, 7)] + [race(2025, 7, "Monza", TWO, TWO)]
    assert usual_plans(history, "monza", 2026.1, {})[0]["tyres"] == "SHH"
    assert usual_plans(history, "spa", 2026.1, {})[0]["tyres"] == "MH"
    plan = usual_plans(history, "monza", 2026.1, {})[0]
    assert plan["stops"] == [0.2, 0.6] and 0 < plan["share"] <= 1


def test_the_check_never_uses_the_race_it_judges():
    assert check_plans([race(2026, 1)], {}) is None  # nothing before it to learn from
    result = check_plans([race(2026, 1), race(2026, 2), race(2026, 3, winner=TWO)], {})
    assert result == {"races": 2, "same_tyres": 0.5, "winner_in_top3": 0.5, "stop_laps_off": 0.0}


def test_stops_under_a_safety_car_do_not_teach_timing():
    early = [("MEDIUM", 8), ("HARD", 42)]
    history = [race(2025, n, winner=early, others=early) for n in range(1, 6)] + [race(2025, 6), race(2025, 7)]
    assert usual_plans(history, "monza", 2026.1, {})[0]["stops"] == [0.16]
    behind_safety_car = {(2025, n): {7, 8, 9} for n in range(1, 6)}
    assert usual_plans(history, "monza", 2026.1, behind_safety_car)[0]["stops"] == [0.4]

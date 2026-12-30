from datetime import date

from f1data.export import Publisher
from f1data.models import RaceIndex, RaceIndexEntry
from f1data.practice import load, path_for, refresh_practice, session_gaps, weekend_pace
from f1data.predict import evaluate as ev
from f1data.predict.report import factors_for
from f1data.predict.state import PRace, PStarter, Tracker
from f1data.ratings.evaluate import START
from f1data.sources.tracinginsights import parse_laps

from tests.predict_helpers import simulate_races


def session(times):
    return {code: parse_laps({"lap": [1], "time": [t]}) for code, t in times.items()}


def field(base=90.0):
    return {f"D{i:02d}": base + i * 0.09 for i in range(12)}


def lap(time, sectors=(30.0, 30.0, 30.0), **extra):
    return {"lap": [1], "time": [time], "s1": [sectors[0]], "s2": [sectors[1]], "s3": [sectors[2]], **extra}


def test_a_drivers_best_session_counts_and_thin_sessions_are_ignored():
    slow_day = field(100.0) | {"D05": 100.0}  # quickest in the second session
    thin = {"D11": 50.0, "D10": 60.0}
    pace = weekend_pace([session(field()), session(slow_day), session(thin)], {})
    assert pace.one_lap["D00"] == 0.0 and pace.one_lap["D05"] == 0.0
    assert pace.one_lap["D11"] > pace.one_lap["D01"] > 0
    assert pace.last["D05"] == 0.0 and pace.last["D01"] > 0  # the last session that says something


def test_the_best_sectors_count_even_when_no_single_lap_had_them_all():
    laps = {code: parse_laps(lap(90.0 + i, (30, 30, 30 + i))) for i, code in enumerate(field())}
    laps["D05"] = parse_laps({"lap": [1, 2], "time": [92.0, 92.0], "s1": [29.0, 33.0], "s2": [33.0, 29.0], "s3": [30, 30]})
    gaps = session_gaps(laps, sectors=True)
    assert gaps["D05"] == 0.0 and gaps["D00"] > 0  # 88.0 put together against a real 90.0
    assert session_gaps(laps, sectors=False)["D05"] > 0


def test_sprint_qualifying_beats_practice():
    sprint = session(field() | {"D07": 80.0})
    assert weekend_pace([session(field())], sprint).one_lap["D07"] == 0.0
    assert weekend_pace([session(field())], sprint).last["D07"] > 0


def test_practice_features_favour_the_quicker_driver_and_are_neutral_when_unknown():
    starters = tuple(
        PStarter(c, c, team, team, None, None, None, False, None, None, gap)
        for c, team, gap in (("AAA", "X", 0.0), ("BBB", "X", 1.0), ("CCC", "Y", None), ("DDD", "Y", 2.0))
    )
    feats = {f.code: f for f in Tracker(START).features(starters, grid_known=False)}
    assert feats["AAA"].one_lap > feats["BBB"].one_lap > feats["DDD"].one_lap
    assert feats["CCC"].one_lap == 0.0


def test_points_count_this_season_only_and_qualifying_form_is_remembered():
    def race(season, rows):
        return PRace(season, 1, "GP", f"{season}-03-01", tuple(
            PStarter(c, c, "T", "T", None, 1, place, True, None, gap, None, None, pts) for c, place, gap, pts in rows))

    tracker = Tracker(START)
    tracker.start_season(2026)
    first = race(2026, [("AAA", 1, 0.0, 25.0), ("BBB", 2, 0.8, 18.0)])
    assert all(f.points == 0.0 for f in tracker.features(first.starters, grid_known=False))
    tracker.learn(first)
    a, b = tracker.features(first.starters, grid_known=False)
    assert a.points > b.points and a.quali_form > b.quali_form
    tracker.start_season(2027)
    a, b = tracker.features(first.starters, grid_known=False)
    assert a.points == b.points == 0.0 and a.quali_form > b.quali_form


def test_factors_are_relative_to_the_average_driver():
    races, *_ = simulate_races(seasons=(2020,), rounds=3)
    tracker = Tracker(START)
    for race in races:
        tracker.learn(race)
    feats = tracker.features(races[-1].starters, grid_known=False)
    out = factors_for(ev.PRE, [1.0, 0.5, 0.5, 0.3, 0.3], feats)
    for i, name in enumerate(f.name for f in out[0]):
        assert abs(sum(row[i].value for row in out)) < 0.02, name


class FakeTracing:
    def __init__(self):
        self.synced = []

    def sync_year(self, season, *, refresh=False):
        self.synced.append(season)

    def practice_events(self, season):
        return {"2027-03-05": "Test Grand Prix"}

    def practice(self, season, folder):
        return [session(field())]

    def sprint_qualifying(self, season, folder):
        return {}


def test_practice_files_are_written_for_started_weekends_only(tmp_path):
    pub = Publisher(tmp_path)
    entry = {"season": 2027, "location": "x", "country": None, "data_status": "scheduled"}
    pub.publish_index(RaceIndex(season=2027, races=[
        RaceIndexEntry(round=1, event_name="Test Grand Prix", date="2027-03-07", **entry),
        RaceIndexEntry(round=2, event_name="Later Grand Prix", date="2027-04-07", **entry),
    ]))
    tracing = FakeTracing()
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 6)) == 1
    assert load(pub, 2027, 1).one_lap["D00"] == 0.0 and load(pub, 2027, 2).one_lap == {}
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 6)) == 0  # same data, nothing rewritten
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 20)) == 0
    assert tracing.synced == [2027, 2027]  # a settled season is not downloaded again
    path_for(pub, 2027, 1).write_text('{"gaps": {"D00": 0.0}}')  # written by the first version of this step
    assert load(pub, 2027, 1).one_lap == {}
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 20)) == 1  # rebuilt once


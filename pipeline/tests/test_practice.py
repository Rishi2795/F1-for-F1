from datetime import date

from f1data.export import Publisher
from f1data.models import RaceIndex, RaceIndexEntry
from f1data.practice import best_gaps, load, refresh_practice
from f1data.predict import evaluate as ev
from f1data.predict.report import factors_for
from f1data.predict.state import PStarter, Tracker
from f1data.ratings.evaluate import START
from f1data.sources.tracinginsights import parse_laps

from tests.predict_helpers import simulate_races


def session(times):
    return {code: parse_laps({"lap": [1], "time": [t]}) for code, t in times.items()}


def field(base=90.0):
    return {f"D{i:02d}": base + i * 0.09 for i in range(12)}


def test_a_drivers_best_session_counts_and_thin_sessions_are_ignored():
    slow_day = field(100.0) | {"D05": 100.0}  # quickest in the second session
    thin = {"D11": 50.0, "D10": 60.0}
    gaps = best_gaps([session(field()), session(slow_day), session(thin)])
    assert gaps["D00"] == 0.0 and gaps["D05"] == 0.0
    assert gaps["D11"] > gaps["D01"] > 0


def test_practice_features_favour_the_quicker_driver_and_are_neutral_when_unknown():
    starters = tuple(
        PStarter(c, c, team, team, None, None, None, False, None, None, gap)
        for c, team, gap in (("AAA", "X", 0.0), ("BBB", "X", 1.0), ("CCC", "Y", None), ("DDD", "Y", 2.0))
    )
    feats = {f.code: f for f in Tracker(START).features(starters, grid_known=False)}
    assert feats["AAA"].practice > feats["BBB"].practice > feats["DDD"].practice
    assert feats["CCC"].practice == 0.0
    assert feats["AAA"].team_practice == feats["BBB"].team_practice


def test_factors_are_relative_to_the_average_driver():
    races, *_ = simulate_races(seasons=(2020,), rounds=3)
    tracker = Tracker(START)
    for race in races:
        tracker.learn(race)
    feats = tracker.features(races[-1].starters, grid_known=False)
    out = factors_for(ev.PRE, [1.0, 0.5, 0.5], feats)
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


def test_practice_files_are_written_for_started_weekends_only(tmp_path):
    pub = Publisher(tmp_path)
    entry = {"season": 2027, "location": "x", "country": None, "data_status": "scheduled"}
    pub.publish_index(RaceIndex(season=2027, races=[
        RaceIndexEntry(round=1, event_name="Test Grand Prix", date="2027-03-07", **entry),
        RaceIndexEntry(round=2, event_name="Later Grand Prix", date="2027-04-07", **entry),
    ]))
    tracing = FakeTracing()
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 6)) == 1
    assert load(pub, 2027, 1)["D00"] == 0.0 and load(pub, 2027, 2) == {}
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 6)) == 0  # same data, nothing rewritten
    assert refresh_practice(pub, [2027], tracing, today=date(2027, 3, 20)) == 0
    assert tracing.synced == [2027, 2027]  # a settled season is not downloaded again


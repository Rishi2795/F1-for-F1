from datetime import UTC, datetime
from types import SimpleNamespace as N

from f1data.errors import SourceUnavailable
from f1data.export import Publisher
from f1data.models import RaceIndex, RaceIndexEntry, WeekendSession
from f1data.weather import chance_of_wet_race, load, race_hours_rain, refresh_weather

START = datetime(2027, 3, 7, 4, 0, tzinfo=UTC)
HOURS = [f"2027-03-07T{h:02d}:00" for h in range(24)]


def test_only_rain_during_the_race_counts():
    rain = [0.0] * 24
    rain[3], rain[5], rain[20] = 0.4, 1.0, 30.0
    assert race_hours_rain(HOURS, rain, START) == 1.4
    assert race_hours_rain(HOURS[:4], rain[:4], START) is None  # the forecast does not reach the race
    assert race_hours_rain(HOURS, [None] * 24, START) is None


def test_more_rain_means_a_higher_chance():
    assert chance_of_wet_race(0.0) < chance_of_wet_race(1.0) < chance_of_wet_race(9.0) < 1


class Http:
    def __init__(self, mm=1.0, fail=False):
        self.mm, self.fail, self.asked = mm, fail, []

    def get_json(self, path, params, ttl=None):
        self.asked.append(params)
        if self.fail:
            raise SourceUnavailable("down")
        return {"hourly": {"time": HOURS, "precipitation": [self.mm] * 24}}


def publisher(tmp_path):
    pub = Publisher(tmp_path)
    pub.publish_index(RaceIndex(season=2027, races=[
        RaceIndexEntry(season=2027, round=r, event_name="X", location="x", country=None, date=d, data_status="scheduled",
                       sessions=[WeekendSession(name="Race", starts=f"{d}T04:00:00Z")])
        for r, d in ((1, "2027-03-07"), (2, "2027-04-20"))
    ]))
    return pub


JOLPICA = N(schedule=lambda season, ttl=None: [N(round=1, latitude=-37.8497, longitude=144.968), N(round=2, latitude=1.0, longitude=2.0)])


def test_only_races_within_a_week_are_asked_for(tmp_path):
    pub, http, now = publisher(tmp_path), Http(), datetime(2027, 3, 4, tzinfo=UTC)
    assert refresh_weather(pub, 2027, JOLPICA, http, now) == 1
    assert len(http.asked) == 1 and http.asked[0]["latitude"] == -37.85
    assert load(pub, 2027, 1)["mm"] == 4.0 and load(pub, 2027, 2) is None
    assert refresh_weather(pub, 2027, JOLPICA, http, datetime(2027, 3, 5, tzinfo=UTC)) == 0  # same forecast, no new file
    assert refresh_weather(pub, 2027, JOLPICA, http, datetime(2027, 1, 5, tzinfo=UTC)) == 0


def test_an_outage_keeps_the_last_forecast(tmp_path):
    pub, now = publisher(tmp_path), datetime(2027, 3, 4, tzinfo=UTC)
    refresh_weather(pub, 2027, JOLPICA, Http(), now)
    assert refresh_weather(pub, 2027, JOLPICA, Http(fail=True), now) == 0
    assert load(pub, 2027, 1)["mm"] == 4.0

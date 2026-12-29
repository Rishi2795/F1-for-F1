"""The scripts the scheduled jobs lean on: is the live data fresh, and is a refresh worth publishing?"""

import importlib.util
import os
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
spec = importlib.util.spec_from_file_location("check_freshness", SCRIPTS / "check_freshness.py")
fresh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fresh)

NOW = datetime(2027, 4, 14, 12, tzinfo=UTC)
NEWS = "2027-04-14T06:30:00+00:00"


def race(day, status):
    return {"event_name": "Test Grand Prix", "date": day, "data_status": status}


def test_fresh_data_raises_nothing():
    races = [race("2027-04-04", "ok"), race("2027-04-12", "scheduled"), race("2027-05-02", "scheduled")]
    assert fresh.problems([2027, 2026], races, NEWS, NOW) == []


def test_a_race_without_a_result_a_missing_season_and_old_news_are_reported():
    assert "has no result" in fresh.problems([2027], [race("2027-04-04", "scheduled")], NEWS, NOW)[0]
    assert "no 2027 season" in fresh.problems([2026], [], NEWS, NOW)[0]
    assert "headlines" in fresh.problems([2027], [], "2027-04-01T00:00:00+00:00", NOW)[0]
    # the winter break is not a fault
    assert fresh.problems([2026], [], "2027-01-10T00:00:00+00:00", datetime(2027, 1, 10, 6, tzinfo=UTC)) == []


@pytest.fixture
def repo(tmp_path):
    def git(*args, **env):
        subprocess.run(["git", *args], cwd=tmp_path, check=True, capture_output=True, env={**os.environ, **env})

    data = tmp_path / "backend/data/published"
    (data / "seasons/2027").mkdir(parents=True)
    for name in ("news.json", "manifest.json", "seasons/2027/race_1.json"):
        (data / name).write_text("{}")

    def commit(when):
        git("init", "-q")
        git("add", "-A")
        git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x", GIT_COMMITTER_DATE=when)
        return data

    return commit


def changed(data):
    run = subprocess.run(["bash", SCRIPTS / "data_changed.sh"], cwd=data.parents[2], check=True, capture_output=True, text=True)
    return run.stdout.strip()


def test_only_real_changes_are_published_at_once(repo):
    data = repo(datetime.now(UTC).isoformat())
    assert changed(data) == "changed=false"
    (data / "news.json").write_text('{"items": 1}')
    (data / "manifest.json").write_text('{"generated_at": 1}')
    assert changed(data) == "changed=false"  # headlines alone can wait
    (data / "seasons/2027/race_2.json").write_text("{}")
    assert changed(data) == "changed=true"


def test_headlines_alone_are_published_after_a_while(repo):
    data = repo("2027-01-01T00:00:00Z" if datetime.now(UTC).year > 2027 else "2026-01-01T00:00:00Z")
    (data / "news.json").write_text('{"items": 1}')
    assert changed(data) == "changed=true"

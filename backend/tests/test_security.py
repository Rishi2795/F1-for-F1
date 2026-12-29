import gzip
import json

import pytest
from app.core.config import get_settings
from app.main import create_app
from app.middleware import RateLimiter
from fastapi.testclient import TestClient

from tests.conftest import make_settings

SITE = "https://f1-for-f1.vercel.app"


@pytest.fixture
def settings_for(monkeypatch, data_dir):
    def build(**env: str):
        for name in ("APP_ENV", "ALLOWED_ORIGINS", "TRUST_PROXY", "DOCS_ENABLED", "RENDER"):
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setenv("DATA_DIR", str(data_dir))
        for name, value in env.items():
            monkeypatch.setenv(name, value)
        get_settings.cache_clear()
        return get_settings()

    yield build
    get_settings.cache_clear()


def test_a_forgotten_setting_on_render_is_safe(settings_for):
    settings = settings_for(RENDER="true")
    assert settings.is_production and settings.trust_proxy and not settings.docs_enabled
    c = TestClient(create_app(settings))
    assert c.get("/docs").status_code == 404 and c.get("/openapi.json").status_code == 404
    assert "strict-transport-security" in c.get("/api/seasons").headers
    assert c.get("/api/seasons", headers={"Origin": SITE}).headers["access-control-allow-origin"] == SITE
    for origin in ("https://some-other-project.vercel.app", "http://localhost:5173", f"{SITE}.evil.example", "null"):
        assert "access-control-allow-origin" not in c.get("/api/seasons", headers={"Origin": origin}).headers, origin


def test_a_laptop_stays_in_development_mode(settings_for):
    settings = settings_for()
    assert not settings.is_production and not settings.trust_proxy
    assert "http://localhost:5173" in settings.allowed_origins


def test_only_reading_is_possible(client):
    for method in ("post", "put", "patch", "delete"):
        assert getattr(client, method)("/api/seasons").status_code == 405


def codes(data_dir, headers: list[dict[str, str]]) -> list[int]:
    c = TestClient(create_app(make_settings(data_dir, rate_limit_per_minute=1, trust_proxy=True)))
    return [c.get("/api/seasons", headers=h).status_code for h in headers]


def test_visitors_are_told_apart_behind_cloudflare_and_render(data_dir):
    # Render's own address is last in X-Forwarded-For and the same for everyone
    a, b = ({"CF-Connecting-IP": ip, "X-Forwarded-For": f"{ip}, 172.70.1.1, 10.0.0.1"} for ip in ("8.8.8.8", "9.9.9.9"))
    assert codes(data_dir, [a, b, a, b]) == [200, 200, 429, 429]


def test_a_visitor_cannot_dodge_the_limit_with_a_made_up_address(data_dir):
    forged = [{"X-Forwarded-For": f"1.2.3.{n}, 8.8.8.8, 10.0.0.1"} for n in (1, 2)]
    assert codes(data_dir, forged) == [200, 429]
    assert codes(data_dir, [{"CF-Connecting-IP": "8.8.8.8", "X-Forwarded-For": f"1.2.3.{n}"} for n in (1, 2)]) == [200, 429]


def test_one_ipv6_household_is_one_client(data_dir):
    assert codes(data_dir, [{"CF-Connecting-IP": f"2606:4700:1:1::{n}"} for n in (1, 2)]) == [200, 429]
    assert codes(data_dir, [{"CF-Connecting-IP": f"2606:4700:1:{n}::1"} for n in (1, 2)]) == [200, 200]


def test_heavy_files_use_up_the_limit_faster_and_say_when_to_retry(data_dir):
    c = TestClient(create_app(make_settings(data_dir, rate_limit_per_minute=20)))
    path = "/api/seasons/2024/races/1/replay"
    answers = [c.get(path, headers={"Origin": "http://localhost:5173"}) for _ in range(3)]
    assert [a.status_code for a in answers] == [404, 404, 429]
    assert 1 <= int(answers[2].headers["retry-after"]) <= 60 and answers[2].headers["cache-control"] == "no-store"
    assert answers[2].headers["access-control-allow-origin"] == "http://localhost:5173"  # the site can read the answer


def test_the_limiter_forgives_after_a_minute_and_its_memory_is_bounded():
    limiter = RateLimiter(2, max_clients=3)
    assert [limiter.check("a", now=t) for t in (0, 1)] == [None, None]
    assert limiter.check("a", now=2) == 58
    assert limiter.check("a", now=60.5) is None
    for n in range(50):
        limiter.check(f"client-{n}", now=61)
    assert len(limiter._hits) == 3


def test_large_answers_are_compressed_once_and_stay_correct(data_dir):
    big = {"season": 2024, "drivers": ["x" * 50] * 100}
    (data_dir / "seasons" / "2024" / "race_1.json").write_text(json.dumps(big))
    app = create_app(make_settings(data_dir))
    c = TestClient(app)
    answer = c.get("/api/seasons/2024/races/1", headers={"Accept-Encoding": "gzip"})
    assert answer.headers["content-encoding"] == "gzip" and answer.json() == big
    assert int(answer.headers["content-length"]) < 1000
    blob = app.state.store.get("seasons", "2024", "race_1.json")
    assert blob.gzipped is blob.gzipped and json.loads(gzip.decompress(blob.gzipped)) == big
    plain = c.get("/api/seasons/2024/races/1", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in plain.headers and plain.json() == big

from types import SimpleNamespace

from f1data.predict.rewind import _score, best_podium


def test_the_game_scores_places_like_the_site_does():
    podium = ["VER", "NOR", "LEC"]
    assert _score(["VER", "NOR", "LEC"], podium) == 9
    assert _score(["NOR", "VER", "HAM"], podium) == 2
    assert _score(["RUS", "HAM", "PIA"], podium) == 0


def test_the_model_picks_the_podium_that_scores_most_on_average():
    picks, win, top3 = best_podium([3.0, 2.0, 1.0, -2.0, -3.0], [0.0] * 5, seed=1)
    assert picks == [0, 1, 2]
    assert abs(sum(win) - 1) < 1e-9 and abs(sum(top3) - 3) < 1e-9
    # the quickest car that nearly always breaks down is no podium pick
    assert 0 not in best_podium([3.0, 2.0, 1.0, 0.5, -3.0], [0.97, 0, 0, 0, 0], seed=1)[0]


def test_no_result_reaches_the_published_file(monkeypatch):
    from f1data.predict import evaluate as ev
    from f1data.predict.rewind import build_rewind
    from f1data.predict.state import PRace, PStarter

    def race(rnd, order):
        grid = ["A", "B", "C", "D"]
        return PRace(2024, rnd, f"Race {rnd}", "2024-01-01", tuple(PStarter(c, c, c, c, None, grid.index(c) + 1, order.index(c) + 1, c != "D", None) for c in grid))

    first, second = race(1, ["B", "A", "C", "D"]), race(2, ["C", "B", "A", "D"])
    monkeypatch.setattr(ev, "expanding_groups", lambda tl, variant: [([SimpleNamespace(race=second)], [1.0])])
    monkeypatch.setattr(ev, "strengths", lambda s, variant, w: ([4.0, 3.0, 2.0, 1.0], [0.0] * 4))
    doc = build_rewind(SimpleNamespace(load_standings=lambda season: None), SimpleNamespace(races=[first, second]))
    (shown,) = doc.races
    assert {d.code: d.form for d in shown.drivers} == {"A": [2], "B": [1], "C": [3], "D": [0]}  # only the race before, never this one
    assert "finish" not in doc.model_dump_json() and "result" not in doc.model_dump_json()
    assert shown.model == ["A", "B", "C"] and doc.model_average == doc.grid_average == 3 * 1 + 2  # B right, A and C swapped

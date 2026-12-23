import json
from collections import Counter
from dataclasses import replace
from datetime import date, timedelta

import pytest

from pipeline.categories import Category, Span, load_all
from pipeline.roster import load_roster
from pipeline.schedule import approve, build, freeze_cell, publishable, schedule

START = date(2027, 1, 4)
VIEWS = {iso: 1000 + 37 * n for n, iso in enumerate(load_roster())}


@pytest.fixture(scope="module")
def cats():
    return load_all()


@pytest.fixture(scope="module")
def days(cats):
    return schedule(cats, START, 60, seed=1)


def test_sixty_days(days):
    assert len(days) == 60


def test_no_category_twice_within_4_days(days):
    for i, b in enumerate(days):
        for later in days[i + 1:i + 4]:
            assert not set(b.rows + b.cols) & set(later.rows + later.cols)


def test_no_headline_twice_within_10_days(days):
    for i, b in enumerate(days):
        assert b.headline not in [x.headline for x in days[i + 1:i + 10]]


def test_no_pair_twice_within_60_days(days):
    pairs = Counter(frozenset((r, c)) for b in days for r in b.rows for c in b.cols)
    assert max(pairs.values()) == 1


def test_every_headline_turns_up(cats, days):
    # More than 30 headlines cannot each appear twice in 60 days.
    heads = Counter(b.headline for b in days)
    assert set(heads) == {c.id for c in cats.values() if c.headline}
    assert max(heads.values()) - min(heads.values()) <= 1


def test_same_seed_same_schedule(cats, days):
    assert schedule(cats, START, 10, seed=1) == schedule(cats, START, 10, seed=1)


def test_build_freezes_everything_a_player_needs(cats, tmp_path):
    path = tmp_path / "boards.json"
    build(cats, VIEWS, START, 3, seed=1, path=path)
    boards = json.loads(path.read_text())
    assert [b["id"] for b in boards] == [1, 2, 3]
    assert [b["date"] for b in boards] == ["2027-01-04", "2027-01-05", "2027-01-06"]
    b = boards[0]
    assert len(b["rows"]) == len(b["cols"]) == 3 and len(b["cells"]) == 9
    assert set(b["rows"][0]) == {"id", "label", "rule", "source"}
    for cell in b["cells"]:
        assert set(cell) == {"yes", "contested", "unknown"}
        assert len(cell["yes"]) >= 3
        priors = [*cell["yes"].values(), *(c["prior"] for c in cell["contested"].values())]
        assert sum(priors) == pytest.approx(1, abs=1e-4)
        assert not set(cell["yes"]) & (set(cell["contested"]) | set(cell["unknown"]))
    assert b["approved"] is False


def test_rebuilding_never_changes_an_existing_board(cats, tmp_path):
    path = tmp_path / "boards.json"
    build(cats, VIEWS, START, 3, seed=1, path=path)
    before = json.loads(path.read_text())
    edited = {i: replace(c, label=c.label + " (edited)",
                         members=c.members[2:] + (Span("NR", date.min, date.max),))
              for i, c in cats.items()}
    build(cats | {"brics": edited["brics"], "in-asia": edited["in-asia"]},
          {k: 1 for k in VIEWS}, START, 5, seed=99, path=path)
    after = json.loads(path.read_text())
    assert after[:3] == before
    assert len(after) == 5


def test_new_days_respect_the_boards_already_published(cats, tmp_path):
    path = tmp_path / "boards.json"
    build(cats, VIEWS, START, 6, seed=1, path=path)
    build(cats, VIEWS, START, 12, seed=2, path=path)
    boards = json.loads(path.read_text())
    ids = [{c["id"] for c in b["rows"] + b["cols"]} for b in boards]
    for i in range(12):
        for later in ids[i + 1:i + 4]:
            assert not ids[i] & later


def test_only_approved_boards_ship(cats, tmp_path):
    path = tmp_path / "boards.json"
    build(cats, VIEWS, START, 3, seed=1, path=path)
    assert publishable(path) == []
    approve(2, path)
    assert [b["id"] for b in publishable(path)] == [2]
    with pytest.raises(KeyError):
        approve(99, path)


def test_contested_cells_carry_their_note(cats, tmp_path):
    path = tmp_path / "boards.json"
    build(cats, VIEWS, START, 40, seed=1, path=path)
    notes = [x["note"] for b in json.loads(path.read_text()) for c in b["cells"]
             for x in c["contested"].values()]
    assert notes and all(isinstance(n, str) and n for n in notes)


def test_a_no_beats_missing_data():
    source = {"name": "S", "url": "u", "licence": "l", "accessed": START}

    def cat(cid, yes, contested=(), unknown=()):
        return Category(cid, cid, "bloc", False, "r", source, START,
                        tuple(Span(i, date.min, date.max) for i in yes),
                        tuple(Span(i, date.min, date.max, f"{cid} note") for i in contested),
                        frozenset(unknown))

    a = cat("a", ["FR", "DE", "PL"], contested=["IT", "ES"], unknown=["US"])
    b = cat("b", ["FR", "DE", "US", "IT"], contested=["ES"], unknown=["PL", "CN"])
    cell = freeze_cell(a, b, START, VIEWS)
    assert set(cell["yes"]) == {"FR", "DE"}
    assert cell["contested"]["IT"]["note"] == "a note"
    assert cell["contested"]["ES"]["note"] == "a note b note"
    assert cell["unknown"] == ["PL", "US"]  # China is a plain no: a rules it out

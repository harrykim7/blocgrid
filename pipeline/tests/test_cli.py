import json
from datetime import date

import pytest

from pipeline.categories import load_all
from pipeline.cli import main
from pipeline.roster import load_roster
from pipeline.schedule import build


def test_check_lists_every_category(capsys):
    assert main(["check"], today=date(2026, 12, 23)) == 0
    out = capsys.readouterr().out
    assert "brics" in out and "10 yes" in out
    assert "contested: Saudi Arabia" in out
    assert "review by 2027-06-30" in out
    assert "107 categories" in out


def test_check_flags_categories_past_review(capsys):
    main(["check"], today=date(2027, 7, 1))
    assert "OVERDUE" in capsys.readouterr().out


@pytest.fixture
def boards_file(tmp_path):
    path = tmp_path / "boards.json"
    views = {iso: 1000 + n for n, iso in enumerate(load_roster())}
    build(load_all(), views, date(2027, 1, 4), 3, seed=1, path=path)
    return path


def test_preview_shows_counts_and_examples(boards_file, capsys):
    assert main(["preview", "--days", "2"], boards=boards_file) == 0
    out = capsys.readouterr().out
    board = json.loads(boards_file.read_text())[0]
    assert "Board 1 · 2027-01-04 · draft" in out and "Board 2" in out
    assert "Board 3" not in out
    assert board["rows"][0]["label"] in out
    first = board["cells"][0]["yes"]
    assert f"{len(first)}: {load_roster()[next(iter(first))].name}" in out


def test_blank_preview_hides_answers(boards_file, capsys):
    main(["preview", "--days", "1", "--blank"], boards=boards_file)
    out = capsys.readouterr().out
    board = json.loads(boards_file.read_text())[0]
    assert board["cols"][2]["label"] in out and board["cols"][2]["rule"] in out
    names = {load_roster()[i].name for c in board["cells"] for i in c["yes"]}
    rules = " ".join(c["rule"] + c["label"] for c in board["rows"] + board["cols"])
    assert not [n for n in names if n in out and n not in rules]


def test_approve(boards_file, capsys):
    assert main(["approve", "2"], boards=boards_file) == 0
    assert [b["approved"] for b in json.loads(boards_file.read_text())] == [False, True, False]
    assert main(["approve", "99"], boards=boards_file) == 1
    assert "no board 99" in capsys.readouterr().err


def test_full_preview_can_referee_a_paper_game(boards_file, capsys):
    boards = json.loads(boards_file.read_text())
    boards[0]["cells"][0]["contested"] = {"XK": {"note": "Disputed because of X.", "prior": 0.1}}
    boards[0]["cells"][0]["unknown"] = ["VA"]
    boards_file.write_text(json.dumps(boards))
    assert main(["preview", "--days", "1", "--full"], boards=boards_file) == 0
    out = capsys.readouterr().out
    names = {i: c.name for i, c in load_roster().items()}
    for r in range(3):
        for c in range(3):
            assert f"{boards[0]['rows'][r]['label']} × {boards[0]['cols'][c]['label']}" in out
    for cell in boards[0]["cells"]:
        assert ", ".join(sorted(names[i] for i in cell["yes"])) in out
    assert "Contested: Kosovo (Disputed because of X.)" in out
    assert "No data: Vatican City" in out

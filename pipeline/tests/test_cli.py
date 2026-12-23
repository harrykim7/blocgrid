from datetime import date

from pipeline.cli import main


def test_check_lists_every_category(capsys):
    assert main(["check"], today=date(2026, 12, 23)) == 0
    out = capsys.readouterr().out
    assert "brics" in out and "10 yes" in out
    assert "contested: Saudi Arabia" in out
    assert "review by 2027-06-30" in out
    assert "59 categories" in out


def test_check_flags_categories_past_review(capsys):
    main(["check"], today=date(2027, 7, 1))
    assert "OVERDUE" in capsys.readouterr().out

import pytest

from pipeline.derive import closest, derive_threshold, derive_top_n
from pipeline.roster import load_roster

ROWS = [{"iso": "FR", "v": 2.4}, {"iso": "DE", "v": 2.5},
        {"iso": "PL", "v": 2.6}, {"iso": "IT", "v": None}]


def test_threshold_is_strict_and_missing_is_unknown():
    s = derive_threshold(ROWS, "v", ">", 2.5)
    assert (s["FR"], s["DE"], s["PL"]) == ("no", "no", "yes")
    assert s["IT"] == s["US"] == "unknown"
    assert set(s) == set(load_roster())


def test_threshold_equality():
    rows = [{"iso": "FR", "v": "LIC"}, {"iso": "DE", "v": "HIC"}]
    s = derive_threshold(rows, "v", "==", "LIC")
    assert (s["FR"], s["DE"], s["PL"]) == ("yes", "no", "unknown")


def test_top_n():
    s = derive_top_n(ROWS, "v", 2)
    assert (s["PL"], s["DE"], s["FR"]) == ("yes", "yes", "no")
    assert s["IT"] == s["US"] == "unknown"


def test_top_n_refuses_a_tie_at_the_cut():
    rows = [{"iso": "FR", "v": 3}, {"iso": "DE", "v": 2}, {"iso": "PL", "v": 2}]
    with pytest.raises(ValueError, match="tie"):
        derive_top_n(rows, "v", 2)


def test_duplicate_and_unknown_codes_are_errors():
    with pytest.raises(ValueError, match="twice"):
        derive_threshold(ROWS + [{"iso": "FR", "v": 9}], "v", ">", 1)
    with pytest.raises(ValueError, match="roster"):
        derive_threshold([{"iso": "ZZ", "v": 9}], "v", ">", 1)


def test_closest_lists_near_misses_first():
    assert [i for i, _ in closest(ROWS, "v", 2.45, 2)] == ["DE", "FR"]

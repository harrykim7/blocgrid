import json

import pytest

from pipeline.fame import cell_prior, load_views, wiki_title
from pipeline.roster import load_roster


def test_prior_sums_to_one():
    p = cell_prior({"FR", "DE", "PL"}, {"FR": 900, "DE": 500, "PL": 20, "NR": 3})
    assert sum(p.values()) == pytest.approx(1)
    assert set(p) == {"FR", "DE", "PL"}


def test_prior_damps_views():
    p = cell_prior({"FR", "PL"}, {"FR": 160_000, "PL": 10_000})
    assert p["FR"] == pytest.approx(0.889, abs=0.001)
    assert p["PL"] == pytest.approx(0.111, abs=0.001)


def test_country_without_views_gets_the_lowest_count_not_zero():
    views = {"FR": 160_000, "NR": 10_000}
    assert cell_prior({"FR", "TV"}, views) == {
        "FR": pytest.approx(0.889, abs=0.001), "TV": pytest.approx(0.111, abs=0.001)}
    zero = cell_prior({"FR", "TV"}, views | {"TV": 0})
    assert zero["TV"] == pytest.approx(0.111, abs=0.001)


def test_titles_that_would_hit_the_wrong_article():
    assert wiki_title("GE") == "Georgia (country)"
    assert wiki_title("IE") == "Republic of Ireland"
    assert wiki_title("FM") == "Federated States of Micronesia"
    assert wiki_title("JO") == "Jordan"
    assert len({wiki_title(i) for i in load_roster()}) == 197


def test_titles_are_articles_not_redirects():
    # Wikimedia counts a redirect apart from the article, at a sliver of its views.
    assert wiki_title("BS") == "The Bahamas"
    assert wiki_title("CZ") == "Czech Republic"
    assert wiki_title("GM") == "The Gambia"


def test_a_half_finished_download_is_refused(tmp_path):
    path = tmp_path / "views.json"
    views = {iso: 100 for iso in load_roster()}
    path.write_text(json.dumps(views))
    assert load_views(path) == views
    del views["FR"]
    path.write_text(json.dumps(views))
    with pytest.raises(ValueError, match="1 countries.*FR"):
        load_views(path)

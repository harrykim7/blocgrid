"""One line per launch category: its size and two easy-to-miss cases.

Sizes and cases come from each category's source page on 23 December 2026.
Where a body counts members outside the 197-country roster, the comment says so.
"""
from datetime import date

import pytest

from pipeline.categories import load_all, members, state

TODAY = date(2026, 12, 23)

FACTS = [
    # id, members, in, out
    ("nato", 32, "SE", "AT"),
    ("eu", 27, "HR", "GB"),
    ("eurozone", 21, "BG", "ME"),  # Bulgaria joined 1 January 2026
    ("brics", 10, "ID", "TR"),  # 11 on the official list, Saudi Arabia contested
    ("sco", 10, "BY", "MN"),
    ("asean", 11, "TL", "PG"),
    ("g20", 18, "AR", "ES"),  # 19 countries, South Africa contested
    ("opec", 11, "GQ", "AE"),
    ("arab-league", 22, "KM", "IR"),
    ("african-union", 54, "MA", "YE"),  # 55 with the Sahrawi Republic
    ("oecd", 38, "CR", "BR"),
    ("commonwealth", 56, "RW", "IE"),
    ("icc-party", 124, "PS", "PH"),  # 125 with the Cook Islands
    ("icc-nonparty", 73, "BI", "AM"),
    ("tpnw-party", 73, "VA", "BR"),  # 75 with the Cook Islands and Niue
    ("ctbt-not-ratified", 20, "RU", "GB"),
    ("mine-ban-nonparty", 37, "PL", "LB"),
    ("ccm-party", 110, "GB", "LT"),  # 112 with the Cook Islands and Niue
    ("unclos-nonparty", 28, "TR", "KH"),
    ("unsc-now", 15, "LV", "KR"),
    ("unsc-regular", 28, "PA", "TR"),
    ("unsc-never", 59, "IL", "CU"),
    ("unga-es11-1", 52, "MA", "RS"),
    ("peacekeeping-top-20", 20, "UY", "FR"),
    ("nuclear-armed", 9, "IL", "IR"),
    ("mnna", 21, "PE", "AF"),
    ("no-army", 20, "PA", "MT"),
    ("conflict-2025", 34, "TH", "TR"),
    ("military-over-2.5", 36, "NA", "FR"),
    ("military-top-20", 20, "DZ", "BR"),
    ("liberal-democracy", 31, "SC", "PT"),
    ("electoral-autocracy", 54, "RU", "CN"),
    ("closed-autocracy", 33, "MA", "RU"),
    ("monarchy", 43, "LS", "BB"),
    ("coup-since-2000", 21, "HN", "TR"),
    ("recognises-taiwan", 12, "PY", "HN"),
    ("palestine-not-recognised", 37, "PA", "FR"),
    ("un-sanctions", 13, "LB", "ML"),
    ("former-soviet", 15, "RU", "MN"),
    ("former-british", 60, "US", "ET"),
    ("former-french", 27, "VU", "TH"),
    ("independent-since-1990", 24, "TL", "FM"),
    ("un-founder", 49, "LR", "SE"),
    ("nam", 120, "SS", "CL"),
    ("imf-programme", 25, "BB", "KE"),
    ("low-income", 25, "SY", "ZM"),
    ("gdp-top-20", 20, "CH", "PL"),
    ("fuel-exporter", 24, "NO", "US"),
    ("landlocked", 45, "LA", "GE"),
    ("no-land-borders", 40, "LK", "HT"),
    ("five-neighbours", 59, "CI", "MY"),
    ("borders-russia-china", 25, "LT", "KR"),
    ("in-asia", 49, "CY", "EG"),
    ("in-africa", 54, "MU", "YE"),
    ("in-americas", 35, "SR", "FM"),
    ("in-europe", 45, "RU", "TR"),
    # Added after the first release.
    ("g7", 7, "IT", "ES"),
    ("gcc", 6, "OM", "YE"),
    ("mercosur", 5, "BO", "CL"),  # Venezuela suspended
    ("ecowas", 12, "GN", "ML"),  # Mali, Burkina Faso and Niger left in 2025
    ("sadc", 16, "KM", "UG"),
    ("eac", 8, "SO", "ET"),
    ("caricom", 14, "HT", "DO"),  # 15 with Montserrat
    ("pacific-islands-forum", 14, "AU", "TL"),  # 18 with four territories
    ("apec", 20, "PE", "IN"),  # 21 with Hong Kong
    ("cptpp", 12, "GB", "KR"),
    ("cis", 9, "MD", "GE"),
    ("council-of-europe", 46, "AZ", "RU"),
    ("oic", 57, "GY", "ET"),
    ("francophonie", 53, "GR", "DZ"),
    ("schengen", 29, "BG", "IE"),
    ("artemis-accords", 79, "RS", "CN"),
    ("wto-nonmember", 34, "DZ", "KM"),
    ("att-party", 117, "GB", "US"),  # 118 with Niue
    ("refugee-nonparty", 48, "IN", "TR"),
    ("genocide-nonparty", 43, "JP", "US"),
    ("death-penalty-treaty", 92, "MZ", "US"),
    ("death-penalty", 77, "JP", "BR"),
    ("same-sex-marriage", 38, "TH", "IT"),
    ("drives-on-left", 54, "TH", "MM"),
    ("nuclear-power", 32, "AM", "DE"),
    ("federation", 26, "NP", "CN"),
    ("olympic-host", 22, "BE", "PT"),
    ("world-cup-host", 19, "CL", "PT"),
    ("female-leader", 88, "PK", "US"),
    ("english-official", 56, "RW", "IL"),
    ("french-official", 26, "VU", "DZ"),
    ("spanish-official", 20, "GQ", "PH"),
    ("arabic-official", 22, "TD", "IR"),
    ("portuguese-official", 9, "GQ", "UY"),
    ("population-over-100m", 16, "CD", "IR"),
    ("population-under-1m", 37, "FJ", "CY"),
    ("population-shrinking", 39, "TH", "DE"),
    ("life-expectancy-over-80", 40, "CR", "US"),
    ("fertility-over-4", 25, "ZM", "ET"),
    ("women-in-parliament", 29, "RW", "DE"),
    ("forest-over-half", 52, "BO", "EC"),
    ("remittances-over-10", 23, "EG", "PK"),
    ("gdp-per-person-over-50k", 23, "AE", "NZ"),
    ("refugee-host", 18, "TD", "US"),
    ("largest-20", 20, "TD", "NE"),
]


@pytest.fixture(scope="module")
def cats():
    return load_all()


@pytest.mark.parametrize("cid,size,inside,outside", FACTS, ids=[f[0] for f in FACTS])
def test_fact(cats, cid, size, inside, outside):
    assert len(members(cats[cid], TODAY)) == size
    assert state(cats[cid], inside, TODAY) == "yes"
    assert state(cats[cid], outside, TODAY) in ("no", "contested")


def test_every_playable_category_has_a_fact(cats):
    assert {f[0] for f in FACTS} == {i for i, c in cats.items() if c.playable}


def test_base_lists_are_not_playable(cats):
    assert {i for i, c in cats.items() if not c.playable} == {
        "ctbt-ratified", "mine-ban-party", "unclos-party", "refugee-party",
        "genocide-party", "wto-member"}


def test_security_council_changes_on_1_january(cats):
    now, never = cats["unsc-now"], cats["unsc-never"]
    assert state(now, "KG", date(2026, 12, 31)) == "no"
    assert state(now, "KG", date(2027, 1, 1)) == "yes"
    assert state(now, "DK", date(2027, 1, 1)) == "no"
    assert state(never, "KG", date(2026, 12, 31)) == "yes"
    assert state(never, "KG", date(2027, 1, 1)) == "no"
    assert len(members(now, date(2027, 1, 1))) == 15


def test_known_disputes_are_contested(cats):
    for cid, iso in [("g20", "ZA"), ("mnna", "TW"), ("un-sanctions", "IR"),
                     ("conflict-2025", "PS"), ("independent-since-1990", "EE"),
                     ("in-europe", "CY"), ("former-british", "EG")]:
        assert state(cats[cid], iso, TODAY) == "contested", (cid, iso)


def test_missing_data_is_unknown_not_no(cats):
    assert state(cats["military-top-20"], "AE", TODAY) == "unknown"
    assert state(cats["gdp-top-20"], "TW", TODAY) == "unknown"
    assert state(cats["imf-programme"], "EG", TODAY) == "unknown"

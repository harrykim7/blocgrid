from datetime import date

import pytest

from pipeline.categories import (CategoryError, load_all, load_category,
                                 members, note, state)
from pipeline.roster import ROOT

TODAY = date(2026, 12, 23)


def load(cid):
    return load_category(ROOT / f"data/categories/{cid}.yaml")


def test_uae_leaves_opec():
    c = load("opec")
    assert state(c, "AE", date(2026, 4, 30)) == "yes"
    assert state(c, "AE", date(2026, 5, 1)) == "no"
    assert len(members(c, TODAY)) == 11


def test_icc_notice_is_not_exit():
    c = load("icc-party")
    assert all(state(c, i, TODAY) == "yes" for i in ["HU", "BF", "ML", "NE", "VE", "TD"])
    # The UN counts 125 parties. One is the Cook Islands, outside the roster.
    assert len(members(c, TODAY)) == 124
    assert state(c, "NE", date(2027, 6, 30)) == "no"


def test_icc_complement_covers_everyone_else():
    c = load("icc-nonparty")
    assert len(members(c, TODAY)) == 197 - 124
    assert state(c, "US", TODAY) == "yes"
    assert state(c, "FR", TODAY) == "no"


def test_contested_survives_complement():
    assert state(load("brics"), "SA", TODAY) == "contested"
    assert state(load("mine-ban-nonparty"), "UA", TODAY) == "contested"
    assert note(load("mine-ban-nonparty"), "UA", TODAY)


def test_finland_mine_ban():
    c = load("mine-ban-nonparty")
    assert state(c, "FI", date(2026, 1, 9)) == "no"
    assert state(c, "FI", date(2026, 1, 10)) == "yes"


GOOD = """
id: demo
label: Demo
family: bloc
headline: false
rule: A rule.
source: {name: S, url: "https://example.org", licence: "facts", accessed: 2026-12-23}
review_by: 2027-06-30
members:
  - {iso: NO, from: 2000-01-01, to: 2010-01-01}
  - {iso: NO, from: 2010-01-01}
  - SE
contested:
  - {iso: DK, from: 2005-01-01, note: "Disputed."}
unknown: [FI]
"""


def write(tmp_path, text, name="demo"):
    p = tmp_path / f"{name}.yaml"
    p.write_text(text)
    return p


def test_four_states_and_norway_is_not_false(tmp_path):
    c = load_category(write(tmp_path, GOOD))
    got = {i: state(c, i, TODAY) for i in ["NO", "SE", "DK", "FI", "FR"]}
    assert got == {"NO": "yes", "SE": "yes", "DK": "contested",
                   "FI": "unknown", "FR": "no"}
    assert state(c, "NO", date(1999, 12, 31)) == "no"
    assert state(c, "DK", date(2004, 1, 1)) == "no"
    assert members(c, TODAY) == {"NO", "SE"}


def test_complement_swaps_only_yes_and_no(tmp_path):
    write(tmp_path, GOOD)
    text = GOOD.split("members:")[0].replace("id: demo", "id: anti")
    c = load_category(write(tmp_path, text + "complement_of: demo\n", "anti"))
    got = {i: state(c, i, TODAY) for i in ["NO", "DK", "FI", "FR"]}
    assert got == {"NO": "no", "DK": "contested", "FI": "unknown", "FR": "yes"}


@pytest.mark.parametrize("old,new", [
    ("source:", "sauce:"),
    ("rule: A rule.", ""),
    ("review_by: 2027-06-30", ""),
    ("review_by: 2027-06-30", "review_by: soon"),
    ("accessed: 2026-12-23", "acc: 1"),
    ('url: "https://example.org"', 'url: ""'),
    ("  - SE", "  - ZZ"),
    ("unknown: [FI]", "unknown: [ZZ]"),
    ("to: 2010-01-01}", "to: 1999-01-01}"),
    ("to: 2010-01-01}", "to: 2011-01-01}"),
    ("unknown: [FI]", "unknown: [SE]"),
    (', note: "Disputed."', ""),
    ("id: demo", "id: other"),
    ("family: bloc", "family: nonsense"),
    ("unknown: [FI]", "unknown: [FI]\ncomplement_of: demo"),
    ("members:", "membres:"),
])
def test_bad_files_raise_and_name_the_file(tmp_path, old, new):
    assert old in GOOD
    p = write(tmp_path, GOOD.replace(old, new, 1))
    with pytest.raises(CategoryError, match="demo.yaml"):
        load_category(p)


def test_load_all_reads_every_file():
    cats = load_all()
    assert {"opec", "icc-party", "icc-nonparty", "brics",
            "mine-ban-nonparty"} <= set(cats)

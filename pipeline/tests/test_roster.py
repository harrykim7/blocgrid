import json

import pytest

from pipeline.roster import load_roster, resolve, write_countries


def test_size():
    r = load_roster()
    assert len(r) == 197
    assert {"VA", "PS", "XK", "TW"} <= set(r)


@pytest.mark.parametrize("text,iso", [
    ("Burma", "MM"), ("Ivory Coast", "CI"), ("cote d'ivoire", "CI"),
    ("Turkey", "TR"), ("Türkiye", "TR"), ("DRC", "CD"), ("Holland", "NL"),
    ("Swaziland", "SZ"), ("South Korea", "KR"), ("UAE", "AE"), ("UK", "GB"),
    ("Republic of the Congo", "CG"), ("DR Congo", "CD"), ("North Korea", "KP"),
    ("Cape Verde", "CV"), ("Czech Republic", "CZ"), ("East Timor", "TL"),
    ("Vatican", "VA"), ("Holy See", "VA"), ("USA", "US"), ("America", "US"),
    ("Macedonia", "MK"), ("St Lucia", "LC"), ("Saint Lucia", "LC"),
    ("Bosnia", "BA"), ("  GUINEA-bissau ", "GW"), ("Guinea", "GN"),
    ("Dominica", "DM"), ("Republic of China", "TW"), ("China", "CN"),
    ("Republic of Ireland", "IE"), ("Micronesia", "FM"), ("The Gambia", "GM")])
def test_alias(text, iso):
    assert resolve(text) == iso


@pytest.mark.parametrize("text", ["Congo", "Korea", "", "Atlantis", "Scotland"])
def test_ambiguous_or_unknown_names_do_not_guess(text):
    assert resolve(text) is None


def test_every_country_resolves_by_its_own_name_and_aliases():
    for iso, c in load_roster().items():
        assert resolve(c.name) == iso
        for a in c.aliases:
            assert resolve(a) == iso, f"{a!r} listed on {iso}"


def test_neighbours_are_symmetric_iso2_in_roster():
    r = load_roster()
    for iso, c in r.items():
        for n in c.neighbours:
            assert iso in r[n].neighbours
    assert set(r["PT"].neighbours) == {"ES"}
    assert r["CH"].landlocked and not r["FR"].landlocked


def test_written_file_matches_roster(tmp_path):
    p = tmp_path / "countries.json"
    write_countries(p)
    data = json.loads(p.read_text())
    assert len(data) == 197
    assert set(data[0]) == {"iso2", "iso3", "name", "aliases", "region",
                            "landlocked", "neighbours"}


def test_regions_follow_un_m49():
    r = load_roster()
    assert (r["CY"].region, r["TR"].region, r["RU"].region) == ("Asia", "Asia", "Europe")

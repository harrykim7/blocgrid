"""Category files worked out from datasets in data/raw/.

    uv run python -m pipeline.derive --fetch  # download the raw files first
    uv run python -m pipeline.derive          # rebuild and show near misses

A country with no row is `unknown`, never `no`.
"""
import csv
import io
import json
import operator
import sys
import urllib.request
import zipfile
from collections import Counter
from datetime import date

import yaml

from pipeline.categories import CATEGORY_DIR, State
from pipeline.roster import ROOT, SOURCE, load_roster, resolve

RAW = ROOT / "data/raw"
OWID = "https://ourworldindata.org/grapher/{}.csv?v=1&csvType=full&useColumnShortNames=true"
WB = "https://api.worldbank.org/v2/country"
FUEL_YEARS = range(2021, 2026)
RAW_FILES = {
    "html/vdem.csv": OWID.format("political-regime"),
    "html/milex.csv": OWID.format("military-spending-as-a-share-of-gdp-sipri"),
    "html/milexusd.csv": OWID.format("military-spending-sipri"),
    "html/gdp.json": f"{WB}/all/indicator/NY.GDP.MKTP.CD?format=json&date=2024:2025&per_page=1000",
    "html/wbcountries.json": f"{WB}?format=json&per_page=400",
    "ucdp/ged.zip": "https://ucdp.uu.se/downloads/ged/ged261-csv.zip",
} | {f"html/fuel{y}.json":
     f"{WB}/all/indicator/TX.VAL.FUEL.ZS.UN?format=json&date={y}&per_page=400"
     for y in FUEL_YEARS}
# name -> (World Bank indicator, years to ask for)
INDICATORS = {
    "pop": ("SP.POP.TOTL", "2023:2025"), "growth": ("SP.POP.GROW", "2023:2025"),
    "life": ("SP.DYN.LE00.IN", "2022:2025"), "fert": ("SP.DYN.TFRT.IN", "2022:2025"),
    "women": ("SG.GEN.PARL.ZS", "2023:2025"), "forest": ("AG.LND.FRST.ZS", "2020:2025"),
    "remit": ("BX.TRF.PWKR.DT.GD.ZS", "2022:2025"), "gdppc": ("NY.GDP.PCAP.CD", "2023:2025"),
    "refg": ("SM.POP.RHCR.EA", "2022:2025")}
RAW_FILES |= {f"html/{n}.json": f"{WB}/all/indicator/{code}?format=json&date={years}&per_page=2000"
              for n, (code, years) in INDICATORS.items()}
OPS = {">": operator.gt, ">=": operator.ge, "<": operator.lt, "==": operator.eq}


def _values(rows: list[dict], column: str) -> dict[str, object]:
    out: dict[str, object] = {}
    for r in rows:
        iso = r["iso"]
        if iso not in load_roster():
            raise ValueError(f"{iso!r} is not in the roster")
        if iso in out:
            raise ValueError(f"{iso} appears twice")
        if r[column] is not None:
            out[iso] = r[column]
    return out


def derive_threshold(rows, column: str, op: str, value) -> dict[str, State]:
    have = _values(rows, column)
    return {i: "unknown" if i not in have else
            "yes" if OPS[op](have[i], value) else "no" for i in load_roster()}


def derive_top_n(rows, column: str, n: int) -> dict[str, State]:
    have = _values(rows, column)
    ranked = sorted(have, key=lambda i: -have[i])
    if len(ranked) > n and have[ranked[n - 1]] == have[ranked[n]]:
        raise ValueError(f"tie at place {n}: {ranked[n - 1]} and {ranked[n]}")
    top = set(ranked[:n])
    return {i: "unknown" if i not in have else "yes" if i in top else "no"
            for i in load_roster()}


def closest(rows, column: str, cut: float, n: int = 5) -> list[tuple[str, float]]:
    """The countries nearest a cut-off, for a person to look over."""
    have = _values(rows, column)
    return sorted(have.items(), key=lambda kv: abs(kv[1] - cut))[:n]


def _iso3() -> dict[str, str]:
    codes = {c.iso3: c.iso2 for c in load_roster().values()}
    return codes | {"OWID_KOS": "XK"}


def owid(name: str, column: str, year: int) -> list[dict]:
    """One year of an Our World in Data grapher CSV."""
    codes = _iso3()
    with open(RAW / f"html/{name}.csv", encoding="utf-8") as f:
        return [{"iso": codes[r["code"]], "v": r[column]} for r in csv.DictReader(f)
                if r["year"] == str(year) and r["code"] in codes and r[column]]


def fetch() -> None:
    for name, url in RAW_FILES.items():
        path = RAW / name
        path.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=60) as r:
            path.write_bytes(r.read())
        print("fetched", name)


def world_bank(files: list[str], since: int) -> list[dict]:
    """The latest value per country from `since` on, across API pages, oldest first."""
    codes, latest = _iso3(), {}
    for name in files:
        page = json.loads((RAW / f"html/{name}.json").read_text(encoding="utf-8"))
        for r in sorted(page[1], key=lambda r: r["date"]):
            if (r["countryiso3code"] in codes and r["value"] is not None
                    and int(r["date"]) >= since):
                latest[codes[r["countryiso3code"]]] = r["value"]
    return [{"iso": i, "v": v} for i, v in latest.items()]


def world_bank_income() -> list[dict]:
    page = json.loads((RAW / "html/wbcountries.json").read_text(encoding="utf-8"))
    codes = _iso3()
    return [{"iso": codes[r["id"]], "v": r["incomeLevel"]["id"]} for r in page[1]
            if r["id"] in codes and r["incomeLevel"]["id"] in {"LIC", "LMC", "UMC", "HIC"}]


def ucdp_deaths() -> list[dict]:
    """State-based battle deaths by country in 2025, summed from UCDP GED.

    GED covers the whole world, so a country without events had none.
    """
    deaths: Counter[str] = Counter()
    csv.field_size_limit(10**9)
    with zipfile.ZipFile(RAW / "ucdp/ged.zip") as z, z.open(z.namelist()[0]) as f:
        for r in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8")):
            if r["year"] == "2025" and r["type_of_violence"] == "1":
                deaths[r["country"]] += int(r["best"])
    have = {i: 0 for i in load_roster()}
    for country, n in deaths.items():
        iso = resolve(country.split(" (")[0])
        if iso is None:
            raise ValueError(f"UCDP country {country!r} not matched")
        have[iso] += n
    return [{"iso": i, "v": v} for i, v in have.items()]


def _floats(rows):
    return [{"iso": r["iso"], "v": float(r["v"])} for r in rows]


SIPRI = {"name": "SIPRI Military Expenditure Database, via Our World in Data",
         "licence": "SIPRI terms: free for non-commercial use with credit"}
VDEM = {"name": "V-Dem v16, Regimes of the World, via Our World in Data",
        "url": "https://ourworldindata.org/grapher/political-regime",
        "licence": "CC BY-SA 4.0"}
WDI = {"name": "World Bank, World Development Indicators", "licence": "CC BY 4.0"}
UCDP = {"name": "UCDP Georeferenced Event Dataset 26.1",
        "url": "https://ucdp.uu.se/downloads/", "licence": "CC BY 4.0"}
BORDERS = {"name": "world-countries 5.1.0", "licence": "ODbL 1.0",
           "url": "https://github.com/mledoze/countries"}


TRANSCONTINENTAL = "https://en.wikipedia.org/wiki/Boundaries_between_the_continents"
STRADDLES = {
    "Asia": {"RU": "Most of Russia's land is in Asia, but the UN counts it in Europe.",
             "EG": "Sinai is in Asia, but the UN counts Egypt in Africa."},
    "Europe": {"TR": "Part of Türkiye is in Europe, but the UN counts it in Asia.",
               "CY": "Cyprus is in the EU, but the UN counts it in Asia.",
               "KZ": "Part of Kazakhstan is in Europe, but the UN counts it in Asia.",
               "AZ": "Whether Azerbaijan is partly in Europe depends on where the line is drawn. The UN counts it in Asia.",
               "GE": "Whether Georgia is partly in Europe depends on where the line is drawn. The UN counts it in Asia."}}


def _borders():
    r = load_roster()
    return [{"iso": i, "v": len(c.neighbours)} for i, c in r.items()]


def datasets() -> list[dict]:
    regime = owid("vdem", "regime_row_owid", 2025)
    share = _floats(owid("milex", "share_gdp", 2025))
    spend = _floats(owid("milexusd", "constant_usd", 2025))
    gdp = world_bank(["gdp"], 2025)
    fuel = world_bank([f"fuel{y}" for y in FUEL_YEARS], 2021)
    deaths = ucdp_deaths()
    r = load_roster()
    out = []

    def add(id, label, family, rule, source, states, review, near=(), notes="", contested=None):
        out.append(dict(id=id, label=label, family=family, rule=rule, source=source,
                        states=states, review_by=review, near=near, notes=notes,
                        contested=contested or {}))

    for id, label, value, what in [
            ("liberal-democracy", "Liberal democracy", "Liberal democracy",
             "a liberal democracy"),
            ("electoral-autocracy", "Electoral autocracy", "Electoral autocracy",
             "an electoral autocracy: elections are held but are not free or fair"),
            ("closed-autocracy", "Closed autocracy", "Closed autocracy",
             "a closed autocracy: no multi-party election for the executive or the legislature")]:
        add(id, label, "regime", f"V-Dem classed it as {what} in 2025.", VDEM,
            derive_threshold(regime, "v", "==", value), date(2027, 4, 30))
    add("military-over-2.5", "Military spending over 2.5% of GDP", "security",
        "SIPRI puts military spending above 2.5% of GDP in 2025.",
        SIPRI | {"url": "https://ourworldindata.org/grapher/military-spending-as-a-share-of-gdp-sipri"},
        derive_threshold(share, "v", ">", 2.5), date(2027, 5, 31),
        closest(share, "v", 2.5))
    cut = sorted((x["v"] for x in spend), reverse=True)[19]
    add("military-top-20", "Top 20 military spender", "security",
        "Among the 20 largest military budgets in 2025, in constant US dollars, of countries SIPRI has a figure for.",
        SIPRI | {"url": "https://ourworldindata.org/grapher/military-spending-sipri"},
        derive_top_n(spend, "v", 20), date(2027, 5, 31), closest(spend, "v", cut))
    add("conflict-2025", "State-based conflict on its territory in 2025", "security",
        "At least 25 battle deaths on its territory in 2025 in fighting that involved a government.",
        UCDP, derive_threshold(deaths, "v", ">=", 25), date(2027, 7, 31),
        closest(deaths, "v", 25), contested={
            "PS": "UCDP counts fighting in Gaza and the West Bank under Israel."})
    cut = sorted((x["v"] for x in gdp), reverse=True)[19]
    add("gdp-top-20", "Top 20 GDP", "economy",
        "Among the 20 largest economies in 2025, by GDP in current US dollars.",
        WDI | {"url": "https://data.worldbank.org/indicator/NY.GDP.MKTP.CD"},
        derive_top_n(gdp, "v", 20), date(2027, 7, 31), closest(gdp, "v", cut))
    add("low-income", "Low-income country", "economy",
        "In the World Bank's low-income group in its current classification.",
        WDI | {"url": "https://datahelpdesk.worldbank.org/knowledgebase/articles/906519"},
        derive_threshold(world_bank_income(), "v", "==", "LIC"), date(2027, 7, 15))
    add("fuel-exporter", "Fuels over half of goods exports", "economy",
        "Fuels made up more than 50% of goods exports in the latest year reported since 2021.",
        WDI | {"url": "https://data.worldbank.org/indicator/TX.VAL.FUEL.ZS.UN"},
        derive_threshold(fuel, "v", ">", 50), date(2027, 7, 31),
        closest(fuel, "v", 50))
    for id, label, family, name, since, op, cut, rule in [
            ("population-over-100m", "Over 100 million people", "people", "pop", 2025, ">", 1e8,
             "Had more than 100 million people in 2025."),
            ("population-under-1m", "Under 1 million people", "people", "pop", 2025, "<", 1e6,
             "Had fewer than 1 million people in 2025."),
            ("population-shrinking", "Shrinking population", "people", "growth", 2025, "<", 0,
             "Its population fell in 2025, counting migration."),
            ("life-expectancy-over-80", "Life expectancy over 80", "people", "life", 2024, ">", 80,
             "Life expectancy at birth was above 80 years in 2024."),
            ("fertility-over-4", "More than 4 births per woman", "people", "fert", 2024, ">", 4,
             "The fertility rate was above 4 births per woman in 2024."),
            ("women-in-parliament", "Women hold over 40% of parliament", "society", "women", 2025, ">", 40,
             "Women held more than 40% of seats in the lower or only house of parliament in 2025."),
            ("forest-over-half", "More than half forest", "geography", "forest", 2023, ">", 50,
             "Forest covers more than 50% of its land, in the latest year reported since 2023."),
            ("remittances-over-10", "Remittances over 10% of GDP", "economy", "remit", 2023, ">", 10,
             "Money sent home from abroad was worth more than 10% of GDP, in the latest year reported since 2023."),
            ("gdp-per-person-over-50k", "GDP per person over $50,000", "economy", "gdppc", 2024, ">", 50000,
             "GDP per person was above 50,000 current US dollars, in the latest year reported since 2024."),
            ("refugee-host", "Hosts over 500,000 refugees", "people", "refg", 2024, ">", 500000,
             "Hosts more than 500,000 refugees under the UN refugee agency, in the latest year reported since 2024. Palestine refugees under UNRWA are not counted.")]:
        have = world_bank([name], since)
        add(id, label, family, rule,
            WDI | {"url": f"https://data.worldbank.org/indicator/{INDICATORS[name][0]}"},
            derive_threshold(have, "v", op, cut), date(2027, 7, 31), closest(have, "v", cut))
    area = [{"iso": r_["cca2"], "v": r_["area"]} for r_ in json.loads(SOURCE.read_text(encoding="utf-8"))
            if r_["cca2"] in r]
    add("largest-20", "Top 20 by area", "geography", "Among the 20 largest countries by total area.",
        BORDERS, derive_top_n(area, "v", 20), date(2028, 1, 31))
    borders = _borders()
    add("landlocked", "Landlocked", "geography", "Has no coast on the open sea.", BORDERS,
        {i: "yes" if c.landlocked else "no" for i, c in r.items()}, date(2028, 1, 31))
    add("no-land-borders", "No land borders", "geography",
        "Shares no land border with any of the 197 countries.", BORDERS,
        derive_threshold(borders, "v", "==", 0), date(2028, 1, 31))
    add("five-neighbours", "5+ land neighbours", "geography",
        "Shares a land border with five or more of the 197 countries. Borders of overseas territories do not count.",
        BORDERS, derive_threshold(borders, "v", ">=", 5), date(2028, 1, 31))
    add("borders-russia-china", "Borders Russia or China", "geography",
        "Shares a land border with Russia, China or both. Kaliningrad counts.", BORDERS,
        {i: "yes" if {"RU", "CN"} & set(c.neighbours) else "no" for i, c in r.items()},
        date(2028, 1, 31))
    for region, label in [("Asia", "In Asia"), ("Africa", "In Africa"),
                          ("Americas", "In the Americas"), ("Europe", "In Europe")]:
        add(f"in-{region.lower()}", label, "geography",
            f"In {'the ' if region == 'Americas' else ''}{region} in the UN's standard regions (M49).",
            {"name": "UN M49", "url": "https://unstats.un.org/unsd/methodology/m49/overview/",
             "licence": "Facts from an official list"},
            {i: "yes" if c.region == region else "no" for i, c in r.items()},
            date(2028, 1, 31), contested=STRADDLES.get(region),
            notes=f"M49 leaves out Kosovo and Taiwan; they follow world-countries. Straddling countries: {TRANSCONTINENTAL}")
    return out


def write(d: dict) -> None:
    states = d["states"]
    doc = {k: d[k] for k in ("id", "label", "family")} | {
        "headline": False, "rule": d["rule"],
        "source": d["source"] | {"accessed": date(2026, 12, 23)},
        "review_by": d["review_by"]}
    if d["notes"]:
        doc["notes"] = d["notes"]
    head = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=1000)
    # A contested country is listed once, whatever the dataset says.
    states = {i: s for i, s in states.items() if i not in d["contested"]}
    contested = yaml.safe_dump(
        {"contested": [{"iso": i, "note": n} for i, n in d["contested"].items()]},
        sort_keys=False, allow_unicode=True, width=1000)
    lists = {k: "[" + ", ".join(sorted(i for i, s in states.items() if s == v)) + "]"
             for k, v in (("members", "yes"), ("unknown", "unknown"))}
    (CATEGORY_DIR / f"{d['id']}.yaml").write_text(
        f"# Written by pipeline/derive.py. Do not edit by hand.\n{head}"
        f"members: {lists['members']}\n{contested}unknown: {lists['unknown']}\n",
        encoding="utf-8")


if __name__ == "__main__":
    if "--fetch" in sys.argv:
        fetch()
    for d in datasets():
        write(d)
        n = {v: sum(s == v for s in d["states"].values()) for v in ("yes", "unknown")}
        print(f"{d['id']}: {n['yes']} yes, {n['unknown']} unknown")
        if n["yes"] <= 45: print("   yes:", " ".join(i for i, s in d["states"].items() if s == "yes"))
        print("   unknown:", " ".join(i for i, s in d["states"].items() if s == "unknown"))
        for iso, v in d["near"]:
            print(f"   near the cut: {load_roster()[iso].name} {v:,.2f} -> {d['states'][iso]}")

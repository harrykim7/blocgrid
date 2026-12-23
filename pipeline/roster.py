"""The 197 countries: 193 UN members plus the Holy See, Palestine, Kosovo, Taiwan."""
import json
import re
import unicodedata
from dataclasses import asdict, dataclass
from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "node_modules/world-countries/dist/countries.json"
ALIASES = ROOT / "data/aliases.yaml"
OUTPUT = ROOT / "data/build/countries.json"
# The source flags the Holy See as a UN member. It is an observer, but it is in
# the roster either way.
EXTRA = {"VA", "PS", "XK", "TW"}


@dataclass(frozen=True)
class Country:
    iso2: str
    iso3: str
    name: str
    aliases: list[str]
    region: str
    landlocked: bool
    neighbours: list[str]


def normalise(text: str) -> str:
    """Fold case, accents and punctuation, and the article/"St" variants."""
    text = unicodedata.normalize("NFKD", text.casefold().replace("ı", "i"))
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("&", " and ")
    text = re.sub(r"['’‘ʻʿʾ`.]", "", text)
    text = " ".join(re.sub(r"[^\w]+", " ", text).split())
    text = re.sub(r"^the ", "", text)
    return re.sub(r"\bst\b", "saint", text)


def _is_latin(text: str) -> bool:
    return all("LATIN" in unicodedata.name(c, "") for c in text if c.isalpha())


@lru_cache(maxsize=1)
def _overrides() -> dict:
    return yaml.safe_load(ALIASES.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_roster() -> dict[str, Country]:
    rows = json.loads(SOURCE.read_text(encoding="utf-8"))
    rows = [r for r in rows if r["unMember"] or r["cca2"] in EXTRA]
    iso2 = {r["cca3"]: r["cca2"] for r in rows}
    over = _overrides()
    skip = {normalise(t) for t in over["drop"] + over["ambiguous"]}
    roster = {}
    for r in sorted(rows, key=lambda r: r["name"]["common"]):
        code, name = r["cca2"], r["name"]["common"]
        seen, aliases = {normalise(name)}, []
        candidates = [r["name"]["official"], *r["altSpellings"][1:]]
        for text in candidates + over["add"].get(code, []):
            key = normalise(text)
            if key and key not in seen | skip and _is_latin(text):
                seen.add(key)
                aliases.append(text)
        dropped = over["drop_borders"].get(code, [])
        neighbours = sorted(iso2[b] for b in r["borders"]
                            if b in iso2 and iso2[b] not in dropped)
        iso3 = "XKX" if code == "XK" else r["cca3"]
        roster[code] = Country(code, iso3, name, aliases,
                               over["regions"].get(code, r["region"]),
                               r["landlocked"], neighbours)
    return roster


@lru_cache(maxsize=1)
def _index() -> dict[str, str]:
    index: dict[str, str] = {}
    for code, c in load_roster().items():
        for text in [c.name, *c.aliases]:
            other = index.setdefault(normalise(text), code)
            if other != code:
                raise ValueError(f"alias {text!r} is on both {other} and {code}")
    return index


def resolve(text: str) -> str | None:
    """ISO code for a name or alias, or None if unknown or ambiguous."""
    return _index().get(normalise(text))


def write_countries(path: Path = OUTPUT) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = [asdict(c) for c in load_roster().values()]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n",
                    encoding="utf-8")

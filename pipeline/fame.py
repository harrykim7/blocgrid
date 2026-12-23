"""How famous each country is, for the starting estimate of rarity.

    uv run python -m pipeline.fame     # download 12 months of pageviews
"""
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from pipeline.roster import ROOT, load_roster

CACHE = ROOT / "data/raw/pageviews.json"
START, END = "2025120100", "2026113000"
API = ("https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/"
       "en.wikipedia/all-access/user/{}/monthly/{}/{}")
# Where the plain country name is another article, or only a redirect.
TITLES = {"GE": "Georgia (country)", "IE": "Republic of Ireland",
          "FM": "Federated States of Micronesia", "TR": "Turkey",
          "CD": "Democratic Republic of the Congo",
          "BS": "The Bahamas", "CZ": "Czech Republic", "GM": "The Gambia"}


def wiki_title(iso: str) -> str:
    return TITLES.get(iso) or load_roster()[iso].name


def cell_prior(answers: set[str], views: dict[str, int]) -> dict[str, float]:
    """Each answer's expected share of guesses in a cell, before anyone plays."""
    floor = min(v for v in views.values() if v > 0)
    fame = {i: (views.get(i) or floor) ** 0.75 for i in sorted(answers)}
    total = sum(fame.values())
    return {i: f / total for i, f in fame.items()}


def load_views(path: Path = CACHE) -> dict[str, int]:
    """Every country's views. A gap would freeze a famous country as obscure."""
    views = json.loads(path.read_text(encoding="utf-8"))
    if missing := sorted(set(load_roster()) - set(views)):
        raise ValueError(f"no pageviews for {len(missing)} countries ({', '.join(missing)}); "
                         "run python -m pipeline.fame")
    return views


def _get(url: str) -> dict:
    """GET as JSON, waiting as long as the server asks when it says 429."""
    request = urllib.request.Request(url, headers={"User-Agent": "country-grid-game/0.1"})
    for _ in range(10):
        try:
            with urllib.request.urlopen(request, timeout=20) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            wait = int(e.headers.get("Retry-After", 60)) + 1
            print(f"rate limited, waiting {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError(f"still rate limited: {url}")


def fetch_views() -> dict[str, int]:
    """Download what is missing from the cache. Safe to stop and re-run."""
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    views = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    for iso in load_roster():
        if iso in views:
            continue
        title = urllib.parse.quote(wiki_title(iso).replace(" ", "_"), safe="")
        items = _get(API.format(title, START, END))["items"]
        if len(items) != 12:
            raise ValueError(f"{iso}: {len(items)} months of data, expected 12")
        views[iso] = sum(m["views"] for m in items)
        CACHE.write_text(json.dumps(views, indent=0), encoding="utf-8")
        time.sleep(1)
    return views


if __name__ == "__main__":
    ranked = sorted(fetch_views().items(), key=lambda kv: -kv[1])
    for iso, n in ranked:
        print(f"{n:>12,}  {wiki_title(iso)}")

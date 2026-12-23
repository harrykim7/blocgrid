"""Write the data the playable page needs, and pack the game into one file."""
import base64
import json
import re
from pathlib import Path

from pipeline.categories import Span, load_all
from pipeline.roster import ROOT, load_roster

PLAY = ROOT / "play"
SITE = ROOT / "site"
PAGE_DATA = PLAY / "data.js"


def _span(s: Span) -> list[str]:
    return [s.iso, s.start.isoformat(), s.end.isoformat()] + ([s.note] if s.note else [])


def export(views: dict[str, int], path: Path = PAGE_DATA) -> None:
    """Categories with their dates, so the page is right on whatever day it is opened."""
    cats = {c.id: {
        "label": c.label, "family": c.family, "headline": c.headline, "rule": c.rule,
        "source": {k: str(v) for k, v in c.source.items()},
        "base": c.complement_of or c.id, "complement": bool(c.complement_of),
        "members": [_span(s)[:3] for s in c.members],
        "contested": [_span(s) for s in c.contested], "unknown": sorted(c.unknown),
    } for c in load_all().values() if c.playable}
    countries = {i: {"name": c.name, "aliases": c.aliases, "views": views[i]}
                 for i, c in load_roster().items()}
    text = json.dumps({"countries": countries, "cats": cats}, ensure_ascii=False,
                      separators=(",", ":"))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"var DATA={text};\nif (typeof module !== 'undefined') module.exports = DATA;\n",
                    encoding="utf-8")


def pack() -> Path:
    """Put the scripts inside the page, so one file is the whole game."""
    page = re.sub(r'<script src="(.+?)"></script>',
                  lambda m: f"<script>\n{(PLAY / m[1]).read_text(encoding='utf-8')}</script>",
                  (PLAY / "template.html").read_text(encoding="utf-8"))
    for name, kind in {"title.woff2": "font/woff2", "text.woff2": "font/woff2", "map.png": "image/png"}.items():
        data = base64.b64encode((PLAY / name).read_bytes()).decode()
        page = page.replace(f"url({name})", f"url(data:{kind};base64,{data})")
    out = PLAY / "blocgrid.html"
    out.write_text(page, encoding="utf-8")
    SITE.mkdir(exist_ok=True)
    (SITE / "index.html").write_text(page, encoding="utf-8")  # what the server serves
    return out

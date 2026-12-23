"""Read party lists from UN Treaty Collection status pages.

Re-run when re-checking a treaty category:
    uv run python -m pipeline.untc mine-ban data/raw/html/mineban.html
"""
import html as htmllib
import re
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

from pipeline.roster import resolve

DATE = re.compile(r"(\d{1,2}) (\w{3})\w* (\d{4})")
# UN usage: plain "Congo" is Congo-Brazzaville.
UN_NAMES = {"Congo": "CG"}
# First day a treaty was in force for anyone.
FIRST = {"icc": date(2002, 7, 1), "tpnw": date(2021, 1, 22),
         "mine-ban": date(1999, 3, 1), "ccm": date(2010, 8, 1),
         "unclos": date(1994, 11, 16)}


def _text(cell: str) -> str:
    return " ".join(htmllib.unescape(re.sub(r"<[^>]+>", " ", cell)).split())


def country(name: str) -> str | None:
    """ISO code for a UN Treaty Collection participant name."""
    name = re.sub(r"[\d ,*]+$", "", name)
    return (UN_NAMES.get(name) or resolve(name)
            or resolve(re.sub(r"\s*\(.*?\)", "", name)))


def parse_participants(page: str):
    """({iso: (deposit date, bracketed)}, [participants outside the roster]).

    Brackets mean the treaty action no longer has effect, i.e. withdrawal.
    """
    rows, others = {}, []
    for tr in re.findall(r'(?s)<tr class="trB\w+">(.*?)</tr>', page):
        cells = [_text(c) for c in re.findall(r"(?s)<td[^>]*>(.*?)</td>", tr)]
        found = DATE.search(cells[-1]) if len(cells) > 1 else None
        if not found:
            continue
        iso = country(cells[0])
        if iso is None:
            others.append(cells[0])
            continue
        day = datetime.strptime(" ".join(found.groups()), "%d %b %Y").date()
        rows[iso] = (day, cells[-1].startswith("["))
    return rows, others


def _month_start(day: date, months: int) -> date:
    m = day.month - 1 + months
    return date(day.year + m // 12, m % 12 + 1, 1)


def in_force(treaty: str, deposit: date) -> date:
    """When a treaty starts to bind a state that deposited on this day."""
    if treaty == "ctbt":
        return deposit
    if treaty == "icc":
        start = _month_start(deposit + timedelta(days=60), 1)
    elif treaty in ("mine-ban", "ccm"):
        start = _month_start(deposit, 6)
    elif treaty == "tpnw":
        start = deposit + timedelta(days=90)
    else:
        start = deposit + timedelta(days=30)
    return max(start, FIRST[treaty])


if __name__ == "__main__":
    treaty, path = sys.argv[1:]
    rows, others = parse_participants(Path(path).read_text(encoding="utf-8"))
    for iso, (day, gone) in sorted(rows.items()):
        end = ", to: ???" if gone else ""
        print(f"  - {{iso: {iso}, from: {in_force(treaty, day)}{end}}}")
    print(f"# {len(rows)} rows; outside the roster: {others}", file=sys.stderr)

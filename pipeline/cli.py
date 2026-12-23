"""Command line for the board pipeline: uv run python -m pipeline.cli check"""
import argparse
import sys
from datetime import date

from pipeline.categories import load_all, state
from pipeline.roster import load_roster


def check(today: date) -> int:
    """Print every category: size, disputed cases, missing data, review date."""
    roster, cats = load_roster(), load_all()
    for c in cats.values():
        by_state: dict[str, list[str]] = {"yes": [], "no": [], "contested": [], "unknown": []}
        for iso in roster:
            by_state[state(c, iso, today)].append(iso)
        flags = " ★" * c.headline + ("" if c.playable else " (base list, not played)")
        late = "  OVERDUE" if c.review_by < today else ""
        print(f"{c.id}{flags}: {len(by_state['yes'])} yes, "
              f"{len(by_state['unknown'])} unknown, review by {c.review_by}{late}")
        if by_state["contested"]:
            print("    contested: " + ", ".join(roster[i].name for i in by_state["contested"]))
    print(f"{len(cats)} categories")
    return 0


def main(argv: list[str] | None = None, today: date | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.cli", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check", help="list every category")
    parser.parse_args(argv)
    return check(today or date.today())


if __name__ == "__main__":
    sys.exit(main())

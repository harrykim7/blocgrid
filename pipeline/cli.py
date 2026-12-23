"""Command line for the board pipeline: uv run python -m pipeline.cli <command>"""
import argparse
import sys
from datetime import date
from pathlib import Path

from pipeline.categories import load_all, state
from pipeline.export import export, pack
from pipeline.fame import load_views
from pipeline.roster import load_roster
from pipeline.schedule import BOARDS, approve, build, read_boards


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


def preview(days: int, blank: bool, full: bool, path: Path) -> int:
    """Print the first boards: with example answers, blank to play, or in full to referee."""
    name = {i: c.name for i, c in load_roster().items()}
    for b in read_boards(path)[:days]:
        status = "approved" if b["approved"] else "draft"
        print(f"\n## Board {b['id']} · {b['date']} · {status}\n")
        print("| | " + " | ".join(c["label"] for c in b["cols"]) + " |")
        print("|---|---|---|---|")
        for r, row in enumerate(b["rows"]):
            texts = []
            for cell in b["cells"][3 * r:3 * r + 3]:
                yes = list(cell["yes"])
                text = f"{len(yes)}: " + ", ".join(name[i] for i in yes[:4])
                text += ", …" if len(yes) > 4 else ""
                if cell["contested"]:
                    text += " (contested: " + ", ".join(name[i] for i in cell["contested"]) + ")"
                texts.append("" if blank else text)
            print(f"| **{row['label']}** | " + " | ".join(texts) + " |")
        if blank:
            print()
            for c in b["rows"] + b["cols"]:
                print(f"- **{c['label']}:** {c['rule']}")
        if full:
            print()
            for n, cell in enumerate(b["cells"]):
                row, col = b["rows"][n // 3], b["cols"][n % 3]
                text = ", ".join(sorted(name[i] for i in cell["yes"]))
                if cell["contested"]:
                    text += ". Contested: " + "; ".join(
                        f"{name[i]} ({c['note']})" for i, c in cell["contested"].items())
                if cell["unknown"]:
                    text += ". No data: " + ", ".join(name[i] for i in cell["unknown"])
                print(f"- **{row['label']} × {col['label']}:** {text}")
    return 0


def main(argv: list[str] | None = None, today: date | None = None,
         boards: Path = BOARDS) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.cli", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check", help="list every category")
    p = sub.add_parser("build", help="add boards up to a number of days from a start date")
    p.add_argument("--start", type=date.fromisoformat, required=True)
    p.add_argument("--days", type=int, required=True)
    p.add_argument("--seed", type=int, default=1)
    p = sub.add_parser("preview", help="print boards with answer counts and examples")
    p.add_argument("--days", type=int, default=14)
    how = p.add_mutually_exclusive_group()
    how.add_argument("--blank", action="store_true", help="leave the answers out")
    how.add_argument("--full", action="store_true", help="list every answer")
    p = sub.add_parser("approve", help="mark a board ready to ship")
    p.add_argument("id", type=int)
    sub.add_parser("export", help="rebuild the playable page, play/blocgrid.html")
    args = parser.parse_args(argv)

    if args.command == "build":
        new = build(load_all(), load_views(), args.start, args.days, args.seed, boards)
        print(f"added {len(new)} boards to {boards}")
        return 0
    if args.command == "export":
        export(load_views())
        print(f"wrote {pack()}")
        return 0
    if args.command == "preview":
        return preview(args.days, args.blank, args.full, boards)
    if args.command == "approve":
        try:
            approve(args.id, boards)
        except KeyError as e:
            print(e.args[0], file=sys.stderr)
            return 1
        print(f"board {args.id} approved")
        return 0
    return check(today or date.today())


if __name__ == "__main__":
    sys.exit(main())

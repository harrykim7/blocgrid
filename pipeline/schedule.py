"""Choose a board for each day, and freeze it so later edits cannot change it."""
import json
import random
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from pipeline.categories import Category, note, state
from pipeline.fame import cell_prior
from pipeline.generate import Board, NoBoard, generate
from pipeline.roster import ROOT, load_roster

BOARDS = ROOT / "data/build/boards.json"
# Nothing may repeat inside a window of this many days.
CATEGORY_GAP, HEADLINE_GAP, PAIR_GAP = 4, 10, 60

Dated = tuple[date, Board]


def schedule(cats: dict[str, Category], start: date, days: int, seed: int,
             history: tuple[Dated, ...] = ()) -> list[Board]:
    """One board a day from `start`, spaced out from each other and `history`."""
    past: list[Dated] = list(history)
    heads = sorted(c.id for c in cats.values() if c.headline and c.playable)
    out = []
    for day in (start + timedelta(days=n) for n in range(days)):
        def recent(gap: int) -> list[Board]:
            return [b for d, b in past if 0 < (day - d).days < gap]

        avoid = {i for b in recent(CATEGORY_GAP) for i in b.rows + b.cols}
        resting = {b.headline for b in recent(HEADLINE_GAP)}
        pairs = {frozenset((r, c)) for b in recent(PAIR_GAP) for r in b.rows for c in b.cols}
        uses = Counter(b.headline for _, b in past)
        rng = random.Random(f"{seed}|{day}")
        order = sorted((h for h in heads if h not in resting | avoid),
                       key=lambda h: (uses[h], rng.random()))
        # Keep the next headlines free: do not spend them as ordinary categories.
        saved = set(sorted(set(heads) - avoid, key=lambda h: (uses[h], h))[:4])
        for head, hold in [(h, saved - {h}) for h in order] + [(h, set()) for h in order]:
            try:
                board = generate(cats, day, head, seed, avoid | hold, pairs)
                break
            except NoBoard:
                continue
        else:
            raise NoBoard(f"no board fits {day}")
        past.append((day, board))
        out.append(board)
    return out


def freeze_cell(a: Category, b: Category, on: date, views: dict[str, int]) -> dict:
    """Every answer in one cell as it stood on the day.

    A `no` in either category is a wrong answer even if the other has no data.
    """
    yes, contested, unknown = [], {}, []
    for iso in load_roster():
        states = {state(a, iso, on), state(b, iso, on)}
        if "no" in states:
            continue
        if "unknown" in states:
            unknown.append(iso)
        elif "contested" in states:
            contested[iso] = " ".join(n for n in (note(a, iso, on), note(b, iso, on)) if n)
        else:
            yes.append(iso)
    prior = {i: round(p, 6) for i, p in cell_prior({*yes, *contested}, views).items()}
    return {"yes": {i: prior[i] for i in sorted(yes, key=lambda i: -prior[i])},
            "contested": {i: {"note": n, "prior": prior[i]} for i, n in contested.items()},
            "unknown": sorted(unknown)}


def _freeze(cats, views, number: int, day: date, b: Board) -> dict:
    def label(i: str) -> dict:
        c = cats[i]
        source = {k: str(v) for k, v in c.source.items()}
        return {"id": i, "label": c.label, "rule": c.rule, "source": source}

    return {"id": number, "date": day.isoformat(), "headline": b.headline,
            "approved": False,
            "rows": [label(i) for i in b.rows], "cols": [label(i) for i in b.cols],
            "cells": [freeze_cell(cats[r], cats[c], day, views)
                      for r in b.rows for c in b.cols]}


def read_boards(path: Path = BOARDS) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []


def _write(boards: list[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(boards, ensure_ascii=False, indent=1) + "\n"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(text, encoding="utf-8")
    temporary.replace(path)


def build(cats: dict[str, Category], views: dict[str, int], start: date, days: int,
          seed: int, path: Path = BOARDS) -> list[dict]:
    """Extend boards.json to cover `days` from `start`. Returns the new boards.

    Boards already in the file are never touched, whatever has changed since.
    """
    boards = read_boards(path)
    history = tuple((date.fromisoformat(b["date"]),
                     Board(b["headline"], tuple(c["id"] for c in b["rows"]),
                           tuple(c["id"] for c in b["cols"]))) for b in boards)
    end = start + timedelta(days=days)
    first = max([start, *(d + timedelta(days=1) for d, _ in history)])
    count = max(0, (end - first).days)
    number = max((b["id"] for b in boards), default=0)
    new = [_freeze(cats, views, number + n + 1, first + timedelta(days=n), b)
           for n, b in enumerate(schedule(cats, first, count, seed, history))]
    if new:
        _write(boards + new, path)
    return new


def approve(number: int, path: Path = BOARDS) -> None:
    boards = read_boards(path)
    board = next((b for b in boards if b["id"] == number), None)
    if board is None:
        raise KeyError(f"no board {number}")
    board["approved"] = True
    _write(boards, path)


def publishable(path: Path = BOARDS) -> list[dict]:
    """The boards the site may serve."""
    return [b for b in read_boards(path) if b["approved"]]

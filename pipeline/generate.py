"""Build one valid 3x3 board around a headline category."""
import random
from collections.abc import Collection
from dataclasses import dataclass
from datetime import date
from itertools import combinations

from pipeline.categories import Category, members

MIN_ANSWERS = 3
MAX_PER_FAMILY = 2
SUBSET_LIMIT = 0.95
GOOD_CELL = range(5, 31)
# Stop after this many valid boards and keep the best of them.
ENOUGH = 150


class NoBoard(ValueError):
    """No valid board exists for this headline and these limits."""


@dataclass(frozen=True)
class Board:
    headline: str
    rows: tuple[str, str, str]
    cols: tuple[str, str, str]


def can_fill(cells: list[set[str]]) -> bool:
    """Can every cell take a different country? (Bipartite matching.)"""
    owner: dict[str, int] = {}

    def place(cell: int, seen: set[str]) -> bool:
        for iso in cells[cell] - seen:
            seen.add(iso)
            if iso not in owner or place(owner[iso], seen):
                owner[iso] = cell
                return True
        return False

    return all(place(i, set()) for i in range(len(cells)))


def _compatible(a: Category, b: Category, ma: set[str], mb: set[str]) -> bool:
    if (a.complement_of or a.id) == (b.complement_of or b.id):
        return False
    return len(ma & mb) < SUBSET_LIMIT * min(len(ma), len(mb))


def compatible(a: Category, b: Category, on: date) -> bool:
    """May these two share a board? Not if one all but contains the other."""
    return _compatible(a, b, members(a, on), members(b, on))


def _cells(m: dict[str, set[str]], b: Board) -> list[set[str]]:
    return [m[r] & m[c] for r in b.rows for c in b.cols]


def _members(cats: dict[str, Category], ids: Collection[str], on: date):
    return {i: members(cats[i], on) for i in ids}


def is_valid(cats: dict[str, Category], b: Board, on: date) -> bool:
    ids = b.rows + b.cols
    if b.headline not in ids or len(set(ids)) != 6:
        return False
    if not all(cats[i].playable for i in ids):
        return False
    families = [cats[i].family for i in ids]
    if max(map(families.count, families)) > MAX_PER_FAMILY:
        return False
    m = _members(cats, ids, on)
    if not all(_compatible(cats[x], cats[y], m[x], m[y]) for x, y in combinations(ids, 2)):
        return False
    cells = _cells(m, b)
    return min(map(len, cells)) >= MIN_ANSWERS and can_fill(cells)


def _quality(cells: list[set[str]]) -> int:
    return sum(len(c) in GOOD_CELL for c in cells)


def quality(cats: dict[str, Category], b: Board, on: date) -> int:
    """How many of the nine cells hold 5 to 30 answers."""
    return _quality(_cells(_members(cats, b.rows + b.cols, on), b))


def generate(cats: dict[str, Category], on: date, headline: str, seed: int,
             avoid: Collection[str] = (),
             used_pairs: Collection[frozenset[str]] = ()) -> Board:
    """The best of many random valid boards holding `headline`.

    `avoid` lists categories that may not appear. `used_pairs` lists row-column
    pairs that may not cross again.
    """
    rng = random.Random(f"{seed}|{on}|{headline}")
    pool = sorted(i for i, c in cats.items() if c.playable and i not in avoid)
    if headline not in pool:
        raise NoBoard(f"{headline} is not available on {on}")
    m = _members(cats, pool, on)
    together = {i: {j for j in pool if j != i and _compatible(cats[i], cats[j], m[i], m[j])}
                for i in pool}
    crosses = {i: {j for j in together[i] if len(m[i] & m[j]) >= MIN_ANSWERS
                   and frozenset((i, j)) not in used_pairs} for i in pool}

    def families_ok(ids) -> bool:
        families = [cats[i].family for i in ids]
        return max(map(families.count, families)) <= MAX_PER_FAMILY

    across = list(combinations(sorted(crosses[headline]), 3))
    rng.shuffle(across)
    best, best_score, found = None, (-1, 0.0), 0
    for three in across:
        if not (families_ok((headline, *three))
                and all(y in together[x] for x, y in combinations(three, 2))):
            continue
        beside = sorted(set.intersection(together[headline], *(crosses[i] for i in three)))
        pairs = list(combinations(beside, 2))
        # A few boards per triple, so one lucky triple does not fill the sample.
        taken = 0
        for two in rng.sample(pairs, len(pairs)):
            if two[1] not in together[two[0]] or not families_ok((headline, *two, *three)):
                continue
            down = [headline, *two]
            cells = [m[r] & m[c] for r in down for c in three]
            if not can_fill(cells):
                continue
            taken, found = taken + 1, found + 1
            score = (_quality(cells), rng.random())
            if score > best_score:
                best, best_score = (down, list(three)), score
            if taken == 3:
                break
        if found >= ENOUGH:
            break
    if best is None:
        raise NoBoard(f"no valid board for {headline} on {on}")
    down, three = best
    rng.shuffle(down)
    rng.shuffle(three)
    if rng.random() < 0.5:
        down, three = three, down
    return Board(headline, tuple(down), tuple(three))

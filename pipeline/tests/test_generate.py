from datetime import date
from itertools import combinations

import pytest

from pipeline.categories import load_all, members
from pipeline.generate import (Board, NoBoard, can_fill, compatible, generate,
                               is_valid, quality)

ON = date(2027, 1, 15)


@pytest.fixture(scope="module")
def cats():
    return load_all()


@pytest.fixture(scope="module")
def boards(cats):
    heads = [c.id for c in cats.values() if c.headline]
    return [generate(cats, ON, h, seed) for h in heads for seed in (1, 2)]


def cells(cats, b):
    m = {i: members(cats[i], ON) for i in b.rows + b.cols}
    return [m[r] & m[c] for r in b.rows for c in b.cols]


def test_1_contains_the_headline(boards):
    for b in boards:
        assert b.headline in b.rows + b.cols
        assert len(set(b.rows + b.cols)) == 6
    assert {b.headline in b.rows for b in boards} == {True, False}


def test_2_at_most_two_from_one_family(cats, boards):
    for b in boards:
        fams = [cats[i].family for i in b.rows + b.cols]
        assert max(map(fams.count, fams)) <= 2


def test_3_three_yes_answers_in_every_cell(cats, boards):
    for b in boards:
        assert min(map(len, cells(cats, b))) >= 3


def test_4_nine_different_countries():
    assert can_fill([{"A", "B", "C"}, {"A"}, {"B"}])
    assert not can_fill([{"A", "B"}, {"A"}, {"B"}])


def test_4_boards_can_be_filled(cats, boards):
    assert all(can_fill(cells(cats, b)) for b in boards)


def test_5_no_near_subset_pairs(cats, boards):
    assert not compatible(cats["eurozone"], cats["eu"], ON)
    for b in boards:
        for x, y in combinations(b.rows + b.cols, 2):
            a, c = members(cats[x], ON), members(cats[y], ON)
            assert len(a & c) < 0.95 * min(len(a), len(c))


def test_6_no_category_with_its_complement(cats, boards):
    assert not compatible(cats["icc-party"], cats["icc-nonparty"], ON)
    for b in boards:
        assert not {"icc-party", "icc-nonparty"} <= set(b.rows + b.cols)


def test_base_lists_never_appear(cats, boards):
    assert all(cats[i].playable for b in boards for i in b.rows + b.cols)


def test_is_valid_rejects_each_broken_board(cats, boards):
    b = boards[0]
    assert is_valid(cats, b, ON)
    assert not is_valid(cats, Board("not-on-the-board", b.rows, b.cols), ON)
    assert not is_valid(cats, Board("eu", ("eu", "in-asia", "monarchy"),
                                    ("eurozone", "in-africa", "landlocked")), ON)


def test_same_seed_same_board(cats):
    assert generate(cats, ON, "brics", 7) == generate(cats, ON, "brics", 7)
    assert len({generate(cats, ON, "brics", s) for s in range(5)}) > 1


def test_prefers_cells_with_5_to_30_answers(cats, boards):
    assert sum(quality(cats, b, ON) for b in boards) / len(boards) >= 7


def test_avoid_and_banned_pairs_are_respected(cats):
    b = generate(cats, ON, "brics", 1)
    used = set(b.rows + b.cols) - {"brics"}
    again = generate(cats, ON, "brics", 1, avoid=used)
    assert not used & set(again.rows + again.cols)
    pairs = {frozenset((r, c)) for r in b.rows for c in b.cols}
    other = generate(cats, ON, "brics", 1, used_pairs=pairs)
    assert not pairs & {frozenset((r, c)) for r in other.rows for c in other.cols}


def test_impossible_headline_says_so(cats):
    with pytest.raises(NoBoard):
        generate(cats, ON, "brics", 1, avoid=set(cats) - {"brics"})

import random
from collections import Counter

import pytest

from app.services.draw import bracket_slots, first_round, pool_qualifiers, round_robin, seed_order, snake
from app.services.standings import Result, table


@pytest.mark.parametrize("n", range(2, 12))
@pytest.mark.parametrize("double", [False, True])
def test_everyone_meets_everyone(n, double):
    ids = [str(i) for i in range(n)]
    rounds = round_robin(ids, double)
    met = Counter(frozenset(p) for r in rounds for p in r)
    assert len(met) == n * (n - 1) // 2 and set(met.values()) == {2 if double else 1}
    for r in rounds:
        playing = [t for p in r for t in p]
        assert len(playing) == len(set(playing))


@pytest.mark.parametrize("n", range(2, 33))
def test_byes_go_to_the_best_seeds(n):
    pairs = first_round(list(range(1, n + 1)))
    assert all(a is not None or b is not None for a, b in pairs)
    byes = sorted(a or b for a, b in pairs if a is None or b is None)
    assert byes == list(range(1, len(byes) + 1))


def test_top_two_seeds_are_in_different_halves():
    slots = bracket_slots(16)
    assert (slots.index(1) < 8) != (slots.index(2) < 8)


def test_snake_balances_pools():
    assert snake(list("123456"), 2) == [["1", "4", "5"], ["2", "3", "6"]]


def test_seeds_first_then_random():
    order = seed_order([("x", None), ("b", 2), ("a", 1), ("y", None)], random.Random(1))
    assert order[:2] == ["a", "b"] and set(order[2:]) == {"x", "y"}


@pytest.mark.parametrize("pools", range(2, 17))
@pytest.mark.parametrize("per_pool", [1, 2])
def test_pool_mates_do_not_meet_at_once(pools, per_pool):
    ids = [f"P{i}" for i in range(pools)]
    q = pool_qualifiers(ids, per_pool)
    assert sorted(q) == sorted((p, r) for p in ids for r in range(1, per_pool + 1))
    assert not [1 for a, b in first_round(q) if a and b and a[0] == b[0]]


def ranks(entries, results):
    return "".join(r.entry for r in table(entries, results))


def test_wins_then_head_to_head_then_average():
    seeds = [("a", 1), ("b", 2), ("c", 3), ("d", 4)]
    # b and c both win twice; c beat b although b scored far more.
    games = [
        Result("a", "b", "B", 5, 21),
        Result("a", "c", "A", 21, 20),
        Result("a", "d", "B", 10, 12),
        Result("b", "c", "B", 20, 21),
        Result("b", "d", "A", 21, 1),
        Result("c", "d", "A", 15, 14),
    ]
    assert ranks(seeds, games) == "cbad" or ranks(seeds, games) == "cbda"
    assert ranks(seeds, games)[2:] == "da"  # d beat a


def test_three_way_tie_uses_average_points():
    seeds = [("a", 1), ("b", 2), ("c", 3)]
    games = [Result("a", "b", "A", 10, 9), Result("b", "c", "A", 21, 3), Result("a", "c", "B", 4, 5)]
    assert ranks(seeds, games) == "bac"


def test_forfeit_win_does_not_hurt_the_average():
    rows = table([("a", 1), ("b", 2)], [Result("a", "b", "A", 0, 0, True), Result("a", "b", "A", 18, 3)])
    assert rows[0].entry == "a" and rows[0].average == 18


def test_seed_decides_when_nothing_was_played():
    assert ranks([("b", 2), ("a", 1)], []) == "ab"

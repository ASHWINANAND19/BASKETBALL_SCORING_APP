"""Pools, fixtures and brackets. Pure functions working on ids."""

import random
from itertools import permutations

Pair = tuple[str, str]


def seed_order(entries: list[tuple[str, int | None]], rng: random.Random) -> list[str]:
    """Seeded teams first, in order; everyone else is drawn at random behind them."""
    seeded = sorted((e for e in entries if e[1] is not None), key=lambda e: e[1])
    rest = [e for e in entries if e[1] is None]
    rng.shuffle(rest)
    return [e[0] for e in seeded + rest]


def snake(ids: list[str], pools: int) -> list[list[str]]:
    """1-2-3-3-2-1 distribution, so pools are about equally strong."""
    out: list[list[str]] = [[] for _ in range(pools)]
    for i, entry in enumerate(ids):
        lap, pos = divmod(i, pools)
        out[pos if lap % 2 == 0 else pools - 1 - pos].append(entry)
    return out


def round_robin(ids: list[str], double: bool = False) -> list[list[Pair]]:
    """Rounds in which every team plays at most once (circle method)."""
    ring: list[str | None] = list(ids) + ([None] if len(ids) % 2 else [])
    n, rounds = len(ring), []
    for r in range(n - 1):
        pairs = []
        for i in range(n // 2):
            a, b = ring[i], ring[n - 1 - i]
            if a is not None and b is not None:
                pairs.append((b, a) if i == 0 and r % 2 else (a, b))
        rounds.append(pairs)
        ring = [ring[0], ring[-1], *ring[1:-1]]
    if double:
        rounds += [[(b, a) for a, b in pairs] for pairs in rounds]
    return rounds


def bracket_slots(size: int) -> list[int]:
    """Seed numbers in bracket order: 1 and 2 can only meet in the final."""
    slots = [1]
    while len(slots) < size:
        total = len(slots) * 2 + 1
        slots = [x for s in slots for x in (s, total - s)]
    return slots


def first_round(sides: list) -> list[tuple]:
    """Pair sides given in seed order. None is a bye, and byes go to the best seeds."""
    size = 2
    while size < len(sides):
        size *= 2
    padded = [*sides, *[None] * (size - len(sides))]
    order = [padded[s - 1] for s in bracket_slots(size)]
    return list(zip(order[::2], order[1::2], strict=True))


def pool_qualifiers(pools: list[str], per_pool: int) -> list[tuple[str, int]]:
    """(pool, rank) in seed order: all pool winners, then all runners-up, and so on.

    Each rank is reordered where needed so that teams from one pool do not meet
    again in the first knockout round, as far as that is possible.
    """
    tiers = [[(p, rank) for p in pools] for rank in range(1, per_pool + 1)]

    def clashes(order: list[tuple[str, int]]) -> int:
        return sum(1 for a, b in first_round(order) if a and b and a[0] == b[0])

    flat = [q for tier in tiers for q in tier]
    best, best_score = flat, clashes(flat)
    for t in range(len(tiers) - 1, 0, -1):
        if not best_score:
            break
        # Up to 8 pools: trying rotations and swaps is plenty beyond 5.
        options = (
            permutations(tiers[t])
            if len(pools) <= 5
            else (tiers[t][i:] + tiers[t][:i] for i in range(len(pools)))
        )
        for option in options:
            trial = [q for i, tier in enumerate(tiers) for q in (option if i == t else tier)]
            score = clashes(trial)
            if score < best_score:
                best, best_score = trial, score
                tiers[t] = list(option)
            if not score:
                break
    return best

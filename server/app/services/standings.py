"""Pool tables. FIBA 3x3 order: wins, then head-to-head, then average points, then seed."""

from dataclasses import dataclass, field
from itertools import groupby


@dataclass
class Result:
    a: str
    b: str
    winner: str | None  # "A", "B" or None for a tie
    score_a: int
    score_b: int
    forfeit: bool = False


@dataclass
class Row:
    entry: str
    order: int
    played: int = 0
    won: int = 0
    lost: int = 0
    tied: int = 0
    points_for: int = 0
    points_against: int = 0
    scored_games: int = 0
    average: float = 0.0
    rank: int = 0
    beat: dict[str, float] = field(default_factory=dict)

    @property
    def win_rate(self) -> float:
        # Only matters when teams have played a different number of games.
        return (self.won + self.tied / 2) / self.played if self.played else 0.0


def table(entries: list[tuple[str, int]], results: list[Result]) -> list[Row]:
    """`entries` are (id, seed order)."""
    rows = {e: Row(e, order) for e, order in entries}
    for r in results:
        a, b = rows[r.a], rows[r.b]
        for row, other, mine, theirs, won in (
            (a, b, r.score_a, r.score_b, r.winner == "A"),
            (b, a, r.score_b, r.score_a, r.winner == "B"),
        ):
            row.played += 1
            if r.winner is None:
                row.tied += 1
                row.beat[other.entry] = row.beat.get(other.entry, 0) + 0.5
            elif won:
                row.won += 1
                row.beat[other.entry] = row.beat.get(other.entry, 0) + 1
            else:
                row.lost += 1
            row.points_for += mine
            row.points_against += theirs
            # A forfeit win has no real score, so it does not count in the average.
            if not (r.forfeit and won):
                row.scored_games += 1
    for row in rows.values():
        row.average = row.points_for / row.scored_games if row.scored_games else 0.0

    equal_games = len({r.played for r in rows.values()}) <= 1

    def wins(r: Row) -> float:
        return r.won + r.tied / 2 if equal_games else r.win_rate

    ordered: list[Row] = []
    by_wins = sorted(rows.values(), key=wins, reverse=True)
    for _, tied in groupby(by_wins, key=wins):
        group = list(tied)
        ids = {r.entry for r in group}
        group.sort(key=lambda r: (-sum(v for k, v in r.beat.items() if k in ids), -r.average, r.order))
        ordered += group
    for i, row in enumerate(ordered, 1):
        row.rank = i
    return ordered

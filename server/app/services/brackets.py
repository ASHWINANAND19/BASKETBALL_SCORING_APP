"""From a list of entries to fixtures, and from finished games to the next round."""

import random

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..errors import conflict, invalid
from ..models import Category, Entry, Game, Pool, Tournament
from .draw import first_round, pool_qualifiers, round_robin, seed_order, snake
from .standings import Result, Row, table

MAX_ENTRIES = 64


def draw(db: Session, c: Category, rng: random.Random | None = None) -> None:
    if c.drawn:
        raise conflict("already_drawn", "This category is already drawn. Clear the draw first.")
    t = db.get(Tournament, c.tournament_id)
    entries = [e for e in c.entries if e.status == "approved"]
    if len(entries) < 2:
        raise invalid("too_few_teams", "Add at least 2 teams first.")
    if len(entries) > MAX_ENTRIES:
        raise invalid("too_many_teams", f"A category can have up to {MAX_ENTRIES} teams.")
    if c.format == "pools_knockout":
        smallest = len(entries) // c.pool_count
        if smallest < 2:
            raise invalid("too_few_teams", "Every pool needs at least 2 teams. Use fewer pools.")
        if c.advance_per_pool > smallest:
            raise invalid("too_many_advance", "More teams advance than the smallest pool has.")
        if c.pool_count * c.advance_per_pool < 2:
            raise invalid("too_few_advance", "At least 2 teams must reach the knockout.")
    by_id = {e.id: e for e in entries}
    order = seed_order([(e.id, e.seed) for e in entries], rng or random.SystemRandom())
    for i, entry_id in enumerate(order, 1):
        by_id[entry_id].draw_order = i

    common = {"owner_id": t.owner_id, "tournament_id": t.id, "category_id": c.id, "rules": t.rules}
    if c.format == "knockout":
        _bracket(db, c, common, [{"kind": "team", "team": by_id[e].team_id} for e in order])
    else:
        groups = snake(order, c.pool_count) if c.format == "pools_knockout" else [order]
        pools = []
        for i, ids in enumerate(groups):
            pool = Pool(
                category_id=c.id, position=i, name=f"Pool {chr(65 + i)}" if len(groups) > 1 else "Table"
            )
            db.add(pool)
            db.flush()
            pools.append(pool)
            for entry_id in ids:
                by_id[entry_id].pool_id = pool.id
            for r, pairs in enumerate(round_robin(ids, c.double_round), 1):
                for pos, (a, b) in enumerate(pairs):
                    db.add(
                        Game(
                            **common,
                            pool_id=pool.id,
                            stage="pool",
                            round=r,
                            position=pos,
                            team_a_id=by_id[a].team_id,
                            team_b_id=by_id[b].team_id,
                        )
                    )
        if c.format == "pools_knockout":
            sides = [
                {"kind": "pool", "pool": p, "rank": rank}
                for p, rank in pool_qualifiers([p.id for p in pools], c.advance_per_pool)
            ]
            _bracket(db, c, common, sides)
    c.drawn = True
    db.flush()
    db.expire(c, ["pools"])


def _bracket(db: Session, c: Category, common: dict, sides: list[dict]) -> None:
    def make(stage: str, round_no: int, pos: int, a: dict, b: dict) -> dict:
        def split(side):
            return (side["team"], None) if side["kind"] == "team" else (None, side)

        (team_a, src_a), (team_b, src_b) = split(a), split(b)
        g = Game(
            **common,
            stage=stage,
            round=round_no,
            position=pos,
            team_a_id=team_a,
            team_b_id=team_b,
            source_a=src_a,
            source_b=src_b,
        )
        db.add(g)
        db.flush()
        return {"kind": "winner", "game": g.id}

    # A bye is no game at all: the team simply starts one round later.
    current = [
        make("bracket", 1, i, a, b) if a and b else (a or b) for i, (a, b) in enumerate(first_round(sides))
    ]
    round_no = 1
    while len(current) > 1:
        round_no += 1
        if len(current) == 2 and c.third_place and all(s["kind"] == "winner" for s in current):
            make("third", round_no, 1, *({**s, "kind": "loser"} for s in current))
        current = [
            make("bracket", round_no, i, current[2 * i], current[2 * i + 1]) for i in range(len(current) // 2)
        ]


def clear_draw(db: Session, c: Category) -> None:
    played = db.scalar(
        select(func.count()).select_from(Game).where(Game.category_id == c.id, Game.status != "scheduled")
    )
    if played:
        raise conflict("games_played", "Games in this category have started, so the draw is fixed.")
    db.execute(delete(Game).where(Game.category_id == c.id))
    for e in c.entries:
        e.pool_id = e.draw_order = None
    db.flush()
    db.execute(delete(Pool).where(Pool.category_id == c.id))
    c.drawn = False
    db.flush()
    db.expire(c, ["pools"])


def pool_table(entries: list[Entry], games: list[Game]) -> list[Row]:
    """Table of one pool. Rows are keyed by team id."""
    results = [
        Result(g.team_a_id, g.team_b_id, g.winner, g.score_a, g.score_b, g.result_type == "forfeit")
        for g in games
        if g.status == "finished"
    ]
    return table([(e.team_id, e.draw_order or 0) for e in entries], results)


def _waiting_on(db: Session, g: Game) -> list[tuple[Game, str, dict]]:
    """Later games with a side that depends on this game or its pool."""

    # Look first, then lock only the games that matter. Locking the whole bracket would
    # make two semifinals that finish together wait for each other forever.
    def side_from(other: Game) -> list[tuple[str, dict]]:
        sources = (("a", other.source_a), ("b", other.source_b))
        return [
            (side, src)
            for side, src in sources
            if src and (src.get("game") == g.id or (g.pool_id and src.get("pool") == g.pool_id))
        ]

    bracket = db.scalars(
        select(Game).where(Game.category_id == g.category_id, Game.stage.in_(("bracket", "third")))
    )
    ids = sorted(other.id for other in bracket if side_from(other))
    out = []
    for game_id in ids:
        other = db.get(Game, game_id, with_for_update={"of": Game}, populate_existing=True)
        out += [(other, side, src) for side, src in side_from(other)]
    return out


def advance(db: Session, g: Game) -> None:
    """Fill the sides that were waiting for this result."""
    if not g.category_id:
        return
    ranks: dict[int, str] = {}
    if g.pool_id:
        # Locks the pool, so two last games finishing together both see each other.
        db.get(Pool, g.pool_id, with_for_update=True)
        games = db.scalars(
            select(Game).where(Game.pool_id == g.pool_id).execution_options(populate_existing=True)
        ).all()
        if any(x.status != "finished" for x in games):
            return
        entries = db.scalars(select(Entry).where(Entry.pool_id == g.pool_id)).all()
        ranks = {row.rank: row.entry for row in pool_table(entries, games)}
    for other, side, src in _waiting_on(db, g):
        if src["kind"] == "pool":
            team = ranks[src["rank"]]
        else:
            won = g.winner == "A"
            team = g.team_a_id if won == (src["kind"] == "winner") else g.team_b_id
        setattr(other, f"team_{side}_id", team)
        other.version += 1
    db.flush()


def retract(db: Session, g: Game) -> None:
    """Undo advance() before a result changes."""
    if not g.category_id:
        return
    waiting = _waiting_on(db, g)
    if any(other.status != "scheduled" for other, _, _ in waiting):
        raise conflict("next_game_started", "A later game that depends on this result has already started.")
    for other, side, _ in waiting:
        setattr(other, f"team_{side}_id", None)
        other.version += 1
    db.flush()

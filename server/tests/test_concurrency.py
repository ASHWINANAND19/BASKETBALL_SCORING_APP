"""Real commits on separate connections: what happens when two courts finish together."""

from concurrent.futures import ThreadPoolExecutor

import pytest

from app.security import limiter

from .conftest import Api, names
from .test_tournaments import ev, play, ready


@pytest.mark.parametrize("fmt", ["knockout", "pools_knockout"])
def test_two_games_finishing_together(engine, fmt):
    limiter.reset()
    owner = Api(f"owner-{fmt.replace('_', '-')}")
    tid = owner.post("/tournaments", {"name": "Rush"})["id"]
    try:
        body = {"name": "Open", "format": fmt, "pool_count": 1, "advance_per_pool": 2}
        cid = owner.post(f"/tournaments/{tid}/categories", body)["id"]
        for i in range(4):
            owner.post(f"/categories/{cid}/entries", {"name": f"T{i}", "players": names(f"T{i}")})
        owner.post(f"/categories/{cid}/draw")
        todo = ready(owner.get(f"/tournaments/{tid}"))
        for g in todo[:-2]:
            play(owner, g["id"])
        last = [g["id"] for g in todo[-2:]]
        for gid in last:
            owner.post(f"/games/{gid}/start")
            events = [ev("point", side="A", value=2) for _ in range(11)]
            owner.post(f"/games/{gid}/events", {"events": events})
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda gid: owner.post(f"/games/{gid}/finish"), last))
        final = next(g for g in owner.get(f"/tournaments/{tid}")["games"] if g["title"] == "Final")
        assert final["team_a"]["id"] and final["team_b"]["id"]
    finally:
        owner.delete(f"/tournaments/{tid}")


def test_two_scorers_tapping_together(engine):
    limiter.reset()
    owner = Api("owner-taps")
    a, b = (owner.post("/teams", {"name": n, "players": names(n)})["id"] for n in "AB")
    rules = {"target_score": 200}
    gid = owner.post("/games", {"team_a_id": a, "team_b_id": b, "rules": rules})["id"]
    owner.post(f"/games/{gid}/start")
    taps = [ev("point", side="AB"[i % 2], value=1) for i in range(40)]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda e: owner.post(f"/games/{gid}/events", {"events": [e]}), taps))
    game = owner.get(f"/games/{gid}")
    assert (game["score_a"], game["score_b"], len(game["events"])) == (20, 20, 40)
    owner.delete(f"/games/{gid}")

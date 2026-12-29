"""Tests for the /v2 API. They need a MySQL they may fill (DB_* variables, never the live one):

    DB_HOST=127.0.0.1 DB_USER=... DB_PASSWORD=... DB_SSL_CA= python -m pytest test_arena.py
"""
import json
import os
import uuid

import pytest

if os.getenv("DB_HOST", "127.0.0.1") not in ("127.0.0.1", "localhost"):
    pytest.skip("only runs against a local database", allow_module_level=True)

from fastapi.testclient import TestClient

import arena
import main


@pytest.fixture(scope="module")
def c():
    with TestClient(main.app) as c:
        yield c


def person(c, name="Asha Rao"):
    r = c.post("/v2/signup", json={"name": name, "username": "t" + uuid.uuid4().hex[:12], "password": "long enough"}, headers={"x-forwarded-for": uuid.uuid4().hex})
    assert r.status_code == 200, r.text
    return r.json()["me"], {"Authorization": "Bearer " + r.json()["token"]}


def team(c, h, n, uid=None):
    men = [{"no": 1, "name": "Ann One"}, {"no": 2, "name": "Bo Two"}, {"no": 3, "name": "Cy Three", "uid": uid}]
    r = c.post("/v2/teams", json={"n": n, "c": "#1d4ed0", "c2": "#f4b821", "men": men}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["team"]


pts = lambda s, n, t=5: [{"t": t, "k": "fg", "s": s, "w": 0, "v": 1, "made": True, "p": 99} for _ in range(n)]


def save(c, h, g, ev, **x):
    r = c.put(f"/v2/games/{g['id']}", json={"ver": g["ver"], "sid": "one", "ev": ev, "T": 60, **x}, headers=h)
    if r.status_code == 200:
        g["ver"] = r.json()["ver"]
    return r


def game(c, h, a, b, **x):
    r = c.post("/v2/games", json={"a": a["id"], "b": b["id"], **x}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["game"]


def everything(c, h={}):
    r = c.get("/v2/all", headers=h); assert r.status_code == 200, r.text; return r.json()


def test_accounts(c):
    me, h = person(c)
    assert everything(c, h)["me"]["id"] == me["id"] and everything(c)["me"] is None
    assert c.post("/v2/signup", json={"name": "X", "username": me["username"], "password": "long enough"}).status_code == 409
    assert c.post("/v2/login", json={"username": me["username"], "password": "long enough"}).status_code == 200
    assert c.post("/v2/login", json={"username": me["username"], "password": "no"}).status_code == 401
    assert c.put("/v2/me", json={"name": "New", "password": "another one"}, headers=h).status_code == 403
    assert c.put("/v2/me", json={"name": "New", "password": "another one", "current": "long enough"}, headers=h).status_code == 200
    assert c.post("/v2/login", json={"username": me["username"], "password": "another one"}).status_code == 200
    assert "password" not in json.dumps(everything(c, h))
    codes = [c.post("/v2/login", json={"username": "nobody", "password": "x"}).status_code for _ in range(12)]
    assert codes[-1] == 429


def test_only_the_owner(c):
    (_, h), (_, other) = person(c), person(c)
    a, b = team(c, h, "Aces"), team(c, h, "Bears"); g = game(c, h, a, b)
    body = {"n": "Mine now", "c": "#1d4ed0", "c2": "#f4b821", "men": [{"no": i, "name": "x"} for i in range(3)]}
    for hh, want in ((other, 403), ({}, 401), ({"Authorization": "Bearer nonsense"}, 401)):
        assert c.put(f"/v2/teams/{a['id']}", json=body, headers=hh).status_code == want
        assert c.delete(f"/v2/teams/{a['id']}", headers=hh).status_code == want
        assert save(c, hh, dict(g), []).status_code == want
        assert c.delete(f"/v2/games/{g['id']}", headers=hh).status_code == want
    old = c.post("/login", json={"username": "x", "password": "y", "name": ""})
    assert old.status_code == 401  # the old site still answers


def test_team_rules(c):
    (me, h), (pal, _) = person(c, "Kim Lee"), person(c, "Pal Dev")
    t = team(c, h, "Linked", pal["id"])
    assert t["men"][2]["name"] == "Pal Dev" and t["men"][2]["uid"] == pal["id"]
    body = lambda men: {"n": "Linked", "c": "#f4f4f1", "c2": "#c8202b", "men": men}
    put = lambda men: c.put(f"/v2/teams/{t['id']}", json=body(men), headers=h)
    assert put([{"no": 1, "name": "a"}, {"no": 1, "name": "b"}, {"no": 2, "name": "c"}]).status_code == 422
    assert put([{"no": 1, "name": "a", "uid": "USRnope"}, {"no": 3, "name": "b"}, {"no": 2, "name": "c"}]).status_code == 422
    r = put([{"no": 9, "name": "Ann New", "k": t["men"][0]["k"]}, {"no": 3, "name": "b"}, {"no": 2, "name": "c"}]).json()["team"]
    assert r["men"][0]["k"] == t["men"][0]["k"] and r["men"][1]["k"] not in {m["k"] for m in t["men"]} and r["ink"] == "#16181d"


def test_a_game(c):
    _, h = person(c); a, b = team(c, h, "Home"), team(c, h, "Away"); g = game(c, h, a, b)
    with c.websocket_connect("/v2/live") as ws:
        assert save(c, h, g, pts(0, 3), on=True).status_code == 200
        m = ws.receive_json(); assert m["game"]["id"] == g["id"] and arena.score(m["game"]["ev"]) == [3, 0] and m["game"]["on"]
    for odd in ({"k": "fg", "s": 0, "w": 9, "v": 1}, {"k": "fg", "s": 2, "w": 0, "v": 1}, {"k": "fg", "s": 0, "w": 0, "v": 3}, {"k": "old", "s": 0, "w": 0, "p": 50}, {"k": "zz", "s": 0}, {"k": "pf", "s": 0, "t": "no"}, {"k": "pf", "s": 0, "t": 1e9}):
        assert save(c, h, g, [odd]).status_code == 422, odd
    assert save(c, h, g, pts(0, 2) + pts(1, 2), done=True).status_code == 422  # level
    stale = {**g, "ver": 1}
    assert c.put(f"/v2/games/{g['id']}", json={"ver": 1, "sid": "two", "ev": [], "T": 1}, headers=h).status_code == 409
    assert save(c, h, stale, pts(0, 21), done=True).status_code == 200  # same device, answer got lost
    assert save(c, h, stale, pts(0, 21), done=True).status_code == 200  # and again: still one game
    got = [x for x in everything(c)["games"] if x["id"] == g["id"]]
    assert len(got) == 1 and got[0]["done"] and arena.score(got[0]["ev"]) == [21, 0]
    assert c.delete(f"/v2/games/{g['id']}", headers=h).status_code == 409
    g["ver"] = stale["ver"]; assert save(c, h, g, pts(0, 20)).status_code == 200  # back to the scorer


@pytest.mark.parametrize("n", range(2, 9))
@pytest.mark.parametrize("fmt", ["league", "knockout"])
def test_draws(n, fmt):
    ids = [f"t{i}" for i in range(n)]; f = arena.draw(fmt, ids); cup = {"format": fmt, "fix": f}; arena.settle(cup, {})
    real = [x for x in f if not x["bye"]]
    assert len(real) == (n * (n - 1) // 2 if fmt == "league" else n - 1)
    if fmt == "league":
        assert len({frozenset((x["a"], x["b"])) for x in f}) == len(f)
        for r in {x["r"] for x in f}:
            day = [t for x in f if x["r"] == r for t in (x["a"], x["b"])]; assert len(day) == len(set(day))
    else:  # play it through: the first team always wins
        for i, x in enumerate(f):
            if not x["bye"]:
                assert x["a"] and x["b"]; x["gid"] = str(i)
            arena.settle(cup, {str(j): y["a"] for j, y in enumerate(f) if y["gid"]})
        assert f[-1]["a"] == "t0"


def test_knockout(c):
    _, h = person(c); T = [team(c, h, f"K{i}") for i in range(4)]
    cup = c.post("/v2/cups", json={"n": "Night Cup", "format": "knockout", "teams": [t["id"] for t in T]}, headers=h).json()["cup"]
    play = lambda i, a, b: game(c, h, a, b, cup=cup["id"], fix=i)
    assert c.post("/v2/games", json={"a": T[0]["id"], "b": T[2]["id"], "cup": cup["id"], "fix": 0}, headers=h).status_code == 409
    g = play(0, T[0], T[1])
    assert c.post("/v2/games", json={"a": T[0]["id"], "b": T[1]["id"], "cup": cup["id"], "fix": 0}, headers=h).status_code == 409
    assert c.delete(f"/v2/games/{g['id']}", headers=h).json()["cup"]["fix"][0]["gid"] is None
    g = play(0, T[0], T[1]); r = save(c, h, g, pts(1, 21), done=True).json()["cup"]; assert r["fix"][2]["a"] == T[1]["id"]
    r = save(c, h, g, pts(1, 20)).json()["cup"]; assert r["fix"][2]["a"] is None  # reopened
    save(c, h, g, pts(1, 20) + pts(0, 21), done=True); g2 = play(1, T[2], T[3])
    r = save(c, h, g2, pts(0, 21), done=True).json()["cup"]; assert [r["fix"][2][k] for k in "ab"] == [T[0]["id"], T[2]["id"]]
    assert c.delete(f"/v2/teams/{T[3]['id']}", headers=h).status_code == 409
    f = play(2, T[0], T[2]); assert save(c, h, g, pts(1, 21), done=True).status_code == 409  # the final has started
    assert save(c, h, f, pts(0, 21), done=True).status_code == 200
    assert c.put(f"/v2/cups/{cup['id']}", json={"n": "Renamed", "format": "league", "teams": cup["teams"]}, headers=h).status_code == 409
    assert c.put(f"/v2/cups/{cup['id']}", json={"n": "Renamed", "format": "knockout", "teams": cup["teams"]}, headers=h).json()["cup"]["n"] == "Renamed"
    assert c.put(f"/v2/cups/{cup['id']}/time", json={"fix": 2, "at": "2027-01-05T19:30"}, headers=h).json()["cup"]["fix"][2]["at"]
    assert c.delete(f"/v2/teams/{T[3]['id']}", headers=h).status_code == 200
    assert c.delete(f"/v2/cups/{cup['id']}", headers=h).status_code == 200
    assert g["id"] in {x["id"] for x in everything(c)["games"]}


def test_old_data(c):
    """Everything made on the old website turns up here, once, and the old tables stay as they were."""
    ids = []
    for i in range(6):
        u = "o" + uuid.uuid4().hex[:10]; c.post("/signup", json={"username": u, "password": "old pass", "name": f"Old {i}"})
        ids.append(c.post("/login", json={"username": u, "password": "old pass", "name": ""}).json()["userid"])
    T = [c.post("/teams/", json={"team_name": n, "user_id": ids[0], "player1_id": p[0], "player2_id": p[1], "player3_id": p[2]}).json()["team_id"] for n, p in (("Old Reds", ids[:3]), ("Old Blues", ids[3:]))]
    new = lambda: c.post("/creategame", json={"user_id": ids[0], "teamA_id": T[0], "teamB_id": T[1], "game_duration": 600}).json()["game_id"]
    G = [new(), new(), new()]
    body = {"scoreA": 21, "scoreB": 9, "foulA": 7, "foulB": 2, "playerStats": {ids[0]: {"points": 20, "rebounds": 4, "assists": 1}, ids[3]: {"points": 9, "rebounds": 0, "assists": 2}}, "gameClock": {"initialDuration": 600, "remaining": 100, "status": "stopped"}}
    c.post("/game/save", params={"user_id": ids[0], "game_id": G[0], "status": "finished"}, json=body)
    c.post("/game/save", params={"user_id": ids[0], "game_id": G[1], "status": "paused"}, json={**body, "scoreA": 5, "playerStats": {}})
    cup = c.post("/api/tournaments/create", json={"name": "Old Cup", "format": "league", "teams": T, "fixtures": [{"teamA": T[0], "teamB": T[1]}]}, headers={"user-id": ids[0]}).json()["tournament_id"]

    def old_rows():
        con = main.get_db_connection("user_games")
        with con.cursor() as cur:
            cur.execute(f"SELECT * FROM `{ids[0]}`"); r = cur.fetchall(); con.close(); return r
    before = old_rows()
    for _ in range(2):
        arena.prepare(main.get_db_connection)
    assert old_rows() == before
    u = [c for c in [None]]
    con = main.get_db_connection()
    with con.cursor() as cur:
        cur.execute("SELECT username FROM users WHERE user_id=%s", (ids[0],)); name = cur.fetchone()["username"]
    con.close()
    h = {"Authorization": "Bearer " + c.post("/v2/login", json={"username": name, "password": "old pass"}).json()["token"]}
    d = everything(c, h); mine = {g["id"]: g for g in d["games"] if g["id"] in G}
    assert len(mine) == 3 and mine[G[0]]["done"] and not mine[G[1]]["done"]
    assert arena.score(mine[G[0]]["ev"]) == [21, 9] and arena.score(mine[G[1]]["ev"]) == [5, 9]
    assert sum(e["pf"] for e in mine[G[0]]["ev"] if e["s"] == 0) == 7
    assert [t["n"] for t in d["teams"] if t["id"] in T] and [x["n"] for x in d["cups"] if x["id"] == f"C{cup}"] == ["Old Cup"]
    g = mine[G[1]]; assert save(c, h, g, g["ev"] + pts(0, 16, 550), done=True, T=550).status_code == 200  # carry on with an old game
    arena.prepare(main.get_db_connection)
    assert {x["id"]: x for x in everything(c, h)["games"]}[G[1]]["done"]
    assert c.delete(f"/v2/games/{G[2]}", headers=h).status_code == 200
    arena.prepare(main.get_db_connection); assert G[2] not in {x["id"] for x in everything(c, h)["games"]}

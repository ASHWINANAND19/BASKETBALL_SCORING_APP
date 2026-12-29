"""Tests for the server. They need a Postgres they may fill, never the real one:

    DATABASE_URL=postgresql://user:password@127.0.0.1/testdb python -m pytest tests
"""
import json
import os
import sys
import uuid
from pathlib import Path
from urllib.parse import urlparse

import pytest

if urlparse(os.getenv("DATABASE_URL", "")).hostname not in ("127.0.0.1", "localhost"):
    pytest.skip("only runs against a local database", allow_module_level=True)

sys.path.insert(0, str(Path(__file__).parents[1] / "api"))
from fastapi.testclient import TestClient

import index as arena


@pytest.fixture(scope="module")
def c():
    with TestClient(arena.app) as c:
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
    """what the website puts together from its three questions"""
    me, live = c.get("/v2/me", headers=h).json(), c.get("/v2/live").json()
    d = c.get(f"/v2/all?rev={me['rev']}").json(); games = {g["id"]: g for g in d["games"] + live["games"] + me["games"]}
    for g in games.values():
        g["ev"] = [{"t": e[0], "k": e[1], "s": e[2], "w": e[3], "p": e[4] if len(e) > 5 and e[5] else 0} if isinstance(e, list) else e for e in g["ev"]]
    return {**d, "me": me["me"], "games": list(games.values())}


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
    assert save(c, h, g, pts(0, 3), on=True).status_code == 200
    r = c.get("/v2/live"); m = next(x for x in r.json()["games"] if x["id"] == g["id"])
    assert arena.score(m["ev"]) == [3, 0] and m["on"] and "s-maxage=1" in r.headers["cache-control"]
    for odd in ({"k": "fg", "s": 0, "w": 9, "v": 1}, {"k": "fg", "s": 2, "w": 0, "v": 1}, {"k": "fg", "s": 0, "w": 0, "v": 3}, {"k": "zz", "s": 0}, {"k": "pf", "s": 0, "t": "no"}, {"k": "pf", "s": 0, "t": 1e9}):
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


def test_versions(c):
    """a copy of everything may be kept only under the version it really shows"""
    _, h = person(c); rev = lambda: c.get("/v2/me").json()["rev"]; keep = lambda n: "s-maxage" in c.get(f"/v2/all?rev={n}").headers["cache-control"]
    n = rev(); a, b = team(c, h, "V1"), team(c, h, "V2"); assert rev() == n + 2
    assert keep(rev()) and not keep(n) and not keep(rev() + 1) and not keep(0)
    n = rev(); g = game(c, h, a, b); save(c, h, g, pts(0, 5)); assert rev() == n  # a basket reaches viewers another way
    assert save(c, h, g, pts(0, 21), done=True).status_code == 200 and rev() == n + 1
    g = game(c, h, a, b); assert c.delete(f"/v2/games/{g['id']}", headers=h).status_code == 200
    assert g["id"] in c.get("/v2/live").json()["gone"] and c.get(f"/v2/games/{g['id']}").status_code == 404


def test_find_without_caring_about_capitals(c):
    (me, h) = person(c); t = team(c, h, "Caps", me["id"].upper()); assert t["men"][2]["uid"] == me["id"]
    g = game(c, h, t, team(c, h, "Other")); assert c.get(f"/v2/games/{g['id'].lower()}").json()["game"]["id"] == g["id"]
    assert c.post("/v2/login", json={"username": me["username"].upper(), "password": "long enough"}).status_code == 200


def test_logins_last(c):
    """another copy of the server accepts a login made by this one"""
    me, h = person(c); arena.keys.clear(); assert everything(c, h)["me"]["id"] == me["id"]


def test_new_password_ends_other_logins(c):
    me, h = person(c); other = c.post("/v2/login", json={"username": me["username"], "password": "long enough"}).json()["token"]
    r = c.put("/v2/me", headers=h, json={"name": "N", "password": "even longer", "current": "long enough"}); assert r.status_code == 200
    assert c.get("/v2/me", headers={"Authorization": "Bearer " + other}).json()["me"] is None and c.put("/v2/me", headers=h, json={"name": "N"}).status_code == 401
    assert c.put("/v2/me", headers={"Authorization": "Bearer " + r.json()["token"]}, json={"name": "N"}).status_code == 200


def test_late_save(c):
    """a save that a slow connection delivers after a newer one changes nothing"""
    _, h = person(c); g = game(c, h, team(c, h, "L1"), team(c, h, "L2"))
    send = lambda seq, ev, done=False: c.put(f"/v2/games/{g['id']}", headers=h, json={"ver": 1, "sid": "phone", "seq": seq, "ev": ev, "T": 5, "done": done})
    assert send(20, pts(0, 21), True).status_code == 200 and send(10, pts(0, 3)).status_code == 200
    now = c.get(f"/v2/games/{g['id']}").json()["game"]; assert now["done"] and arena.score(now["ev"]) == [21, 0]


def test_odd_text(c):
    _, h = person(c); h = {**h, "Content-Type": "application/json"}
    for m, p, b in (("PUT", "/me", '{"name":"\\ud800"}'), ("POST", "/login", '{"username":"a\\u0000","password":"x"}')):
        assert c.request(m, "/v2" + p, content=b, headers=h).status_code == 422
    assert c.get("/v2/games/%00").status_code == 422


def test_login_limit_ignores_spaces(c):
    assert [c.post("/v2/login", json={"username": " " * i + "nobody.here", "password": "x"}).status_code for i in range(11)][-1] == 429

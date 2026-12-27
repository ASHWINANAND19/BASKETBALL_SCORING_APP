from datetime import datetime

import pytest

from .conftest import names

_n = 0


def ev(type, **k):
    global _n
    _n += 1
    return {"id": f"event-{_n:05}", "type": type, "at": k.pop("at", 0), **k}


def play(api, gid, winner="A", loser_points=0, **kw):
    """Score a whole game: the winner reaches 21."""
    g = api.post(f"/games/{gid}/start", **kw)
    first = {s: next(p["id"] for p in g["players"] if p["side"] == s) for s in "AB"}
    other = "B" if winner == "A" else "A"
    events = [ev("point", side=other, value=1, player=first[other]) for _ in range(loser_points)]
    events += [ev("point", side=winner, value=2, player=first[winner]) for _ in range(10)]
    events += [ev("point", side=winner, value=1, player=first[winner])]
    api.post(f"/games/{gid}/events", {"events": events}, **kw)
    return api.post(f"/games/{gid}/finish", **kw)


def ready(t):
    return [g for g in t["games"] if g["status"] == "scheduled" and g["team_a"]["id"] and g["team_b"]["id"]]


def test_eight_teams_from_first_game_to_champion(ann, guest, cup):
    cid = cup.category(8, format="pools_knockout", pool_count=2, advance_per_pool=2)
    t = cup.draw(cid)
    assert [len(p["rows"]) for p in t["categories"][0]["pools"]] == [4, 4]
    assert len(t["games"]) == 6 + 6 + 2 + 1 + 1
    semis = [g for g in t["games"] if g["title"].startswith("Semifinal")]
    assert {semis[0]["team_a"]["name"], semis[0]["team_b"]["name"]} == {"1st in Pool A", "2nd in Pool B"}
    played = 0
    while games := ready(cup.read()):
        for g in games:
            # The better seed wins every time.
            better = int(g["team_a"]["name"][1:]) < int(g["team_b"]["name"][1:])
            play(ann, g["id"], "A" if better else "B", loser_points=5)
            played += 1
    t = guest.get(f"/tournaments/{cup.id}")
    assert played == 16 and all(g["status"] == "finished" for g in t["games"])
    assert t["categories"][0]["champion"]["name"] == "T1"
    final = next(g for g in t["games"] if g["title"] == "Final")
    assert {final["team_a"]["name"], final["team_b"]["name"]} == {"T1", "T2"}
    top = guest.get(f"/tournaments/{cup.id}/leaders")[0]
    assert top["team"]["name"] == "T1" and top["points"] == 21 * top["games"] and top["games"] == 5


def test_league_table_and_champion(ann, cup):
    cid = cup.category(3)
    for g in cup.draw(cid)["games"]:
        play(ann, g["id"], "A" if g["team_a"]["name"] < g["team_b"]["name"] else "B")
    c = cup.read()["categories"][0]
    assert [r["team"]["name"] for r in c["pools"][0]["rows"]] == ["T1", "T2", "T3"]
    assert c["pools"][0]["rows"][0]["won"] == 2 and c["champion"]["name"] == "T1"


@pytest.mark.parametrize(("teams", "games"), [(2, 1), (3, 2), (4, 4), (5, 5), (6, 6), (8, 8)])
def test_knockout_of_any_size_finishes(ann, cup, teams, games):
    cid = cup.category(teams, format="knockout")
    t = cup.draw(cid)
    assert len(t["games"]) == games
    while todo := ready(cup.read()):
        play(ann, todo[0]["id"])
    t = cup.read()
    assert all(g["status"] == "finished" for g in t["games"]) and t["categories"][0]["champion"]


def test_finishing_twice_counts_once(ann, cup):
    g = cup.draw(cup.category(2))["games"][0]
    play(ann, g["id"])
    ann.post(f"/games/{g['id']}/finish")
    assert cup.read()["categories"][0]["pools"][0]["rows"][0]["played"] == 1
    assert ann.get(f"/tournaments/{cup.id}/leaders")[0]["points"] == 21


def test_sending_events_twice_counts_once(ann, cup):
    gid = cup.draw(cup.category(2))["games"][0]["id"]
    ann.post(f"/games/{gid}/start")
    batch = {"events": [ev("point", side="A", value=2)]}
    ann.post(f"/games/{gid}/events", batch)
    assert ann.post(f"/games/{gid}/events", batch)["score_a"] == 2


def test_a_refused_event_changes_nothing(ann, cup):
    gid = cup.draw(cup.category(2))["games"][0]["id"]
    ann.post(f"/games/{gid}/start")
    events = [ev("point", side="A", value=2), ev("timeout", side="A"), ev("timeout", side="A")]
    r = ann.post(f"/games/{gid}/events", {"events": events}, status=409)
    assert r["error"]["code"] == "no_timeouts"
    assert ann.get(f"/games/{gid}")["score_a"] == 0


def test_correcting_a_result_updates_the_bracket(ann, cup):
    t = cup.draw(cup.category(4, format="knockout", third_place=False))
    first, second = ready(t)
    play(ann, first["id"], "A")
    final = next(g for g in cup.read()["games"] if g["title"] == "Final")
    assert final["team_a"]["name"] == first["team_a"]["name"]
    game = ann.post(f"/games/{first['id']}/reopen")
    assert game["status"] == "live" and game["score_a"] == 21
    final = next(g for g in cup.read()["games"] if g["title"] == "Final")
    assert final["team_a"]["name"] == "Winner of Semifinal 1"
    ann.post(f"/games/{first['id']}/reset")
    ann.post(f"/games/{first['id']}/result", {"score_a": 3, "score_b": 9})
    play(ann, second["id"])
    ann.post(f"/games/{final['id']}/start")
    r = ann.post(f"/games/{first['id']}/reopen", status=409)
    assert r["error"]["code"] == "next_game_started"


def test_forfeit_and_typed_results(ann, cup):
    a, b, c = cup.draw(cup.category(3))["games"]
    ann.post(f"/games/{a['id']}/result", {"forfeit_winner": "B"})
    ann.post(f"/games/{b['id']}/result", {"score_a": 10, "score_b": 10}, status=422)
    ann.post(f"/games/{b['id']}/result", {"score_a": 12, "score_b": 10})
    ann.post(f"/games/{b['id']}/result", {"score_a": 12, "score_b": 14})
    games = {g["id"]: g for g in cup.read()["games"]}
    assert (games[a["id"]]["winner"], games[a["id"]]["result_type"]) == ("B", "forfeit")
    assert (games[b["id"]]["winner"], games[b["id"]]["score_b"]) == ("B", 14)


def test_draw_rules(ann, cup):
    cid = cup.category(1)
    assert ann.post(f"/categories/{cid}/draw", status=422)["error"]["code"] == "too_few_teams"
    ann.post(f"/categories/{cid}/entries", {"name": "T2", "players": names("T2")})
    ann.post(f"/categories/{cid}/entries", {"name": "t2"}, status=409)
    t = cup.draw(cid)
    ann.post(f"/categories/{cid}/draw", status=409)
    ann.post(f"/categories/{cid}/entries", {"name": "Late"}, status=409)
    ann.delete(f"/categories/{cid}/draw")
    assert cup.read()["games"] == []
    t = cup.draw(cid)
    ann.post(f"/games/{t['games'][0]['id']}/start")
    ann.delete(f"/categories/{cid}/draw", status=409)


def test_schedule(ann, cup):
    cid = cup.category(8, format="pools_knockout")
    cup.draw(cid)
    ann.post(f"/tournaments/{cup.id}/courts", {"name": "Court 2"})
    body = {"day": "2027-01-10", "start": "09:00", "end": "13:00", "slot_minutes": 20, "rest_slots": 1}
    ann.post(f"/tournaments/{cup.id}/schedule", body)
    t = cup.read()
    assert t["clashes"] == {} and all(g["scheduled_at"] and g["court"] for g in t["games"])
    at = {g["title"]: datetime.fromisoformat(g["scheduled_at"]) for g in t["games"]}
    assert t["games"][0]["scheduled_at"].startswith("2027-01-10T03:30")  # 09:00 in Kolkata
    assert max(at.values()) == at["Final"]
    # Two games moved onto one court at one time are flagged.
    one, two = t["games"][:2]
    ann.patch(
        f"/games/{two['id']}/slot", {"court_id": one["court"]["id"], "scheduled_at": "2027-01-10T09:00:00"}
    )
    assert "court" in cup.read()["clashes"][one["id"]]


def test_strangers_can_look_but_not_touch(ann, bob, guest, cup):
    cid = cup.category(2)
    gid = cup.draw(cid)["games"][0]["id"]
    path = f"/tournaments/{cup.id}"
    assert guest.get(path)["role"] is None and "registration_code" not in guest.get(path)
    assert "contact" not in guest.get(path)["categories"][0]["entries"][0]
    for method, url, body in [
        ("PUT", path, {"name": "Mine"}),
        ("DELETE", path, None),
        ("POST", f"{path}/categories", {"name": "x"}),
        ("POST", f"/categories/{cid}/entries", {"name": "x"}),
        ("DELETE", f"/categories/{cid}/draw", None),
        ("POST", f"{path}/links", {"role": "scorer"}),
        ("GET", f"{path}/helpers", None),
        ("PATCH", f"/games/{gid}/slot", {"court_id": None}),
        ("POST", f"/games/{gid}/start", {}),
        ("POST", f"/games/{gid}/events", {"events": [ev("point", side="A", value=1)]}),
        ("POST", f"/games/{gid}/finish", {}),
        ("POST", f"/games/{gid}/result", {"score_a": 1}),
        ("POST", f"/games/{gid}/reopen", {}),
        ("POST", f"/games/{gid}/reset", {}),
    ]:
        bob.call(method, url, body, status=403)
    ann.put(path, {"name": "Cup", "published": False})
    guest.get(path, status=404)
    guest.get(f"/games/{gid}", status=404)
    bob.put(path, {"name": "Mine"}, status=404)


def test_helpers(ann, bob, cup):
    cid = cup.category(2)
    gid = cup.draw(cid)["games"][0]["id"]
    link = ann.post(f"/tournaments/{cup.id}/links", {"role": "scorer"})
    bob.post(f"/links/{link['token']}/accept")
    assert bob.get("/tournaments")[0]["role"] == "scorer"
    bob.post(f"/games/{gid}/start")
    bob.post(f"/games/{gid}/reset", status=403)
    bob.put(f"/tournaments/{cup.id}", {"name": "x"}, status=403)
    invite = ann.post(f"/tournaments/{cup.id}/links", {"role": "manager"})
    bob.post(f"/links/{invite['token']}/accept")
    bob.put(f"/tournaments/{cup.id}", {"name": "Better cup", "published": True})
    bob.post(f"/tournaments/{cup.id}/links", {"role": "manager"}, status=403)  # owner only
    bob.delete(f"/tournaments/{cup.id}", status=403)
    ann.delete(f"/tournaments/{cup.id}/helpers/{bob.me['id']}")
    bob.put(f"/tournaments/{cup.id}", {"name": "x", "published": True}, status=403)


def test_scoring_link_without_an_account(ann, guest, cup):
    t = cup.draw(cup.category(4))
    one, two = t["games"][:2]
    court = t["courts"][0]["id"]
    ann.patch(f"/games/{one['id']}/slot", {"court_id": court})
    link = ann.post(f"/tournaments/{cup.id}/links", {"role": "court", "court_id": court})
    assert [g["id"] for g in guest.get(f"/links/{link['token']}")["games"]] == [one["id"]]
    key = {"headers": {"X-Scorer-Token": link["token"]}}
    assert play(guest, one["id"], **key)["status"] == "finished"
    guest.post(f"/games/{two['id']}/start", status=403, **key)
    guest.post(f"/games/{one['id']}/reopen", status=401, **key)
    ann.delete(f"/links/{link['token']}")
    guest.get(f"/links/{link['token']}", status=404)


def test_team_sign_up(ann, guest, cup):
    cid = cup.category(1)
    path = f"/register/{cup.read()['registration_code']}"
    body = {"category_id": cid, "name": "Walk-ins", "players": names("W"), "contact": "w@example.com"}
    guest.post(path, body, status=403)
    ann.put(f"/tournaments/{cup.id}", {"name": "Cup", "published": True, "registration_open": True})
    guest.post(path, {**body, "players": names("W", 2)}, status=422)
    guest.post(path, body)
    entries = cup.read()["categories"][0]["entries"]
    new = next(e for e in entries if e["status"] == "pending")
    assert new["contact"] == "w@example.com"
    assert len(guest.get(f"/tournaments/{cup.id}")["categories"][0]["entries"]) == 1
    ann.patch(f"/entries/{new['id']}", {"status": "approved"})
    assert len(cup.draw(cid)["games"]) == 1


def test_minors_names_can_be_hidden(ann, guest, cup):
    cid = cup.category(2)
    gid = cup.draw(cid)["games"][0]["id"]
    ann.put(f"/tournaments/{cup.id}", {"name": "Cup", "published": True, "name_display": "number"})
    play(ann, gid)
    team = cup.read()["games"][0]["team_a"]["id"]
    public = [
        [p["name"] for p in guest.get(f"/games/{gid}")["players"]],
        [p["name"] for p in guest.get(f"/tournaments/{cup.id}")["categories"][0]["entries"][0]["players"]],
        [p["name"] for p in guest.get(f"/tournaments/{cup.id}/leaders")],
        [p["name"] for p in guest.get(f"/teams/{team}")["players"]],
    ]
    assert all(n.startswith("No. ") for group in public for n in group)
    assert ann.get(f"/games/{gid}")["players"][0]["name"].startswith("T")


def test_rules_reach_games_that_have_not_started(ann, cup):
    one, two, _ = cup.draw(cup.category(3))["games"]
    ann.post(f"/games/{one['id']}/start")
    ann.put(f"/tournaments/{cup.id}", {"name": "Cup", "published": True, "rules": {"target_score": 11}})
    assert ann.get(f"/games/{one['id']}")["rules"]["target_score"] == 21
    assert ann.get(f"/games/{two['id']}")["rules"]["target_score"] == 11


def test_friendly_and_my_stats(ann, bob, guest):
    a = ann.post("/teams", {"name": "A", "players": names("A")})
    b = ann.post("/teams", {"name": "B", "players": names("B")})
    bob.post(f"/claims/{a['players'][0]['claim_code']}")
    ann.post("/games", {"team_a_id": a["id"], "team_b_id": a["id"]}, status=422)
    g = ann.post("/games", {"team_a_id": a["id"], "team_b_id": b["id"]})
    play(ann, g["id"], loser_points=3)
    stats = bob.get("/me/stats")
    assert (stats["games"], stats["won"], stats["points"]) == (1, 1, 21)
    assert guest.get(f"/teams/{a['id']}")["record"] == {"played": 1, "won": 1, "tied": 0, "lost": 0}
    ann.delete(f"/teams/{a['id']}")  # kept for history, gone from the list
    assert [t["name"] for t in ann.get("/teams")] == ["B"]
    assert guest.get(f"/games/{g['id']}")["team_a"]["name"] == "A"


def test_choosing_who_plays(ann, cup):
    g = cup.draw(cup.category(2))["games"][0]
    rosters = ann.get(f"/games/{g['id']}")["rosters"]
    two = [p["id"] for p in rosters["A"][:2]]
    ann.post(f"/games/{g['id']}/start", {"players_a": two}, status=422)
    ann.post(f"/games/{g['id']}/start", {"players_a": [*two, "nobody"]}, status=422)
    ann.post(f"/games/{g['id']}/start", {"players_a": [p["id"] for p in rosters["A"]]})


def test_delete_tournament_and_category(ann, cup):
    cid = cup.category(4, format="pools_knockout")
    cup.draw(cid)
    ann.delete(f"/categories/{cid}")
    cid = cup.category(4, format="knockout")
    cup.draw(cid)
    ann.delete(f"/tournaments/{cup.id}")
    ann.get(f"/tournaments/{cup.id}", status=404)


def test_live_viewers(ann, guest, cup, db):
    gid = cup.draw(cup.category(2))["games"][0]["id"]
    with guest.http.websocket_connect(f"/api/ws/game/{gid}") as ws:
        assert ws.receive_json()["game"]["status"] == "scheduled"
        ws.send_text("ping")
        assert ws.receive_json() == {"type": "pong"}
    ann.put(f"/tournaments/{cup.id}", {"name": "Cup", "published": False})
    with guest.http.websocket_connect(f"/api/ws/game/{gid}") as ws:
        assert ws.receive()["code"] == 4404


def test_explore_lists_only_published(ann, guest, cup):
    ann.post("/tournaments", {"name": "Secret"})
    assert [t["name"] for t in guest.get("/explore")["items"]] == ["Cup"]
    assert guest.get("/explore?q=nothing")["items"] == []

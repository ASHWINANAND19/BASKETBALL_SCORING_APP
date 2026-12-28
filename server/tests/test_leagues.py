import base64

import pytest
from alembic import command
from alembic.config import Config

from app.config import SERVER_DIR
from app.routers.leagues import contrast_with_white

from .conftest import Api, names

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40
FIELDS = {"name": "Harbour League", "slug": "harbour", "color": "#0e6b4f", "published": True}


@pytest.fixture
def league(ann):
    return ann.post("/leagues", FIELDS)


def join(owner, person, league, role):
    link = owner.post(f"/leagues/{league['id']}/links", {"role": role})
    assert person.post(f"/links/{link['token']}/accept") == {"tournament_id": None, "league": league["slug"]}
    return link


def tournament(api, league_id, name="Week 1", published=True, **kw):
    body = {"name": name, "published": published, "league_id": league_id, **kw}
    t = api.post("/tournaments", body)
    c = api.post(f"/tournaments/{t['id']}/categories", {"name": "Open", "format": "league"})
    return t["id"], c["id"]


def enter(api, cid, *teams):
    return [api.post(f"/categories/{cid}/entries", {"name": t, "players": names(t)})["team"] for t in teams]


def result(api, tid, a, b):
    for g in api.get(f"/tournaments/{tid}")["games"]:
        api.post(f"/games/{g['id']}/result", {"score_a": a, "score_b": b})


def test_settings(ann, bob, guest, league):
    path = f"/leagues/{league['id']}"
    assert guest.get("/leagues/harbour")["name"] == "Harbour League"
    assert guest.get("/leagues/HARBOUR")["role"] is None
    r = bob.post("/leagues", FIELDS, status=409)
    assert r["error"]["code"] == "slug_taken"
    bob.put(path, FIELDS, status=403)
    bob.delete(path, status=403)
    for bad in ({"color": "#8ec8f7"}, {"color": "red"}, {"slug": "a b"}, {"slug": "-ab"}, {"slug": "ab"}):
        ann.put(path, {**FIELDS, **bad}, status=422)
    ann.put(path, {**FIELDS, "published": False, "slug": "harbour-3x3"})
    guest.get("/leagues/harbour", status=404)
    guest.get("/leagues/harbour-3x3", status=404)
    bob.put(path, FIELDS, status=404)
    assert ann.get("/leagues")[0]["slug"] == "harbour-3x3"
    assert bob.get("/leagues") == []


def test_contrast():
    assert contrast_with_white("#000000") == pytest.approx(21)
    assert contrast_with_white("#ffffff") == pytest.approx(1)
    assert contrast_with_white("#767676") == pytest.approx(4.54, abs=0.01)


def test_logo(ann, bob, guest, league):
    path = f"/leagues/{league['id']}/logo"

    def url(data, kind="image/png"):
        return {"image": f"data:{kind};base64,{base64.b64encode(data).decode()}"}

    bob.put(path, url(PNG), status=403)
    for bad in (url(b"<svg/>", "image/svg+xml"), url(b"<html>"), url(PNG, "text/html"), {"image": "x"}):
        ann.put(path, bad, status=422)
    first = ann.put(path, url(PNG))["logo"]
    r = guest.http.get(first)
    assert (r.content, r.headers["content-type"]) == (PNG, "image/png")
    assert ann.put(path, url(PNG))["logo"] != first
    ann.delete(path)
    assert ann.get("/leagues/harbour")["logo"] is None
    guest.get(path, status=404)


def test_staff_roles_reach_every_tournament(ann, bob, guest, league):
    cat, dan = Api("cat"), Api("dan")
    join(ann, bob, league, "manager")
    join(ann, cat, league, "scorer")
    tid, cid = tournament(bob, league["id"], published=False)
    assert ann.get(f"/tournaments/{tid}")["role"] == "owner"
    assert bob.get(f"/tournaments/{tid}")["role"] == "manager"
    assert cat.get(f"/tournaments/{tid}")["role"] == "scorer"
    assert [t["id"] for t in cat.get("/tournaments")] == [tid]
    dan.get(f"/tournaments/{tid}", status=404)

    enter(bob, cid, "Chalk", "Rimfire")
    bob.post(f"/categories/{cid}/draw")
    gid = bob.get(f"/tournaments/{tid}")["games"][0]["id"]
    cat.post(f"/games/{gid}/start")
    dan.post(f"/games/{gid}/start", status=403)

    cat.post("/tournaments", {"name": "No", "league_id": league["id"]}, status=403)
    dan.post("/tournaments", {"name": "No", "league_id": league["id"]}, status=403)
    cat.post(f"/categories/{cid}/draw", status=403)
    bob.delete(f"/tournaments/{tid}", status=403)
    bob.post(f"/leagues/{league['id']}/links", {"role": "scorer"}, status=403)
    cat.get(f"/leagues/{league['id']}/members", status=403)
    people = bob.get(f"/leagues/{league['id']}/members")
    assert (people["owner"], people["links"]) == ("ann", [])
    assert [(m["name"], m["role"]) for m in people["members"]] == [("bob", "manager"), ("cat", "scorer")]
    # Unpublished tournaments are not listed for the public.
    assert guest.get("/leagues/harbour")["tournaments"] == []
    assert len(cat.get("/leagues/harbour")["tournaments"]) == 1


def test_removed_staff_have_no_way_back(ann, bob, league):
    invitation = join(ann, bob, league, "manager")
    tid, cid = tournament(bob, league["id"], published=False)
    enter(bob, cid, "Chalk")
    direct = ann.post(f"/tournaments/{tid}/links", {"role": "manager"})
    bob.post(f"/links/{direct['token']}/accept")
    path = f"/leagues/{league['id']}/members/{bob.me['id']}"

    bob.patch(path, {"role": "manager"}, status=403)
    ann.patch(path, {"role": "scorer"})
    assert bob.get(f"/tournaments/{tid}")["role"] == "scorer"
    ann.patch(path, {"role": "manager"})
    ann.delete(path)
    bob.get(f"/tournaments/{tid}", status=404)
    assert bob.get("/tournaments") == bob.get("/leagues") == bob.get("/teams") == []
    for link in (invitation, direct):
        bob.post(f"/links/{link['token']}/accept", status=404)
    assert [t["name"] for t in ann.get("/teams")] == ["Chalk"]


def test_staff_can_leave_but_only_the_owner_removes(ann, bob, league):
    cat = Api("cat")
    join(ann, bob, league, "manager")
    join(ann, cat, league, "scorer")
    bob.delete(f"/leagues/{league['id']}/members/{cat.me['id']}", status=403)
    cat.delete(f"/leagues/{league['id']}/members/{cat.me['id']}")
    assert cat.get("/leagues") == []
    assert len(bob.get(f"/leagues/{league['id']}/members")["members"]) == 1


def test_invitations(ann, bob, guest, league):
    link = ann.post(f"/leagues/{league['id']}/links", {"role": "scorer"})
    seen = guest.get(f"/links/{link['token']}")
    assert (seen["league"]["name"], seen["tournament"]) == ("Harbour League", None)
    guest.post(f"/links/{link['token']}/accept", status=401)
    bob.delete(f"/links/{link['token']}", status=403)
    ann.post(f"/links/{link['token']}/accept")  # the owner stays the owner
    assert ann.get("/leagues/harbour")["role"] == "owner"
    ann.delete(f"/links/{link['token']}")
    bob.post(f"/links/{link['token']}/accept", status=404)


def test_two_leagues_stay_apart(ann, bob, league):
    other = bob.post("/leagues", {"name": "Hill League", "slug": "hill", "published": False})
    ours, our_cat = tournament(ann, league["id"], published=False)
    theirs, their_cat = tournament(bob, other["id"], published=False)
    [chalk] = enter(ann, our_cat, "Chalk")
    ann.get("/leagues/hill", status=404)
    ann.get("/leagues/hill/rankings", status=404)
    for path in (
        f"/leagues/{other['id']}/members",
        f"/leagues/{other['id']}/teams",
        f"/tournaments/{theirs}",
    ):
        ann.get(path, status=404)
    ann.post("/tournaments", {"name": "No", "league_id": other["id"]}, status=404)
    ann.put(f"/tournaments/{ours}/league", {"league_id": other["id"]}, status=404)
    bob.put(f"/tournaments/{ours}/league", {"league_id": other["id"]}, status=404)
    bob.post(f"/categories/{their_cat}/entries", {"team_id": chalk["id"]}, status=404)
    assert bob.get(f"/leagues/{other['id']}/teams") == []
    assert [t["name"] for t in ann.get(f"/leagues/{league['id']}/teams")] == ["Chalk"]


def test_moving_a_tournament_in_and_out(ann, bob, guest, league):
    tid = bob.post("/tournaments", {"name": "Bob's cup", "published": True})["id"]
    path = f"/tournaments/{tid}/league"
    bob.put(path, {"league_id": league["id"]}, status=403)
    join(ann, bob, league, "manager")
    bob.put(path, {"league_id": league["id"]})
    t = guest.get(f"/tournaments/{tid}")
    assert (t["organizer"], t["league"]["slug"]) == ("Harbour League", "harbour")
    assert bob.get(f"/tournaments/{tid}")["role"] == "manager"
    bob.put(path, {"league_id": None}, status=403)
    assert [x["id"] for x in guest.get("/explore?q=harbour")["items"]] == [tid]
    # A private league is not named on its public tournaments, nor found by searching for it.
    ann.put(f"/leagues/{league['id']}", {**FIELDS, "published": False})
    t = guest.get(f"/tournaments/{tid}")
    assert (t["organizer"], t["league"]) == ("ann", None)
    assert guest.get("/explore?q=harbour")["items"] == []
    ann.delete(f"/leagues/{league['id']}")
    assert ann.get(f"/tournaments/{tid}")["role"] == "owner"
    bob.put(f"/tournaments/{tid}", {"name": "Mine"}, status=403)


def test_rankings_add_up_over_tournaments(ann, bob, guest, league):
    join(ann, bob, league, "manager")
    one, cat_one = tournament(bob, league["id"])
    chalk, rimfire = enter(bob, cat_one, "Chalk", "Rimfire")
    bob.post(f"/categories/{cat_one}/draw")
    result(bob, one, 21, 10)
    # Typed in by one of the staff, entered again by another.
    two, cat_two = tournament(ann, league["id"], "Week 2", name_display="first")
    for team in (chalk, rimfire):
        ann.post(f"/categories/{cat_two}/entries", {"team_id": team["id"]})
    ann.post(f"/categories/{cat_two}/draw")
    game = ann.get(f"/tournaments/{two}")["games"][0]
    ann.post(f"/games/{game['id']}/result", {"forfeit_winner": "A"})
    secret, cat_three = tournament(ann, league["id"], "Trial", published=False)
    enter(ann, cat_three, "X", "Y")
    ann.post(f"/categories/{cat_three}/draw")
    result(ann, secret, 5, 3)

    r = guest.get("/leagues/harbour/rankings")
    assert r["categories"] == ["Open"]
    assert {x["team"]["name"] for x in r["teams"]} == {"Chalk", "Rimfire"}
    assert sum(x["won"] for x in r["teams"]) == 2
    assert all((x["played"], x["tournaments"]) == (2, 2) for x in r["teams"])
    assert sorted(x["average"] for x in r["teams"]) == [10, 21]  # forfeits do not count
    assert ann.get("/leagues/harbour/rankings") == r
    assert guest.get("/leagues/harbour/rankings?category=Women")["teams"] == []


def test_player_rankings_hide_names_if_any_tournament_does(ann, guest, league):
    from .test_tournaments import play

    one, cat_one = tournament(ann, league["id"])
    teams = enter(ann, cat_one, "Chalk", "Rimfire")
    ann.post(f"/categories/{cat_one}/draw")
    play(ann, ann.get(f"/tournaments/{one}")["games"][0]["id"])
    top = guest.get("/leagues/harbour/rankings")["players"][0]
    assert (top["points"], top["games"]) == (21, 1)
    assert top["name"].endswith(" 1")
    two, cat_two = tournament(ann, league["id"], "Week 2", name_display="number")
    for team in teams:
        ann.post(f"/categories/{cat_two}/entries", {"team_id": team["id"]})
    ann.post(f"/categories/{cat_two}/draw")
    play(ann, ann.get(f"/tournaments/{two}")["games"][0]["id"])
    players = guest.get("/leagues/harbour/rankings")["players"]
    assert sum(p["points"] for p in players) == 42
    assert all(p["name"].startswith("No. ") for p in players if p["games"] == 2)


def test_migration_can_be_undone(engine):
    config = Config(SERVER_DIR / "alembic.ini")
    command.downgrade(config, "0001")
    command.upgrade(config, "head")

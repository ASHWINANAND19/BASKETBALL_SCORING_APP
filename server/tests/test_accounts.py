import bcrypt

from app import mail
from app.models import User

from .conftest import Api, names


def test_sign_up_in_and_out(ann, guest):
    assert ann.get("/auth/me")["user"]["name"] == "ann"
    assert guest.get("/auth/me") == {"user": None}
    ann.post("/auth/logout")
    ann.get("/teams", status=401)
    ann.post("/auth/login", {"login": "ANN@example.com", "password": "wrong"}, status=401)
    ann.post("/auth/login", {"login": "ANN@example.com", "password": "long enough"})
    ann.get("/teams")


def test_email_is_unique_and_password_long_enough(ann, guest):
    body = {"name": "x", "email": "Ann@Example.com", "password": "long enough"}
    assert guest.post("/auth/signup", body, status=409)["error"]["code"] == "email_taken"
    error = guest.post("/auth/signup", {**body, "password": "short"}, status=422)["error"]
    assert "password" in error["fields"]


def test_guessing_is_slowed_down(ann, guest):
    for _ in range(8):
        guest.post("/auth/login", {"login": "ann@example.com", "password": "no"}, status=401)
    guest.post("/auth/login", {"login": "ann@example.com", "password": "long enough"}, status=429)


def test_old_site_account_can_sign_in_with_username(db, guest):
    old = bcrypt.hashpw(b"old password", bcrypt.gensalt(4)).decode()
    db.add(User(username="legacy", name="Legacy", password_hash=old))
    db.commit()
    guest.post("/auth/login", {"login": "legacy", "password": "old password"})
    db.expire_all()
    assert db.query(User).filter_by(username="legacy").one().password_hash.startswith("$argon2")


def test_password_reset(ann, guest, monkeypatch):
    guest.post("/auth/forgot", {"email": "ann@example.com"}, status=503)
    sent = []
    monkeypatch.setattr(mail, "configured", lambda: True)
    monkeypatch.setattr(mail, "send", lambda *a: sent.append(a))
    guest.post("/auth/forgot", {"email": "nobody@example.com"})
    assert not sent
    guest.post("/auth/forgot", {"email": "ann@example.com"})
    token = sent[0][2].split("#")[1].split()[0]
    guest.post("/auth/reset", {"token": token, "password": "brand new one"})
    assert guest.get("/auth/me")["user"]["name"] == "ann"
    ann.get("/teams", status=401)  # other devices are signed out
    guest.post("/auth/reset", {"token": token, "password": "brand new two"}, status=400)


def test_changing_password_needs_the_current_one(ann):
    ann.patch("/auth/me", {"new_password": "something else"}, status=403)
    ann.patch("/auth/me", {"new_password": "something else", "current_password": "long enough"})
    ann.get("/teams")


def test_other_websites_cannot_act_for_you(ann):
    body = {"name": "Evil"}
    ann.post("/teams", body, status=403, headers={"Origin": "https://evil.example"})
    ann.post("/teams", body, headers={"Origin": "http://localhost:5173"})


def test_team_from_typed_names(ann, bob, guest):
    team = ann.post("/teams", {"name": "Hawks", "players": names("H", 4)})
    assert [p["name"] for p in team["players"]] == ["H 1", "H 2", "H 3", "H 4"]
    bob.put(f"/teams/{team['id']}", {"name": "Mine now"}, status=404)
    bob.delete(f"/teams/{team['id']}", status=404)
    bob.get(f"/teams/{team['id']}", status=404)
    guest.post("/teams", {"name": "x"}, status=401)
    # Reorder, rename and drop players without losing who they are.
    p = team["players"]
    kept = [{"id": p[2]["id"], "name": "Renamed"}, {"id": p[0]["id"], "name": "H 1", "number": "99"}]
    edited = ann.put(f"/teams/{team['id']}", {"name": "Hawks", "players": kept})
    assert [(x["id"], x["name"], x["number"]) for x in edited["players"]] == [
        (p[2]["id"], "Renamed", None),
        (p[0]["id"], "H 1", "99"),
    ]


def test_cannot_take_someone_elses_player_or_use_one_twice(ann, bob):
    p = ann.post("/teams", {"name": "Hawks", "players": names("H")})["players"][0]
    member = {"id": p["id"], "name": "H 1"}
    bob.post("/teams", {"name": "Thieves", "players": [member]}, status=422)
    ann.post("/teams", {"name": "Double", "players": [member, member]}, status=422)


def test_claiming_a_profile(ann, bob, db):
    p = ann.post("/teams", {"name": "Hawks", "players": names("H")})["players"][0]
    assert bob.get(f"/claims/{p['claim_code']}") == {"name": "H 1"}
    assert bob.post(f"/claims/{p['claim_code']}")["is_me"]
    Api("eve").post(f"/claims/{p['claim_code']}", status=404)  # the link works once
    bob.patch(f"/players/{p['id']}", {"name": "Bob"})
    ann.patch(f"/players/{p['id']}", {"name": "Not Bob"}, status=404)


def test_search_treats_wildcards_as_text(ann):
    ann.post("/teams", {"name": "100% Hoops"})
    ann.post("/teams", {"name": "Others"})
    assert [t["name"] for t in ann.get("/teams?q=%25")] == ["100% Hoops"]

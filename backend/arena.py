"""The /v2 API behind the redesigned website.

Everything the old site stored stays where it is and is never written to, apart from new
accounts and changed names or passwords in `basketball.users`. The new site keeps its data in four gs_* tables, and
copies the old teams, games and tournaments into them (see import_old).

Nothing here keeps running totals. Records, averages and standings are counted from the
plays of each game, so saving or finishing a game twice can never count it twice.
"""
import json
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import anyio
import jwt
import pymysql
from fastapi import APIRouter, Depends, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field, field_validator

TABLES = [
    """CREATE TABLE IF NOT EXISTS gs_teams (
        id VARCHAR(50) PRIMARY KEY, owner VARCHAR(20) NOT NULL, data JSON NOT NULL,
        gone TINYINT NOT NULL DEFAULT 0, made BIGINT NOT NULL, KEY k_owner (owner))""",
    """CREATE TABLE IF NOT EXISTS gs_games (
        id VARCHAR(50) PRIMARY KEY, owner VARCHAR(20) NOT NULL, cup VARCHAR(50) DEFAULT NULL,
        done TINYINT NOT NULL DEFAULT 0, gone TINYINT NOT NULL DEFAULT 0, old TINYINT NOT NULL DEFAULT 0,
        ver INT NOT NULL DEFAULT 1, sid VARCHAR(40) DEFAULT NULL, saved BIGINT NOT NULL, ended BIGINT DEFAULT NULL,
        data JSON NOT NULL, KEY k_done (done, ended), KEY k_cup (cup), KEY k_owner (owner))""",
    """CREATE TABLE IF NOT EXISTS gs_cups (
        id VARCHAR(50) PRIMARY KEY, owner VARCHAR(20) NOT NULL, data JSON NOT NULL,
        gone TINYINT NOT NULL DEFAULT 0, made BIGINT NOT NULL, KEY k_owner (owner))""",
]
PAINT = [["#c8202b", "#111318"], ["#1d4ed0", "#f4b821"], ["#f2b100", "#16181d"], ["#ee6215", "#ffffff"], ["#176c43", "#f1e6c8"],
         ["#0b93b8", "#0d2a3d"], ["#6d28b8", "#f4b821"], ["#23272f", "#c9ced6"], ["#f4f4f1", "#c8202b"], ["#a8c7e8", "#17335c"]]
KINDS = {"fg", "ft", "reb", "ast", "pf", "tf", "uf", "to"}
NEWEST = 400  # finished games sent to the site; tournament games are always sent
now_ms = lambda: int(time.time() * 1000)
LETTERS = "ACDEFGHJKLMNPQRTUVWXY34679"
code = lambda n=6: "".join(secrets.choice(LETTERS) for _ in range(n))


def ink(c: str) -> str:
    n = int(c[1:], 16)
    f = lambda v: (v / 255) / 12.92 if v / 255 <= .04 else ((v / 255 + .055) / 1.055) ** 2.4
    return "#16181d" if .2126 * f(n >> 16) + .7152 * f(n >> 8 & 255) + .0722 * f(n & 255) > .3 else "#fff"


# ---------------------------------------------------------------- rules
def score(ev) -> List[int]:
    s = [0, 0]
    for e in ev:
        s[e["s"]] += e.get("p") or 0
    return s


def draw(fmt: str, ids: List[str]) -> List[dict]:
    """The same draw as frontend/src/arena/data.js: league = everyone meets once, knockout = byes first."""
    out: List[dict] = []
    put = lambda r, i, a=None, b=None, bye=False: out.append({"r": r, "i": i, "a": a, "b": b, "bye": bye, "gid": None, "at": ""})
    if fmt == "league":
        q: List[Optional[str]] = ids + [None] if len(ids) % 2 else list(ids)
        n = len(q)
        for r in range(1, n):
            i = 0
            for k in range(n // 2):
                if q[k] and q[n - 1 - k]:
                    put(r, i, q[k], q[n - 1 - k]); i += 1
            q.insert(1, q.pop())
        return out
    size = 2
    while size < len(ids):
        size *= 2
    byes, left = size - len(ids), list(ids)
    for i in range(size // 2):
        a = left.pop(0)
        put(1, i, a, None if i < byes else left.pop(0), i < byes)
    r, n = 2, size // 4
    while n >= 1:
        for i in range(n):
            put(r, i)
        r, n = r + 1, n // 2
    return out


def settle(cup: dict, wins: Dict[str, str]) -> None:
    """Winners go through. wins = {game id: winning team id} for finished games."""
    if cup["format"] != "knockout":
        return
    at = {(f["r"], f["i"]): f for f in cup["fix"]}
    for f in sorted(cup["fix"], key=lambda f: f["r"]):
        if f["r"] == 1:
            continue
        for j, k in enumerate("ab"):
            p = at[(f["r"] - 1, f["i"] * 2 + j)]
            f[k] = p["a"] if p["bye"] else wins.get(p["gid"]) if p["gid"] else None


def check_events(raw: List[dict], g: dict, kept: List[dict]) -> List[dict]:
    """Plays come from a browser, so points are worked out here and anything odd is refused."""
    bad = lambda why: HTTPException(422, f"This game could not be saved: {why}.")
    if len(raw) > 2000:
        raise bad("too many plays")
    men, out = [len(g["a"]["men"]), len(g["b"]["men"])], []
    olds = [e for e in kept if e.get("k") == "old"]
    for e in raw:
        try:
            k, s, w, t = e.get("k"), e.get("s"), e.get("w"), float(e.get("t", 0))
            if k == "old":  # totals from the old website: only ever what was imported
                if e not in olds:
                    raise bad("unknown play")
                out.append(e); continue
            if k not in KINDS or s not in (0, 1) or isinstance(s, bool) or not 0 <= t <= g["full"] + 1:
                raise bad("unknown play")
            if w is not None and (isinstance(w, bool) or not isinstance(w, int) or not 0 <= w < men[s]):
                raise bad("unknown player")
            o: Dict[str, Any] = {"t": round(t, 1), "k": k, "s": s, "w": w, "p": 0}
            if k in ("fg", "ft"):
                v = 1 if k == "ft" else e.get("v")
                if v not in (1, 2):
                    raise bad("a shot is worth 1 or 2")
                o.update(v=v, made=bool(e.get("made")), p=v if e.get("made") else 0)
                if e.get("x") is not None:
                    o.update(x=max(-8., min(8., round(float(e["x"]), 2))), y=max(0., min(11.5, round(float(e["y"]), 2))))
            out.append(o)
        except (TypeError, ValueError, KeyError, AttributeError):
            raise bad("unknown play")
    return out


# ---------------------------------------------------------------- what the site sends
class SignUp(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9._-]+$")
    password: str = Field(min_length=8, max_length=64)


class LogIn(BaseModel):
    username: str = Field(max_length=100)
    password: str = Field(max_length=200)


class MeIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    password: Optional[str] = Field(default=None, min_length=8, max_length=64)
    current: Optional[str] = Field(default=None, max_length=200)


class Man(BaseModel):
    k: Optional[str] = Field(default=None, max_length=20)
    no: int = Field(ge=0, le=99)
    name: str = Field(default="", max_length=100)
    uid: Optional[str] = Field(default=None, max_length=20)


class TeamIn(BaseModel):
    n: str = Field(min_length=1, max_length=100)
    c: str = Field(pattern=r"^#[0-9a-f]{6}$")
    c2: str = Field(pattern=r"^#[0-9a-f]{6}$")
    men: List[Man] = Field(min_length=3, max_length=4)

    @field_validator("n")
    @classmethod
    def trim(cls, v):
        if not v.strip():
            raise ValueError("empty")
        return v.strip()


class GameIn(BaseModel):
    a: str
    b: str
    full: int = Field(default=600, ge=60, le=3600)
    shotOn: bool = True
    toOn: bool = True
    cup: Optional[str] = None
    fix: Optional[int] = None


class SaveIn(BaseModel):
    ver: int
    sid: str = Field(max_length=40)
    ev: List[Dict[str, Any]]
    T: float = Field(ge=0, le=3601)
    on: bool = False
    ot: bool = False
    base: int = 0
    to: List[int] = Field(default=[0, 0], min_length=2, max_length=2)
    done: bool = False


class CupIn(BaseModel):
    n: str = Field(min_length=1, max_length=150)
    format: str = Field(pattern="^(league|knockout)$")
    teams: List[str] = Field(min_length=2, max_length=8)


class TimeIn(BaseModel):
    fix: int = Field(ge=0)
    at: str = Field(pattern=r"^(\d{4}-\d\d-\d\dT\d\d:\d\d)?$")


class Hub:
    """Everyone watching. They only listen: what they send is ignored."""
    def __init__(self):
        self.all = set()

    async def send(self, msg: dict):
        text = json.dumps(msg)

        async def one(ws):
            try:
                with anyio.fail_after(5):
                    await ws.send_text(text)
            except Exception:
                self.all.discard(ws)
        async with anyio.create_task_group() as tg:
            for ws in list(self.all):
                tg.start_soon(one, ws)


def install(app, connect, pwd, make_old_table):
    """connect(database) -> PyMySQL connection, pwd = passlib context (both from main.py)."""
    api, hub, ready, gate = APIRouter(prefix="/v2"), Hub(), threading.Event(), threading.Lock()
    secret = os.getenv("JWT_SECRET", "")
    if len(secret) < 16:  # without a real secret anyone could make a login: use one that lasts until the next restart
        print("JWT_SECRET is missing or too short: people are logged out whenever the server restarts")
        secret = secrets.token_urlsafe(48)

    class DB:
        def __enter__(self):
            if not ready.is_set():
                with gate:
                    if not ready.is_set():
                        prepare(connect); ready.set()
            self.con = connect("basketball"); self.cur = self.con.cursor(); return self

        def __exit__(self, kind, *_):
            try:
                self.con.rollback() if kind else self.con.commit()
            finally:
                self.con.close()

        def all(self, sql, *a):
            self.cur.execute(sql, a); return self.cur.fetchall()

        def one(self, sql, *a):
            self.cur.execute(sql, a); return self.cur.fetchone()

        def run(self, sql, *a):
            return self.cur.execute(sql, a)

    def tell(msg):
        try:
            anyio.from_thread.run(hub.send, msg)
        except Exception as e:  # watching is a bonus, saving is not
            print("could not tell viewers:", type(e).__name__)

    # ------------------------------------------------------------ accounts
    def token(uid):
        return jwt.encode({"uid": uid, "v": 2, "exp": datetime.now(timezone.utc) + timedelta(days=30)}, secret, algorithm="HS256")

    def maybe(authorization: str = Header(default="")) -> Optional[str]:
        try:
            p = jwt.decode(authorization.removeprefix("Bearer "), secret, algorithms=["HS256"])
            return p["uid"] if p.get("v") == 2 else None
        except (jwt.InvalidTokenError, KeyError):
            return None

    def need(uid: Optional[str] = Depends(maybe)) -> str:
        if not uid:
            raise HTTPException(401, "Log in again to do this.")
        return uid

    tries: Dict[str, deque] = defaultdict(deque)

    def slow_down(key: str, most: int, secs: int):
        q, t = tries[key], time.time()
        while q and q[0] < t - secs:
            q.popleft()
        if len(q) >= most:
            raise HTTPException(429, "Too many tries. Wait a few minutes and try again.")
        q.append(t)
        if len(tries) > 5000:
            for k in [k for k, v in list(tries.items()) if not v or v[-1] < t - 3600]:
                tries.pop(k, None)

    who = lambda r: (r.headers.get("x-forwarded-for") or (r.client.host if r.client else "")).split(",")[0].strip()
    person = lambda u: {"id": u["user_id"], "name": u["name"], "username": u["username"]}

    @api.post("/signup")
    def signup(b: SignUp, r: Request):
        slow_down("up " + who(r), 10, 3600)
        name = b.name.strip()
        if not name:
            raise HTTPException(422, "Enter your name.")
        with DB() as db:
            for _ in range(5):
                uid = "USR" + secrets.token_hex(4)
                try:
                    db.run("INSERT INTO users (username, password_hash, user_id, name) VALUES (%s,%s,%s,%s)", b.username, pwd.hash(b.password), uid, name)
                    break
                except pymysql.err.IntegrityError:
                    if db.one("SELECT 1 FROM users WHERE username=%s", b.username):
                        raise HTTPException(409, "This username is taken. Try another one.")
            else:
                raise HTTPException(500, "Something went wrong. Try again.")
        try:  # the old website needs this table; without it, going back to that site would break new accounts
            make_old_table(uid)
        except Exception as e:
            print("no old-style table for a new account:", type(e).__name__)
        return {"token": token(uid), "me": {"id": uid, "name": name, "username": b.username}}

    @api.post("/login")
    def login(b: LogIn, r: Request):
        slow_down(f"in {who(r)} {b.username.lower()}", 10, 300)
        with DB() as db:
            u = db.one("SELECT user_id, username, name, password_hash FROM users WHERE username=%s", b.username.strip())
        ok = False
        try:
            ok = bool(u) and pwd.verify(b.password, u["password_hash"])
        except ValueError:
            pass
        if not ok:
            raise HTTPException(401, "That username and password don't match.")
        tries.pop(f"in {who(r)} {b.username.lower()}", None)
        return {"token": token(u["user_id"]), "me": person(u)}

    @api.put("/me")
    def change_me(b: MeIn, r: Request, uid: str = Depends(need)):
        with DB() as db:
            u = db.one("SELECT password_hash, username FROM users WHERE user_id=%s", uid)
            if not u:
                raise HTTPException(401, "Log in again to do this.")
            if not b.name.strip():
                raise HTTPException(422, "Enter your name.")
            if b.password:
                slow_down("pw " + uid, 10, 300)
                if not b.current or not pwd.verify(b.current, u["password_hash"]):
                    raise HTTPException(403, "Your current password isn't right.")
                db.run("UPDATE users SET password_hash=%s WHERE user_id=%s", pwd.hash(b.password), uid)
            db.run("UPDATE users SET name=%s WHERE user_id=%s", b.name.strip(), uid)
        return {"me": {"id": uid, "name": b.name.strip(), "username": u["username"]}}

    # ------------------------------------------------------------ reading
    def names(db, teams):
        """players linked to an account always carry that account's current name"""
        ids = {m["uid"] for t in teams for m in t["men"] if m.get("uid")}
        if ids:
            got = {u["user_id"]: u["name"] for u in db.all(f"SELECT user_id, name FROM users WHERE user_id IN ({','.join(['%s'] * len(ids))})", *ids)}
            for t in teams:
                for m in t["men"]:
                    m["name"] = got.get(m.get("uid"), m["name"])

    def team_out(r):
        return {**json.loads(r["data"]), "id": r["id"], "owner": r["owner"]}

    def game_out(r):
        return {**json.loads(r["data"]), "id": r["id"], "owner": r["owner"], "cup": r["cup"], "done": bool(r["done"]), "ver": r["ver"], "saved": r["saved"], "ended": r["ended"]}

    def cup_out(r):
        return {**json.loads(r["data"]), "id": r["id"], "owner": r["owner"]}

    def get(db, table, id, uid=None, lock=False):
        r = db.one(f"SELECT * FROM {table} WHERE id=%s AND gone=0" + (" FOR UPDATE" if lock else ""), id)
        if not r:
            raise HTTPException(404, {"gs_teams": "This team no longer exists.", "gs_games": "No game has this ID.", "gs_cups": "This tournament no longer exists."}[table])
        if uid and r["owner"] != uid:
            raise HTTPException(403, "Only the person who made this can change it.")
        return r

    @api.get("/all")
    def everything(uid: Optional[str] = Depends(maybe)):
        with DB() as db:
            teams = [team_out(r) for r in db.all("SELECT * FROM gs_teams WHERE gone=0 ORDER BY made DESC")]
            names(db, teams)
            games = {r["id"]: game_out(r) for r in db.all("SELECT * FROM gs_games WHERE gone=0 AND done=1 ORDER BY ended DESC LIMIT %s", NEWEST)}
            games.update((r["id"], game_out(r)) for r in db.all("SELECT * FROM gs_games WHERE gone=0 AND (cup IS NOT NULL OR (done=0 AND (saved>%s OR owner=%s)))", now_ms() - 7200_000, uid or ""))
            cups = [cup_out(r) for r in db.all("SELECT * FROM gs_cups WHERE gone=0 ORDER BY made DESC")]
            me = db.one("SELECT user_id, username, name FROM users WHERE user_id=%s", uid) if uid else None
        return {"now": now_ms(), "me": person(me) if me else None, "teams": teams, "games": list(games.values()), "cups": cups}

    @api.get("/games/{id}")
    def one_game(id: str):
        with DB() as db:
            return {"now": now_ms(), "game": game_out(get(db, "gs_games", id))}

    # ------------------------------------------------------------ teams
    def clean(db, b: TeamIn, was: Optional[dict] = None):
        nos, uids, had = [m.no for m in b.men], [m.uid for m in b.men if m.uid], {m["k"] for m in was["men"]} if was else set()
        if len(set(nos)) < len(nos):
            raise HTTPException(422, "Two players have the same number.")
        if len(set(uids)) < len(uids):
            raise HTTPException(422, "The same player is in the team twice.")
        men, used = [], set()
        for m in b.men:
            name = m.name.strip()
            if m.uid:
                u = db.one("SELECT user_id, name FROM users WHERE user_id=%s", m.uid.strip())
                if not u:
                    raise HTTPException(422, f"No player has the ID {m.uid.strip()}.")
                name, m.uid = u["name"], u["user_id"]
            if not name:
                raise HTTPException(422, "Every player needs a name.")
            k = m.k if m.k in had and m.k not in used else code(8)  # keeps their past games when the team is edited
            used.add(k)
            men.append({"k": k, "no": m.no, "name": name, "uid": m.uid or None})
        return {"n": b.n, "ab": b.n[:3].upper(), "c": b.c, "c2": b.c2, "ink": ink(b.c), "star": 0, "men": men}

    @api.post("/teams")
    def add_team(b: TeamIn, uid: str = Depends(need)):
        with DB() as db:
            d, id = clean(db, b), "T" + code(7)
            db.run("INSERT INTO gs_teams (id, owner, data, made) VALUES (%s,%s,%s,%s)", id, uid, json.dumps(d), now_ms())
        return {"team": {**d, "id": id, "owner": uid}}

    @api.put("/teams/{id}")
    def edit_team(id: str, b: TeamIn, uid: str = Depends(need)):
        with DB() as db:
            was = team_out(get(db, "gs_teams", id, uid, True))
            d = clean(db, b, was)
            db.run("UPDATE gs_teams SET data=%s WHERE id=%s", json.dumps(d), id)
        return {"team": {**d, "id": id, "owner": uid}}

    @api.delete("/teams/{id}")
    def drop_team(id: str, uid: str = Depends(need)):
        with DB() as db:
            get(db, "gs_teams", id, uid, True)
            done = {r["id"] for r in db.all("SELECT id FROM gs_games WHERE done=1 AND gone=0 AND cup IS NOT NULL")}
            for r in db.all("SELECT * FROM gs_cups WHERE gone=0"):
                c = json.loads(r["data"])
                if id in c["teams"] and any(not f["bye"] and f["gid"] not in done for f in c["fix"]):
                    raise HTTPException(409, "This team is in a tournament. Finish or delete the tournament first.")
            db.run("UPDATE gs_teams SET gone=1 WHERE id=%s", id)
        return {"ok": True}

    # ------------------------------------------------------------ games
    @api.post("/games")
    def new_game(b: GameIn, uid: str = Depends(need)):
        with DB() as db:
            cup = None
            if b.cup:
                cup = cup_out(get(db, "gs_cups", b.cup, uid, True))
                f = cup["fix"][b.fix] if b.fix is not None and 0 <= b.fix < len(cup["fix"]) else None
                if not f or f["bye"] or {f["a"], f["b"]} != {b.a, b.b}:
                    raise HTTPException(409, "This game isn't in the tournament any more.")
                if f["gid"]:
                    raise HTTPException(409, "This game has already been started.")
                b.a, b.b = f["a"], f["b"]
            if b.a == b.b:
                raise HTTPException(422, "Pick two different teams.")
            two = [team_out(get(db, "gs_teams", t)) for t in (b.a, b.b)]
            names(db, two)
            for t in two:
                t.pop("owner")
            id, t = code(), now_ms()
            d = {"a": two[0], "b": two[1], "ev": [], "end": 0, "full": b.full, "shotOn": b.shotOn, "toOn": b.toOn, "T": 0, "on": False, "ot": False, "base": 0, "to": [0, 0]}
            db.run("INSERT INTO gs_games (id, owner, cup, saved, data) VALUES (%s,%s,%s,%s,%s)", id, uid, b.cup, t, json.dumps(d))
            if cup:
                cup["fix"][b.fix]["gid"] = id
                keep(db, cup)
        return {"now": t, "game": {**d, "id": id, "owner": uid, "cup": b.cup, "done": False, "ver": 1, "saved": t, "ended": None}, "cup": cup}

    def keep(db, cup):
        db.run("UPDATE gs_cups SET data=%s WHERE id=%s", json.dumps({k: cup[k] for k in ("n", "format", "teams", "fix")}), cup["id"])

    def advance(db, cup):
        wins = {}
        for r in db.all("SELECT id, data FROM gs_games WHERE cup=%s AND done=1 AND gone=0", cup["id"]):
            g = json.loads(r["data"]); s = score(g["ev"])
            wins[r["id"]] = (g["a"] if s[0] > s[1] else g["b"])["id"]
        settle(cup, wins); keep(db, cup)

    def onward(cup, gid):
        """has the game after this one been started?"""
        f = next((f for f in cup["fix"] if f["gid"] == gid), None)
        return bool(f) and cup["format"] == "knockout" and any(x["gid"] for x in cup["fix"] if x["r"] == f["r"] + 1 and x["i"] == f["i"] // 2)

    @api.put("/games/{id}")
    def save_game(id: str, b: SaveIn, uid: str = Depends(need)):
        with DB() as db:
            # the tournament is locked first, always in this order, so two saves can't block each other
            first = get(db, "gs_games", id, uid)
            cup = None
            if first["cup"]:
                c = db.one("SELECT * FROM gs_cups WHERE id=%s AND gone=0 FOR UPDATE", first["cup"])
                cup = cup_out(c) if c else None
            r = db.one("SELECT * FROM gs_games WHERE id=%s FOR UPDATE", id)
            if r["ver"] != b.ver and r["sid"] != b.sid:
                raise HTTPException(409, "This game was changed on another device.")
            g, t = json.loads(r["data"]), now_ms()
            ev = check_events(b.ev, g, g["ev"]); s = score(ev)
            if b.done and s[0] == s[1]:
                raise HTTPException(422, "A game can't end level.")
            if r["done"] and cup and onward(cup, id) and (not b.done or (score(g["ev"])[0] > score(g["ev"])[1]) != (s[0] > s[1])):
                raise HTTPException(409, "The next round has already started, so this result stays.")
            g.update(ev=ev, T=min(b.T, g["full"]), on=b.on and not b.done, ot=b.ot, base=b.base, to=b.to,
                     end=max([1, b.T] + [e["t"] for e in ev]) if b.done else 0)
            ended = (r["ended"] or t) if b.done else None
            db.run("UPDATE gs_games SET data=%s, done=%s, ended=%s, saved=%s, sid=%s, ver=ver+1 WHERE id=%s", json.dumps(g), int(b.done), ended, t, b.sid, id)
            if cup and (b.done or r["done"]):
                advance(db, cup)
            out = {**g, "id": id, "owner": uid, "cup": r["cup"], "done": b.done, "ver": r["ver"] + 1, "saved": t, "ended": ended}
        tell({"now": t, "game": out, "cup": cup})
        return {"now": t, "ver": out["ver"], "ended": ended, "cup": cup}

    @api.delete("/games/{id}")
    def drop_game(id: str, uid: str = Depends(need)):
        with DB() as db:
            first, cup = get(db, "gs_games", id, uid), None
            if first["cup"]:
                c = db.one("SELECT * FROM gs_cups WHERE id=%s AND gone=0 FOR UPDATE", first["cup"])
                cup = cup_out(c) if c else None
            r = get(db, "gs_games", id, uid, True)
            if r["done"]:
                raise HTTPException(409, "Finished games stay.")
            db.run("UPDATE gs_games SET gone=1 WHERE id=%s", id)
            if cup:
                for f in cup["fix"]:
                    if f["gid"] == id:
                        f["gid"] = None
                keep(db, cup)
        tell({"now": now_ms(), "gone": id, "cup": cup})
        return {"cup": cup}

    # ------------------------------------------------------------ tournaments
    def cup_teams(db, ids):
        if len(set(ids)) < len(ids):
            raise HTTPException(422, "A team is in there twice.")
        for t in ids:
            get(db, "gs_teams", t)

    @api.post("/cups")
    def new_cup(b: CupIn, uid: str = Depends(need)):
        if not b.n.strip():
            raise HTTPException(422, "Give the tournament a name.")
        with DB() as db:
            cup_teams(db, b.teams)
            c = {"n": b.n.strip(), "format": b.format, "teams": b.teams, "fix": draw(b.format, b.teams), "id": "C" + code(7), "owner": uid}
            settle(c, {})
            db.run("INSERT INTO gs_cups (id, owner, data, made) VALUES (%s,%s,'{}',%s)", c["id"], uid, now_ms())
            keep(db, c)
        return {"cup": c}

    @api.put("/cups/{id}")
    def edit_cup(id: str, b: CupIn, uid: str = Depends(need)):
        if not b.n.strip():
            raise HTTPException(422, "Give the tournament a name.")
        with DB() as db:
            c = cup_out(get(db, "gs_cups", id, uid, True)); c["n"] = b.n.strip()
            if b.format != c["format"] or b.teams != c["teams"]:
                if any(f["gid"] for f in c["fix"]):
                    raise HTTPException(409, "Games have started, so the teams and the format stay as they are.")
                cup_teams(db, b.teams)
                c.update(format=b.format, teams=b.teams, fix=draw(b.format, b.teams)); settle(c, {})
            keep(db, c)
        return {"cup": c}

    @api.put("/cups/{id}/time")
    def cup_time(id: str, b: TimeIn, uid: str = Depends(need)):
        with DB() as db:
            c = cup_out(get(db, "gs_cups", id, uid, True))
            if b.fix >= len(c["fix"]):
                raise HTTPException(404, "This game isn't in the tournament any more.")
            c["fix"][b.fix]["at"] = b.at; keep(db, c)
        return {"cup": c}

    @api.delete("/cups/{id}")
    def drop_cup(id: str, uid: str = Depends(need)):
        with DB() as db:
            get(db, "gs_cups", id, uid, True)
            db.run("UPDATE gs_cups SET gone=1 WHERE id=%s", id)
            db.run("UPDATE gs_games SET cup=NULL WHERE cup=%s", id)  # games already played stay under Games
        return {"ok": True}

    # ------------------------------------------------------------ watching
    @api.websocket("/live")
    async def live(ws: WebSocket):
        await ws.accept(); hub.all.add(ws)
        try:
            while True:
                await ws.receive_text()
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            hub.all.discard(ws)

    app.include_router(api)


# ---------------------------------------------------------------- from the old website
def prepare(connect):
    con = connect("basketball")
    try:
        with con.cursor() as cur:
            for sql in TABLES:
                cur.execute(sql)
            con.commit()
            cur.execute("SELECT GET_LOCK('gs_import', 30) AS ok")
            try:
                import_old(con, cur)
                con.commit()
            except Exception as e:  # the new site still works without the old data, and the next start tries again
                con.rollback(); print("old data was not copied:", type(e).__name__, e)
            finally:
                cur.execute("SELECT RELEASE_LOCK('gs_import')")
    finally:
        con.close()


def import_old(con, cur):
    """Copy what is new in the old tables. Runs at every start; ids stay the same, so nothing is copied twice,
    and something deleted on the new site stays deleted. The old tables are only read."""
    def rows(sql, *a):
        try:
            cur.execute(sql, a); return cur.fetchall()
        except pymysql.err.MySQLError as e:
            print("import skipped:", e.args[0] if e.args else type(e).__name__); return []
    t0 = now_ms()
    names = {u["user_id"]: u["name"] for u in rows("SELECT user_id, name FROM users")}
    look, have = {}, {r["id"] for r in rows("SELECT id FROM gs_teams")}

    def team(id, n, ids, numbers=(4, 7, 11, 23)):
        c, c2 = PAINT[sum(ord(x) * (i + 1) for i, x in enumerate(id or n)) % len(PAINT)]
        men = [{"k": p, "no": numbers[j], "name": names.get(p) or "Player", "uid": p if p in names else None} for j, p in enumerate(ids) if p]
        return {"n": n, "ab": n[:3].upper(), "c": c, "c2": c2, "ink": ink(c), "star": 0, "men": men}
    for r in rows("SELECT * FROM teams ORDER BY Sl"):
        ids = [r.get(f"player{i}_id") for i in (1, 2, 3, 4)]
        look[r["team_id"]] = team(r["team_id"], r["team_name"], ids)
        if r["team_id"] not in have:
            cur.execute("INSERT IGNORE INTO gs_teams (id, owner, data, made) VALUES (%s,%s,%s,%s)", (r["team_id"], r["creator_id"], json.dumps(look[r["team_id"]]), t0 - 10_000_000 + (r.get("Sl") or 0)))

    kept = {r["id"]: r for r in rows("SELECT id, done, ver, old, saved FROM gs_games WHERE old=1")}
    tables = [list(r.values())[0] for r in rows("SELECT table_name FROM information_schema.tables WHERE table_schema='user_games'")]
    for uid in tables:
        if not re.fullmatch(r"USR[0-9A-Za-z]{1,17}", uid):
            continue  # leftovers of the old "start match" button
        for r in rows(f"SELECT * FROM user_games.`{uid}` ORDER BY Game_no"):
            was = kept.get(r["game_id"])
            if was and (was["done"] or was["ver"] > 1):
                continue  # finished, or already carried on here
            try:
                d = json.loads(r["game_data"]) if r["game_data"] else {}
            except ValueError:
                d = {}
            two, ev = [], []
            clk = d.get("gameClock") or {}
            full = int(clk.get("initialDuration") or 600); left = clk.get("remaining"); left = full if left is None else int(left)
            full = max(60, min(3600, full)); at = max(0, min(full, full - left))
            stats = d.get("playerStats") or {k: {"points": v} for k, v in (d.get("playerScores") or {}).items()}
            for s, side in enumerate("AB"):
                ids = (r[f"team{side}_players"] or "").split(",")
                tid = r.get(f"team{side}_id") or f"{r['game_id']}{side}"
                tm = {**(look.get(tid) or {}), **{k: v for k, v in team(tid, r[f"team{side}_name"], ids[:4]).items()}, "id": tid}
                two.append(tm); total = 0; w = -1
                for j, p in enumerate(ids[:4]):
                    if not p:
                        continue
                    w += 1
                    x = stats.get(p) or stats.get(f"{side}-{j}") or {}
                    x = {k: int(x.get(k) or 0) for k in ("points", "rebounds", "assists")}
                    total += x["points"]
                    if any(x.values()):
                        ev.append({"t": at, "k": "old", "s": s, "w": w, "p": x["points"], "reb": x["rebounds"], "ast": x["assists"], "pf": 0})
                rest, fouls = int(d.get(f"score{side}") or 0) - total, int(d.get(f"foul{side}") or 0)
                if rest or fouls:
                    ev.append({"t": at, "k": "old", "s": s, "w": None, "p": rest, "reb": 0, "ast": 0, "pf": fouls})
            if any(not t["men"] for t in two):
                continue
            done = r["status"] == "finished"
            saved = int(clk.get("lastUpdated") or 0)
            saved = saved if 1_500_000_000_000 < saved <= t0 else t0 - 30 * 86400_000 + (r.get("Game_no") or 0) * 1000
            g = {"a": two[0], "b": two[1], "ev": ev, "end": at if done else 0, "full": full, "shotOn": True, "toOn": True, "T": at, "on": False, "ot": False, "base": 0, "to": [0, 0], "old": True}
            cur.execute("""INSERT INTO gs_games (id, owner, done, old, saved, ended, data) VALUES (%s,%s,%s,1,%s,%s,%s)
                ON DUPLICATE KEY UPDATE done=VALUES(done), saved=VALUES(saved), ended=VALUES(ended), data=VALUES(data)""", (r["game_id"], uid, int(done), saved, saved if done else None, json.dumps(g)))

    cups = {r["id"] for r in rows("SELECT id FROM gs_cups")}
    for r in rows("SELECT * FROM tournament_management.tournaments"):
        id = f"C{r['tournament_id']}"
        if id in cups:
            continue
        fx = rows("SELECT * FROM tournament_management.tournament_fixtures WHERE tournament_id=%s ORDER BY fixture_id", r["tournament_id"])
        ids = [x["team_id"] for x in rows("SELECT team_id FROM tournament_management.tournament_teams WHERE tournament_id=%s", r["tournament_id"])]
        fmt = "knockout" if str(r["format"]).lower().startswith("knock") else "league"
        if len(ids) < 2:
            continue
        if fmt == "knockout" and fx and len(fx) & (len(fx) - 1) == 0 and all(f["team_b_id"] for f in fx):
            ids = [t for f in fx for t in (f["team_a_id"], f["team_b_id"])]  # keep the pairs that were drawn
        c = {"n": r["name"], "format": fmt, "teams": ids, "fix": draw(fmt, ids)}
        when = {frozenset((f["team_a_id"], f["team_b_id"])): f["scheduled_time"] for f in fx if f.get("scheduled_time")}
        for f in c["fix"]:
            t = when.get(frozenset((f["a"], f["b"])))
            if t:
                f["at"] = t.strftime("%Y-%m-%dT%H:%M")
        settle(c, {})
        cur.execute("INSERT IGNORE INTO gs_cups (id, owner, data, made) VALUES (%s,%s,%s,%s)", (id, r["created_by_user_id"], json.dumps(c), t0 - 10_000_000 + r["tournament_id"]))

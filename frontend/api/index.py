"""The server behind the website: accounts, teams, games and tournaments under /v2.

Runs on Vercel next to the website and keeps everything in a Postgres database (DATABASE_URL).
Copies of this program come and go, so nothing is remembered between requests except in the database.

Nothing here keeps running totals. Records, averages and standings are counted from the
plays of each game, so saving or finishing a game twice can never count it twice.
"""
import hashlib
import json
import os
import secrets
import smtplib
import threading
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Any, Dict, List, Optional

import bcrypt
import jwt
import psycopg
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg.rows import dict_row
from pydantic import BaseModel, Field, field_validator

TABLES = """
SELECT pg_advisory_xact_lock(2121);
CREATE TABLE IF NOT EXISTS gs_users (id TEXT PRIMARY KEY, username TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, made BIGINT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS gs_users_username ON gs_users (lower(username));
CREATE INDEX IF NOT EXISTS gs_users_id ON gs_users (lower(id));
CREATE TABLE IF NOT EXISTS gs_teams (id TEXT PRIMARY KEY, owner TEXT NOT NULL, data TEXT NOT NULL, gone SMALLINT NOT NULL DEFAULT 0, made BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS gs_games (id TEXT PRIMARY KEY, owner TEXT NOT NULL, cup TEXT, done SMALLINT NOT NULL DEFAULT 0, gone SMALLINT NOT NULL DEFAULT 0,
    ver INT NOT NULL DEFAULT 1, sid TEXT, saved BIGINT NOT NULL, ended BIGINT, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS gs_games_id ON gs_games (lower(id));
CREATE INDEX IF NOT EXISTS gs_games_saved ON gs_games (saved);
CREATE INDEX IF NOT EXISTS gs_games_ended ON gs_games (done, ended);
CREATE INDEX IF NOT EXISTS gs_games_cup ON gs_games (cup);
CREATE INDEX IF NOT EXISTS gs_games_owner ON gs_games (owner, done);
CREATE TABLE IF NOT EXISTS gs_cups (id TEXT PRIMARY KEY, owner TEXT NOT NULL, data TEXT NOT NULL, gone SMALLINT NOT NULL DEFAULT 0, made BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS gs_tries (k TEXT NOT NULL, at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS gs_tries_k ON gs_tries (k, at);
CREATE TABLE IF NOT EXISTS gs_keys (k TEXT PRIMARY KEY, v TEXT NOT NULL);
INSERT INTO gs_keys VALUES ('rev', '1') ON CONFLICT DO NOTHING;
ALTER TABLE gs_users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE gs_games ADD COLUMN IF NOT EXISTS own TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE gs_games ADD COLUMN IF NOT EXISTS ask TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE gs_games ADD COLUMN IF NOT EXISTS nay TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS gs_games_own ON gs_games USING gin (own);
CREATE TABLE IF NOT EXISTS gs_codes (uid TEXT PRIMARY KEY, code TEXT NOT NULL, until BIGINT NOT NULL);
"""
# A game counts in records and stats once the owners of both teams agree. own = owners other than the person who
# scores it, ask = those who haven't answered yet, nay = those who said no. A tournament asks once for all its games.
GONE = "gone"  # stands for the owner of something whose account was deleted
KINDS = {"fg", "ft", "reb", "ast", "pf", "tf", "uf", "to"}
NEWEST = 500  # finished games sent to the site; tournament games are always sent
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
    """The same draw as src/arena/data.js: league = everyone meets once, knockout = byes first."""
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


def check_events(raw: List[dict], g: dict) -> List[dict]:
    """Plays come from a browser, so points are worked out here and anything odd is refused."""
    bad = lambda why: HTTPException(422, f"This game could not be saved: {why}.")
    if len(raw) > 2000:
        raise bad("too many plays")
    men, out = [len(g["a"]["men"]), len(g["b"]["men"])], []
    for e in raw:
        try:
            k, s, w, t = e.get("k"), e.get("s"), e.get("w"), float(e.get("t", 0))
            if k not in KINDS or type(s) is not int or s not in (0, 1) or not 0 <= t <= g["full"] + 1:
                raise bad("unknown play")
            if w is not None and (isinstance(w, bool) or not isinstance(w, int) or not 0 <= w < men[s]):
                raise bad("unknown player")
            o: Dict[str, Any] = {"t": round(t, 1), "k": k, "s": s, "w": w, "p": 0}
            if k in ("fg", "ft"):
                v = 1 if k == "ft" else e.get("v")
                if type(v) is not int or v not in (1, 2):
                    raise bad("a shot is worth 1 or 2")
                o.update(v=v, made=bool(e.get("made")), p=v if e.get("made") else 0)
                if e.get("x") is not None:
                    o.update(x=max(-8., min(8., round(float(e["x"]), 2))), y=max(0., min(11.5, round(float(e["y"]), 2))))
            out.append(o)
        except (TypeError, ValueError, KeyError, AttributeError):
            raise bad("unknown play")
    return out


# ---------------------------------------------------------------- what the site sends
MAIL = r"^$|^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$"


class SignUp(BaseModel):
    email: str = Field(default="", max_length=200, pattern=MAIL)
    name: str = Field(min_length=1, max_length=30)
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9._-]+$")
    password: str = Field(min_length=8, max_length=64)


class LogIn(BaseModel):
    username: str = Field(max_length=100)
    password: str = Field(max_length=200)


class ForgotIn(BaseModel):
    username: str = Field(max_length=100)


class ResetIn(BaseModel):
    username: str = Field(max_length=100)
    code: str = Field(max_length=20)
    password: str = Field(min_length=8, max_length=64)


class ByeIn(BaseModel):
    password: str = Field(max_length=200)


class AnswerIn(BaseModel):
    yes: bool


class MeIn(BaseModel):
    email: Optional[str] = Field(default=None, max_length=200, pattern=MAIL)  # None: stays as it is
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
    base: int = Field(default=0, ge=0, le=4000)
    seq: int = Field(default=0, ge=0, le=2**53)  # goes up with every save of one device
    to: List[int] = Field(default=[0, 0], min_length=2, max_length=2)
    done: bool = False


class CupIn(BaseModel):
    n: str = Field(min_length=1, max_length=150)
    format: str = Field(pattern="^(league|knockout)$")
    teams: List[str] = Field(min_length=2, max_length=8)


class TimeIn(BaseModel):
    fix: int = Field(ge=0)
    at: str = Field(pattern=r"^(\d{4}-\d\d-\d\dT\d\d:\d\d)?$")


def slim(e: dict):
    """a play as a short list, so that hundreds of games stay a small download; data.js turns it back"""
    l = [e["t"], e["k"], e["s"], e["w"], e.get("v"), int(bool(e.get("made"))), e.get("x"), e.get("y")]
    while l[-1] in (None, 0) and len(l) > 4:
        l.pop()
    return l


def connect():
    url = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")
    if not url:
        raise HTTPException(503, "The website isn't connected to its database yet.")
    # prepare_threshold: Neon's pooled address hands every transaction to another connection
    return psycopg.connect(url, row_factory=dict_row, prepare_threshold=None, connect_timeout=10)


keys: Dict[str, str] = {}
gate = threading.Lock()


def secret() -> str:
    """What logins are signed with: JWT_SECRET if it is set, else one made once and kept in the database."""
    if not keys.get("jwt"):
        own = os.getenv("JWT_SECRET", "")
        if len(own) < 32:
            with DB() as db:
                db.run("INSERT INTO gs_keys VALUES ('jwt', %s) ON CONFLICT DO NOTHING", secrets.token_urlsafe(48))
                own = db.one("SELECT v FROM gs_keys WHERE k='jwt'")["v"]
        keys["jwt"] = own
    return keys["jwt"]


class DB:
    def __enter__(self):
        self.con = connect()
        try:
            if not keys.get("ready"):
                with gate:
                    if not keys.get("ready"):
                        self.con.execute(TABLES); self.con.commit(); keys["ready"] = "yes"
        except BaseException:
            self.con.close(); raise
        return self

    def __exit__(self, kind, *_):
        try:
            self.con.rollback() if kind else self.con.commit()
        finally:
            self.con.close()

    def all(self, sql, *a):
        return self.con.execute(sql, a or None).fetchall()

    def one(self, sql, *a):
        return self.con.execute(sql, a or None).fetchone()

    def run(self, sql, *a):
        return self.con.execute(sql, a or None).rowcount

    def news(self):
        """teams, finished games or tournaments changed: everyone's copy is out of date. Always the last step."""
        self.run("UPDATE gs_keys SET v=(v::bigint+1)::text WHERE k='rev'")

    def rev(self) -> int:
        return int(self.one("SELECT v FROM gs_keys WHERE k='rev'")["v"])


def can_mail() -> bool:
    return bool(os.getenv("GMAIL_USER") and os.getenv("GMAIL_APP_PASSWORD"))


def mail(to: str, subject: str, text: str) -> None:
    """Sent through a Gmail account, because the site has no web address of its own to send from."""
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = f"GameScorer <{os.environ['GMAIL_USER'].strip()}>", to, subject
    m.set_content(text)
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15) as s:
            s.login(os.environ["GMAIL_USER"].strip(), os.environ["GMAIL_APP_PASSWORD"].replace(" ", "")); s.send_message(m)
    except (OSError, smtplib.SMTPException) as e:
        print("mail failed:", type(e).__name__, flush=True)  # for Vercel's log, without the address
        raise HTTPException(502, "The email couldn't be sent. Try again in a few minutes.")


def hashed(p: str) -> str:
    return bcrypt.hashpw(p.encode()[:72], bcrypt.gensalt(11)).decode()


def fits(p: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode()[:72], h.encode())
    except ValueError:
        return False


def build() -> APIRouter:
    api = APIRouter(prefix="/v2")

    # ------------------------------------------------------------ accounts
    stamp = lambda h: hashlib.sha256(h.encode()).hexdigest()[:16]  # changes with the password, which ends every older login

    def token(uid, h):
        return jwt.encode({"uid": uid, "v": 3, "h": stamp(h), "exp": datetime.now(timezone.utc) + timedelta(days=30)}, secret(), algorithm="HS256")

    def maybe(authorization: str = Header(default="")) -> Optional[str]:
        if not authorization:
            return None
        try:
            p = jwt.decode(authorization.removeprefix("Bearer "), secret(), algorithms=["HS256"])
        except jwt.InvalidTokenError:
            return None
        if p.get("v") != 3:
            return None
        with DB() as db:
            u = db.one("SELECT hash FROM gs_users WHERE id=%s", p.get("uid"))
        return p["uid"] if u and stamp(u["hash"]) == p.get("h") else None

    def need(uid: Optional[str] = Depends(maybe)) -> str:
        if not uid:
            raise HTTPException(401, "Log in again to do this.")
        return uid

    def slow_down(key: str, most: int, secs: int):
        t = now_ms()
        with DB() as db:  # its own transaction, so a refused login still counts
            n = db.one("SELECT count(*) AS n FROM gs_tries WHERE k=%s AND at>%s", key, t - secs * 1000)["n"]
            if n < most:
                db.run("INSERT INTO gs_tries VALUES (%s,%s)", key, t)
            if secrets.randbelow(50) == 0:
                db.run("DELETE FROM gs_tries WHERE at<%s", t - 86400_000)
        if n >= most:
            raise HTTPException(429, "Too many tries. Wait a few minutes and try again.")

    who = lambda r: (r.headers.get("x-forwarded-for") or (r.client.host if r.client else "")).split(",")[0].strip()
    person = lambda u: {"id": u["id"], "name": u["name"], "username": u["username"], "email": u["email"] or ""}

    def welcome(to, name):
        """a wrong address shows at once this way, and not on the day the password is forgotten"""
        slow_down("mail to " + to.lower(), 5, 86400); slow_down("mail", 300, 86400)
        mail(to, "Your email for GameScorer", f"Hi {name},\n\nThis address is now set on your GameScorer account. If you forget your password, the code to set a new one comes here.\n\nIf you didn't do this, you can ignore this email.\n")

    @api.post("/signup")
    def signup(b: SignUp, r: Request):
        slow_down("up " + who(r), 40, 3600)  # phones on one mobile network or hall wifi share an address
        name = b.name.strip()
        if not name:
            raise HTTPException(422, "Enter your name.")
        h = hashed(b.password)
        with DB() as db:
            for _ in range(5):
                uid = "USR" + secrets.token_hex(4)
                if db.run("INSERT INTO gs_users (id, username, name, hash, made, email) VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING", uid, b.username, name, h, now_ms(), b.email or None):
                    break
                if db.one("SELECT 1 FROM gs_users WHERE lower(username)=lower(%s)", b.username):
                    raise HTTPException(409, "This username is taken. Try another one.")
            else:
                raise HTTPException(500, "Something went wrong. Try again.")
        if b.email and can_mail():
            try:
                welcome(b.email, name)
            except HTTPException:
                pass  # the account is there either way
        return {"token": token(uid, h), "me": {"id": uid, "name": name, "username": b.username, "email": b.email}}

    @api.post("/login")
    def login(b: LogIn, r: Request):
        slow_down("in " + who(r), 60, 300)
        slow_down(f"in {who(r)} {b.username.strip().lower()}", 10, 300)
        with DB() as db:
            u = db.one("SELECT * FROM gs_users WHERE lower(username)=lower(%s)", b.username.strip())
        if not u or not fits(b.password, u["hash"]):
            raise HTTPException(401, "That username and password don't match.")
        return {"token": token(u["id"], u["hash"]), "me": person(u)}

    @api.post("/forgot")
    def forgot(b: ForgotIn, r: Request):
        if not can_mail():
            raise HTTPException(503, "Resetting a password by email isn't set up yet.")
        name = b.username.strip()
        slow_down("forgot " + who(r), 20, 3600); slow_down("forgot " + name.lower(), 4, 3600)
        with DB() as db:
            u = db.one("SELECT * FROM gs_users WHERE lower(username)=lower(%s)", name)
            c = code(8)
            if u and u["email"]:
                db.run("INSERT INTO gs_codes VALUES (%s,%s,%s) ON CONFLICT (uid) DO UPDATE SET code=EXCLUDED.code, until=EXCLUDED.until", u["id"], stamp(u["id"] + c), now_ms() + 1800_000)
        if u and u["email"]:
            slow_down("mail", 300, 86400)
            mail(u["email"], f"{c} is your GameScorer code", f"Hi {u['name']},\n\nYour code to set a new password for {u['username']}:\n\n{c}\n\nIt works for 30 minutes. If you didn't ask for it, ignore this email and your password stays the same.\n")
        return {"ok": True}  # the same answer whether or not there is such an account

    @api.post("/reset")
    def reset(b: ResetIn, r: Request):
        name = b.username.strip()
        slow_down("reset " + who(r), 30, 3600); slow_down("reset " + name.lower(), 10, 1800)
        h = hashed(b.password)
        with DB() as db:
            u = db.one("SELECT * FROM gs_users WHERE lower(username)=lower(%s) FOR UPDATE", name)
            if not u or not db.run("DELETE FROM gs_codes WHERE uid=%s AND code=%s AND until>%s", u["id"], stamp(u["id"] + b.code.strip().upper()), now_ms()):
                raise HTTPException(403, "That code isn't right, or it is too old. Ask for a new one.")
            db.run("UPDATE gs_users SET hash=%s WHERE id=%s", h, u["id"])
        return {"token": token(u["id"], h), "me": person(u)}

    @api.delete("/me")
    def drop_me(b: ByeIn, uid: str = Depends(need)):
        """The account and all that belongs to it alone. Games against other people's teams stay for them, without names."""
        slow_down("pw " + uid, 10, 300)
        with DB() as db:
            u = db.one("SELECT * FROM gs_users WHERE id=%s FOR UPDATE", uid)
            if not u or not fits(b.password, u["hash"]):
                raise HTTPException(403, "Your password isn't right.")
            cups = [cup_out(r) for r in db.all("SELECT * FROM gs_cups WHERE gone=0 ORDER BY id FOR UPDATE")]
            db.run("UPDATE gs_games SET cup=NULL WHERE cup IN (SELECT id FROM gs_cups WHERE owner=%s)", uid)
            db.run("DELETE FROM gs_cups WHERE owner=%s", uid)
            others = [c for c in cups if c["owner"] != uid]
            for c in others:
                if uid in c.get("own", []):
                    answered(c, uid, uid in c["yes"]); c["own"].remove(uid); keep(db, c)
            # a team that plays in someone else's tournament can still finish it
            needed = [t for c in others for t in c["teams"]]
            db.run("DELETE FROM gs_teams WHERE owner=%s AND NOT id = ANY(%s)", uid, needed)
            db.run("UPDATE gs_teams SET owner=%s WHERE owner=%s", GONE, uid)
            db.run("DELETE FROM gs_games WHERE owner=%s AND (gone=1 OR done=0 OR (own='{}' AND cup IS NULL))", uid)
            for table in ("gs_teams", "gs_games"):
                for r in db.all(f"SELECT id, data FROM {table} WHERE position(%s in data) > 0 FOR UPDATE", uid):
                    d = json.loads(r["data"])
                    for m in [m for t in ([d] if table == "gs_teams" else [d["a"], d["b"]]) for m in t["men"] if m.get("uid") == uid]:
                        m.update(name="Former player", uid=None)
                    db.run(f"UPDATE {table} SET data=%s WHERE id=%s", json.dumps(d), r["id"])
            db.run("UPDATE gs_games SET owner=%s WHERE owner=%s", GONE, uid)
            db.run("UPDATE gs_games SET nay=array_append(array_remove(nay,%s),%s), ask=array_remove(ask,%s) WHERE %s = ANY(ask) OR %s = ANY(nay)", uid, GONE, uid, uid, uid)
            db.run("UPDATE gs_games SET own=array_remove(own,%s) WHERE %s = ANY(own)", uid, uid)
            db.run("DELETE FROM gs_codes WHERE uid=%s", uid)
            db.run("DELETE FROM gs_users WHERE id=%s", uid); db.news()
        return {"ok": True}

    @api.put("/me")
    def change_me(b: MeIn, r: Request, uid: str = Depends(need)):
        if b.current:
            slow_down("pw " + uid, 10, 300)
        with DB() as db:
            u = db.one("SELECT * FROM gs_users WHERE id=%s", uid)
            if not u:
                raise HTTPException(401, "Log in again to do this.")
            if not b.name.strip():
                raise HTTPException(422, "Enter your name.")
            new = b.email is not None and b.email != (u["email"] or "")
            if (b.password or new) and (not b.current or not fits(b.current, u["hash"])):
                raise HTTPException(403, "Your current password isn't right.")
            if new:
                db.run("UPDATE gs_users SET email=%s WHERE id=%s", b.email or None, uid)
                db.run("DELETE FROM gs_codes WHERE uid=%s", uid); u["email"] = b.email
            if b.password:
                u["hash"] = hashed(b.password)
                db.run("UPDATE gs_users SET hash=%s WHERE id=%s", u["hash"], uid)
            db.run("UPDATE gs_users SET name=%s WHERE id=%s", b.name.strip(), uid); db.news()
        sent = None
        if new and b.email and can_mail():
            try:
                welcome(b.email, b.name.strip()); sent = True
            except HTTPException:
                sent = False
        return {"token": token(uid, u["hash"]), "me": {**person(u), "name": b.name.strip()}, "sent": sent}

    # ------------------------------------------------------------ reading
    def names(db, teams):
        """players linked to an account always carry that account's current name"""
        ids = {m["uid"] for t in teams for m in t["men"] if m.get("uid")}
        if ids:
            got = {u["id"]: u["name"] for u in db.all("SELECT id, name FROM gs_users WHERE id = ANY(%s)", list(ids))}
            for t in teams:
                for m in t["men"]:
                    m["name"] = got.get(m.get("uid"), m["name"])

    def team_out(r):
        return {**json.loads(r["data"]), "id": r["id"], "owner": r["owner"]}

    def game_out(r):
        return {**json.loads(r["data"]), "id": r["id"], "owner": r["owner"], "cup": r["cup"], "done": bool(r["done"]), "ver": r["ver"], "saved": r["saved"], "ended": r["ended"], "own": r["own"], "ask": r["ask"], "no": r["nay"]}

    def cup_out(r):
        return {"own": [], "ask": [], "yes": [], "no": [], **json.loads(r["data"]), "id": r["id"], "owner": r["owner"]}

    def owners(db, ids, uid):
        return sorted({r["owner"] for r in db.all("SELECT owner FROM gs_teams WHERE id = ANY(%s)", list(ids))} - {uid, GONE})

    def answered(x, uid, yes):
        for k in ("ask", "yes", "no"):
            x[k] = [o for o in x[k] if o != uid]
        x["yes" if yes else "no"].append(uid)

    def get(db, table, id, uid=None, lock=False):
        r = db.one(f"SELECT * FROM {table} WHERE id=%s AND gone=0" + (" FOR UPDATE" if lock else ""), id)
        if not r:
            raise HTTPException(404, {"gs_teams": "This team no longer exists.", "gs_games": "No game has this ID.", "gs_cups": "This tournament no longer exists."}[table])
        if uid and r["owner"] != uid:
            raise HTTPException(403, "Only the person who made this can change it.")
        return r

    FRESH = "no-store"

    @api.get("/me")
    def my_side(res: Response, uid: Optional[str] = Depends(maybe)):
        """who is asking, their games that aren't finished or don't count yet, what waits for their answer, and which version of everything else is the newest"""
        res.headers["Cache-Control"] = FRESH
        with DB() as db:
            me = db.one("SELECT * FROM gs_users WHERE id=%s", uid) if uid else None
            mine = db.all("""SELECT * FROM gs_games WHERE gone=0 AND ((owner=%s AND (done=0 OR ask<>'{}' OR nay<>'{}'))
                OR (own @> ARRAY[%s] AND (%s = ANY(ask) OR %s = ANY(nay)))) ORDER BY saved DESC LIMIT 300""", uid, uid, uid, uid) if me else []
            return {"now": now_ms(), "rev": db.rev(), "mail": can_mail(), "me": person(me) if me else None, "games": [game_out(r) for r in mine]}

    @api.get("/all")
    def everything(res: Response, rev: int = 0):
        """The same for everyone, so Vercel keeps a copy of each version and the database is asked once."""
        with DB() as db:
            now = db.rev()  # read first: what follows can only be newer than this number says
            teams = [team_out(r) for r in db.all("SELECT * FROM gs_teams WHERE gone=0 ORDER BY made DESC")]
            names(db, teams)
            games = {r["id"]: r for r in db.all("SELECT * FROM gs_games WHERE gone=0 AND done=1 AND ask='{}' AND nay='{}' ORDER BY ended DESC LIMIT %s", NEWEST)}
            games.update((r["id"], r) for r in db.all("SELECT * FROM gs_games WHERE gone=0 AND done=1 AND cup IS NOT NULL"))
            cups = [cup_out(r) for r in db.all("SELECT * FROM gs_cups WHERE gone=0 ORDER BY made DESC")]
        out = []
        for r in games.values():
            g = game_out(r); g["ev"] = [slim(e) for e in g["ev"]]; out.append(g)
        res.headers["Cache-Control"] = "public, max-age=0, s-maxage=86400" if rev == now else FRESH
        return {"rev": now, "teams": teams, "games": out, "cups": cups}

    @api.get("/live")
    def live(res: Response):
        """Games being played, and what ended or was deleted in the last two minutes. Asked every couple of
        seconds by everyone who is watching; Vercel answers all of them with one copy a second."""
        t = now_ms()
        with DB() as db:
            rev = db.rev()
            rows = db.all("SELECT * FROM gs_games WHERE saved>%s AND (saved>%s OR (done=0 AND gone=0))", t - 1800_000, t - 120_000)
        res.headers["Cache-Control"] = "public, max-age=0, s-maxage=1, stale-while-revalidate=2"
        return {"rev": rev, "games": [game_out(r) for r in rows if not r["gone"]], "gone": [r["id"] for r in rows if r["gone"]]}

    @api.get("/games/{id}")
    def one_game(id: str, res: Response):
        res.headers["Cache-Control"] = FRESH
        with DB() as db:
            r = db.one("SELECT * FROM gs_games WHERE lower(id)=lower(%s) AND gone=0", id)
            if not r:
                raise HTTPException(404, "No game has this ID.")
            return {"now": now_ms(), "game": game_out(r)}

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
                u = db.one("SELECT id, name FROM gs_users WHERE lower(id)=lower(%s)", m.uid.strip())
                if not u:
                    raise HTTPException(422, f"No player has the ID {m.uid.strip()}.")
                name, m.uid = u["name"], u["id"]
            if not name:
                raise HTTPException(422, "Every player needs a name.")
            k = m.k if m.k in had and m.k not in used else code(8)  # keeps their past games when the team is edited
            used.add(k)
            men.append({"k": k, "no": m.no, "name": name, "uid": m.uid or None})
        return {"n": b.n, "ab": b.n[:3].upper(), "c": b.c, "c2": b.c2, "ink": ink(b.c), "star": 0, "men": men}

    @api.post("/teams")
    def add_team(b: TeamIn, uid: str = Depends(need)):
        slow_down("new " + uid, 200, 86400)
        with DB() as db:
            d, id = clean(db, b), "T" + code(7)
            db.run("INSERT INTO gs_teams (id, owner, data, made) VALUES (%s,%s,%s,%s)", id, uid, json.dumps(d), now_ms()); db.news()
        return {"team": {**d, "id": id, "owner": uid}}

    @api.put("/teams/{id}")
    def edit_team(id: str, b: TeamIn, uid: str = Depends(need)):
        with DB() as db:
            was = team_out(get(db, "gs_teams", id, uid, True))
            d = clean(db, b, was)
            db.run("UPDATE gs_teams SET data=%s WHERE id=%s", json.dumps(d), id); db.news()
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
            db.run("UPDATE gs_teams SET gone=1 WHERE id=%s", id); db.news()
        return {"ok": True}

    # ------------------------------------------------------------ games
    @api.post("/games")
    def new_game(b: GameIn, uid: str = Depends(need)):
        slow_down("new " + uid, 200, 86400)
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
            own = owners(db, (b.a, b.b), uid)
            said = cup or {"yes": [], "no": []}  # who agreed to the tournament isn't asked again
            nay = [o for o in own if o in said["no"]]; ask = [o for o in own if o not in said["yes"] and o not in nay]
            id, t = code(), now_ms()
            d = {"a": two[0], "b": two[1], "ev": [], "end": 0, "full": b.full, "shotOn": b.shotOn, "toOn": b.toOn, "T": 0, "on": False, "ot": False, "base": 0, "to": [0, 0]}
            db.run("INSERT INTO gs_games (id, owner, cup, saved, data, own, ask, nay) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)", id, uid, b.cup, t, json.dumps(d), own, ask, nay)
            if cup:
                cup["fix"][b.fix]["gid"] = id
                keep(db, cup)
        return {"now": t, "game": {**d, "id": id, "owner": uid, "cup": b.cup, "done": False, "ver": 1, "saved": t, "ended": None, "own": own, "ask": ask, "no": nay}, "cup": cup}

    def keep(db, cup):
        db.run("UPDATE gs_cups SET data=%s WHERE id=%s", json.dumps({k: cup[k] for k in ("n", "format", "teams", "fix", "own", "ask", "yes", "no")}), cup["id"]); db.news()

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
            r = get(db, "gs_games", id, uid, True)
            if r["ver"] != b.ver and r["sid"] != b.sid:
                raise HTTPException(409, "This game was changed on another device.")
            g, t = json.loads(r["data"]), now_ms()
            if b.seq and r["sid"] == b.sid and b.seq <= g.get("seq", 0):  # a slow connection delivered an old save late
                return {"now": t, "ver": r["ver"], "ended": r["ended"], "cup": None}
            ev = check_events(b.ev, g); s = score(ev)
            if b.done and s[0] == s[1]:
                raise HTTPException(422, "A game can't end level.")
            if r["done"] and cup and onward(cup, id) and (not b.done or (score(g["ev"])[0] > score(g["ev"])[1]) != (s[0] > s[1])):
                raise HTTPException(409, "The next round has already started, so this result stays.")
            g.update(ev=ev, T=min(b.T, g["full"]), on=b.on and not b.done, ot=b.ot, base=b.base, to=b.to, seq=b.seq,
                     end=max([1, b.T] + [e["t"] for e in ev]) if b.done else 0)
            ended = (r["ended"] or t) if b.done else None
            db.run("UPDATE gs_games SET data=%s, done=%s, ended=%s, saved=%s, sid=%s, ver=ver+1 WHERE id=%s", json.dumps(g), int(b.done), ended, t, b.sid, id)
            if cup and (b.done or r["done"]):
                advance(db, cup)
            elif b.done or r["done"]:
                db.news()
        return {"now": t, "ver": r["ver"] + 1, "ended": ended, "cup": cup, "own": r["own"], "ask": r["ask"], "no": r["nay"]}

    @api.post("/games/{id}/answer")
    def answer_game(id: str, b: AnswerIn, uid: str = Depends(need)):
        """the owner of a team says whether a game counts for it; they can change their mind at any time"""
        with DB() as db:
            r = get(db, "gs_games", id, lock=True)
            if uid not in r["own"]:
                raise HTTPException(403, "Only the owner of a team in this game can say that.")
            r["ask"] = [o for o in r["ask"] if o != uid]; r["nay"] = [o for o in r["nay"] if o != uid] + ([] if b.yes else [uid])
            db.run("UPDATE gs_games SET ask=%s, nay=%s WHERE id=%s", r["ask"], r["nay"], id); db.news()
        return {"game": game_out(r)}

    @api.delete("/games/{id}")
    def drop_game(id: str, uid: str = Depends(need)):
        with DB() as db:
            first, cup = get(db, "gs_games", id, uid), None
            if first["cup"]:
                c = db.one("SELECT * FROM gs_cups WHERE id=%s AND gone=0 FOR UPDATE", first["cup"])
                cup = cup_out(c) if c else None
            r = get(db, "gs_games", id, uid, True)
            if r["done"] and cup and onward(cup, id):
                raise HTTPException(409, "The next round has already started, so this game stays.")
            db.run("UPDATE gs_games SET gone=1, saved=%s WHERE id=%s", now_ms(), id)
            if cup:
                for f in cup["fix"]:
                    if f["gid"] == id:
                        f["gid"] = None
                advance(db, cup)
            elif r["done"]:
                db.news()
        return {"cup": cup}

    # ------------------------------------------------------------ tournaments
    def cup_teams(db, ids):
        if len(set(ids)) < len(ids):
            raise HTTPException(422, "A team is in there twice.")
        for t in ids:
            get(db, "gs_teams", t)

    @api.post("/cups")
    def new_cup(b: CupIn, uid: str = Depends(need)):
        slow_down("new " + uid, 200, 86400)
        if not b.n.strip():
            raise HTTPException(422, "Give the tournament a name.")
        with DB() as db:
            cup_teams(db, b.teams)
            c = {"n": b.n.strip(), "format": b.format, "teams": b.teams, "fix": draw(b.format, b.teams), "id": "C" + code(7), "owner": uid}
            c["own"] = owners(db, b.teams, uid); c.update(ask=list(c["own"]), yes=[], no=[])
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
                c.update(format=b.format, teams=b.teams, fix=draw(b.format, b.teams), own=owners(db, b.teams, uid)); settle(c, {})
                c["ask"] = [o for o in c["own"] if o not in c["yes"] and o not in c["no"]]
            keep(db, c)
        return {"cup": c}

    @api.post("/cups/{id}/answer")
    def answer_cup(id: str, b: AnswerIn, uid: str = Depends(need)):
        """one answer for every game of the tournament, played or still to come"""
        with DB() as db:
            c = cup_out(get(db, "gs_cups", id, lock=True))
            if uid not in c["own"]:
                raise HTTPException(403, "Only the owner of a team in this tournament can say that.")
            answered(c, uid, b.yes)
            db.run("UPDATE gs_games SET ask=array_remove(ask,%s), nay=array_remove(nay,%s) || %s::text[] WHERE cup=%s AND %s = ANY(own)", uid, uid, [] if b.yes else [uid], id, uid)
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
            db.news()
        return {"ok": True}

    return api


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(build())


@app.exception_handler(RequestValidationError)
@app.exception_handler(psycopg.DataError)
def odd(_, e):  # the reason isn't sent back: it can hold characters that no answer can carry
    return JSONResponse({"detail": "Something here isn't filled in right."}, 422)

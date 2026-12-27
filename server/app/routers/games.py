import time
from typing import Annotated, Any, Literal

from fastapi import APIRouter, BackgroundTasks, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from ..db import SessionLocal
from ..deps import Db, MaybeMe, Me, ScorerToken, game_role, get_game, owned_team, tournament_role
from ..errors import invalid, not_found
from ..hub import hub
from ..models import AccessLink, Game, Tournament
from ..services import games
from ..services.rules import Rules
from ..views import GameNames, game_detail, game_summary, link_view

router = APIRouter(prefix="/api", tags=["games"])

EventId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9-]{8,36}$")]


class FriendlyIn(BaseModel):
    team_a_id: str
    team_b_id: str
    rules: Rules = Rules()


class StartIn(BaseModel):
    """Who plays. Leave a side out to use the whole roster."""

    players_a: list[str] | None = None
    players_b: list[str] | None = None


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: EventId
    type: Literal[
        "point",
        "rebound",
        "assist",
        "foul",
        "timeout",
        "clock_start",
        "clock_stop",
        "clock_set",
        "period_end",
        "overtime_start",
        "void",
        "restore",
    ]
    at: int = Field(ge=0, le=2**53)
    side: Literal["A", "B"] | None = None
    player: str | None = Field(None, max_length=12)
    value: Literal[1, 2] | None = None
    free: bool | None = None
    kind: Literal["personal", "technical", "unsportsmanlike", "disqualifying"] | None = None
    remaining_ms: int | None = Field(None, ge=0, le=3_600_000)
    target: EventId | None = None


class EventsIn(BaseModel):
    events: list[EventIn] = Field(min_length=1, max_length=200)


class FinishIn(BaseModel):
    early: bool = False


class ResultIn(BaseModel):
    score_a: int = Field(0, ge=0, le=300)
    score_b: int = Field(0, ge=0, le=300)
    forfeit_winner: Literal["A", "B"] | None = None


def _now_ms() -> int:
    return int(time.time() * 1000)


def _reply(db: Db, g: Game, role: str | None) -> dict:
    return {**game_detail(db, g, role), "server_time": _now_ms()}


def _saved(db: Db, g: Game, tasks: BackgroundTasks, role: str, *, listing: bool = True) -> dict:
    """Commit, tell everyone watching, and answer the caller."""
    db.commit()
    tasks.add_task(hub.publish, f"game:{g.id}", {"type": "game", "game": _public(db, g)})
    if g.tournament_id and listing:
        tasks.add_task(hub.publish, f"tournament:{g.tournament_id}", {"type": "changed"})
    return _reply(db, g, role)


def _public(db: Db, g: Game) -> dict[str, Any]:
    from fastapi.encoders import jsonable_encoder

    return jsonable_encoder(_reply(db, g, None))


@router.get("/games")
def my_friendlies(user: Me, db: Db):
    rows = db.scalars(
        select(Game)
        .where(Game.owner_id == user.id, Game.tournament_id.is_(None))
        .order_by(Game.created_at.desc())
        .limit(100)
    )
    names = GameNames([], {})
    return [game_summary(g, names) for g in rows]


@router.post("/games", status_code=201)
def create_friendly(body: FriendlyIn, user: Me, db: Db):
    if body.team_a_id == body.team_b_id:
        raise invalid("same_team", "Choose two different teams.")
    a, b = owned_team(db, body.team_a_id, user), owned_team(db, body.team_b_id, user)
    g = Game(owner_id=user.id, team_a=a, team_b=b, rules=body.rules.model_dump())
    db.add(g)
    db.commit()
    return _reply(db, g, "manage")


@router.get("/games/{game_id}")
def read_game(game_id: str, user: MaybeMe, token: ScorerToken, db: Db):
    g = db.get(Game, game_id)
    role = game_role(db, g, user, token) if g else None
    if not g or not (role or not g.tournament_id or g.tournament.published):
        raise not_found("That game")
    return _reply(db, g, role)


@router.delete("/games/{game_id}", status_code=204)
def delete_friendly(game_id: str, user: Me, db: Db):
    g = get_game(db, game_id, user, None, "manage")
    if g.tournament_id:
        raise invalid("tournament_game", "Clear the draw to remove tournament games.")
    db.delete(g)
    db.commit()


@router.post("/games/{game_id}/start")
def start_game(
    game_id: str, body: StartIn, tasks: BackgroundTasks, user: MaybeMe, token: ScorerToken, db: Db
):
    g = get_game(db, game_id, user, token, "score")
    games.start(db, g, {"A": body.players_a, "B": body.players_b})
    return _saved(db, g, tasks, game_role(db, g, user, token))


@router.post("/games/{game_id}/events")
def post_events(
    game_id: str, body: EventsIn, tasks: BackgroundTasks, user: MaybeMe, token: ScorerToken, db: Db
):
    g = get_game(db, game_id, user, token, "score")
    before = (g.score_a, g.score_b)
    games.add_events(db, g, [e.model_dump(exclude_none=True) for e in body.events])
    listing = before != (g.score_a, g.score_b)
    return _saved(db, g, tasks, game_role(db, g, user, token), listing=listing)


@router.post("/games/{game_id}/finish")
def finish_game(
    game_id: str, body: FinishIn, tasks: BackgroundTasks, user: MaybeMe, token: ScorerToken, db: Db
):
    g = get_game(db, game_id, user, token, "score")
    games.finish(db, g, body.early)
    return _saved(db, g, tasks, game_role(db, g, user, token))


@router.post("/games/{game_id}/result")
def enter_result(game_id: str, body: ResultIn, tasks: BackgroundTasks, user: Me, db: Db):
    g = get_game(db, game_id, user, None, "manage")
    games.set_result(db, g, body.score_a, body.score_b, body.forfeit_winner)
    return _saved(db, g, tasks, "manage")


@router.post("/games/{game_id}/reopen")
def reopen_game(game_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    g = get_game(db, game_id, user, None, "manage")
    games.reopen(db, g)
    return _saved(db, g, tasks, "manage")


@router.post("/games/{game_id}/reset")
def reset_game(game_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    g = get_game(db, game_id, user, None, "manage")
    games.reset(db, g)
    return _saved(db, g, tasks, "manage")


@router.post("/games/{game_id}/link", status_code=201)
def friendly_link(game_id: str, user: Me, db: Db):
    """A scoring link for a game outside any tournament."""
    g = get_game(db, game_id, user, None, "manage")
    link = AccessLink(tournament_id=g.tournament_id, role="game", game_id=g.id, created_by=user.id)
    db.add(link)
    db.commit()
    return link_view(link)


# Watching live. Read only: nothing a viewer sends is used.


def _session_user(db, ws: WebSocket):
    from ..deps import COOKIE
    from ..models import UserSession
    from ..security import token_hash

    found = db.get(UserSession, token_hash(ws.cookies.get(COOKIE, "")))
    return found.user if found else None


def _snapshot(kind: str, item_id: str, ws: WebSocket) -> dict | None:
    with SessionLocal() as db:
        if kind == "game":
            g = db.get(Game, item_id)
            if not g:
                return None
            t = g.tournament
            hidden = t and not t.published and not tournament_role(db, t, _session_user(db, ws))
            return None if hidden else {"type": "game", "game": _public(db, g)}
        t = db.get(Tournament, item_id)
        if not t or not (t.published or tournament_role(db, t, _session_user(db, ws))):
            return None
        return {"type": "changed"}


@router.websocket("/ws/{kind}/{item_id}")
async def watch(ws: WebSocket, kind: Literal["game", "tournament"], item_id: str):
    await ws.accept()
    topic = f"{kind}:{item_id}"
    # Join first, then read: an update in between is sent twice rather than lost.
    hub.join(topic, ws)
    try:
        first = await run_in_threadpool(_snapshot, kind, item_id, ws)
        if first is None:
            await ws.close(4404)
            return
        await ws.send_json(first)
        while True:
            if await ws.receive_text() == "ping":
                await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    finally:
        hub.leave(topic, ws)

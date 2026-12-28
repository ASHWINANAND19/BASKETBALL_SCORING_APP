from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, or_, select

from ..db import new_id
from ..deps import Db, MaybeMe, Me, owned_team, tournament_role
from ..errors import conflict, invalid, not_found
from ..models import Entry, Game, GamePlayer, Player, Team, TeamPlayer, Tournament
from ..security import client_ip, limiter
from ..views import GameNames, game_summary, player_view, shown_name, stat_line, team_view

router = APIRouter(prefix="/api", tags=["teams"])

PlayerName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
TeamName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Number = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{0,3}$")]
MAX_ROSTER = 8


class Member(BaseModel):
    """An existing player by id, or a new one by name alone."""

    id: str | None = None
    name: PlayerName
    number: Number | None = None


class TeamIn(BaseModel):
    name: TeamName
    players: list[Member] = Field(default=[], max_length=MAX_ROSTER)


class PlayerEdit(BaseModel):
    name: PlayerName


def set_members(db: Db, team: Team, members: list[Member], user_id: str, owner_id: str | None = None) -> None:
    """Set the roster. New names become new players; existing ones must be yours or already here.
    `owner_id` is who the new players belong to, when league staff work for someone else."""
    owner_id = owner_id or user_id
    current = {m.player_id: m for m in team.members}
    seen: set[str] = set()
    rows = []
    for i, m in enumerate(members):
        if m.id:
            player = db.get(Player, m.id)
            allowed = player and (
                player.id in current or player.created_by == user_id or player.user_id == user_id
            )
            if not allowed:
                raise invalid("bad_player", f"{m.name} is not one of your players.")
            mine = player.created_by == user_id or (player.created_by == owner_id and player.id in current)
            if mine and not player.user_id:
                player.name = m.name
        else:
            player = Player(name=m.name, created_by=owner_id)
            db.add(player)
            db.flush()
        if player.id in seen:
            raise invalid("same_player", f"{player.name} is on this team twice.")
        seen.add(player.id)
        row = current.get(player.id) or TeamPlayer(player_id=player.id, player=player)
        row.position, row.number = i, m.number or None
        rows.append(row)
    team.members = rows


@router.get("/teams")
def my_teams(user: Me, db: Db, q: str = ""):
    query = select(Team).where(Team.owner_id == user.id, Team.archived.is_(False)).order_by(Team.name)
    if q.strip():
        query = query.where(Team.name.contains(q.strip(), autoescape=True))
    return [team_view(t, user) for t in db.scalars(query.limit(200))]


@router.post("/teams", status_code=201)
def create_team(body: TeamIn, user: Me, db: Db):
    team = Team(owner_id=user.id, name=body.name, members=[])
    db.add(team)
    set_members(db, team, body.players, user.id)
    db.commit()
    return team_view(team, user)


@router.put("/teams/{team_id}")
def edit_team(team_id: str, body: TeamIn, user: Me, db: Db):
    team = owned_team(db, team_id, user)
    team.name = body.name
    set_members(db, team, body.players, user.id)
    db.commit()
    return team_view(team, user)


@router.delete("/teams/{team_id}", status_code=204)
def delete_team(team_id: str, user: Me, db: Db):
    team = owned_team(db, team_id, user)
    entered = db.scalar(select(func.count()).select_from(Entry).where(Entry.team_id == team_id))
    played = db.scalar(
        select(func.count())
        .select_from(Game)
        .where(or_(Game.team_a_id == team_id, Game.team_b_id == team_id))
    )
    if entered or played:
        team.archived = True  # its results must stay readable
    else:
        db.delete(team)
    db.commit()


def _visible(db: Db, g: Game, user, cache: dict) -> bool:
    if not g.tournament_id:
        return True
    if g.tournament_id not in cache:
        t = db.get(Tournament, g.tournament_id)
        cache[g.tournament_id] = t.published or bool(tournament_role(db, t, user))
    return cache[g.tournament_id]


@router.get("/teams/{team_id}")
def team_page(team_id: str, user: MaybeMe, db: Db):
    team = db.get(Team, team_id)
    if not team:
        raise not_found("That team")
    mine = bool(user and team.owner_id == user.id)
    cache: dict = {}
    games = [
        g
        for g in db.scalars(
            select(Game)
            .where(or_(Game.team_a_id == team_id, Game.team_b_id == team_id))
            .order_by(func.coalesce(Game.finished_at, Game.scheduled_at, Game.created_at).desc())
            .limit(100)
        )
        if _visible(db, g, user, cache)
    ]
    if not mine and not games:
        raise not_found("That team")
    done = [g for g in games if g.status == "finished"]
    won = sum(1 for g in done if g.winner == ("A" if g.team_a_id == team_id else "B"))
    tied = sum(1 for g in done if g.winner is None)
    modes = {g.tournament.name_display for g in games if g.tournament}
    mode = "full" if mine else "number" if "number" in modes else "first" if "first" in modes else "full"
    names = GameNames.load(db, {g.category_id for g in games})
    out = team_view(team, user)
    for m in out["players"]:
        m["name"] = shown_name(m["name"], m["number"], mode)
    return {
        **out,
        "is_mine": mine,
        "record": {"played": len(done), "won": won, "tied": tied, "lost": len(done) - won - tied},
        "games": [game_summary(g, names) for g in games],
    }


@router.get("/players")
def my_players(user: Me, db: Db, q: str = ""):
    query = select(Player).where(or_(Player.created_by == user.id, Player.user_id == user.id))
    if q.strip():
        query = query.where(Player.name.contains(q.strip(), autoescape=True))
    return [player_view(p, user) for p in db.scalars(query.order_by(Player.name).limit(200))]


@router.patch("/players/{player_id}")
def rename_player(player_id: str, body: PlayerEdit, user: Me, db: Db):
    p = db.get(Player, player_id)
    if not p or not (p.user_id == user.id or (p.created_by == user.id and not p.user_id)):
        raise not_found("That player")
    p.name = body.name
    db.commit()
    return player_view(p, user)


@router.get("/claims/{code}")
def see_claim(code: str, request: Request, db: Db):
    limiter.check(f"claim:{client_ip(request)}", 60, 900)
    p = db.scalar(select(Player).where(Player.claim_code == code))
    if not p or p.user_id:
        raise not_found("That profile link")
    return {"name": p.name}


@router.post("/claims/{code}")
def claim(code: str, request: Request, user: Me, db: Db):
    """'This is me': ties a typed-in player to the account that opens the link."""
    limiter.check(f"claim:{client_ip(request)}", 60, 900)
    p = db.scalar(select(Player).where(Player.claim_code == code).with_for_update())
    if not p:
        raise not_found("That profile link")
    if p.user_id and p.user_id != user.id:
        raise conflict("claimed", "Someone has already claimed this profile.")
    p.user_id = user.id
    p.claim_code = new_id(20)  # the link works once
    db.commit()
    return player_view(p, user)


@router.get("/me/stats")
def my_stats(user: Me, db: Db):
    """Everything this person has played, across all the profiles they claimed."""
    rows = db.execute(
        select(GamePlayer, Game)
        .join(Game, Game.id == GamePlayer.game_id)
        .join(Player, Player.id == GamePlayer.player_id)
        .where(Player.user_id == user.id, Game.status == "finished")
        .order_by(Game.finished_at.desc())
    ).all()
    names = GameNames.load(db, {g.category_id for _, g in rows[:20]})
    won = sum(1 for p, g in rows if g.winner == p.side)
    return {
        **stat_line([p for p, _ in rows]),
        "won": won,
        "recent": [{**game_summary(g, names), "side": p.side, "line": stat_line([p])} for p, g in rows[:20]],
    }

"""Who is asking, and what they may do. Every route that changes something goes through here."""

from typing import Annotated

from fastapi import Depends, Header, Request
from sqlalchemy.orm import Session

from .db import get_db, utcnow
from .errors import ApiError, forbidden, not_found
from .models import (
    AccessLink,
    Category,
    Game,
    Helper,
    League,
    LeagueMember,
    Team,
    Tournament,
    User,
    UserSession,
)
from .security import token_hash

COOKIE = "session"
Db = Annotated[Session, Depends(get_db)]


def optional_user(request: Request, db: Db) -> User | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    found = db.get(UserSession, token_hash(token))
    return found.user if found and found.expires_at > utcnow() else None


def current_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if not user:
        raise ApiError(401, "signed_out", "Please sign in.")
    return user


Me = Annotated[User, Depends(current_user)]
MaybeMe = Annotated[User | None, Depends(optional_user)]


def scorer_token(x_scorer_token: str | None = Header(None, max_length=64)) -> str | None:
    return x_scorer_token


ScorerToken = Annotated[str | None, Depends(scorer_token)]


def tournament_role(db: Session, t: Tournament, user: User | None) -> str | None:
    if not user:
        return None
    if t.owner_id == user.id:
        return "owner"
    helper = db.get(Helper, (t.id, user.id))
    staff = db.get(LeagueMember, (t.league_id, user.id)) if t.league_id else None
    roles = {x.role for x in (helper, staff) if x}
    return next((r for r in ("manager", "scorer") if r in roles), None)


def league_role(db: Session, league: League, user: User | None) -> str | None:
    if not user:
        return None
    if league.owner_id == user.id:
        return "owner"
    member = db.get(LeagueMember, (league.id, user.id))
    return member.role if member else None


def managed_league(db: Session, league_id: str, user: User, *, owner: bool = False) -> League:
    league = db.get(League, league_id)
    role = league and league_role(db, league, user)
    if not league or (not role and not league.published):
        raise not_found("That league")
    if role not in (("owner",) if owner else ("owner", "manager")):
        raise forbidden()
    return league


def managed_tournament(db: Session, tournament_id: str, user: User, *, owner: bool = False) -> Tournament:
    t = db.get(Tournament, tournament_id)
    role = t and tournament_role(db, t, user)
    if not t or (not role and not t.published):
        raise not_found("That tournament")
    if role not in (("owner",) if owner else ("owner", "manager")):
        raise forbidden()
    return t


def managed_category(db: Session, category_id: str, user: User) -> Category:
    # Locked, so two people cannot draw the same category at once.
    c = db.get(Category, category_id, with_for_update=True)
    if not c:
        raise not_found("That category")
    managed_tournament(db, c.tournament_id, user)
    return c


def owned_team(db: Session, team_id: str, user: User) -> Team:
    team = db.get(Team, team_id)
    if not team or team.owner_id != user.id:
        raise not_found("That team")
    return team


def game_role(db: Session, g: Game, user: User | None, token: str | None) -> str | None:
    """manage: anything. score: run the game. None: watch only."""
    if g.tournament_id:
        role = tournament_role(db, g.tournament or db.get(Tournament, g.tournament_id), user)
        if role in ("owner", "manager"):
            return "manage"
        if role == "scorer":
            return "score"
    elif user and g.owner_id == user.id:
        return "manage"
    if token:
        link = db.get(AccessLink, token)
        if link and (
            (link.role == "game" and link.game_id == g.id)
            or (link.role == "court" and link.court_id and link.court_id == g.court_id)
        ):
            return "score"
    return None


def get_game(
    db: Session, game_id: str, user: User | None, token: str | None, need: str, *, lock: bool = True
) -> Game:
    g = db.get(Game, game_id, with_for_update={"of": Game} if lock else None, populate_existing=lock)
    if not g:
        raise not_found("That game")
    role = game_role(db, g, user, token)
    if role != "manage" and (need == "manage" or role != "score"):
        raise forbidden(
            "You cannot score this game." if need == "score" else "Only the organizer can do that."
        )
    return g

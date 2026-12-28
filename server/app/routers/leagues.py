"""League spaces: many tournaments under one name, with shared staff and rankings."""

import base64
import binascii
import re
from collections import defaultdict
from typing import Annotated, Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError

from ..db import new_id
from ..deps import Db, MaybeMe, Me, league_role, managed_league
from ..errors import conflict, invalid, not_found
from ..models import (
    AccessLink,
    Category,
    Game,
    GamePlayer,
    Helper,
    League,
    LeagueLogo,
    LeagueMember,
    Team,
    Tournament,
    User,
)
from ..views import league_view, link_view, shown_name, stat_line
from .tournaments import league_teams, tournament_card

router = APIRouter(prefix="/api", tags=["leagues"])

MAX_OWNED = 10
MAX_LOGO = 300_000
IMAGES = {
    "image/png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "image/webp": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP",
}


def contrast_with_white(color: str) -> float:
    """WCAG contrast ratio, from 1 to 21."""
    channels = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)


class LeagueIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    slug: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=40)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] = ""
    color: Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")] = "#0e6b4f"
    published: bool = False

    @field_validator("slug")
    @classmethod
    def address(cls, v: str) -> str:
        if not re.fullmatch(r"[a-z0-9](?:-?[a-z0-9]){2,39}", v):
            raise ValueError("Use at least 3 letters or numbers, with single dashes between words.")
        return v

    @field_validator("color")
    @classmethod
    def readable(cls, v: str) -> str:
        if contrast_with_white(v) < 4.5:
            raise ValueError("White text cannot be read on this colour. Choose a darker one.")
        return v.lower()


class LogoIn(BaseModel):
    image: str = Field(max_length=MAX_LOGO * 4 // 3 + 100)  # a data: URL


class RoleIn(BaseModel):
    role: Literal["manager", "scorer"]


def _save(db: Db) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict("slug_taken", "Another league already has this address.") from None


def _settings(league: League, role: str | None) -> dict:
    return {
        **league_view(league),
        "description": league.description,
        "published": league.published,
        "role": role,
    }


@router.get("/leagues")
def my_leagues(user: Me, db: Db):
    staffed = select(LeagueMember.league_id).where(LeagueMember.user_id == user.id)
    rows = db.scalars(
        select(League).where(or_(League.owner_id == user.id, League.id.in_(staffed))).order_by(League.name)
    )
    return [_settings(x, league_role(db, x, user)) for x in rows]


@router.post("/leagues", status_code=201)
def create(body: LeagueIn, user: Me, db: Db):
    owned = db.scalar(select(func.count()).select_from(League).where(League.owner_id == user.id))
    if owned >= MAX_OWNED:
        raise conflict("too_many", f"One person can own up to {MAX_OWNED} leagues.")
    league = League(owner_id=user.id, **body.model_dump())
    db.add(league)
    _save(db)
    return _settings(league, "owner")


def _by_slug(db: Db, slug: str, user: User | None) -> tuple[League, str | None]:
    league = db.scalar(select(League).where(League.slug == slug.lower()))
    role = league_role(db, league, user) if league else None
    if not league or not (league.published or role):
        raise not_found("That league")
    return league, role


@router.get("/leagues/{slug}")
def read(slug: str, user: MaybeMe, db: Db):
    league, role = _by_slug(db, slug, user)
    query = select(Tournament).where(Tournament.league_id == league.id)
    if not role:
        query = query.where(Tournament.published)
    newest = func.coalesce(Tournament.starts_on, func.date(Tournament.created_at)).desc()
    rows = db.scalars(query.order_by(newest).limit(200))
    return {**_settings(league, role), "tournaments": [tournament_card(db, t, role) for t in rows]}


@router.put("/leagues/{league_id}")
def edit(league_id: str, body: LeagueIn, user: Me, db: Db):
    league = managed_league(db, league_id, user, owner=True)
    for key, value in body.model_dump().items():
        setattr(league, key, value)
    _save(db)
    return _settings(league, "owner")


@router.delete("/leagues/{league_id}", status_code=204)
def remove(league_id: str, user: Me, db: Db):
    """The tournaments stay with the owner."""
    db.delete(managed_league(db, league_id, user, owner=True))
    db.commit()


# Logo


@router.put("/leagues/{league_id}/logo")
def set_logo(league_id: str, body: LogoIn, user: Me, db: Db):
    league = managed_league(db, league_id, user, owner=True)
    head, _, text = body.image.partition(";base64,")
    media_type = head.removeprefix("data:")
    try:
        data = base64.b64decode(text, validate=True)
    except binascii.Error:
        data = b""
    if media_type not in IMAGES or not IMAGES[media_type](data) or len(data) > MAX_LOGO:
        raise invalid("bad_image", "Choose a PNG, JPEG or WebP picture.")
    db.merge(LeagueLogo(league_id=league.id, media_type=media_type, data=data))
    league.logo_version = new_id()
    db.commit()
    return _settings(league, "owner")


@router.delete("/leagues/{league_id}/logo", status_code=204)
def remove_logo(league_id: str, user: Me, db: Db):
    league = managed_league(db, league_id, user, owner=True)
    db.execute(delete(LeagueLogo).where(LeagueLogo.league_id == league.id))
    league.logo_version = None
    db.commit()


@router.get("/leagues/{league_id}/logo")
def logo(league_id: str, db: Db):
    found = db.get(LeagueLogo, league_id)
    if not found:
        raise not_found("That logo")
    return Response(
        found.data,
        media_type=found.media_type,
        # The address changes with every new logo, so browsers may keep it.
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


# Staff


@router.get("/leagues/{league_id}/members")
def members(league_id: str, user: Me, db: Db):
    league = managed_league(db, league_id, user)
    people = db.scalars(select(LeagueMember).where(LeagueMember.league_id == league.id))
    links = []
    if league.owner_id == user.id:
        links = db.scalars(
            select(AccessLink).where(AccessLink.league_id == league.id).order_by(AccessLink.created_at)
        )
    return {
        "owner": db.get(User, league.owner_id).name,
        "members": sorted(
            ({"user_id": m.user_id, "name": m.user.name, "role": m.role} for m in people),
            key=lambda m: (m["role"], m["name"].casefold()),
        ),
        "links": [link_view(x) for x in links],
    }


@router.post("/leagues/{league_id}/links", status_code=201)
def invite(league_id: str, body: RoleIn, user: Me, db: Db):
    league = managed_league(db, league_id, user, owner=True)
    link = AccessLink(league_id=league.id, role=body.role, created_by=user.id)
    db.add(link)
    db.commit()
    return link_view(link)


def _cut_off(db: Db, league: League, user_id: str) -> None:
    """Closes the other ways in: tournaments they help with, and invitations they may have kept."""
    inside = select(Tournament.id).where(Tournament.league_id == league.id)
    db.execute(delete(Helper).where(Helper.user_id == user_id, Helper.tournament_id.in_(inside)))
    db.execute(
        delete(AccessLink).where(
            AccessLink.role.in_(("manager", "scorer")),
            or_(AccessLink.league_id == league.id, AccessLink.tournament_id.in_(inside)),
        )
    )


@router.patch("/leagues/{league_id}/members/{user_id}")
def change_role(league_id: str, user_id: str, body: RoleIn, user: Me, db: Db):
    league = managed_league(db, league_id, user, owner=True)
    m = db.get(LeagueMember, (league.id, user_id))
    if not m:
        raise not_found("That person")
    if m.role == "manager" and body.role == "scorer":
        _cut_off(db, league, user_id)
    m.role = body.role
    db.commit()
    return {"ok": True}


@router.delete("/leagues/{league_id}/members/{user_id}", status_code=204)
def remove_member(league_id: str, user_id: str, user: Me, db: Db):
    if user_id != user.id:  # anyone may leave; only the owner removes others
        _cut_off(db, managed_league(db, league_id, user, owner=True), user_id)
    db.execute(
        delete(LeagueMember).where(LeagueMember.league_id == league_id, LeagueMember.user_id == user_id)
    )
    db.commit()


# Across tournaments


@router.get("/leagues/{league_id}/teams")
def teams(league_id: str, user: Me, db: Db):
    """Teams staff can enter again, so that their results add up over the league."""
    league = managed_league(db, league_id, user)
    return [
        {
            "id": t.id,
            "name": t.name,
            "players": [{"id": m.player_id, "name": m.player.name, "number": m.number} for m in t.members],
        }
        for t in db.scalars(league_teams(league.id).order_by(Team.name).limit(500))
    ]


@router.get("/leagues/{slug}/rankings")
def rankings(slug: str, user: MaybeMe, db: Db, category: str | None = None):
    """Teams and players over all public tournaments of the league. Categories match by name."""
    league, _ = _by_slug(db, slug, user)
    public = (Tournament.league_id == league.id, Tournament.published, Game.status == "finished")
    of_league = select(Game).join(Tournament, Tournament.id == Game.tournament_id).where(*public)
    names = db.scalars(
        select(Category.name)
        .distinct()
        .join(Game, Game.category_id == Category.id)
        .join(Tournament, Tournament.id == Game.tournament_id)
        .where(*public)
        .order_by(Category.name)
    ).all()
    if category:
        of_league = of_league.join(Category, Category.id == Game.category_id).where(Category.name == category)
    games = db.scalars(of_league.order_by(Game.finished_at)).all()

    sides = defaultdict(list)
    for g in games:
        sides[g.team_a_id].append((g, g.team_a, "A", g.score_a, g.score_b))
        sides[g.team_b_id].append((g, g.team_b, "B", g.score_b, g.score_a))
    team_rows = []
    for team_id, played in sides.items():
        scored = [own for g, _, _, own, _ in played if g.result_type != "forfeit"]
        won = sum(g.winner == side for g, _, side, _, _ in played)
        tied = sum(g.winner is None for g, *_ in played)
        team_rows.append(
            {
                "team": {"id": team_id, "name": played[-1][1].name},
                "tournaments": len({g.tournament_id for g, *_ in played}),
                "played": len(played),
                "won": won,
                "tied": tied,
                "lost": len(played) - won - tied,
                "average": round(sum(scored) / len(scored), 1) if scored else 0,
            }
        )
    team_rows.sort(key=lambda r: (-r["won"], r["lost"], -r["average"], r["team"]["name"].casefold()))

    lines = defaultdict(list)
    by_id = {g.id: g for g in games}
    if by_id:
        for p in db.scalars(select(GamePlayer).where(GamePlayer.game_id.in_(by_id))):
            lines[p.player_id].append(p)
    player_rows = []
    for player_id, rows in lines.items():
        rows.sort(key=lambda p: by_id[p.game_id].finished_at)
        last = rows[-1]
        g = by_id[last.game_id]
        team = g.team_a if last.side == "A" else g.team_b
        # If any tournament hides full names, so does the ranking.
        modes = {by_id[p.game_id].tournament.name_display for p in rows}
        mode = next(m for m in ("number", "first", "full") if m in modes)
        player_rows.append(
            {
                "id": player_id,
                "name": shown_name(last.name, last.number, mode),
                "team": {"id": team.id, "name": team.name},
                **stat_line(rows),
            }
        )
    player_rows.sort(key=lambda r: (-r["points"], r["games"], r["name"]))
    return {"categories": names, "teams": team_rows[:200], "players": player_rows[:200]}

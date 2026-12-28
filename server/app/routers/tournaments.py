from datetime import date, datetime, time
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, available_timezones

from fastapi import APIRouter, BackgroundTasks, Request
from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import delete, func, or_, select

from ..deps import Db, MaybeMe, Me, managed_category, managed_league, managed_tournament, tournament_role
from ..errors import conflict, forbidden, invalid, not_found
from ..hub import hub
from ..models import (
    AccessLink,
    Category,
    Court,
    Entry,
    Game,
    GamePlayer,
    Helper,
    League,
    LeagueMember,
    Team,
    Tournament,
)
from ..security import client_ip, limiter
from ..services import brackets, schedule
from ..services.rules import Rules
from ..views import (
    GameNames,
    category_view,
    entry_view,
    game_summary,
    league_of,
    league_view,
    link_view,
    shown_name,
    stat_line,
    tournament_view,
)
from .teams import MAX_ROSTER, Member, TeamName, set_members

router = APIRouter(prefix="/api", tags=["tournaments"])

Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class TournamentIn(BaseModel):
    name: Title
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] = ""
    location: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] = ""
    starts_on: date | None = None
    ends_on: date | None = None
    timezone: str = "UTC"
    published: bool = False
    name_display: Literal["full", "first", "number"] = "full"
    registration_open: bool = False
    rules: Rules = Rules()

    @field_validator("timezone")
    @classmethod
    def known_zone(cls, v: str) -> str:
        if v not in available_timezones():
            raise ValueError("Choose a time zone from the list.")
        return v

    @model_validator(mode="after")
    def dates(self):
        if self.starts_on and self.ends_on and self.ends_on < self.starts_on:
            raise ValueError("The last day cannot be before the first.")
        return self


class NewTournament(TournamentIn):
    league_id: str | None = None


class LeagueChoice(BaseModel):
    league_id: str | None


class CategoryIn(BaseModel):
    name: Short
    format: Literal["league", "knockout", "pools_knockout"] = "pools_knockout"
    pool_count: int = Field(2, ge=1, le=16)
    advance_per_pool: int = Field(2, ge=1, le=4)
    double_round: bool = False
    third_place: bool = True


class EntryIn(BaseModel):
    """An existing team by id, or a new one typed in."""

    team_id: str | None = None
    name: TeamName | None = None
    players: list[Member] = Field(default=[], max_length=MAX_ROSTER)
    seed: int | None = Field(None, ge=1, le=999)


class EntryEdit(BaseModel):
    seed: int | None = Field(None, ge=1, le=999)
    status: Literal["pending", "approved", "rejected"] | None = None
    team: "RosterEdit | None" = None


class RosterEdit(BaseModel):
    name: TeamName
    players: list[Member] = Field(default=[], max_length=MAX_ROSTER)


class CourtIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class ScheduleIn(BaseModel):
    day: date
    start: time
    end: time
    slot_minutes: int = Field(20, ge=5, le=120)
    rest_slots: int = Field(1, ge=0, le=5)

    @model_validator(mode="after")
    def order(self):
        if (self.end.hour * 60 + self.end.minute) - (
            self.start.hour * 60 + self.start.minute
        ) < self.slot_minutes:
            raise ValueError("The day must be long enough for at least one game.")
        return self


class SlotIn(BaseModel):
    court_id: str | None = None
    # Local time at the venue, without an offset.
    scheduled_at: datetime | None = None


class LinkIn(BaseModel):
    role: Literal["manager", "scorer", "court", "game"]
    court_id: str | None = None
    game_id: str | None = None


class Registration(BaseModel):
    category_id: str
    name: TeamName
    players: list[Member] = Field(min_length=1, max_length=MAX_ROSTER)
    contact: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=190)]


def changed(tasks: BackgroundTasks, tournament_id: str) -> None:
    tasks.add_task(hub.publish, f"tournament:{tournament_id}", {"type": "changed"})


def _full(db: Db, t: Tournament, role: str | None) -> dict:
    manager = role in ("owner", "manager")
    games = list(
        db.scalars(
            select(Game)
            .where(Game.tournament_id == t.id)
            .order_by(Game.scheduled_at.is_(None), Game.scheduled_at, Game.round, Game.position)
        )
    )
    names = GameNames(games, {p.id: p.name for c in t.categories for p in c.pools})
    mode = "full" if role else t.name_display
    by_category = {c.id: [g for g in games if g.category_id == c.id] for c in t.categories}
    return {
        **tournament_view(t, role),
        "categories": [category_view(c, by_category[c.id], manager, mode) for c in t.categories],
        "games": [game_summary(g, names) for g in games],
        "clashes": schedule.clashes(games, max(t.rules["minutes"], 10)) if manager else {},
    }


@router.get("/tournaments")
def my_tournaments(user: Me, db: Db):
    helped = select(Helper.tournament_id).where(Helper.user_id == user.id)
    staffed = select(LeagueMember.league_id).where(LeagueMember.user_id == user.id)
    rows = db.scalars(
        select(Tournament)
        .where(
            or_(
                Tournament.owner_id == user.id,
                Tournament.id.in_(helped),
                Tournament.league_id.in_(staffed),
            )
        )
        .order_by(Tournament.created_at.desc())
    )
    return [tournament_card(db, t, tournament_role(db, t, user)) for t in rows]


def tournament_card(db: Db, t: Tournament, role: str | None) -> dict:
    counts = dict(
        db.execute(
            select(Game.status, func.count()).where(Game.tournament_id == t.id).group_by(Game.status)
        ).all()
    )
    teams = db.scalar(
        select(func.count())
        .select_from(Entry)
        .join(Category)
        .where(Category.tournament_id == t.id, Entry.status == "approved")
    )
    return {
        "id": t.id,
        "name": t.name,
        "location": t.location,
        "starts_on": t.starts_on,
        "ends_on": t.ends_on,
        "published": t.published,
        "role": role,
        "league": league_of(t, role),
        "teams": teams,
        "games": sum(counts.values()),
        "live": counts.get("live", 0),
        "finished": counts.get("finished", 0),
    }


@router.get("/explore")
def explore(db: Db, q: str = "", page: int = 1):
    """Published tournaments, newest first."""
    query = select(Tournament).where(Tournament.published)
    if q.strip():
        text = q.strip()[:80]
        query = query.outerjoin(League, (League.id == Tournament.league_id) & League.published).where(
            or_(
                League.name.contains(text, autoescape=True),
                Tournament.name.contains(text, autoescape=True),
                Tournament.location.contains(text, autoescape=True),
            )
        )
    size = 24
    page = max(1, min(page, 500))
    rows = db.scalars(
        query.order_by(func.coalesce(Tournament.starts_on, func.date(Tournament.created_at)).desc())
        .offset((page - 1) * size)
        .limit(size + 1)
    ).all()
    return {"items": [tournament_card(db, t, None) for t in rows[:size]], "more": len(rows) > size}


@router.post("/tournaments", status_code=201)
def create(body: NewTournament, user: Me, db: Db):
    league = managed_league(db, body.league_id, user) if body.league_id else None
    t = Tournament(owner_id=league.owner_id if league else user.id, **body.model_dump())
    t.courts = [Court(name="Court 1")]
    db.add(t)
    db.commit()
    return tournament_view(t, tournament_role(db, t, user))


@router.get("/tournaments/{tournament_id}")
def read(tournament_id: str, user: MaybeMe, db: Db):
    t = db.get(Tournament, tournament_id)
    role = tournament_role(db, t, user) if t else None
    if not t or not (t.published or role):
        raise not_found("That tournament")
    return _full(db, t, role)


@router.put("/tournaments/{tournament_id}")
def edit(tournament_id: str, body: TournamentIn, tasks: BackgroundTasks, user: Me, db: Db):
    t = managed_tournament(db, tournament_id, user)
    values = body.model_dump()
    if values["rules"] != t.rules:
        # Games that have started keep the rules they started with.
        for g in db.scalars(select(Game).where(Game.tournament_id == t.id, Game.status == "scheduled")):
            g.rules = values["rules"]
    for key, value in values.items():
        setattr(t, key, value)
    db.commit()
    changed(tasks, t.id)
    return tournament_view(t, tournament_role(db, t, user))


@router.put("/tournaments/{tournament_id}/league")
def set_league(tournament_id: str, body: LeagueChoice, tasks: BackgroundTasks, user: Me, db: Db):
    """Moves a tournament into a league, which hands it to the league's owner, or takes it out."""
    t = managed_tournament(db, tournament_id, user, owner=True)
    league = managed_league(db, body.league_id, user) if body.league_id else None
    t.league = league
    if league:
        t.owner_id = league.owner_id
    db.commit()
    changed(tasks, t.id)
    return {"ok": True}


@router.delete("/tournaments/{tournament_id}", status_code=204)
def remove(tournament_id: str, user: Me, db: Db):
    t = managed_tournament(db, tournament_id, user, owner=True)
    if db.scalar(
        select(func.count()).select_from(Game).where(Game.tournament_id == t.id, Game.status == "live")
    ):
        raise conflict("games_live", "A game is being scored right now. Finish it first.")
    db.execute(delete(Game).where(Game.tournament_id == t.id))
    db.delete(t)
    db.commit()


# Categories and teams


@router.post("/tournaments/{tournament_id}/categories", status_code=201)
def add_category(tournament_id: str, body: CategoryIn, tasks: BackgroundTasks, user: Me, db: Db):
    t = managed_tournament(db, tournament_id, user)
    if len(t.categories) >= 20:
        raise conflict("too_many", "A tournament can have up to 20 categories.")
    c = Category(tournament_id=t.id, position=len(t.categories), **body.model_dump())
    db.add(c)
    db.commit()
    changed(tasks, t.id)
    return category_view(c, [], True, "full")


@router.put("/categories/{category_id}")
def edit_category(category_id: str, body: CategoryIn, tasks: BackgroundTasks, user: Me, db: Db):
    c = managed_category(db, category_id, user)
    values = body.model_dump()
    if c.drawn and any(getattr(c, k) != v for k, v in values.items() if k != "name"):
        raise conflict("already_drawn", "Clear the draw before changing the format.")
    for key, value in values.items():
        setattr(c, key, value)
    db.commit()
    changed(tasks, c.tournament_id)
    return {"ok": True}


@router.delete("/categories/{category_id}", status_code=204)
def delete_category(category_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    c = managed_category(db, category_id, user)
    if c.drawn:
        brackets.clear_draw(db, c)
    db.delete(c)
    db.commit()
    changed(tasks, c.tournament_id)


@router.post("/categories/{category_id}/entries", status_code=201)
def add_entry(category_id: str, body: EntryIn, tasks: BackgroundTasks, user: Me, db: Db):
    c = managed_category(db, category_id, user)
    _not_drawn(c)
    if body.team_id:
        team = db.get(Team, body.team_id)
        usable = team and (team.owner_id == user.id or _in_league(db, team, c.tournament.league_id))
        if not usable or team.archived:
            raise not_found("That team")
    elif body.name:
        owner = _team_owner(c.tournament, user)
        team = Team(owner_id=owner, name=body.name, members=[])
        db.add(team)
        set_members(db, team, body.players, user.id, owner)
        db.flush()
    else:
        raise invalid("no_team", "Choose a team or type a new name.")
    entry = _enter(db, c, team, seed=body.seed)
    db.commit()
    changed(tasks, c.tournament_id)
    return entry_view(entry, True, "full")


def _team_owner(t: Tournament, user) -> str:
    """What staff type in for a league belongs to the league's owner, so it outlasts them."""
    return t.owner_id if t.league_id else user.id


def _in_league(db: Db, team: Team, league_id: str | None) -> bool:
    if not league_id:
        return False
    return bool(db.scalar(league_teams(league_id).where(Team.id == team.id)))


def league_teams(league_id: str):
    """Teams that have taken part in any tournament of the league."""
    entered = (
        select(Entry.team_id)
        .join(Category)
        .join(Tournament)
        .where(Tournament.league_id == league_id, Entry.status == "approved")
    )
    return select(Team).where(Team.id.in_(entered), Team.archived.is_(False))


def _not_drawn(c: Category) -> None:
    if c.drawn:
        raise conflict("already_drawn", "The draw is made. Clear it before changing the teams.")


def _enter(db: Db, c: Category, team: Team, **values) -> Entry:
    if any(e.team_id == team.id for e in c.entries):
        raise conflict("already_entered", f"{team.name} is already in this category.")
    if any(e.team.name.casefold() == team.name.casefold() and e.status != "rejected" for e in c.entries):
        raise conflict("name_taken", f"There is already a team called {team.name} in this category.")
    if len(c.entries) >= brackets.MAX_ENTRIES * 2:
        raise conflict("full", "This category is full.")
    entry = Entry(category_id=c.id, team=team, **values)
    db.add(entry)
    db.flush()
    return entry


def _managed_entry(db: Db, entry_id: str, user) -> tuple[Entry, Category]:
    e = db.get(Entry, entry_id)
    if not e:
        raise not_found("That team")
    return e, managed_category(db, e.category_id, user)


@router.patch("/entries/{entry_id}")
def edit_entry(entry_id: str, body: EntryEdit, tasks: BackgroundTasks, user: Me, db: Db):
    e, c = _managed_entry(db, entry_id, user)
    given = body.model_fields_set
    if {"seed", "status"} & given:
        _not_drawn(c)
        if "seed" in given:
            e.seed = body.seed
        if body.status:
            e.status = body.status
    if body.team:
        # Organizers fix rosters on the day, even for teams that signed themselves up.
        e.team.name = body.team.name
        set_members(db, e.team, body.team.players, user.id, _team_owner(c.tournament, user))
    db.commit()
    changed(tasks, c.tournament_id)
    return entry_view(e, True, "full")


@router.delete("/entries/{entry_id}", status_code=204)
def delete_entry(entry_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    e, c = _managed_entry(db, entry_id, user)
    _not_drawn(c)
    db.delete(e)
    db.commit()
    changed(tasks, c.tournament_id)


@router.post("/categories/{category_id}/draw")
def make_draw(category_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    c = managed_category(db, category_id, user)
    brackets.draw(db, c)
    db.commit()
    changed(tasks, c.tournament_id)
    return {"ok": True}


@router.delete("/categories/{category_id}/draw", status_code=204)
def undo_draw(category_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    c = managed_category(db, category_id, user)
    if c.drawn:
        brackets.clear_draw(db, c)
        db.commit()
        changed(tasks, c.tournament_id)


# Courts and schedule


@router.post("/tournaments/{tournament_id}/courts", status_code=201)
def add_court(tournament_id: str, body: CourtIn, tasks: BackgroundTasks, user: Me, db: Db):
    t = managed_tournament(db, tournament_id, user)
    if len(t.courts) >= 30:
        raise conflict("too_many", "A tournament can have up to 30 courts.")
    court = Court(tournament_id=t.id, name=body.name, position=len(t.courts))
    db.add(court)
    db.commit()
    changed(tasks, t.id)
    return {"id": court.id, "name": court.name}


@router.put("/courts/{court_id}")
def rename_court(court_id: str, body: CourtIn, tasks: BackgroundTasks, user: Me, db: Db):
    court = _court(db, court_id, user)
    court.name = body.name
    db.commit()
    changed(tasks, court.tournament_id)
    return {"id": court.id, "name": court.name}


@router.delete("/courts/{court_id}", status_code=204)
def delete_court(court_id: str, tasks: BackgroundTasks, user: Me, db: Db):
    court = _court(db, court_id, user)
    db.delete(court)
    db.commit()
    changed(tasks, court.tournament_id)


def _court(db: Db, court_id: str, user) -> Court:
    court = db.get(Court, court_id)
    if not court:
        raise not_found("That court")
    managed_tournament(db, court.tournament_id, user)
    return court


@router.post("/tournaments/{tournament_id}/schedule")
def make_schedule(tournament_id: str, body: ScheduleIn, tasks: BackgroundTasks, user: Me, db: Db):
    """Places every game that has not started. Started and finished games stay where they are."""
    t = managed_tournament(db, tournament_id, user)
    games = db.scalars(select(Game).where(Game.tournament_id == t.id).with_for_update()).all()
    if not games:
        raise conflict("no_games", "Make the draw first.")
    if any(g.status != "scheduled" for g in games):
        raise conflict("games_played", "Games have started. Move the remaining ones one by one.")
    if not t.courts:
        raise conflict("no_courts", "Add a court first.")
    plan = schedule.Plan(body.day, body.start, body.end, body.slot_minutes, t.timezone, body.rest_slots)
    placed = schedule.auto_schedule(list(games), [c.id for c in t.courts], plan)
    for g in games:
        g.court_id, g.scheduled_at = placed[g.id]
        g.version += 1
    db.commit()
    changed(tasks, t.id)
    return {"ok": True}


@router.patch("/games/{game_id}/slot")
def move_game(game_id: str, body: SlotIn, tasks: BackgroundTasks, user: Me, db: Db):
    g = db.get(Game, game_id)
    if not g or not g.tournament_id:
        raise not_found("That game")
    t = managed_tournament(db, g.tournament_id, user)
    given = body.model_fields_set
    if "court_id" in given:
        if body.court_id and body.court_id not in {c.id for c in t.courts}:
            raise not_found("That court")
        g.court_id = body.court_id
    if "scheduled_at" in given:
        at = body.scheduled_at
        g.scheduled_at = at.replace(tzinfo=ZoneInfo(t.timezone)) if at and not at.tzinfo else at
    g.version += 1
    db.commit()
    changed(tasks, t.id)
    return {"ok": True}


# Stats


@router.get("/tournaments/{tournament_id}/leaders")
def leaders(tournament_id: str, user: MaybeMe, db: Db, category_id: str | None = None):
    t = db.get(Tournament, tournament_id)
    role = tournament_role(db, t, user) if t else None
    if not t or not (t.published or role):
        raise not_found("That tournament")
    query = (
        select(GamePlayer, Game)
        .join(Game, Game.id == GamePlayer.game_id)
        .where(Game.tournament_id == t.id, Game.status == "finished")
    )
    if category_id:
        query = query.where(Game.category_id == category_id)
    lines: dict[tuple, list[GamePlayer]] = {}
    for p, g in db.execute(query):
        team = g.team_a if p.side == "A" else g.team_b
        lines.setdefault((p.player_id, team.id, team.name), []).append(p)
    mode = "full" if role else t.name_display
    out = [
        {
            "id": player_id,
            "name": shown_name(rows[-1].name, rows[-1].number, mode),
            "team": {"id": team_id, "name": team_name},
            **stat_line(rows),
        }
        for (player_id, team_id, team_name), rows in lines.items()
    ]
    return sorted(out, key=lambda r: (-r["points"], r["games"], r["name"]))[:200]


# Helpers and links


@router.get("/tournaments/{tournament_id}/helpers")
def helpers(tournament_id: str, user: Me, db: Db):
    t = managed_tournament(db, tournament_id, user)
    people = db.scalars(select(Helper).where(Helper.tournament_id == t.id))
    links = db.scalars(
        select(AccessLink).where(AccessLink.tournament_id == t.id).order_by(AccessLink.created_at)
    )
    return {
        "helpers": [{"user_id": h.user_id, "name": h.user.name, "role": h.role} for h in people],
        "links": [link_view(x) for x in links],
    }


@router.delete("/tournaments/{tournament_id}/helpers/{user_id}", status_code=204)
def remove_helper(tournament_id: str, user_id: str, user: Me, db: Db):
    if user_id != user.id:  # anyone may leave; only the owner removes others
        managed_tournament(db, tournament_id, user, owner=True)
    h = db.get(Helper, (tournament_id, user_id))
    if h:
        db.delete(h)
        db.commit()


@router.post("/tournaments/{tournament_id}/links", status_code=201)
def create_link(tournament_id: str, body: LinkIn, user: Me, db: Db):
    t = managed_tournament(db, tournament_id, user, owner=body.role == "manager")
    if body.role == "court" and body.court_id not in {c.id for c in t.courts}:
        raise not_found("That court")
    if body.role == "game":
        g = db.get(Game, body.game_id or "")
        if not g or g.tournament_id != t.id:
            raise not_found("That game")
    link = AccessLink(
        tournament_id=t.id,
        role=body.role,
        court_id=body.court_id if body.role == "court" else None,
        game_id=body.game_id if body.role == "game" else None,
        created_by=user.id,
    )
    db.add(link)
    db.commit()
    return link_view(link)


@router.delete("/links/{token}", status_code=204)
def revoke_link(token: str, user: Me, db: Db):
    link = db.get(AccessLink, token)
    if link and link.tournament_id:
        managed_tournament(db, link.tournament_id, user, owner=link.role == "manager")
    elif link and link.league_id:
        managed_league(db, link.league_id, user, owner=True)
    elif not link or link.created_by != user.id:
        raise not_found("That link")
    db.delete(link)
    db.commit()


@router.get("/links/{token}")
def open_link(token: str, request: Request, db: Db):
    limiter.check(f"link:{client_ip(request)}", 120, 900)
    link = db.get(AccessLink, token)
    if not link:
        raise not_found("That link")
    t = db.get(Tournament, link.tournament_id) if link.tournament_id else None
    out = {
        "role": link.role,
        "tournament": {"id": t.id, "name": t.name} if t else None,
        "league": league_view(db.get(League, link.league_id)) if link.league_id else None,
        "games": [],
    }
    if link.role in ("court", "game"):
        match = Game.court_id == link.court_id if link.role == "court" else Game.id == link.game_id
        games = db.scalars(
            select(Game).where(match).order_by(Game.scheduled_at.is_(None), Game.scheduled_at)
        ).all()
        names = GameNames.load(db, {g.category_id for g in games})
        out["games"] = [game_summary(g, names) for g in games]
        out["timezone"] = t.timezone if t else None
        if link.role == "court":
            out["court"] = db.get(Court, link.court_id).name
    return out


@router.post("/links/{token}/accept")
def accept_link(token: str, user: Me, db: Db):
    link = db.get(AccessLink, token)
    if not link or link.role not in ("manager", "scorer"):
        raise not_found("That invitation")
    if link.league_id:
        league = db.get(League, link.league_id)
        _join(db, LeagueMember, "league_id", league, user, link.role)
        return {"tournament_id": None, "league": league.slug}
    t = db.get(Tournament, link.tournament_id)
    _join(db, Helper, "tournament_id", t, user, link.role)
    return {"tournament_id": t.id, "league": None}


def _join(db: Db, kind: type[Helper] | type[LeagueMember], key: str, place, user, role: str) -> None:
    if place.owner_id == user.id:
        return
    known = db.get(kind, (place.id, user.id))
    if not known:
        db.add(kind(**{key: place.id}, user_id=user.id, role=role))
    elif role == "manager":
        known.role = role
    db.commit()


# Team registration, no account needed


def _registration(db: Db, code: str) -> Tournament:
    t = db.scalar(select(Tournament).where(Tournament.registration_code == code))
    if not t:
        raise not_found("That sign-up page")
    return t


@router.get("/register/{code}")
def registration_page(code: str, db: Db):
    t = _registration(db, code)
    league = league_of(t, None)
    return {
        "name": t.name,
        "description": t.description,
        "location": t.location,
        "starts_on": t.starts_on,
        "ends_on": t.ends_on,
        "organizer": league["name"] if league else t.owner.name,
        "league": league,
        "open": t.registration_open,
        "roster_min": t.rules["roster_min"],
        "roster_max": t.rules["roster_max"],
        "categories": [{"id": c.id, "name": c.name} for c in t.categories if not c.drawn],
    }


@router.post("/register/{code}", status_code=201)
def register(code: str, body: Registration, request: Request, tasks: BackgroundTasks, user: MaybeMe, db: Db):
    limiter.check(f"register:{client_ip(request)}", 20, 3600)
    t = _registration(db, code)
    if not t.registration_open:
        raise forbidden("Sign-up is closed.")
    c = db.get(Category, body.category_id, with_for_update=True)
    if not c or c.tournament_id != t.id:
        raise not_found("That category")
    if c.drawn:
        raise conflict("already_drawn", "The draw is made, so this category is closed.")
    rules = Rules(**t.rules)
    if not rules.roster_min <= len(body.players) <= rules.roster_max:
        raise invalid("bad_roster", f"Enter {rules.roster_min} to {rules.roster_max} players.")
    owner = user.id if user else t.owner_id
    if not user and any(p.id for p in body.players):
        raise invalid("bad_player", "Sign in to use saved players.")
    team = Team(owner_id=owner, name=body.name, members=[])
    db.add(team)
    set_members(db, team, body.players, owner)
    db.flush()
    _enter(db, c, team, status="pending", contact=body.contact)
    db.commit()
    changed(tasks, t.id)
    return {"ok": True}

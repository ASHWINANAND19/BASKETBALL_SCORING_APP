"""All tables. Scores, stats and standings are derived from games and events,
never kept as running counters, so nothing can be counted twice."""

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, UtcDateTime, new_id, utcnow

ID = String(12)


def pk() -> Mapped[str]:
    return mapped_column(ID, primary_key=True, default=new_id)


def fk(target: str, *, ondelete: str = "CASCADE", **kw):
    return mapped_column(ID, ForeignKey(target, ondelete=ondelete), index=True, **kw)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = pk()
    # Accounts brought over from the old site have a username and may have no email yet.
    email: Mapped[str | None] = mapped_column(String(190), unique=True)
    username: Mapped[str | None] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class UserSession(Base):
    __tablename__ = "user_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = fk("users.id")
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)
    user: Mapped[User] = relationship(lazy="joined")


class PasswordReset(Base):
    __tablename__ = "password_resets"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = fk("users.id")
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)


class Player(Base):
    """A person on a roster. Needs no account; `user_id` is set when someone claims it."""

    __tablename__ = "players"
    id: Mapped[str] = pk()
    name: Mapped[str] = mapped_column(String(80))
    created_by: Mapped[str | None] = fk("users.id", ondelete="SET NULL")
    user_id: Mapped[str | None] = fk("users.id", ondelete="SET NULL")
    claim_code: Mapped[str] = mapped_column(String(24), unique=True, default=lambda: new_id(20))
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class Team(Base):
    __tablename__ = "teams"
    id: Mapped[str] = pk()
    owner_id: Mapped[str] = fk("users.id")
    name: Mapped[str] = mapped_column(String(60))
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    members: Mapped[list["TeamPlayer"]] = relationship(
        order_by="TeamPlayer.position", cascade="all, delete-orphan", lazy="selectin"
    )


class TeamPlayer(Base):
    __tablename__ = "team_players"
    team_id: Mapped[str] = mapped_column(ID, ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    player_id: Mapped[str] = mapped_column(
        ID, ForeignKey("players.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int] = mapped_column(Integer)
    number: Mapped[str | None] = mapped_column(String(3))
    player: Mapped[Player] = relationship(lazy="joined")


class League(Base):
    """A shared space for many tournaments, with its own name, colour and staff."""

    __tablename__ = "leagues"
    id: Mapped[str] = pk()
    owner_id: Mapped[str] = fk("users.id")
    slug: Mapped[str] = mapped_column(String(40), unique=True)  # its web address
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(Text, default="")
    color: Mapped[str] = mapped_column(String(7))
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    logo_version: Mapped[str | None] = mapped_column(String(12))  # null means no logo
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class LeagueLogo(Base):
    __tablename__ = "league_logos"
    league_id: Mapped[str] = mapped_column(ID, ForeignKey("leagues.id", ondelete="CASCADE"), primary_key=True)
    media_type: Mapped[str] = mapped_column(String(20))
    data: Mapped[bytes] = mapped_column(MEDIUMBLOB)


class LeagueMember(Base):
    """Staff of a league. Their role counts in every tournament of the league."""

    __tablename__ = "league_members"
    league_id: Mapped[str] = mapped_column(ID, ForeignKey("leagues.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        ID, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(10))  # manager | scorer
    user: Mapped[User] = relationship(lazy="joined")


class Tournament(Base):
    __tablename__ = "tournaments"
    id: Mapped[str] = pk()
    # A league's tournaments always belong to the owner of the league, whoever made them.
    owner_id: Mapped[str] = fk("users.id")
    league_id: Mapped[str | None] = fk("leagues.id", ondelete="SET NULL")
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(Text, default="")
    location: Mapped[str] = mapped_column(String(160), default="")
    starts_on: Mapped[date | None] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    # How player names appear to the public: full | first | number.
    name_display: Mapped[str] = mapped_column(String(10), default="full")
    rules: Mapped[dict] = mapped_column(JSON)
    registration_open: Mapped[bool] = mapped_column(Boolean, default=False)
    registration_code: Mapped[str] = mapped_column(String(24), unique=True, default=lambda: new_id(16))
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    owner: Mapped[User] = relationship()
    league: Mapped[League | None] = relationship()
    categories: Mapped[list["Category"]] = relationship(
        order_by="Category.position", cascade="all, delete-orphan"
    )
    courts: Mapped[list["Court"]] = relationship(order_by="Court.position", cascade="all, delete-orphan")


class Helper(Base):
    __tablename__ = "tournament_helpers"
    tournament_id: Mapped[str] = mapped_column(
        ID, ForeignKey("tournaments.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ID, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(10))  # manager | scorer
    user: Mapped[User] = relationship(lazy="joined")


class AccessLink(Base):
    """A shareable link. role=manager/scorer adds the signed-in visitor as a helper
    of the tournament, or as staff of the league;
    role=court/game lets anyone holding it score that court or game without an account."""

    __tablename__ = "access_links"
    token: Mapped[str] = mapped_column(String(32), primary_key=True, default=lambda: new_id(28))
    tournament_id: Mapped[str | None] = fk("tournaments.id")
    league_id: Mapped[str | None] = fk("leagues.id")
    role: Mapped[str] = mapped_column(String(10))
    court_id: Mapped[str | None] = fk("courts.id")
    game_id: Mapped[str | None] = fk("games.id")
    created_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class Category(Base):
    __tablename__ = "categories"
    id: Mapped[str] = pk()
    tournament_id: Mapped[str] = fk("tournaments.id")
    name: Mapped[str] = mapped_column(String(60))
    position: Mapped[int] = mapped_column(Integer, default=0)
    format: Mapped[str] = mapped_column(String(20))  # league | knockout | pools_knockout
    pool_count: Mapped[int] = mapped_column(Integer, default=1)
    advance_per_pool: Mapped[int] = mapped_column(Integer, default=2)
    double_round: Mapped[bool] = mapped_column(Boolean, default=False)
    third_place: Mapped[bool] = mapped_column(Boolean, default=True)
    drawn: Mapped[bool] = mapped_column(Boolean, default=False)
    tournament: Mapped[Tournament] = relationship(back_populates="categories")
    entries: Mapped[list["Entry"]] = relationship(
        order_by="Entry.created_at, Entry.id", cascade="all, delete-orphan"
    )
    pools: Mapped[list["Pool"]] = relationship(order_by="Pool.position", cascade="all, delete-orphan")


class Pool(Base):
    __tablename__ = "pools"
    id: Mapped[str] = pk()
    category_id: Mapped[str] = fk("categories.id")
    name: Mapped[str] = mapped_column(String(20))
    position: Mapped[int] = mapped_column(Integer)


class Entry(Base):
    """A team taking part in one category."""

    __tablename__ = "entries"
    __table_args__ = (UniqueConstraint("category_id", "team_id"),)
    id: Mapped[str] = pk()
    category_id: Mapped[str] = fk("categories.id")
    team_id: Mapped[str] = fk("teams.id", ondelete="RESTRICT")
    seed: Mapped[int | None] = mapped_column(Integer)
    # Seed order the draw actually used; the last tie-breaker in the table.
    draw_order: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), default="approved")  # pending | approved | rejected
    pool_id: Mapped[str | None] = fk("pools.id", ondelete="SET NULL")
    contact: Mapped[str] = mapped_column(String(190), default="")  # organizer's eyes only
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    team: Mapped[Team] = relationship(lazy="joined")


class Court(Base):
    __tablename__ = "courts"
    id: Mapped[str] = pk()
    tournament_id: Mapped[str] = fk("tournaments.id")
    name: Mapped[str] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(Integer, default=0)


class Game(Base):
    __tablename__ = "games"
    __table_args__ = (Index("ix_games_schedule", "tournament_id", "scheduled_at"),)
    id: Mapped[str] = pk()
    owner_id: Mapped[str] = fk("users.id")
    tournament_id: Mapped[str | None] = fk("tournaments.id")
    category_id: Mapped[str | None] = fk("categories.id")
    pool_id: Mapped[str | None] = fk("pools.id")
    stage: Mapped[str] = mapped_column(String(10), default="friendly")  # friendly | pool | bracket | third
    round: Mapped[int] = mapped_column(Integer, default=1)
    position: Mapped[int] = mapped_column(Integer, default=0)
    team_a_id: Mapped[str | None] = fk("teams.id", ondelete="RESTRICT")
    team_b_id: Mapped[str | None] = fk("teams.id", ondelete="RESTRICT")
    # Where an undecided side comes from: {"kind": "winner"|"loser", "game": id}
    # or {"kind": "pool", "pool": id, "rank": n}.
    source_a: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    source_b: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    court_id: Mapped[str | None] = fk("courts.id", ondelete="SET NULL")
    scheduled_at: Mapped[datetime | None] = mapped_column(UtcDateTime)
    status: Mapped[str] = mapped_column(String(10), default="scheduled")  # scheduled | live | finished
    result_type: Mapped[str | None] = mapped_column(String(10))  # played | manual | forfeit
    winner: Mapped[str | None] = mapped_column(String(1))  # A | B; null on a finished game means a tie
    score_a: Mapped[int] = mapped_column(Integer, default=0)
    score_b: Mapped[int] = mapped_column(Integer, default=0)
    rules: Mapped[dict] = mapped_column(JSON)
    # Result of replaying the events, kept so lists and viewers need no replay.
    state: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    version: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime | None] = mapped_column(UtcDateTime)
    finished_at: Mapped[datetime | None] = mapped_column(UtcDateTime)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    team_a: Mapped[Team | None] = relationship(foreign_keys=[team_a_id])
    team_b: Mapped[Team | None] = relationship(foreign_keys=[team_b_id])
    court: Mapped[Court | None] = relationship()
    category: Mapped[Category | None] = relationship()
    pool: Mapped[Pool | None] = relationship()
    tournament: Mapped[Tournament | None] = relationship()
    players: Mapped[list["GamePlayer"]] = relationship(
        order_by="GamePlayer.side, GamePlayer.position", cascade="all, delete-orphan"
    )
    events: Mapped[list["GameEvent"]] = relationship(order_by="GameEvent.seq", cascade="all, delete-orphan")


class GamePlayer(Base):
    """Roster fixed at the start of the game, plus that player's line once it is finished."""

    __tablename__ = "game_players"
    game_id: Mapped[str] = mapped_column(ID, ForeignKey("games.id", ondelete="CASCADE"), primary_key=True)
    player_id: Mapped[str] = mapped_column(
        ID, ForeignKey("players.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    side: Mapped[str] = mapped_column(String(1))
    position: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(80))
    number: Mapped[str | None] = mapped_column(String(3))
    points: Mapped[int] = mapped_column(Integer, default=0)
    ones: Mapped[int] = mapped_column(Integer, default=0)
    twos: Mapped[int] = mapped_column(Integer, default=0)
    free_throws: Mapped[int] = mapped_column(Integer, default=0)
    rebounds: Mapped[int] = mapped_column(Integer, default=0)
    assists: Mapped[int] = mapped_column(Integer, default=0)
    fouls: Mapped[int] = mapped_column(Integer, default=0)


class GameEvent(Base):
    __tablename__ = "game_events"
    __table_args__ = (UniqueConstraint("game_id", "seq"),)
    game_id: Mapped[str] = mapped_column(ID, ForeignKey("games.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # made by the scorer's device
    seq: Mapped[int] = mapped_column(Integer)
    type: Mapped[str] = mapped_column(String(16))
    data: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)

"""What the API returns. `public=True` hides what only organizers should see."""

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AccessLink, Category, Entry, Game, GamePlayer, League, Player, Team, Tournament, User
from .services.brackets import pool_table

ORDINAL = {1: "1st", 2: "2nd", 3: "3rd"}


def user_view(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "username": u.username}


def shown_name(name: str, number: str | None, mode: str) -> str:
    if mode == "first":
        return name.split()[0] if name.split() else "Player"
    if mode == "number":
        return f"No. {number}" if number else "Player"
    return name


def player_view(p: Player, user: User | None) -> dict:
    mine = bool(user and p.created_by == user.id)
    return {
        "id": p.id,
        "name": p.name,
        "claimed": p.user_id is not None,
        "is_me": bool(user and p.user_id == user.id),
        "claim_code": p.claim_code if mine and not p.user_id else None,
    }


def team_view(t: Team, user: User | None) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "archived": t.archived,
        "players": [{**player_view(m.player, user), "number": m.number} for m in t.members],
    }


def league_view(league: League) -> dict:
    return {
        "id": league.id,
        "slug": league.slug,
        "name": league.name,
        "color": league.color,
        "logo": f"/api/leagues/{league.id}/logo?v={league.logo_version}" if league.logo_version else None,
    }


def league_of(t: Tournament, role: str | None) -> dict | None:
    """A league that is still private stays unnamed on its public tournaments."""
    return league_view(t.league) if t.league and (t.league.published or role) else None


def tournament_view(t: Tournament, role: str | None) -> dict:
    league = league_of(t, role)
    out = {
        "id": t.id,
        "name": t.name,
        "description": t.description,
        "location": t.location,
        "starts_on": t.starts_on,
        "ends_on": t.ends_on,
        "timezone": t.timezone,
        "published": t.published,
        "name_display": t.name_display,
        "rules": t.rules,
        "registration_open": t.registration_open,
        "organizer": league["name"] if league else t.owner.name,
        "league": league,
        "role": role,
        "courts": [{"id": c.id, "name": c.name} for c in t.courts],
    }
    if role in ("owner", "manager"):
        out["registration_code"] = t.registration_code
    return out


def round_name(stage: str, round_no: int, rounds: int, position: int, *, short: bool = False) -> str:
    if stage == "third":
        return "Third place"
    left = rounds - round_no
    if left == 0:
        return "Final"
    name = {1: "Semifinal", 2: "Quarterfinal"}.get(left)
    if name:
        return name if short else f"{name} {position + 1}"
    name = f"Round of {2 ** (left + 1)}"
    return name if short else f"{name}, game {position + 1}"


class GameNames:
    """Names rounds and undecided sides. Needs all games of the categories involved."""

    def __init__(self, games: list[Game], pools: dict[str, str]):
        self.games = {g.id: g for g in games}
        self.pools = pools
        self.rounds: dict[str, int] = defaultdict(int)
        for g in games:
            if g.stage == "bracket":
                self.rounds[g.category_id] = max(self.rounds[g.category_id], g.round)

    @classmethod
    def load(cls, db: Session, category_ids: set[str]) -> "GameNames":
        ids = [c for c in category_ids if c]
        if not ids:
            return cls([], {})
        games = db.scalars(select(Game).where(Game.category_id.in_(ids))).all()
        cats = db.scalars(select(Category).where(Category.id.in_(ids))).all()
        return cls(list(games), {p.id: p.name for c in cats for p in c.pools})

    def title(self, g: Game) -> str:
        if g.stage == "friendly":
            return "Friendly"
        if g.stage == "pool":
            return f"{self.pools.get(g.pool_id, 'Pool')}, round {g.round}".replace("Table, r", "R")
        return round_name(g.stage, g.round, self.rounds[g.category_id], g.position)

    def side(self, team: Team | None, source: dict | None) -> dict:
        if team:
            return {"id": team.id, "name": team.name}
        if not source:
            return {"id": None, "name": "To be decided"}
        if source["kind"] == "pool":
            rank = source["rank"]
            pool = self.pools.get(source["pool"], "pool")
            return {"id": None, "name": f"{ORDINAL.get(rank, f'{rank}th')} in {pool}"}
        feeder = self.games.get(source["game"])
        what = self.title(feeder) if feeder else "earlier game"
        return {"id": None, "name": f"{source['kind'].title()} of {what}"}


def game_summary(g: Game, names: GameNames) -> dict:
    return {
        "id": g.id,
        "tournament_id": g.tournament_id,
        "category_id": g.category_id,
        "pool_id": g.pool_id,
        "stage": g.stage,
        "round": g.round,
        "position": g.position,
        "title": names.title(g),
        "team_a": names.side(g.team_a, g.source_a),
        "team_b": names.side(g.team_b, g.source_b),
        "source_a": g.source_a,
        "source_b": g.source_b,
        "court": {"id": g.court.id, "name": g.court.name} if g.court else None,
        "scheduled_at": g.scheduled_at,
        "status": g.status,
        "result_type": g.result_type,
        "winner": g.winner,
        "score_a": g.score_a,
        "score_b": g.score_b,
        "clock": g.state["clock"] if g.state and g.status == "live" else None,
        "version": g.version,
    }


def game_detail(db: Session, g: Game, role: str | None) -> dict:
    names = GameNames.load(db, {g.category_id})
    mode = g.tournament.name_display if g.tournament and not role else "full"
    out = {
        **game_summary(g, names),
        "role": role,
        "tournament": {
            "id": g.tournament.id,
            "name": g.tournament.name,
            "league": league_of(g.tournament, role),
        }
        if g.tournament
        else None,
        "category": g.category.name if g.category else None,
        "rules": g.rules,
        "state": g.state,
        "started_at": g.started_at,
        "finished_at": g.finished_at,
        "players": [
            {
                "id": p.player_id,
                "side": p.side,
                "name": shown_name(p.name, p.number, mode),
                "number": p.number,
            }
            for p in g.players
        ],
        "events": [{"id": e.id, "type": e.type, **e.data} for e in g.events],
    }
    if role and g.status == "scheduled":
        # The scorer picks who plays before the game starts.
        out["rosters"] = {
            side: [{"id": m.player_id, "name": m.player.name, "number": m.number} for m in team.members]
            if team
            else []
            for side, team in (("A", g.team_a), ("B", g.team_b))
        }
    return out


def entry_view(e: Entry, manager: bool, mode: str) -> dict:
    out = {
        "id": e.id,
        "team": {"id": e.team.id, "name": e.team.name},
        "seed": e.seed,
        "pool_id": e.pool_id,
        "status": e.status,
        "players": [
            {"id": m.player_id, "name": shown_name(m.player.name, m.number, mode), "number": m.number}
            for m in e.team.members
        ],
    }
    if manager:
        out["contact"] = e.contact
    return out


def category_view(c: Category, games: list[Game], manager: bool, mode: str) -> dict:
    entries = [e for e in c.entries if manager or e.status == "approved"]
    tables = []
    for pool in c.pools:
        mine = [e for e in c.entries if e.pool_id == pool.id]
        team_names = {e.team_id: e.team.name for e in mine}
        rows = pool_table(mine, [g for g in games if g.pool_id == pool.id])
        tables.append(
            {
                "id": pool.id,
                "name": pool.name,
                "rows": [
                    {
                        "rank": r.rank,
                        "team": {"id": r.entry, "name": team_names[r.entry]},
                        "played": r.played,
                        "won": r.won,
                        "lost": r.lost,
                        "tied": r.tied,
                        "points_for": r.points_for,
                        "points_against": r.points_against,
                        "average": round(r.average, 1),
                    }
                    for r in rows
                ],
            }
        )
    return {
        "id": c.id,
        "name": c.name,
        "format": c.format,
        "pool_count": c.pool_count,
        "advance_per_pool": c.advance_per_pool,
        "double_round": c.double_round,
        "third_place": c.third_place,
        "drawn": c.drawn,
        "entries": [entry_view(e, manager, mode) for e in entries],
        "pools": tables,
        "champion": champion(c, games, tables),
    }


def champion(c: Category, games: list[Game], tables: list[dict]) -> dict | None:
    if not c.drawn or not games or any(g.status != "finished" for g in games if g.stage != "third"):
        return None
    if c.format == "league":
        return tables[0]["rows"][0]["team"]
    final = max((g for g in games if g.stage == "bracket"), key=lambda g: g.round)
    team = final.team_a if final.winner == "A" else final.team_b
    return {"id": team.id, "name": team.name}


def stat_line(rows: list[GamePlayer]) -> dict:
    keys = ("points", "ones", "twos", "free_throws", "rebounds", "assists", "fouls")
    return {"games": len(rows), **{k: sum(getattr(r, k) for r in rows) for k in keys}}


def link_view(link: AccessLink) -> dict:
    return {
        "token": link.token,
        "role": link.role,
        "court_id": link.court_id,
        "game_id": link.game_id,
        "created_at": link.created_at,
    }

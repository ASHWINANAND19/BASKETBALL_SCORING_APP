"""Playing a game: start, events, final result. The caller holds a lock on the game row."""

import time

from sqlalchemy.orm import Session

from ..db import utcnow
from ..errors import conflict, invalid
from ..models import Game, GameEvent, GamePlayer, Team
from .brackets import advance, retract
from .rules import RuleError, Rules, replay

STAT_COLUMNS = ("points", "ones", "twos", "free_throws", "rebounds", "assists", "fouls")
MAX_EVENTS = 2000


def roster_of(g: Game) -> dict[str, str]:
    return {p.player_id: p.side for p in g.players}


def event_dict(e: GameEvent) -> dict:
    return {"id": e.id, "type": e.type, **e.data}


def _teams_known(g: Game) -> None:
    if not g.team_a_id or not g.team_b_id:
        raise conflict("teams_unknown", "Both teams must be known first.")


def start(db: Session, g: Game, chosen: dict[str, list[str] | None]) -> None:
    if g.status == "live":
        return
    if g.status == "finished":
        raise conflict("game_finished", "This game is already finished.")
    _teams_known(g)
    rules = Rules(**g.rules)
    rosters: dict[str, list] = {}
    for side, team_id in (("A", g.team_a_id), ("B", g.team_b_id)):
        team = db.get(Team, team_id)
        members = team.members
        if chosen.get(side) is not None:
            wanted = set(chosen[side])
            if wanted - {m.player_id for m in members}:
                raise invalid("bad_roster", f"{team.name} has no such player.")
            members = [m for m in members if m.player_id in wanted]
        if not rules.roster_min <= len(members) <= rules.roster_max:
            raise invalid(
                "bad_roster",
                f"{team.name} needs {rules.roster_min} to {rules.roster_max} players for this game.",
            )
        rosters[side] = members
    if {m.player_id for m in rosters["A"]} & {m.player_id for m in rosters["B"]}:
        raise invalid("shared_player", "The same player is on both teams. Leave them out of one.")
    g.players = [
        GamePlayer(player_id=m.player_id, side=side, position=i, name=m.player.name, number=m.number)
        for side, members in rosters.items()
        for i, m in enumerate(members)
    ]
    g.status, g.started_at = "live", utcnow()
    g.state = replay(rules, roster_of(g), [])
    g.version += 1


def add_events(db: Session, g: Game, incoming: list[dict]) -> None:
    """Append events in order. Safe to send twice: events already stored are skipped."""
    stored = {e.id: e for e in g.events}
    fresh = [e for e in incoming if e["id"] not in stored]
    if not fresh:
        return
    if g.status != "live":
        raise conflict("not_live", "This game is not being played right now.")
    if len(stored) + len(fresh) > MAX_EVENTS:
        raise conflict("too_many_events", "This game has too many actions.")
    # A device clock that runs ahead must not start the game clock in the future.
    latest = int(time.time() * 1000) + 2000
    for e in fresh:
        e["at"] = min(e["at"], latest)
    history = [event_dict(e) for e in g.events] + fresh
    try:
        g.state = replay(Rules(**g.rules), roster_of(g), history)
    except RuleError as err:
        raise conflict(err.code, err.message) from err
    seq = max((e.seq for e in g.events), default=0)
    for i, e in enumerate(fresh, 1):
        data = {k: v for k, v in e.items() if k not in ("id", "type")}
        g.events.append(GameEvent(id=e["id"], seq=seq + i, type=e["type"], data=data))
    g.score_a, g.score_b = g.state["A"]["score"], g.state["B"]["score"]
    g.version += 1


def _close(db: Session, g: Game, winner: str | None, result_type: str) -> None:
    g.status, g.winner, g.result_type, g.finished_at = "finished", winner, result_type, utcnow()
    g.version += 1
    db.flush()
    advance(db, g)


def _needs_winner(g: Game, winner: str | None) -> None:
    if winner is None and g.stage in ("bracket", "third"):
        raise conflict("winner_needed", "A knockout game cannot end in a tie.")


def finish(db: Session, g: Game, early: bool) -> None:
    if g.status == "finished":
        return
    if g.status != "live":
        raise conflict("not_live", "This game has not started.")
    state = g.state
    if state["needs"] == "finish":
        winner = state["winner"]
    elif not early:
        raise conflict("not_decided", "The game is not decided yet.")
    elif g.score_a == g.score_b:
        raise conflict("tied", "The score is tied, so the game cannot end here.")
    else:
        winner = "A" if g.score_a > g.score_b else "B"
        clock = state["clock"]
        if clock["running_since"] is not None:
            passed = max(0, int(time.time() * 1000) - clock["running_since"])
            left = max(0, clock["remaining_ms"] - passed)
            g.state = {**state, "clock": {"remaining_ms": left, "running_since": None}}
    _needs_winner(g, winner)
    for p in g.players:
        line = state["players"][p.player_id]
        for column in STAT_COLUMNS:
            setattr(p, column, line[column])
    _close(db, g, winner, "played")


def set_result(db: Session, g: Game, score_a: int, score_b: int, forfeit_winner: str | None) -> None:
    """Final score typed in by the organizer, or a forfeit. Also corrects an earlier one."""
    _teams_known(g)
    if g.status == "live":
        raise conflict("game_live", "This game is being scored. Finish it there first.")
    if g.result_type == "played":
        raise conflict("scored_game", "Reopen this game to change its score.")
    winner = forfeit_winner or ("A" if score_a > score_b else "B" if score_b > score_a else None)
    if winner is None and Rules(**g.rules).overtime != "none":
        raise invalid("tied", "These rules do not allow a tie. Enter the score after overtime.")
    _needs_winner(g, winner)
    if g.status == "finished":
        retract(db, g)  # even with the same winner, the points can change a table
    g.score_a, g.score_b = (0, 0) if forfeit_winner else (score_a, score_b)
    _close(db, g, winner, "forfeit" if forfeit_winner else "manual")


def reopen(db: Session, g: Game) -> None:
    if g.status == "scheduled":
        return
    if g.status == "finished":
        retract(db, g)
    if g.result_type in ("manual", "forfeit"):
        g.status, g.score_a, g.score_b = "scheduled", 0, 0
    else:
        g.status = "live"
        for p in g.players:
            for column in STAT_COLUMNS:
                setattr(p, column, 0)
        g.state = replay(Rules(**g.rules), roster_of(g), [event_dict(e) for e in g.events])
        g.score_a, g.score_b = g.state["A"]["score"], g.state["B"]["score"]
    g.winner = g.result_type = g.finished_at = None
    g.version += 1


def reset(db: Session, g: Game) -> None:
    """Back to not started, dropping everything that was scored."""
    if g.status == "finished":
        retract(db, g)
    g.events, g.players = [], []
    g.status, g.state, g.score_a, g.score_b = "scheduled", None, 0, 0
    g.winner = g.result_type = g.started_at = g.finished_at = None
    g.version += 1

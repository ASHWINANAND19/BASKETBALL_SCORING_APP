"""Put games on courts, and find clashes."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from ..models import Game


@dataclass
class Plan:
    day: date
    start: time
    end: time
    slot_minutes: int
    timezone: str
    rest_slots: int = 1


def _feeds(games: list[Game]) -> dict[str, set[str]]:
    """Games that must be over before each game."""
    pools = defaultdict(set)
    for g in games:
        if g.pool_id:
            pools[g.pool_id].add(g.id)
    needs = {}
    for g in games:
        needs[g.id] = set()
        for src in (g.source_a, g.source_b):
            if src:
                needs[g.id] |= {src["game"]} if "game" in src else pools[src["pool"]]
    return needs


def order_key(g: Game) -> tuple:
    # Pool rounds first, then knockout rounds; the final comes after the third-place game.
    return (g.stage != "pool", g.round, g.stage == "bracket" and g.source_a is not None, g.position)


def auto_schedule(games: list[Game], court_ids: list[str], plan: Plan) -> dict[str, tuple[str, datetime]]:
    """Greedy: fill each time slot with the next games whose teams are free and rested."""
    tz = ZoneInfo(plan.timezone)
    per_day = max(
        1,
        int(
            (datetime.combine(plan.day, plan.end) - datetime.combine(plan.day, plan.start)).total_seconds()
            // (plan.slot_minutes * 60)
        ),
    )

    def when(slot: int) -> datetime:
        day, n = divmod(slot, per_day)
        local = datetime.combine(plan.day + timedelta(days=day), plan.start)
        return (local + timedelta(minutes=n * plan.slot_minutes)).replace(tzinfo=tz)

    needs = _feeds(games)
    waiting = sorted(games, key=order_key)
    slot_of: dict[str, int] = {}
    last_played: dict[str, int] = {}
    placed: dict[str, tuple[str, datetime]] = {}
    slot = 0
    while waiting:
        free = list(court_ids)
        for g in list(waiting):
            if not free:
                break
            teams = [x for x in (g.team_a_id, g.team_b_id) if x]
            if any(slot - last_played.get(x, -99) <= plan.rest_slots for x in teams):
                continue
            if any(d not in slot_of or slot - slot_of[d] <= plan.rest_slots for d in needs[g.id]):
                continue
            placed[g.id] = (free.pop(0), when(slot))
            slot_of[g.id] = slot
            last_played.update(dict.fromkeys(teams, slot))
            waiting.remove(g)
        slot += 1
    return placed


def clashes(games: list[Game], slot_minutes: int) -> dict[str, list[str]]:
    """Problems per game: same court or same team at the same time, or a game before its feeder."""
    timed = sorted((g for g in games if g.scheduled_at), key=lambda g: g.scheduled_at)
    length = timedelta(minutes=slot_minutes)
    out: dict[str, set[str]] = defaultdict(set)
    for i, g in enumerate(timed):
        for other in timed[i + 1 :]:
            if other.scheduled_at - g.scheduled_at >= length:
                break
            if g.court_id and g.court_id == other.court_id:
                out[g.id].add("court")
                out[other.id].add("court")
            if {g.team_a_id, g.team_b_id} & {other.team_a_id, other.team_b_id} - {None}:
                out[g.id].add("team")
                out[other.id].add("team")
    at = {g.id: g.scheduled_at for g in timed}
    for gid, needs in _feeds(games).items():
        if gid in at and any(d in at and at[d] + length > at[gid] for d in needs):
            out[gid].add("order")
    return {k: sorted(v) for k, v in out.items()}

"""Game rules. Pure functions: a list of events in, the state of the game out.

web/src/game/rules.ts is the same logic for the scorer's screen. Both are run
against shared/game-cases.json, so change them together.
"""

from typing import Literal

from pydantic import BaseModel, Field, model_validator


class Rules(BaseModel):
    """Defaults follow FIBA 3x3."""

    minutes: int = Field(10, ge=0, le=60)  # 0 = no clock
    target_score: int = Field(21, ge=0, le=200)  # 0 = play the full time
    win_by: int = Field(1, ge=1, le=10)
    score_cap: int = Field(0, ge=0, le=300)  # 0 = none; ends a win-by-2 game
    overtime: Literal["first_to", "timed", "none"] = "first_to"
    overtime_points: int = Field(2, ge=1, le=20)
    overtime_minutes: int = Field(3, ge=1, le=20)
    shot_clock: int = Field(12, ge=0, le=35)  # 0 = none
    timeouts: int = Field(1, ge=0, le=10)
    bonus_fouls: int = Field(7, ge=0, le=30)  # 0 = never
    double_bonus_fouls: int = Field(10, ge=0, le=30)
    max_player_fouls: int = Field(0, ge=0, le=10)  # 0 = nobody fouls out
    roster_min: int = Field(3, ge=1, le=5)
    roster_max: int = Field(4, ge=3, le=8)
    track_rebounds: bool = True
    track_assists: bool = True

    @model_validator(mode="after")
    def coherent(self):
        if not self.minutes and not self.target_score:
            raise ValueError("Set a game length, a target score, or both.")
        if self.score_cap and self.score_cap < self.target_score:
            raise ValueError("The score cap cannot be below the target score.")
        if self.roster_min > self.roster_max:
            raise ValueError("The smallest roster cannot be larger than the biggest.")
        if self.double_bonus_fouls and self.double_bonus_fouls < self.bonus_fouls:
            raise ValueError("The second foul limit cannot be below the first.")
        return self


class RuleError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


FOUL_WEIGHT = {"personal": 1, "technical": 1, "unsportsmanlike": 2, "disqualifying": 2}
STATS = ("points", "ones", "twos", "free_throws", "rebounds", "assists", "fouls", "unsportsmanlike")
PLAY = {"point", "rebound", "assist", "foul", "timeout"}
CLOCK = {"clock_start", "clock_stop", "clock_set", "period_end", "overtime_start"}


def _side_state() -> dict:
    return {"score": 0, "fouls": 0, "timeouts": 0, "overtime_points": 0}


def initial_state(rules: Rules, roster: dict[str, str]) -> dict:
    return {
        "phase": "regular",  # regular | overtime
        "period": 1,
        "A": _side_state(),
        "B": _side_state(),
        "players": {p: {**dict.fromkeys(STATS, 0), "out": False} for p in roster},
        "clock": {"remaining_ms": rules.minutes * 60_000, "running_since": None},
        "period_over": False,
        # What the game needs next: null = play on, "overtime", or "finish".
        "needs": None,
        "winner": None,
        "decided_by": None,  # target | time | overtime
        "award": None,  # free throws given by the latest foul
    }


def _untimed(rules: Rules, s: dict) -> bool:
    return not rules.minutes or (s["phase"] == "overtime" and rules.overtime == "first_to")


def _decide(rules: Rules, s: dict) -> None:
    a, b = s["A"]["score"], s["B"]["score"]
    lead = "A" if a > b else "B" if b > a else None
    s["needs"] = s["winner"] = s["decided_by"] = None

    def finish(winner, why):
        s.update(needs="finish", winner=winner, decided_by=why)

    if s["phase"] == "overtime" and rules.overtime == "first_to":
        for side in "AB":
            if s[side]["overtime_points"] >= rules.overtime_points:
                finish(side, "overtime")
        return
    if s["phase"] == "regular" and rules.target_score and lead:
        top = max(a, b)
        capped = rules.score_cap and top >= rules.score_cap
        if capped or (top >= rules.target_score and abs(a - b) >= rules.win_by):
            finish(lead, "target")
            return
    if s["period_over"]:
        if lead:
            finish(lead, "time" if s["phase"] == "regular" else "overtime")
        elif rules.overtime == "none":
            finish(None, "time")
        else:
            s["needs"] = "overtime"


def _award(rules: Rules, side: dict, kind: str, disqualified: bool) -> dict | None:
    """Free throws for a foul, where the rules fix them. A foul on a shot is the referee's call."""
    if kind == "technical":
        return {"free_throws": 1, "possession": False}
    if kind in ("unsportsmanlike", "disqualifying"):
        return {"free_throws": 2, "possession": disqualified}
    if rules.double_bonus_fouls and side["fouls"] >= rules.double_bonus_fouls:
        return {"free_throws": 2, "possession": True}
    if rules.bonus_fouls and side["fouls"] >= rules.bonus_fouls:
        return {"free_throws": 2, "possession": False}
    return None


def _stop(s: dict, at: int) -> None:
    c = s["clock"]
    if c["running_since"] is not None:
        c["remaining_ms"] = max(0, c["remaining_ms"] - max(0, at - c["running_since"]))
        c["running_since"] = None


def apply(rules: Rules, roster: dict[str, str], s: dict, e: dict) -> None:
    """Apply one event to `s`. `e` is {id, type, at, ...}; `at` is epoch milliseconds."""
    kind, at = e["type"], e["at"]
    if kind not in PLAY | CLOCK:
        raise RuleError("unknown_event", "That action is not known.")
    # After the horn a late basket or a clock correction may still come in.
    if s["needs"] == "finish" and not s["period_over"]:
        raise RuleError("game_decided", "The game is decided. Finish it, or undo the last action.")

    if kind in PLAY:
        side, player = e.get("side"), e.get("player")
        if side not in ("A", "B"):
            raise RuleError("bad_side", "Choose a team.")
        if player is not None and roster.get(player) != side:
            raise RuleError("bad_player", "That player is not on this team.")
        team = s[side]
        line = s["players"].get(player) if player else None
        if line and line["out"]:
            raise RuleError("player_out", "That player is out of the game.")
        if kind == "point":
            value, free = e.get("value"), bool(e.get("free"))
            if value not in (1, 2) or (free and value != 1):
                raise RuleError("bad_value", "A basket is worth 1 or 2 points.")
            team["score"] += value
            if s["phase"] == "overtime":
                team["overtime_points"] += value
            if line:
                line["points"] += value
                line["free_throws" if free else "ones" if value == 1 else "twos"] += 1
        elif kind == "rebound" or kind == "assist":
            if line:
                line[kind + "s"] += 1
            else:
                raise RuleError("player_needed", "Choose a player.")
        elif kind == "foul":
            foul = e.get("kind")
            if foul not in FOUL_WEIGHT:
                raise RuleError("bad_foul", "That foul is not known.")
            team["fouls"] += FOUL_WEIGHT[foul]
            if line:
                line["fouls"] += 1
                if foul == "unsportsmanlike":
                    line["unsportsmanlike"] += 1
                if (
                    foul == "disqualifying"
                    or line["unsportsmanlike"] >= 2
                    or (rules.max_player_fouls and line["fouls"] >= rules.max_player_fouls)
                ):
                    line["out"] = True
            second = foul == "disqualifying" or bool(line and line["unsportsmanlike"] >= 2)
            award = _award(rules, team, foul, second)
            s["award"] = award and {**award, "to": "B" if side == "A" else "A"}
        elif kind == "timeout":
            if team["timeouts"] >= rules.timeouts:
                raise RuleError("no_timeouts", "That team has no time-outs left.")
            team["timeouts"] += 1
            _stop(s, at)
        if kind != "foul" and not (kind == "point" and e.get("free")):
            s["award"] = None  # stays on screen while the free throws are taken
    elif kind == "clock_start":
        if _untimed(rules, s):
            raise RuleError("no_clock", "There is no clock in this period.")
        if s["period_over"]:
            raise RuleError("period_over", "This period is over.")
        if s["clock"]["running_since"] is None:
            if s["clock"]["remaining_ms"] <= 0:
                raise RuleError("no_time", "There is no time left on the clock.")
            s["clock"]["running_since"] = at
    elif kind == "clock_stop":
        _stop(s, at)
    elif kind == "clock_set":
        ms = e.get("remaining_ms")
        if not isinstance(ms, int) or not 0 <= ms <= 60 * 60_000:
            raise RuleError("bad_clock", "Enter a valid time.")
        running = s["clock"]["running_since"] is not None
        s["clock"] = {"remaining_ms": ms, "running_since": at if running and ms else None}
        if ms:
            s["period_over"] = False
    elif kind == "period_end":
        if _untimed(rules, s):
            raise RuleError("no_clock", "There is no clock in this period.")
        s["clock"] = {"remaining_ms": 0, "running_since": None}
        s["period_over"] = True
    elif kind == "overtime_start":
        if s["needs"] != "overtime":
            raise RuleError("no_overtime", "Overtime starts only when the time is up and the score is tied.")
        s["phase"] = "overtime"
        s["period"] += 1
        s["period_over"] = False
        ms = rules.overtime_minutes * 60_000 if rules.overtime == "timed" else 0
        s["clock"] = {"remaining_ms": ms, "running_since": None}

    _decide(rules, s)
    if s["needs"] == "finish":
        _stop(s, at)


def replay(rules: Rules, roster: dict[str, str], events: list[dict]) -> dict:
    """State after all events. `void` cancels an earlier event and `restore` brings it back,
    which is how undo and redo work without deleting anything."""
    void: set[str] = set()
    known: set[str] = set()
    for e in events:
        if e["type"] in ("void", "restore"):
            target = e.get("target")
            if target not in known:
                raise RuleError("bad_target", "There is nothing to undo.")
            (void.add if e["type"] == "void" else void.discard)(target)
        else:
            known.add(e["id"])
    s = initial_state(rules, roster)
    for e in events:
        if e["type"] not in ("void", "restore") and e["id"] not in void:
            apply(rules, roster, s, e)
    return s

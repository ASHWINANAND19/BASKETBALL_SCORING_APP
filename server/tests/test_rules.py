import json

import pytest
from pydantic import ValidationError

from app.config import SERVER_DIR
from app.services.rules import RuleError, Rules, replay

CASES = json.loads((SERVER_DIR.parent / "shared" / "game-cases.json").read_text())


def pick(state, path):
    for key in path.split("."):
        state = state[key]
    return state


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_shared_case(case):
    rules = Rules(**case["rules"])
    if "error" in case:
        with pytest.raises(RuleError) as err:
            replay(rules, case["roster"], case["events"])
        assert err.value.code == case["error"]
        return
    state = replay(rules, case["roster"], case["events"])
    assert {k: pick(state, k) for k in case["expect"]} == case["expect"]


@pytest.mark.parametrize(
    "bad",
    [
        {"minutes": 0, "target_score": 0},
        {"target_score": 21, "score_cap": 15},
        {"roster_min": 5, "roster_max": 4},
        {"bonus_fouls": 7, "double_bonus_fouls": 5},
    ],
)
def test_impossible_rules_are_refused(bad):
    with pytest.raises(ValidationError):
        Rules(**bad)

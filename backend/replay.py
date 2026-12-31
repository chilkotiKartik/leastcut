"""Rebuild an incident from its list of actions, so any server copy can answer any request."""
from datetime import datetime, timezone
from typing import Literal

from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, Field, TypeAdapter

from .incident import Incident

MAX_ACTIONS = 30
_when = TypeAdapter(AwareDatetime)


class Action(BaseModel):
    do: Literal["simulate", "approve", "undo", "advance", "set_cost"]
    scenario: Literal["lateral", "brute_force", "port_scan"] = "lateral"
    seed: int = Field(7, ge=0, le=1_000_000)
    option: Literal["nothing", "isolate_known", "leastcut", "isolate_all"] = "leastcut"
    version: int = 0
    by: str = Field("On-call IT", min_length=1, max_length=60)
    link: str = Field("", max_length=80)
    cost: float = Field(0, ge=0, le=100)
    at: str | None = Field(None, max_length=40)


class NoStore:
    def add(self, *_):
        pass


def with_costs(inc: Incident, costs: dict[str, float] | None) -> Incident:
    for link, cost in (costs or {}).items():
        if link in inc.net.links and not inc.net.is_decoy(inc.net.links[link].target):
            inc.net.set_cost(link, cost)
    return inc


def replay(history: list[Action], new: Action | None = None, costs: dict[str, float] | None = None) -> tuple[Incident, list[Action]]:
    if new:
        if len(history) >= MAX_ACTIONS:
            raise HTTPException(409, "This rehearsal is very long. Start over to continue.")
        new = new.model_copy(update={"at": datetime.now(timezone.utc).isoformat(timespec="seconds")})
        history = [*history, new]
    now = [datetime.now(timezone.utc)]
    inc = with_costs(Incident("replay", NoStore(), clock=lambda: now[0]), costs)
    for a in history:
        try:
            now[0] = _when.validate_python(a.at)
        except ValueError:
            raise HTTPException(422, "An action in the history has no valid time") from None
        if a.do == "simulate":
            inc.simulate(a.scenario, a.seed)
        elif a.do == "approve":
            inc.approve(a.option, a.version, a.by)
        elif a.do == "undo":
            inc.undo(a.by)
        elif a.do == "advance":
            inc.advance()
        else:
            if a.link not in inc.net.links:
                raise HTTPException(404, "No such link")
            inc.set_cost(a.link, a.cost)
    return inc, history

"""Try all four responses against the same attack and report how each one ends."""
from fastapi import HTTPException

from .incident import Incident
from .planner import cost_of
from .replay import Action, NoStore, with_costs

OPTIONS = ("nothing", "isolate_known", "leastcut", "isolate_all")


def compare(history: list[Action], costs: dict[str, float] | None = None) -> list[dict]:
    attack = next((a for a in history if a.do == "simulate"), None)
    if not attack:
        raise HTTPException(404, "Run an attack first")
    results = []
    for option in OPTIONS:
        inc = with_costs(Incident("compare", NoStore()), costs)
        for a in history:
            if a.do == "set_cost" and a.link in inc.net.links:
                inc.set_cost(a.link, a.cost)
        inc.simulate(attack.scenario, attack.seed)
        inc.approve(option, inc.version, "Comparison")
        cuts, title = set(inc.applied["cuts"]), inc.applied["title"]
        inc.advance()
        results.append({"option": option, "title": title, "cost": cost_of(inc.net, cuts), "links": len(cuts),
                        "reached": [inc.net.nodes[n].name for n in inc.breached],
                        "blocked": sum(s["result"] == "blocked" for s in inc.steps)})
    return results

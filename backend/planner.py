"""Forecast how an attack could spread, and find the cheapest set of links to cut.

Decoy links never count as a cost and are never cut, so decoys keep working.
"""
import random
from dataclasses import dataclass
from itertools import product

import networkx as nx

from .network import Network

EXACT_LIMIT = 14        # up to 2^14 link combinations are counted exactly
SAMPLES = 4000          # above that, use repeated random runs
SUSPECT_AT = 0.40


def suspicion(net: Network, infected: set[str], contacts: set[str]) -> dict[str, float]:
    """Chance that each contacted machine is infected. `contacts` are link ids seen in use."""
    safe: dict[str, float] = {}
    for link_id in contacts:
        link = net.links[link_id]
        if link.source in infected and link.target not in infected and not net.is_decoy(link.target):
            safe[link.target] = safe.get(link.target, 1.0) * (1 - link.chance)
    return {node: round(1 - s, 4) for node, s in safe.items()}


@dataclass(frozen=True)
class Forecast:
    reach: dict[str, float]   # chance each machine is eventually reached
    critical: float           # chance that at least one target is reached
    infected: float           # expected number of infected machines
    exact: bool


def forecast(net: Network, start: set[str], cut: set[str], targets: set[str] | None = None) -> Forecast:
    targets = net.critical if targets is None else targets
    live = [l for l in net.links.values() if l.id not in cut and not net.is_decoy(l.target)]
    out: dict[str, list] = {}
    for l in live:
        out.setdefault(l.source, []).append(l)

    reachable, stack = set(start), list(start)
    while stack:
        for l in out.get(stack.pop(), []):
            if l.target not in reachable:
                reachable.add(l.target)
                stack.append(l.target)
    # Links into a starting machine cannot change the result.
    relevant = [l for l in live if l.source in reachable and l.target not in start]

    def spread(working: list) -> set[str]:
        nxt: dict[str, list[str]] = {}
        for l in working:
            nxt.setdefault(l.source, []).append(l.target)
        seen, todo = set(start), list(start)
        while todo:
            for t in nxt.get(todo.pop(), []):
                if t not in seen:
                    seen.add(t)
                    todo.append(t)
        return seen

    reach = {n: 0.0 for n in reachable}
    hit = size = 0.0
    exact = len(relevant) <= EXACT_LIMIT
    if exact:
        def cases():
            for mask in product((False, True), repeat=len(relevant)):
                weight, working = 1.0, []
                for on, l in zip(mask, relevant):
                    weight *= l.chance if on else 1 - l.chance
                    if on:
                        working.append(l)
                if weight:
                    yield weight, working
    else:
        rng = random.Random(7)

        def cases():
            for _ in range(SAMPLES):
                yield 1 / SAMPLES, [l for l in relevant if rng.random() < l.chance]
    for weight, working in cases():
        seen = spread(working)
        for n in seen:
            reach[n] += weight
        size += weight * len(seen)
        if seen & targets:
            hit += weight
    return Forecast({k: round(v, 4) for k, v in reach.items()}, round(hit, 4), round(size, 3), exact)


def isolate(net: Network, machines: set[str]) -> set[str]:
    return {l.id for l in net.links.values()
            if (l.source in machines or l.target in machines) and not net.is_decoy(l.target)}


def cheapest_cut(net: Network, sources: set[str], targets: set[str]) -> set[str]:
    """Minimum cut between every assumed-infected machine and every critical machine."""
    if not targets or not sources:
        return set()
    if sources & targets:
        raise ValueError("A critical system is already infected, so no cut can protect it")
    g = nx.DiGraph()
    for l in net.links.values():
        if not net.is_decoy(l.target):
            g.add_edge(l.source, l.target, capacity=l.cost)
    for s in sources:
        g.add_edge("#attacker", s)      # no capacity attribute means unlimited
    for t in targets:
        g.add_edge(t, "#target")
    _, (inside, _) = nx.minimum_cut(g, "#attacker", "#target")
    return {l.id for l in net.links.values()
            if l.source in inside and l.target not in inside and not net.is_decoy(l.target)}


def cost_of(net: Network, cut: set[str]) -> float:
    return round(sum(net.links[c].cost for c in cut), 2)


def build_options(net: Network, infected: set[str], suspected: set[str]) -> list[dict]:
    targets = net.critical - infected
    specs = [
        ("nothing", "Do nothing", set()),
        ("isolate_known", "Isolate the infected", isolate(net, infected)),
        ("leastcut", "LeastCut", cheapest_cut(net, infected | suspected, targets)),
        ("isolate_all", "Isolate all suspects", isolate(net, infected | suspected)),
    ]
    options = []
    for key, title, cut in specs:
        now = forecast(net, infected, cut, targets)
        options.append({
            "option": key,
            "title": title,
            "cuts": sorted(cut),
            "cost": cost_of(net, cut),
            "risk": now.critical,
            "risk_if": {s: forecast(net, infected | {s}, cut, targets).critical for s in sorted(suspected)},
            "expected_infected": now.infected,
            "lost": [net.links[c].service for c in sorted(cut, key=lambda c: -net.links[c].cost)],
            "exact": now.exact,
        })
    return options

"""Compare containment options on random networks, and measure the detector on fresh data.

Usage: python -m evaluation.run [--runs 1000]
Networks, costs and spread chances are invented. Results show how the options compare here,
not how they would perform in a real hospital.
"""
import argparse
import json
import random
from pathlib import Path
from statistics import mean

from backend.detector import Detector
from backend.network import Link, Network, Node
from backend.planner import cheapest_cut, cost_of, isolate
from backend.scenario import attack_minute, normal_minute

USERS, SERVERS, CRITICAL = 24, 12, 4
LINK_ODDS = {(0, 0): .06, (0, 1): .22, (1, 1): .15, (1, 2): .20, (0, 2): .015, (1, 0): .02}
SUSPECTS = 5
RECALL, FALSE_FLAG = .8, .03


def zone(i: int) -> int:
    return 0 if i < USERS else 1 if i < USERS + SERVERS else 2


def random_network(rng: random.Random) -> Network:
    n = USERS + SERVERS + CRITICAL
    nodes = [Node(f"n{i}", f"Machine {i}", f"10.9.{zone(i)}.{i + 1}", ("users", "servers", "critical")[zone(i)],
                  "pc", zone(i) == 2, False) for i in range(n)]
    links = []
    for i in range(n):
        for j in range(n):
            if i != j and rng.random() < LINK_ODDS.get((zone(i), zone(j)), 0):
                links.append(Link(f"n{i}>n{j}", f"n{i}", f"n{j}", 443,
                                  rng.randint(1, 10) * (2 if zone(j) else 1), rng.uniform(.05, .3), ""))
    return Network(nodes, links)


def step(net, infected, cut, rng):
    return infected | {l.target for l in net.links.values()
                       if l.id not in cut and l.source in infected and l.target not in infected and rng.random() < l.chance}


def suspects(net, known, wrong, rng):
    safe = {}
    for l in net.links.values():
        for a, b in ((l.source, l.target), (l.target, l.source)):
            if a in known and b not in known and b not in net.critical:
                believed = min(.95, l.chance * rng.uniform(1 - wrong, 1 + wrong))
                safe[b] = safe.get(b, 1) * (1 - believed)
    return set(sorted(safe, key=lambda k: safe[k])[:SUSPECTS])


def containment(runs: int, wrong: float, seed: int) -> list[dict]:
    rows, done = {}, 0
    while done < runs:
        seed += 1
        rng = random.Random(seed)
        net = random_network(rng)
        infected = {f"n{rng.randrange(USERS)}"}
        for _ in range(3):
            infected = step(net, infected, set(), rng)
        if infected & net.critical or len(infected) < 2:
            continue
        known = {x for x in sorted(infected) if rng.random() < RECALL}
        known |= {x for x in net.nodes if x not in infected and x not in net.critical and rng.random() < FALSE_FLAG}
        if not known & infected:
            continue
        done += 1
        wide = known | suspects(net, known, wrong, rng)
        pcs = {x for x in known if net.nodes[x].zone == "users"}
        least = cheapest_cut(net, wide, net.critical)
        for name, cut in {
            "Do nothing": set(),
            "Isolate the infected": isolate(net, known),
            "Cut for known machines only": cheapest_cut(net, known, net.critical),
            "LeastCut": least,
            "LeastCut, then isolate infected PCs": least | isolate(net, pcs),
            "Isolate all suspects": isolate(net, wide),
        }.items():
            hits, sizes = 0, []
            for q in range(20):
                r2, now = random.Random(seed * 99 + q), infected
                for _ in range(8):
                    now = step(net, now, cut, r2)
                hits += bool(now & net.critical)
                sizes.append(len(now))
            rows.setdefault(name, []).append((cost_of(net, cut), hits / 20, mean(sizes)))
    return [{"option": k, "cost": round(mean(r[0] for r in v), 1), "breached": round(mean(r[1] for r in v), 4),
             "infected": round(mean(r[2] for r in v), 1)} for k, v in rows.items()]


def detection(machines: int, seed: int) -> dict:
    rng = random.Random(seed)
    normal_total = false = 0
    caught = {f"{style}|{level}": [0, 0] for style in ("lateral", "brute_force", "port_scan") for level in ("loud", "medium", "quiet")}
    loud = {"loud": 1.0, "medium": .4, "quiet": .1}
    for m in range(machines):
        det = Detector()
        det.learn_normal("m", [normal_minute(rng) for _ in range(240)])
        for _ in range(100):
            normal_total += 1
            false += det.check("m", normal_minute(rng)).alert
        for key, tally in caught.items():
            style, level = key.split("|")
            for _ in range(5):
                tally[1] += 1
                tally[0] += det.check("m", attack_minute(rng, style, loud[level])).alert
    return {"false_alarms_per_1000": round(1000 * false / normal_total, 2), "normal_minutes": normal_total,
            "caught": [{"attack": k.split("|")[0], "level": k.split("|")[1], "rate": round(a / b, 3), "tested": b}
                       for k, (a, b) in caught.items()]}


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--runs", type=int, default=1000)
    runs = p.parse_args().runs
    out = {"runs": runs, "machines": USERS + SERVERS + CRITICAL, "detector_recall": RECALL, "false_flag_rate": FALSE_FLAG,
           "containment": containment(runs, 0.0, 100_000),
           "containment_wrong_chances": containment(runs, 0.5, 100_000),
           "detection": detection(200, 5)}
    Path(__file__).with_name("results.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))

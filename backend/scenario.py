"""Scripted, repeatable attack stories. Everything here is simulated log data."""
import math
import random
from dataclasses import dataclass, field


def poisson(rng: random.Random, lam: float) -> int:
    limit, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def normal_minute(rng: random.Random) -> dict:
    return {"failed_logins": poisson(rng, 0.2), "hosts": 1 + poisson(rng, 0.6),
            "ports": 1 + poisson(rng, 0.4), "mb_out": round(rng.lognormvariate(0.6, 0.5), 1)}


def attack_minute(rng: random.Random, style: str, loud: float = 1.0) -> dict:
    w = normal_minute(rng)
    if style == "lateral":
        w["failed_logins"] += round(rng.uniform(11, 16) * loud)
        w["hosts"] += round(3 * loud)
        w["mb_out"] = round(w["mb_out"] + rng.uniform(6, 12) * loud, 1)
    elif style == "brute_force":
        w["failed_logins"] += round(rng.uniform(24, 40) * loud)
        w["hosts"] = 1
    elif style == "port_scan":
        w["ports"] += round(rng.uniform(18, 30) * loud)
        w["hosts"] += round(4 * loud)
    else:
        raise ValueError(style)
    return w


@dataclass(frozen=True)
class Scenario:
    id: str
    title: str
    start: str
    style: str
    contacts: list[str]                      # links the attacker uses before we respond
    next_moves: list[str]                    # what the attacker tries afterwards, in order
    hidden: str | None = None                # infected, but quiet
    hidden_contacts: list[str] = field(default_factory=list)


SCENARIOS = {s.id: s for s in [
    Scenario("lateral", "Spreading attack", "ws-reception", "lateral",
             ["ws-reception>app-ehr", "ws-reception>auth-server", "ws-reception>file-server", "ws-reception>ws-billing"],
             ["ws-billing>decoy-db", "ws-billing>file-server", "file-server>patient-db"], "ws-billing"),
    Scenario("brute_force", "Password guessing", "ws-doctor", "brute_force",
             ["ws-doctor>auth-server", "ws-doctor>file-server"],
             ["ws-doctor>file-server", "file-server>decoy-admin", "file-server>backup-server"]),
    Scenario("port_scan", "Port scan", "ws-it", "port_scan",
             ["ws-it>app-ehr", "ws-it>auth-server", "ws-it>file-server", "ws-it>backup-server"],
             ["ws-it>file-server", "ws-it>backup-server"]),
]}

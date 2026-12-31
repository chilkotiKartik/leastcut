"""The hospital network: machines, one-way links, disruption costs and spread chances."""
import ipaddress
import json
from dataclasses import dataclass, replace
from pathlib import Path


@dataclass(frozen=True)
class Node:
    id: str
    name: str
    ip: str
    zone: str
    kind: str
    critical: bool
    decoy: bool


@dataclass(frozen=True)
class Link:
    id: str
    source: str
    target: str
    port: int
    cost: float
    chance: float
    service: str


class Network:
    def __init__(self, nodes: list[Node], links: list[Link]):
        self.nodes = {n.id: n for n in nodes}
        self.links = {l.id: l for l in links}
        for n in nodes:
            ipaddress.ip_address(n.ip)
        for l in links:
            if l.source not in self.nodes or l.target not in self.nodes:
                raise ValueError(f"Link {l.id} points to an unknown machine")
            if not (0 <= l.chance <= 1 and l.cost >= 0 and 0 < l.port < 65536):
                raise ValueError(f"Link {l.id} has an invalid cost, chance or port")

    @classmethod
    def load(cls, path: Path | None = None) -> "Network":
        raw = json.loads((path or Path(__file__).with_name("network.json")).read_text())
        return cls([Node(**n) for n in raw["nodes"]], [Link(**l) for l in raw["links"]])

    @property
    def critical(self) -> set[str]:
        return {n.id for n in self.nodes.values() if n.critical}

    def is_decoy(self, node_id: str) -> bool:
        return self.nodes[node_id].decoy

    def set_cost(self, link_id: str, cost: float) -> None:
        self.links[link_id] = replace(self.links[link_id], cost=cost)

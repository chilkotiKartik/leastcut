"""Explainable detector: fixed rules plus distance from each machine's own normal behaviour.

This is statistics, not a trained classifier. Every alert can be checked by hand.
"""
import math
from dataclasses import dataclass

FEATURES = {
    "failed_logins": ("failed logins in a minute", 0.5),
    "hosts": ("machines contacted in a minute", 0.7),
    "ports": ("different ports tried in a minute", 0.5),
    "mb_out": ("MB sent in a minute", 1.0),
}
RULES = {"failed_logins": 10, "ports": 8}
ALERT_AT = 6.0


@dataclass(frozen=True)
class Verdict:
    alert: bool
    score: float
    kind: str
    reasons: list[str]


class Detector:
    def __init__(self) -> None:
        self.normal: dict[str, dict[str, tuple[float, float]]] = {}

    def learn_normal(self, machine: str, windows: list[dict]) -> None:
        if len(windows) < 30:
            raise ValueError("Need at least 30 normal minutes per machine")
        stats = {}
        for f, (_, floor) in FEATURES.items():
            xs = [w[f] for w in windows]
            mean = sum(xs) / len(xs)
            sd = math.sqrt(sum((x - mean) ** 2 for x in xs) / (len(xs) - 1))
            stats[f] = (mean, max(sd, floor))   # floor stops tiny changes looking huge
        self.normal[machine] = stats

    def check(self, machine: str, window: dict) -> Verdict:
        z = {f: (window[f] - m) / s for f, (m, s) in self.normal[machine].items()}
        ranked = sorted(z, key=lambda f: -z[f])
        score = round(max(0.0, z[ranked[0]]), 1)
        broken = [f for f, limit in RULES.items() if window[f] >= limit]
        kind = ("Port scan" if window["ports"] >= RULES["ports"]
                else "Password guessing" if window["failed_logins"] >= RULES["failed_logins"] and window["hosts"] <= 2
                else "Lateral movement" if window["hosts"] >= 3
                else "Unusual behaviour")
        reasons = [f"{window[f]:g} {FEATURES[f][0]}, normally {self.normal[machine][f][0]:.1f}" for f in ranked[:2]]
        return Verdict(score >= ALERT_AT or bool(broken), score, kind, reasons)

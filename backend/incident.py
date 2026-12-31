"""One incident from first alert to undo. Holds all state for a browser session."""
import random
import threading
from datetime import datetime, timezone

from .detector import ALERT_AT, Detector
from .network import Network
from .planner import SUSPECT_AT, build_options, forecast, suspicion
from .rules import firewall_rule
from .scenario import SCENARIOS, attack_minute, normal_minute
from .store import Store


class Conflict(Exception):
    """The request does not fit the current state."""


class Incident:
    def __init__(self, session: str, store: Store, clock=None):
        self.session, self.store = session, store
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        self.lock = threading.RLock()
        self.plan_no = 0
        self.version = 0
        self.reset(first=True)

    # --- helpers -------------------------------------------------------
    def _now(self) -> str:
        return self.clock().isoformat(timespec="seconds")

    def _note(self, text: str, by: str = "LeastCut", kind: str = "action", **extra) -> None:
        entry = {"at": self._now(), "by": by, "text": text}
        self.log.append(entry)
        self.store.add(self.session, entry["at"], kind, {"by": by, "text": text, **extra})

    def _refresh(self) -> None:
        self.version += 1
        self.scores = suspicion(self.net, self.infected, self.contacts)
        self.suspected = {n for n, s in self.scores.items()
                          if s >= SUSPECT_AT and n not in self.net.critical}
        self.options = build_options(self.net, self.infected, self.suspected) if self.infected else []
        cut = set(self.applied["cuts"]) if self.applied else set()
        self.reach = forecast(self.net, self.infected, cut).reach if self.infected else {}

    # --- actions -------------------------------------------------------
    def reset(self, first: bool = False) -> None:
        with self.lock:
            self.net = Network.load()
            self.scenario = None
            self.infected: set[str] = set()
            self.contacts: set[str] = set()
            self.applied: dict | None = None
            self.breached: list[str] = []
            self.continued = False
            self.alerts: list[dict] = []
            self.log: list[dict] = []
            self.steps: list[dict] = []
            self.detected_at = None
            self.quiet = None
            self._refresh()
            if not first:
                self.store.add(self.session, self._now(), "reset", {})

    def simulate(self, scenario_id: str, seed: int) -> None:
        with self.lock:
            if self.scenario:
                raise Conflict("An incident is already running. Reset first.")
            sc = SCENARIOS[scenario_id]
            rng = random.Random(seed)
            det = Detector()
            pcs = [n.id for n in self.net.nodes.values() if n.kind == "pc"]
            for pc in pcs:
                det.learn_normal(pc, [normal_minute(rng) for _ in range(240)])
            minute = {pc: normal_minute(rng) for pc in pcs}
            minute[sc.start] = attack_minute(rng, sc.style)
            if sc.hidden:
                minute[sc.hidden] = attack_minute(rng, "lateral", loud=0.1)   # slow and quiet
            verdicts = {pc: det.check(pc, minute[pc]) for pc in pcs}
            flagged = [pc for pc in pcs if verdicts[pc].alert]
            if not flagged:
                raise Conflict("The detector raised no alert for this seed. Try another seed.")
            self.scenario, self.detected_at = sc, self._now()
            for pc in flagged:
                self._alert(pc, "detector", verdicts[pc].kind, verdicts[pc].reasons, verdicts[pc].score)
            if sc.hidden and sc.hidden not in flagged:
                v = verdicts[sc.hidden]
                self.quiet = {"node": sc.hidden, "score": v.score, "reasons": v.reasons}
            self.contacts = set(sc.contacts)
            self.steps = [self._step(c, "contact") for c in sc.contacts]
            self._refresh()

    def _alert(self, node: str, source: str, kind: str, reasons: list[str], score: float | None) -> None:
        self.infected.add(node)
        self.alerts.append({"at": self._now(), "node": node, "source": source, "kind": kind,
                            "reasons": reasons, "score": score, "alert_at": ALERT_AT})
        self._note(f"{self.net.nodes[node].name} marked infected: {kind.lower()}", kind="alert", node=node)

    def _step(self, link_id: str, result: str) -> dict:
        l = self.net.links[link_id]
        return {"link": link_id, "source": l.source, "target": l.target, "result": result}

    def _plan(self, option: str) -> dict:
        found = next((o for o in self.options if o["option"] == option), None)
        if not found:
            raise Conflict("There is no incident to plan for. Run an attack first.")
        return found

    def approve(self, option: str, version: int, by: str) -> None:
        with self.lock:
            plan = self._plan(option)
            if self.applied:
                raise Conflict("A plan is already in place. Undo it first.")
            if version != self.version:
                raise Conflict("The network changed since this plan was made. Review the new plan.")
            self.plan_no += 1
            pid = f"LC-{self.plan_no:04d}"
            self.applied = {"id": pid, "option": option, "title": plan["title"], "cuts": plan["cuts"],
                            "cost": plan["cost"], "by": by, "at": self._now(),
                            "rules": [firewall_rule(self.net, c, pid) for c in plan["cuts"]]}
            n = len(plan["cuts"])
            self._note(f"Approved {plan['title']}: {n} link{'' if n == 1 else 's'} cut", by=by, plan=pid)
            self.steps = []
            self._refresh()

    def undo(self, by: str) -> None:
        with self.lock:
            if not self.applied:
                raise Conflict("There is no plan to undo.")
            self._note(f"Undid {self.applied['id']}: all links restored", by=by, plan=self.applied["id"])
            self.applied, self.steps = None, []
            self._refresh()

    def advance(self) -> None:
        """The scripted attacker makes its next moves against whatever is in place."""
        with self.lock:
            if not self.scenario:
                raise Conflict("Run an attack first.")
            if self.continued:
                raise Conflict("The attacker has already made its moves. Reset to run again.")
            self.continued = True
            cut = set(self.applied["cuts"]) if self.applied else set()
            reached = set(self.infected) | ({self.scenario.hidden} if self.scenario.hidden else set())
            self.steps = []
            for move in self.scenario.next_moves:
                link = self.net.links[move]
                if link.source not in reached:
                    continue
                name = self.net.nodes[link.target].name
                if move in cut:
                    self.steps.append(self._step(move, "blocked"))
                    self._note(f"Attack on {name} blocked", kind="blocked", link=move)
                    continue
                self.contacts.add(move)
                if self.net.is_decoy(link.target):
                    self.steps.append(self._step(move, "decoy"))
                    if link.source not in self.infected:
                        reasons = [f"Opened a full connection to {name}, which no real user needs"]
                        if self.quiet:
                            reasons.append(f"Detector scored it {self.quiet['score']}, below the alert line of {ALERT_AT:g}")
                        self._alert(link.source, "decoy", "Decoy touched", reasons, None)
                    continue
                reached.add(link.target)
                self.steps.append(self._step(move, "reached"))
                if link.target in self.net.critical:
                    self.breached.append(link.target)
                    self.infected.add(link.target)
                    self._note(f"{name} was reached by the attacker", kind="breach", node=link.target)
            self._refresh()

    def set_cost(self, link_id: str, cost: float) -> None:
        with self.lock:
            if self.applied:
                raise Conflict("Undo the current plan before changing costs.")
            if self.net.is_decoy(self.net.links[link_id].target):
                raise Conflict("Decoy links have no cost.")
            self.net.set_cost(link_id, cost)
            self._refresh()

    # --- view ----------------------------------------------------------
    def snapshot(self) -> dict:
        with self.lock:
            cut = set(self.applied["cuts"]) if self.applied else set()
            nodes = []
            for n in self.net.nodes.values():
                state = ("decoy" if n.decoy else "infected" if n.id in self.infected
                         else "suspected" if n.id in self.suspected else "healthy")
                nodes.append({**n.__dict__, "state": state, "suspicion": self.scores.get(n.id, 0.0),
                              "reach": 1.0 if n.id in self.infected else self.reach.get(n.id, 0.0)})
            return {
                "version": self.version,
                "phase": ("idle" if not self.scenario else "contained" if self.applied else "detected"),
                "scenario": self.scenario and {"id": self.scenario.id, "title": self.scenario.title},
                "scenarios": [{"id": s.id, "title": s.title} for s in SCENARIOS.values()],
                "continued": self.continued, "breached": list(self.breached), "detected_at": self.detected_at,
                "nodes": nodes,
                "links": [{**l.__dict__, "active": l.id not in cut} for l in self.net.links.values()],
                "alerts": list(self.alerts), "options": self.options, "applied": self.applied,
                "steps": self.steps, "log": list(self.log),
            }

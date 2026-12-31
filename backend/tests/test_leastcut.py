import itertools
import random

import pytest
from fastapi.testclient import TestClient

from backend import main
from backend.detector import Detector
from backend.incident import Conflict, Incident
from backend.network import Network
from backend.planner import build_options, cheapest_cut, cost_of, forecast, isolate
from backend.rules import firewall_rule
from backend.scenario import SCENARIOS, normal_minute
from backend.store import Store
from evaluation.run import random_network

R, B, F = "ws-reception", "ws-billing", "file-server"


@pytest.fixture
def net():
    return Network.load()


@pytest.fixture
def inc(tmp_path):
    return Incident("t", Store(tmp_path / "t.db"))


@pytest.fixture
def api():
    c = TestClient(main.app)
    c.headers["X-Session"] = f"test-{random.random()}".replace(".", "")
    return c


@pytest.mark.parametrize("cut,cost,clean,hidden", [
    (lambda n: set(), 0, .501, .607),
    (lambda n: isolate(n, {R}), 21, 0, .414),
    (lambda n: cheapest_cut(n, {R}, n.critical), 13, 0, .414),
    (lambda n: cheapest_cut(n, {R, B, F}, n.critical), 20, 0, 0),
    (lambda n: isolate(n, {R, B, F}), 44, 0, 0),
])
def test_matches_prd_table(net, cut, cost, clean, hidden):
    c = cut(net)
    assert cost_of(net, c) == cost
    assert forecast(net, {R}, c).critical == pytest.approx(clean, abs=.001)
    assert forecast(net, {R, B}, c).critical == pytest.approx(hidden, abs=.001)


def test_recommended_links(net):
    assert cheapest_cut(net, {R, B, F}, net.critical) == {
        "ws-reception>app-ehr", "ws-billing>app-ehr", "file-server>backup-server", "file-server>patient-db"}


def test_cut_is_cheapest_by_brute_force(net):
    links = [l.id for l in net.links.values() if not net.is_decoy(l.target) and l.source not in ("ws-it", "ws-doctor", "gateway-01")]
    best = min(cost_of(net, set(c)) for k in range(len(links) + 1) for c in itertools.combinations(links, k)
               if forecast_blocked(net, {R, B, F}, set(c)))
    assert best == 20


def forecast_blocked(net, start, cut):
    seen, todo = set(start), list(start)
    while todo:
        n = todo.pop()
        for l in net.links.values():
            if l.source == n and l.id not in cut and l.target not in seen and not net.is_decoy(l.target):
                seen.add(l.target)
                todo.append(l.target)
    return not seen & net.critical


def test_cut_always_blocks_random_networks():
    for seed in range(150):
        rng = random.Random(seed)
        net = random_network(rng)
        src = set(rng.sample([n for n in sorted(net.nodes) if n not in net.critical], 5))
        cut = cheapest_cut(net, src, net.critical)
        assert forecast_blocked(net, src, cut)
        for one in cut:   # nothing in the cut is wasted
            assert not forecast_blocked(net, src, cut - {one})


def test_decoys_are_never_cut(net):
    for o in build_options(net, {R}, {B, F}):
        assert not any(net.is_decoy(net.links[c].target) for c in o["cuts"])


def test_cut_refuses_when_critical_is_infected(net):
    with pytest.raises(ValueError):
        cheapest_cut(net, {"patient-db"}, net.critical)


def test_rules_use_right_chain(net):
    cross = firewall_rule(net, "ws-reception>app-ehr", "LC-0001")
    same = firewall_rule(net, "ws-reception>ws-billing", "LC-0001")
    assert cross["run_on"] == "Gateway" and "-I FORWARD 1 -s 10.0.1.21 -d 10.0.2.11" in cross["apply"]
    assert same["run_on"] == "Billing PC" and "-I INPUT 1 -s 10.0.1.21" in same["apply"]
    assert cross["undo"] == cross["apply"].replace("-I FORWARD 1", "-D FORWARD")
    with pytest.raises(ValueError):
        firewall_rule(net, "ws-reception>app-ehr", "x; rm -rf /")


def test_detector_ignores_most_normal_minutes():
    rng = random.Random(1)
    d = Detector()
    d.learn_normal("m", [normal_minute(rng) for _ in range(240)])
    assert sum(d.check("m", normal_minute(rng)).alert for _ in range(1000)) < 30


@pytest.mark.parametrize("sc", list(SCENARIOS))
def test_leastcut_protects_critical_in_every_story(inc, sc):
    inc.simulate(sc, 7)
    assert SCENARIOS[sc].start in inc.infected
    inc.approve("leastcut", inc.version, "Test")
    inc.advance()
    assert not inc.breached
    assert any(s["result"] == "blocked" for s in inc.steps)


def test_isolating_only_the_known_machine_fails_when_one_is_hidden(inc):
    inc.simulate("lateral", 7)
    assert B not in inc.infected and inc.suspected == {B, F}
    inc.approve("isolate_known", inc.version, "Test")
    inc.advance()
    assert inc.breached == ["patient-db"]
    assert B in inc.infected and inc.alerts[-1]["source"] == "decoy"


def test_undo_restores_every_link(inc):
    inc.simulate("lateral", 7)
    before = inc.snapshot()["links"]
    inc.approve("isolate_all", inc.version, "Test")
    assert inc.snapshot()["links"] != before
    inc.undo("Test")
    assert inc.snapshot()["links"] == before


def test_stale_plan_is_rejected(inc):
    inc.simulate("lateral", 7)
    old = inc.version
    inc.set_cost("ws-reception>app-ehr", 15)
    with pytest.raises(Conflict):
        inc.approve("leastcut", old, "Test")


def test_cost_change_changes_plan(inc):
    inc.simulate("lateral", 7)
    inc.set_cost("app-ehr>patient-db", 2)
    plan = next(o for o in inc.options if o["option"] == "leastcut")
    assert "app-ehr>patient-db" in plan["cuts"] and plan["cost"] == 7


def test_same_seed_same_story(tmp_path):
    a, b = (Incident(x, Store(tmp_path / f"{x}.db"), clock=lambda: __import__("datetime").datetime(2027, 1, 1)) for x in "ab")
    for i in (a, b):
        i.simulate("lateral", 7)
    assert a.snapshot() == b.snapshot()


def test_api_full_loop(api):
    assert api.post("/api/advance").status_code == 409
    assert api.get("/api/report").status_code == 404
    s = api.post("/api/simulate/lateral").json()
    assert s["phase"] == "detected" and len(s["options"]) == 4
    assert api.post("/api/simulate/lateral").status_code == 409
    s = api.post("/api/plans/approve", json={"option": "leastcut", "version": s["version"], "approved_by": "Asha"}).json()
    assert s["phase"] == "contained" and len(s["applied"]["rules"]) == 4
    s = api.post("/api/advance").json()
    assert s["breached"] == []
    assert "DRAFT" in api.get("/api/report").text
    s = api.post("/api/plans/undo", json={"approved_by": "Asha"}).json()
    assert all(l["active"] for l in s["links"])
    assert api.get("/api/history").json()
    assert api.post("/api/reset").json()["phase"] == "idle"


def test_api_rejects_bad_input(api):
    assert api.post("/api/simulate/unknown").status_code == 422
    assert api.patch("/api/links/nope", json={"cost": 1}).status_code == 404
    assert api.patch("/api/links/ws-it>app-ehr", json={"cost": -1}).status_code == 422
    assert api.get("/api/state", headers={"X-Session": "../../etc"}).status_code == 422


def test_sessions_do_not_share_state(api):
    api.post("/api/simulate/lateral")
    assert api.get("/api/state", headers={"X-Session": "someone-else"}).json()["phase"] == "idle"


def test_stateless_api_full_loop(api):
    def act(history, **action):
        r = api.post("/api/act", json={"history": history, "action": action or None})
        return r.status_code, r.json()
    _, s = act([])
    assert s["phase"] == "idle" and s["history"] == []
    _, s = act(s["history"], do="simulate")
    _, s = act(s["history"], do="approve", option="leastcut", version=s["version"], by="Asha")
    held = s
    _, s = act(s["history"], do="advance")
    assert not s["breached"] and [a["node"] for a in s["alerts"]] == [R, B]
    code, again = act(held["history"])      # another copy rebuilds exactly the same incident
    assert code == 200 and {**again} == {**held}
    assert "DRAFT" in api.post("/api/draft", json={"history": s["history"]}).text
    assert act(s["history"], do="advance")[0] == 409
    assert act([{"do": "simulate"}])[0] == 422
    assert act([{"do": "simulate", "at": "2027-01-01T00:00:00Z"}] * 31)[0] == 422
    assert act(act([], do="simulate")[1]["history"], do="set_cost", link="nope", cost=1)[0] == 404


def test_compare_all_four(api):
    s = api.post("/api/act", json={"action": {"do": "simulate"}}).json()
    out = {r["option"]: r for r in api.post("/api/compare", json={"history": s["history"]}).json()}
    assert out["nothing"]["reached"] and out["isolate_known"]["reached"] == ["Patient database"]
    assert not out["leastcut"]["reached"] and not out["isolate_all"]["reached"]
    assert out["leastcut"]["cost"] == 20 < out["isolate_all"]["cost"]
    assert api.post("/api/compare", json={"history": []}).status_code == 404

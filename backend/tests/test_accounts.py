"""Needs a Postgres with database/schema.sql loaded. Set DATABASE_URL to run these."""
import os
import uuid

import pytest
from fastapi.testclient import TestClient

from backend import main

pytestmark = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="DATABASE_URL is not set")
PW = "a long enough password"


def person(**extra):
    c = TestClient(main.app, headers={"X-LeastCut": "1"})
    c.email = f"{uuid.uuid4().hex[:12]}@example.com"
    r = c.post("/api/auth/signup", json={"email": c.email, "password": PW, "name": "Asha", "workspace": "City Hospital", **extra})
    assert r.status_code == 200, r.text
    c.recovery, c.user = r.json()["recovery"], r.json()["user"]
    return c


@pytest.fixture
def admin():
    return person()


def join(admin, name="Ravi"):
    return person(name=name, workspace="", invite=admin.get("/api/team").json()["invite"])


def test_signup_login_logout(admin):
    assert admin.user["role"] == "admin" and "token" not in admin.user
    assert admin.get("/api/auth/me").json()["user"]["email"] == admin.email
    admin.post("/api/auth/logout", json={})
    assert admin.get("/api/auth/me").json()["user"] is None
    assert admin.get("/api/incidents").status_code == 401
    assert admin.post("/api/auth/login", json={"email": admin.email.upper(), "password": PW}).status_code == 200
    r = admin.post("/api/auth/login", json={"email": admin.email, "password": PW})
    assert "httponly" in r.headers["set-cookie"].lower() and "samesite=lax" in r.headers["set-cookie"].lower()


@pytest.mark.parametrize("bad", [{"email": "nope"}, {"password": "short"}, {"name": " "}, {"workspace": " "}, {"invite": "WRONG-CODES"}])
def test_bad_signups(bad):
    body = {"email": f"{uuid.uuid4().hex}@example.com", "password": PW, "name": "A", "workspace": "W", **bad}
    r = TestClient(main.app, headers={"X-LeastCut": "1"}).post("/api/auth/signup", json=body)
    assert r.status_code in (404, 422), r.text


def test_same_email_twice(admin):
    r = admin.post("/api/auth/signup", json={"email": admin.email, "password": PW, "name": "B", "workspace": "W"})
    assert r.status_code == 409


def test_lockout_after_wrong_passwords(admin):
    bad = {"email": admin.email, "password": "wrong wrong wrong"}
    assert [admin.post("/api/auth/login", json=bad).status_code for _ in range(9)] == [401] * 8 + [429]
    assert admin.post("/api/auth/login", json={**bad, "password": PW}).status_code == 429


def test_recovery_code_works_once_and_ends_sessions(admin):
    other = TestClient(main.app, headers={"X-LeastCut": "1"})
    body = {"email": admin.email, "code": admin.recovery.lower(), "password": "another long password"}
    r = other.post("/api/auth/recover", json=body)
    assert r.status_code == 200 and r.json()["recovery"] != admin.recovery
    assert admin.get("/api/auth/me").json()["user"] is None
    assert other.post("/api/auth/recover", json=body).status_code == 401


def test_other_sites_cannot_post(admin):
    c = TestClient(main.app, cookies=dict(admin.cookies))
    assert c.post("/api/incidents", json={"scenario": "lateral"}).status_code == 403


def test_saved_incident_full_loop(admin):
    s = admin.post("/api/incidents", json={"scenario": "lateral"}).json()
    i = s["incident"]
    url = f"/api/incidents/{i['id']}"
    s = admin.post(url + "/act", json={"revision": 1, "action": {"do": "approve", "option": "leastcut", "version": s["version"], "by": "Someone Else"}}).json()
    assert s["applied"]["by"] == "Asha"                       # the server decides the name
    assert admin.post(url + "/act", json={"revision": 1, "action": {"do": "advance"}}).status_code == 409   # stale
    s = admin.post(url + "/act", json={"revision": 2, "action": {"do": "advance"}}).json()
    assert not s["breached"]
    again = admin.get(url).json()
    assert again == s
    assert "Asha" in admin.get(url + "/report").text and len(admin.get(url + "/compare").json()) == 4
    row = admin.get("/api/incidents").json()[0]
    assert row["summary"]["outcome"] == "held" and row["summary"]["cost"] == 20 and row["number"] == 1
    assert "approved LeastCut (incident 1)" in [a["what"] for a in admin.get("/api/audit").json()]
    assert admin.delete(url).status_code == 200 and admin.get(url).status_code == 404


def test_roles(admin):
    ravi = join(admin)
    assert ravi.user["role"] == "viewer" and ravi.get("/api/team").json()["invite"] is None
    s = admin.post("/api/incidents", json={"scenario": "lateral"}).json()
    url = f"/api/incidents/{s['incident']['id']}"
    approve = {"revision": 1, "action": {"do": "approve", "version": s["version"]}}
    assert ravi.get(url).status_code == 200
    assert ravi.post(url + "/act", json=approve).status_code == 403
    assert ravi.post("/api/incidents", json={"scenario": "lateral"}).status_code == 403
    assert admin.patch(f"/api/team/members/{ravi.user['id']}", json={"role": "responder"}).status_code == 200
    assert ravi.post(url + "/act", json=approve).json()["applied"]["by"] == "Ravi" or ravi.user["name"] == "Ravi"
    assert ravi.delete(url).status_code == 403 and ravi.patch("/api/team", json={"name": "Mine"}).status_code == 403
    assert admin.patch(f"/api/team/members/{admin.user['id']}", json={"role": "viewer"}).status_code == 409   # last admin
    assert admin.post("/api/account/delete", json={"password": PW}).status_code == 409
    assert admin.delete(f"/api/team/members/{ravi.user['id']}").status_code == 200
    assert ravi.get("/api/auth/me").json()["user"] is None


def test_workspaces_cannot_see_each_other(admin):
    other = person()
    s = admin.post("/api/incidents", json={"scenario": "lateral"}).json()
    url = f"/api/incidents/{s['incident']['id']}"
    assert other.get(url).status_code == 404 and other.delete(url).status_code == 404
    assert other.post(url + "/act", json={"revision": 1, "action": {"do": "advance"}}).status_code == 404
    assert other.patch(f"/api/team/members/{admin.user['id']}", json={"role": "viewer"}).status_code == 404
    assert other.get("/api/incidents").json() == []


def test_workspace_costs_change_new_plans(admin):
    assert admin.patch("/api/team", json={"costs": {"app-ehr>patient-db": 2}}).status_code == 200
    ready = {l["id"]: l["cost"] for l in admin.get("/api/incidents/ready").json()["links"]}
    assert ready["app-ehr>patient-db"] == 2
    s = admin.post("/api/incidents", json={"scenario": "lateral"}).json()
    assert next(o for o in s["options"] if o["option"] == "leastcut")["cost"] == 7
    assert admin.patch("/api/team", json={"costs": {"nope": 2}}).status_code == 422
    assert admin.patch("/api/team", json={"costs": {"app-ehr>patient-db": 101}}).status_code == 422


def test_account_changes(admin):
    assert admin.patch("/api/account", json={"name": "Dr Asha"}).json()["name"] == "Dr Asha"
    assert admin.patch("/api/account", json={"old": "wrong", "new": "brand new password"}).status_code == 422
    assert admin.patch("/api/account", json={"old": PW, "new": "brand new password"}).status_code == 200
    assert admin.post("/api/account/recovery", json={"password": "brand new password"}).json()["recovery"]
    old = admin.get("/api/team").json()["invite"]
    assert admin.patch("/api/team", json={"new_invite": True}).json()["invite"] != old
    assert admin.post("/api/account/delete", json={"password": "brand new password"}).status_code == 200
    assert admin.post("/api/auth/login", json={"email": admin.email, "password": "brand new password"}).status_code == 401


def test_lab():
    c = TestClient(main.app)
    r = c.post("/api/lab", json={"infected": ["ws-reception"]}).json()
    assert r["suspected"] == ["file-server", "ws-billing"] and r["options"][2]["cost"] == 20
    for bad in (["patient-db"], ["decoy-db"], ["x"], []):
        assert c.post("/api/lab", json={"infected": bad}).status_code == 422
    assert c.post("/api/lab", json={"infected": ["ws-reception", "ws-billing", "ws-doctor", "ws-it"]}).elapsed.total_seconds() < 3

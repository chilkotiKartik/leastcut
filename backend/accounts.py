"""Accounts, teams and saved incidents. The database checks every role; this file shapes the requests."""
import os
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from .compare import compare
from .db import call
from .incident import Incident
from .replay import Action, NoStore, replay, with_costs
from .report import incident_report

COOKIE = "leastcut"


def same_site(request: Request):
    """Other websites cannot add this header, so they cannot act as a signed-in person."""
    if request.method != "GET" and request.headers.get("x-leastcut") != "1":
        raise HTTPException(403, "This request did not come from LeastCut")


router = APIRouter(prefix="/api", tags=["Accounts and teams"], dependencies=[Depends(same_site)])


def token(leastcut: Annotated[str | None, Cookie()] = None) -> str:
    if not leastcut:
        raise HTTPException(401, "Please sign in.")
    return leastcut


Token = Annotated[str, Depends(token)]
Name = Annotated[str, Field(min_length=1, max_length=60, pattern=r"\S")]
Email = Annotated[str, Field(max_length=200)]
Password = Annotated[str, Field(max_length=200)]


class Signup(BaseModel):
    email: Email
    password: Password
    name: Name
    workspace: str = Field("", max_length=60)
    invite: str = Field("", max_length=20)


class Login(BaseModel):
    email: Email
    password: Password


class Recover(BaseModel):
    email: Email
    code: str = Field(max_length=40)
    password: Password


class Logout(BaseModel):
    everywhere: bool = False


class Account(BaseModel):
    name: Name | None = None
    old: Password | None = None
    new: Password | None = None


class Confirm(BaseModel):
    password: Password


class Workspace(BaseModel):
    name: Name | None = None
    costs: dict[str, Annotated[float, Field(ge=0, le=100)]] | None = Field(None, max_length=40)
    new_invite: bool = False


class Member(BaseModel):
    role: Literal["admin", "responder", "viewer"]


class Start(BaseModel):
    scenario: Literal["lateral", "brute_force", "port_scan"]


class Act(BaseModel):
    revision: int
    action: Action


def signed_in(result: dict, response: Response) -> dict:
    if "error" in result:
        raise HTTPException(result["status"], result["error"])
    response.set_cookie(COOKIE, result.pop("token"), max_age=14 * 86400, httponly=True, samesite="lax",
                        secure=bool(os.environ.get("VERCEL")), path="/")
    return result


@router.post("/auth/signup")
def signup(b: Signup, response: Response):
    if not b.invite.strip() and not b.workspace.strip():
        raise HTTPException(422, "Name your workspace, or enter an invite code.")
    return signed_in(call("signup", email=b.email, password=b.password, name=b.name, workspace=b.workspace, invite=b.invite), response)


@router.post("/auth/login")
def login(b: Login, response: Response):
    return signed_in(call("login", email=b.email, password=b.password), response)


@router.post("/auth/recover")
def recover(b: Recover, response: Response):
    return signed_in(call("recover", email=b.email, code=b.code, password=b.password), response)


@router.post("/auth/logout")
def logout(b: Logout, response: Response, leastcut: Annotated[str | None, Cookie()] = None):
    response.delete_cookie(COOKIE, path="/")
    return call("logout", token=leastcut or "", everywhere=b.everywhere)


@router.get("/auth/me")
def me(leastcut: Annotated[str | None, Cookie()] = None):
    if not leastcut:
        return {"user": None}
    try:
        return {"user": call("me", token=leastcut)}
    except HTTPException as e:
        if e.status_code == 401:
            return {"user": None}
        raise


@router.patch("/account")
def account(b: Account, t: Token):
    return call("account", token=t, name=b.name, old=b.old, new=b.new)


@router.post("/account/recovery")
def new_recovery(b: Confirm, t: Token):
    return call("new_recovery", token=t, password=b.password)


@router.post("/account/delete")
def delete_account(b: Confirm, t: Token, response: Response):
    done = call("delete_account", token=t, password=b.password)
    response.delete_cookie(COOKIE, path="/")
    return done


@router.get("/team")
def team(t: Token):
    return call("team", token=t)


@router.patch("/team")
def workspace(b: Workspace, t: Token):
    if b.costs is not None:
        links = Incident("check", NoStore()).net.links
        if any(k not in links for k in b.costs):
            raise HTTPException(422, "One of those links does not exist")
    return call("workspace", token=t, name=b.name, costs=b.costs, new_invite=b.new_invite)


@router.patch("/team/members/{member}")
def set_role(member: UUID, b: Member, t: Token):
    return call("member", token=t, member=str(member), role=b.role)


@router.delete("/team/members/{member}")
def remove_member(member: UUID, t: Token):
    return call("member", token=t, member=str(member), role=None)


@router.get("/audit")
def audit(t: Token):
    return call("audit", token=t)


# --- saved incidents -----------------------------------------------------
def summary(inc: Incident) -> dict:
    outcome = ("breached" if inc.breached else "held" if inc.applied and inc.continued
               else "contained" if inc.applied else "open")
    return {"title": inc.scenario.title, "outcome": outcome, "response": inc.applied and inc.applied["title"],
            "cost": inc.applied["cost"] if inc.applied else 0,
            "infected": [inc.net.nodes[n].name for n in sorted(inc.infected)]}


def view(inc: Incident, row: dict) -> dict:
    return {**inc.snapshot(), "incident": {k: row[k] for k in ("id", "number", "revision", "started_by", "created_at")}}


def load(incident: UUID, t: str) -> tuple[dict, list[Action]]:
    row = call("incident", token=t, id=str(incident))
    return row, [Action(**a) for a in row["history"]]


def dump(history: list[Action]) -> list[dict]:
    return [a.model_dump(exclude_none=True) for a in history]


@router.get("/incidents")
def incidents(t: Token):
    return call("incidents", token=t)


@router.get("/incidents/ready")
def ready(t: Token):
    """The healthy network with this workspace's costs, before an attack starts."""
    costs = call("me", token=t)["workspace"]["costs"]
    return with_costs(Incident("ready", NoStore()), costs).snapshot()


@router.post("/incidents")
def start(b: Start, t: Token):
    user = call("me", token=t)
    costs = user["workspace"]["costs"]
    inc, history = replay([], Action(do="simulate", scenario=b.scenario, by=user["name"]), costs)
    row = call("incident_new", token=t, scenario=b.scenario, costs=costs, history=dump(history), summary=summary(inc),
               note=f"started a rehearsal: {inc.scenario.title.lower()}")
    return view(inc, row)


@router.get("/incidents/{incident}")
def show(incident: UUID, t: Token):
    row, history = load(incident, t)
    return view(replay(history, costs=row["costs"])[0], row)


@router.post("/incidents/{incident}/act")
def act(incident: UUID, b: Act, t: Token):
    if b.action.do == "simulate":
        raise HTTPException(409, "This incident is already running")
    user = call("me", token=t)
    row, history = load(incident, t)
    if row["revision"] != b.revision:
        raise HTTPException(409, "Someone else just changed this incident. Here is the latest.")
    inc, history = replay(history, b.action.model_copy(update={"by": user["name"]}), row["costs"])
    note = {"approve": f"approved {inc.applied['title'] if inc.applied else ''}", "undo": "undid the plan",
            "advance": "let the attack continue", "set_cost": f"changed the cost of {b.action.link}"}[b.action.do]
    row = call("incident_save", token=t, id=str(incident), revision=b.revision, history=dump(history), summary=summary(inc), note=note)
    return view(inc, row)


@router.delete("/incidents/{incident}")
def delete(incident: UUID, t: Token):
    return call("incident_delete", token=t, id=str(incident))


@router.get("/incidents/{incident}/compare")
def compare_saved(incident: UUID, t: Token):
    row, history = load(incident, t)
    return compare(history, row["costs"])


@router.get("/incidents/{incident}/report", response_class=PlainTextResponse)
def report_saved(incident: UUID, t: Token):
    row, history = load(incident, t)
    return PlainTextResponse(incident_report(replay(history, costs=row["costs"])[0].snapshot()), media_type="text/markdown")


@router.get("/keepalive", include_in_schema=False)
def keepalive():
    """Called once a day so the free database is not paused for inactivity."""
    call("logout", token="", everywhere=False)
    return {"ok": True}

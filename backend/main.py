import json
import os
import tempfile
from collections import OrderedDict
from pathlib import Path
from threading import Lock
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .accounts import router as accounts
from .compare import compare
from .incident import Conflict, Incident
from .replay import Action, MAX_ACTIONS, replay
from .report import incident_report
from .network import Network
from .planner import SUSPECT_AT, build_options, forecast, suspicion
from .store import Store

ROOT = Path(__file__).resolve().parent.parent
MAX_SESSIONS = 200

app = FastAPI(title="LeastCut", version="1.0.0",
              description="Finds the cheapest set of links to cut during a network attack. Simulated network.")
CLOUD = bool(os.environ.get("VERCEL"))   # many short-lived copies, read-only disk
store = Store(os.environ.get("LEASTCUT_DB") or (Path(tempfile.gettempdir()) if CLOUD else ROOT) / "leastcut.db")
sessions = APIRouter(prefix="/api", tags=["Session API, single server only"])
_sessions: "OrderedDict[str, Incident]" = OrderedDict()
_guard = Lock()


def incident(x_session: Annotated[str, Header(pattern=r"^[A-Za-z0-9-]{1,64}$")] = "main") -> Incident:
    with _guard:
        if x_session not in _sessions:
            _sessions[x_session] = Incident(x_session, store)
            if len(_sessions) > MAX_SESSIONS:
                _sessions.popitem(last=False)
        _sessions.move_to_end(x_session)
        return _sessions[x_session]


Current = Annotated[Incident, Depends(incident)]


class HistoryBody(BaseModel):
    history: list[Action] = Field(default=[], max_length=MAX_ACTIONS)
    action: Action | None = None


class SimulateBody(BaseModel):
    seed: int = Field(7, ge=0, le=1_000_000)


class ApproveBody(BaseModel):
    option: Literal["nothing", "isolate_known", "leastcut", "isolate_all"]
    version: int
    approved_by: str = Field(min_length=1, max_length=60)


class UndoBody(BaseModel):
    approved_by: str = Field(min_length=1, max_length=60)


class CostBody(BaseModel):
    cost: float = Field(ge=0, le=100)


@app.exception_handler(Conflict)
def conflict(_, exc: Conflict):
    return JSONResponse({"detail": str(exc)}, status_code=409)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/network", tags=["Web app"])
def network():
    """The standard hospital network with its standard costs."""
    net = Network.load()
    return {"nodes": [n.__dict__ for n in net.nodes.values()], "links": [l.__dict__ for l in net.links.values()]}


class LabBody(BaseModel):
    infected: list[str] = Field(min_length=1, max_length=4)


@app.post("/api/lab", tags=["Web app"])
def lab(body: LabBody):
    """What would each response do if exactly these machines were known to be infected?"""
    net, infected = Network.load(), set(body.infected)
    if any(i not in net.nodes or net.nodes[i].critical or net.nodes[i].decoy for i in infected):
        raise HTTPException(422, "Choose computers or servers that are not critical data or decoys")
    scores = suspicion(net, infected, {l.id for l in net.links.values() if l.source in infected})
    suspected = {n for n, s in scores.items() if s >= SUSPECT_AT and n not in net.critical}
    return {"scores": scores, "suspected": sorted(suspected), "options": build_options(net, infected, suspected),
            "reach": forecast(net, infected, set()).reach}


@app.post("/api/act", tags=["Web app"])
def act(body: HistoryBody, x_session: Annotated[str, Header(pattern=r"^[A-Za-z0-9-]{1,64}$")] = "main"):
    """Replay the history, apply one more action, and return the result. The server keeps nothing."""
    inc, history = replay(body.history, body.action)
    if body.action:
        store.add(x_session, history[-1].at, "web", history[-1].model_dump(exclude_none=True))
    return {**inc.snapshot(), "history": [a.model_dump(exclude_none=True) for a in history]}


@app.post("/api/draft", response_class=PlainTextResponse, tags=["Web app"])
def draft(body: HistoryBody):
    inc, _ = replay(body.history)
    if not inc.alerts:
        raise HTTPException(404, "There is no incident to report yet")
    return PlainTextResponse(incident_report(inc.snapshot()), media_type="text/markdown")


@app.post("/api/compare", tags=["Web app"])
def compare_all(body: HistoryBody):
    """Run every response against the same attack, with the same costs."""
    return compare(body.history)


@sessions.get("/state")
def state(inc: Current):
    return inc.snapshot()


@sessions.post("/simulate/{scenario}")
def simulate(scenario: Literal["lateral", "brute_force", "port_scan"], inc: Current, body: SimulateBody = SimulateBody()):
    inc.simulate(scenario, body.seed)
    return inc.snapshot()


@sessions.post("/plans/approve")
def approve(body: ApproveBody, inc: Current):
    inc.approve(body.option, body.version, body.approved_by)
    return inc.snapshot()


@sessions.post("/plans/undo")
def undo(body: UndoBody, inc: Current):
    inc.undo(body.approved_by)
    return inc.snapshot()


@sessions.post("/advance")
def advance(inc: Current):
    inc.advance()
    return inc.snapshot()


@sessions.patch("/links/{link_id}")
def set_cost(link_id: str, body: CostBody, inc: Current):
    if link_id not in inc.net.links:
        raise HTTPException(404, "No such link")
    inc.set_cost(link_id, body.cost)
    return inc.snapshot()


@sessions.post("/reset")
def reset(inc: Current):
    inc.reset()
    return inc.snapshot()


@sessions.get("/history")
def history(inc: Current):
    return store.history(inc.session)


@sessions.get("/report", response_class=PlainTextResponse)
def report(inc: Current):
    snap = inc.snapshot()
    if not snap["alerts"]:
        raise HTTPException(404, "There is no incident to report yet")
    return PlainTextResponse(incident_report(snap), media_type="text/markdown",
                             headers={"Content-Disposition": 'attachment; filename="incident-draft.md"'})


@app.get("/api/evaluation")
def evaluation():
    path = ROOT / "evaluation" / "results.json"
    if not path.exists():
        raise HTTPException(404, "Run: python -m evaluation.run")
    return json.loads(path.read_text())


app.include_router(accounts)
if not CLOUD:
    app.include_router(sessions)

DIST = ROOT / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def page(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "No such address")
        return FileResponse(DIST / "index.html")   # the web app decides which page to show

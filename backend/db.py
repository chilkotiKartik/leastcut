"""Calls the lc_* database functions, over Supabase's API or straight to Postgres for tests.

The key below is public by design. It can only call lc_* functions, and each of those checks who is asking.
"""
import os

import httpx
from fastapi import HTTPException

URL = os.environ.get("SUPABASE_URL", "https://trqncqjmrpgngdxjkqsm.supabase.co")
KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_xH3HiDDl-5tkf1G2nhdt7A_jMGm5TN6")
LOCAL = os.environ.get("DATABASE_URL")
_http = httpx.Client(base_url=URL, headers={"apikey": KEY}, timeout=10)


def _refuse(code: str, message: str):
    if code.startswith("PT"):
        raise HTTPException(int(code[2:]), message)
    if code.startswith(("22", "23")):
        raise HTTPException(422, "Something in the form is not valid. Check the email, names and lengths.")
    raise HTTPException(503, "The database is not answering. Try again in a minute. The guest demo still works.")


def call(name: str, /, **args):
    if LOCAL:
        return _local(name, args)
    body = {f"p_{k}": v for k, v in args.items()}
    try:
        res = _http.post(f"/rest/v1/rpc/lc_{name}", json=body)
    except httpx.HTTPError:
        _refuse("", "")
    if res.is_success:
        return res.json()
    try:
        problem = res.json()
    except ValueError:
        problem = {}
    _refuse(str(problem.get("code", "")), str(problem.get("message", "")))


def _local(name: str, args: dict):
    import psycopg
    from psycopg.types.json import Jsonb
    jsonb = {"costs", "history", "summary"}
    params = {k: Jsonb(v) if k in jsonb and v is not None else v for k, v in args.items()}
    sql = f"select public.lc_{name}(" + ", ".join(f"p_{k} => %({k})s" for k in args) + ")"
    try:
        with psycopg.connect(LOCAL) as db:
            return db.execute(sql, params).fetchone()[0]
    except psycopg.Error as e:
        _refuse(e.sqlstate or "", e.diag.message_primary or "")

"""Append-only record of alerts and actions in SQLite."""
import json
import sqlite3
import threading
from pathlib import Path


class Store:
    def __init__(self, path: str | Path):
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock, self._db:
            self._db.execute("CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, session TEXT NOT NULL,"
                             " at TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL)")

    def add(self, session: str, at: str, kind: str, body: dict) -> None:
        with self._lock, self._db:
            self._db.execute("INSERT INTO records (session, at, kind, body) VALUES (?,?,?,?)",
                             (session, at, kind, json.dumps(body)))

    def history(self, session: str, limit: int = 200) -> list[dict]:
        with self._lock:
            rows = self._db.execute("SELECT at, kind, body FROM records WHERE session=? ORDER BY id DESC LIMIT ?",
                                    (session, limit)).fetchall()
        return [{"at": a, "kind": k, **json.loads(b)} for a, k, b in rows]

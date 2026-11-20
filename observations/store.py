"""In-memory durable records. Snapshots contain job facts, never secrets."""

from __future__ import annotations

import copy
import threading
from contextlib import contextmanager


class Store:
    def __init__(self):
        self._lock = threading.RLock()
        self.data = {
            "jobs": {},
            "observations": {},
            "last_good": {},
            "reservations": {},
            "report_keys": {},
            "events": {},
            "hypotheticals": [],
            "outbox": {},
            "suppressions": [],
            "audit": [],
            "approvals": {},
            "policies": {},
            "rules": {},
            "user_state": {},
            "noise": {},
        }

    @contextmanager
    def transaction(self):
        self._lock.acquire()
        snap = copy.deepcopy(self.data)
        try:
            yield
        except Exception:
            self.data = snap
            raise
        finally:
            self._lock.release()

    def snapshot(self):
        with self._lock:
            return copy.deepcopy(self.data)

    def restore(self, data):
        with self._lock:
            self.data = copy.deepcopy(data)

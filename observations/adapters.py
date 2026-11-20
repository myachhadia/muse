"""Worker and delivery ports. The live Muse port refuses every call."""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone

from observations.model import IntegrationDisabled


class Clock:
    def __init__(self, now: datetime):
        if now.tzinfo is None:
            raise ValueError("clock requires a timezone")
        self._now = now.astimezone(timezone.utc)

    def now(self) -> datetime:
        return self._now

    def advance(self, seconds: int):
        self._now += timedelta(seconds=seconds)


class FakeWorker:
    """Deterministic stand-in. `source_requests` counts gated source reads."""

    def __init__(self):
        self.source_requests = 0
        self.reports = {}
        self.pages = {}

    def collect(self, claim, permit):
        pages = self.pages.get(claim["jobId"], 1)
        for _ in range(pages):
            if not permit():
                return self.stopped(claim)
            self.source_requests += 1
        body = copy.deepcopy(self.reports[claim["jobId"]])
        body.update({
            "jobId": claim["jobId"],
            "attemptId": claim["attemptId"],
            "leaseToken": claim["leaseToken"],
            "fence": claim["fence"],
            "idempotencyKey": claim["idempotencyKey"],
            "mode": claim["mode"],
        })
        return body

    @staticmethod
    def stopped(claim):
        return {
            "jobId": claim["jobId"],
            "attemptId": claim["attemptId"],
            "leaseToken": claim["leaseToken"],
            "fence": claim["fence"],
            "idempotencyKey": claim["idempotencyKey"],
            "mode": claim["mode"],
            "status": "cancelled",
            "attemptedAt": claim["claimedAt"],
            "startedAt": claim["claimedAt"],
            "completedAt": claim["claimedAt"],
            "observedAt": None,
            "errorCode": "consent_withdrawn",
            "observations": [],
            "failures": [],
        }


class LiveMuseAdapter:
    """No connector is configured. Calling this is a setup error, not a fetch."""

    def __init__(self):
        self.source_requests = 0

    def collect(self, claim, permit):
        raise IntegrationDisabled()


class FakeDelivery:
    def __init__(self):
        self.calls = []
        self.next_result = "sent"

    def send(self, outbox_id, idempotency_key):
        self.calls.append({"outboxId": outbox_id, "idempotencyKey": idempotency_key})
        return {"result": self.next_result, "receipt": "synthetic-receipt" if self.next_result == "sent" else None}


class DisabledDelivery:
    def __init__(self):
        self.calls = []

    def send(self, outbox_id, idempotency_key):
        raise IntegrationDisabled()

"""In-process PR6 job engine.

Live Muse dispatch is off. This module does not open a network connection,
store a secret, start a scheduler, or write the rack's shopping state.
Quota, cadence, and threshold numbers passed by tests are synthetic fixtures,
not approvals from the person who uses the rack.
"""

from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from observations.adapters import Clock, DisabledDelivery, LiveMuseAdapter
from observations.model import (
    JOB_STATUSES,
    STOCK,
    Caller,
    ContractError,
    canonical_hash,
    format_pacific,
    is_public_https,
    iso,
    parse_money,
    parse_time,
    reject_forbidden,
)
from observations.store import Store

# Lease length for this process. Not a user-approved cadence or quota.
ENGINEERING_LEASE_TTL_SECONDS = 60

REPORT_FIELDS = {
    "jobId",
    "attemptId",
    "idempotencyKey",
    "mode",
    "status",
    "attemptedAt",
    "startedAt",
    "completedAt",
    "observedAt",
    "errorCode",
    "observations",
    "failures",
    "leaseToken",
    "fence",
    "uncertainty",
}
OBSERVATION_FIELDS = {
    "sourceRegistryId",
    "offerId",
    "variantId",
    "observedAt",
    "sourceUpdatedAt",
    "currency",
    "listedPrice",
    "promoClaim",
    "compareAt",
    "stock",
    "evidenceType",
    "sourceUrl",
    "uncertainty",
    "sizeStock",
    "conditions",
    "provenance",
}
FAILURE_FIELDS = {"variantId", "errorCode", "observedAt"}
POLICY_FIELDS = {
    "cadence",
    "scheduler_mode",
    "freshness_ttl_seconds",
    "quota_limit",
    "quota_window_seconds",
    "max_attempts",
    "paused",
    "notifications_enabled",
}
TERMINAL = JOB_STATUSES | {"blocked_quota", "blocked_consent"}
NO_STOCK_INFERENCE = {"out_of_stock", "in_stock", "preorder", "backorder", "unknown"}


def _blank_user_state():
    return {
        "saved": [],
        "queued": [],
        "dismissed": [],
        "feedback": {},
        "purchases": [],
        "closet": [],
        "approvals": [],
    }


def _blank_policy():
    return {
        "cadence": None,
        "schedulerMode": None,
        "freshnessTtlSeconds": None,
        "quotaLimit": None,
        "quotaWindowSeconds": None,
        "maxAttempts": None,
        "paused": False,
        "policyVersion": 0,
        "dryRunReviewed": False,
        "notificationsEnabled": False,
    }


class ObservationService:
    """Backend-owned jobs, observations, and alert outbox.

    Caller identity is the `Caller` argument. Payloads cannot name an owner.
    """

    def __init__(self, store, clock, worker, delivery, allow_live_jobs=False, lease_ttl_seconds=ENGINEERING_LEASE_TTL_SECONDS):
        self.store = store
        self.clock = clock
        self.worker = worker
        self.delivery = delivery
        self.allow_live_jobs = allow_live_jobs
        self.lease_ttl_seconds = lease_ttl_seconds

    def claim_eligible_job(self, caller, job_id=None):
        return self.claim(caller, job_id)

    def report_job(self, caller, payload):
        return self.report(caller, payload)

    def register_source(self, caller, spec):
        self._require(caller, "user:configure")
        reject_forbidden(spec)
        source_id = spec.get("source_id")
        url = spec.get("source_url")
        if not source_id or not isinstance(source_id, str):
            raise ContractError("malformed_schema")
        if not is_public_https(url):
            raise ContractError("source_url")
        if "consent_version" not in spec or not isinstance(spec["consent_version"], str):
            raise ContractError("malformed_schema")
        fields = spec.get("fields")
        if not isinstance(fields, list) or not fields:
            raise ContractError("malformed_schema")
        record = {
            "ownerId": caller.owner_id,
            "sourceId": source_id,
            "sourceUrl": url,
            "fields": list(fields),
            "consentVersion": spec["consent_version"],
            "enabled": bool(spec.get("enabled", False)),
            "revoked": False,
            "termsStatus": "not_approved",
            "imageRights": "unknown",
        }
        with self.store.transaction():
            self._ensure_user(caller.owner_id)
            key = self._approval_key(caller.owner_id, source_id)
            previous = self.store.data["approvals"].get(key)
            self.store.data["approvals"][key] = record
            if previous and (
                previous["consentVersion"] != record["consentVersion"]
                or previous["enabled"] != record["enabled"]
                or previous["sourceUrl"] != record["sourceUrl"]
            ):
                self._invalidate_queued(caller.owner_id, source_id, "consent_changed")
            self._audit("register_source", source_id, "recorded", caller.owner_id)
        public = copy.deepcopy(record)
        public.pop("ownerId", None)
        return public

    def set_policy(self, caller, spec):
        self._require(caller, "user:configure")
        reject_forbidden(spec)
        if not isinstance(spec, dict) or "schedulerModes" in spec or "routine" in spec:
            raise ContractError("scheduler_mode")
        unknown = set(spec) - POLICY_FIELDS
        if unknown:
            raise ContractError("malformed_schema")
        if "scheduler_mode" in spec and spec["scheduler_mode"] not in {None, "app", "routine"}:
            raise ContractError("scheduler_mode")
        if isinstance(spec.get("scheduler_mode"), list):
            raise ContractError("scheduler_mode")
        self._check_optional_int(spec, "freshness_ttl_seconds")
        self._check_optional_int(spec, "quota_limit")
        self._check_optional_int(spec, "quota_window_seconds")
        self._check_optional_int(spec, "max_attempts")
        if spec.get("max_attempts") == 0:
            raise ContractError("malformed_schema")
        if spec.get("cadence") is not None and not isinstance(spec["cadence"], str):
            raise ContractError("malformed_schema")
        with self.store.transaction():
            policy = self._policy(caller.owner_id)
            mapping = {
                "cadence": "cadence",
                "scheduler_mode": "schedulerMode",
                "freshness_ttl_seconds": "freshnessTtlSeconds",
                "quota_limit": "quotaLimit",
                "quota_window_seconds": "quotaWindowSeconds",
                "max_attempts": "maxAttempts",
                "paused": "paused",
                "notifications_enabled": "notificationsEnabled",
            }
            for incoming, stored in mapping.items():
                if incoming in spec:
                    policy[stored] = spec[incoming]
            policy["policyVersion"] += 1
            self._invalidate_queued(caller.owner_id, None, "policy_changed")
            self._audit("set_policy", None, "recorded", caller.owner_id)
            return copy.deepcopy(policy)

    def set_alert_rule(self, caller, spec):
        self._require(caller, "user:configure")
        reject_forbidden(spec)
        rule_id = spec.get("rule_id")
        offer_id = spec.get("offer_id")
        variant_id = spec.get("variant_id")
        if not all(isinstance(value, str) and value for value in (rule_id, offer_id, variant_id)):
            raise ContractError("malformed_schema")
        threshold = spec.get("threshold")
        if threshold is not None:
            threshold = parse_money(threshold)
        currency = spec.get("currency")
        if threshold is not None and (not isinstance(currency, str) or not currency):
            raise ContractError("malformed_schema")
        destination = spec.get("destination")
        if destination is not None and not isinstance(destination, str):
            raise ContractError("malformed_schema")
        noise = spec.get("noise_window_seconds")
        if noise is not None and (isinstance(noise, bool) or not isinstance(noise, int) or noise < 0):
            raise ContractError("malformed_schema")
        enabled = bool(spec.get("enabled", False))
        if threshold is None or not destination:
            enabled = False
        with self.store.transaction():
            key = self._rule_key(caller.owner_id, rule_id)
            previous = self.store.data["rules"].get(key)
            version = 1
            if previous:
                version = previous["version"]
                changed = any([
                    not self._same_money(previous["threshold"], threshold),
                    previous["currency"] != currency,
                    previous["destination"] != destination,
                    previous["noiseWindowSeconds"] != noise,
                    previous["offerId"] != offer_id,
                    previous["variantId"] != variant_id,
                ])
                if changed:
                    version += 1
            rule = {
                "ownerId": caller.owner_id,
                "ruleId": rule_id,
                "offerId": offer_id,
                "variantId": variant_id,
                "currency": currency,
                "threshold": threshold,
                "destination": destination,
                "enabled": enabled,
                "noiseWindowSeconds": noise,
                "version": version,
            }
            self.store.data["rules"][key] = rule
            public = copy.deepcopy(rule)
            public.pop("ownerId", None)
            return public

    def pause(self, caller, paused):
        self._require(caller, "user:configure")
        if not isinstance(paused, bool):
            raise ContractError("malformed_schema")
        with self.store.transaction():
            policy = self._policy(caller.owner_id)
            policy["paused"] = paused
            self._audit("pause", None, "paused" if paused else "resumed", caller.owner_id)
            return {"paused": paused}

    def revoke_source(self, caller, source_id):
        self._require(caller, "user:configure")
        with self.store.transaction():
            approval = self._approval(caller.owner_id, source_id)
            if approval is None:
                raise ContractError("no_source")
            approval["revoked"] = True
            approval["enabled"] = False
            self._invalidate_queued(caller.owner_id, source_id, "revoked")
            self._audit("revoke_source", source_id, "revoked", caller.owner_id)
            return {"revoked": True, "sourceId": source_id}

    def mark_dry_run_reviewed(self, caller):
        self._require(caller, "user:configure")
        with self.store.transaction():
            found = any(
                job["ownerId"] == caller.owner_id and job["mode"] == "DRY_RUN" and job["status"] in {"succeeded", "partial"}
                for job in self.store.data["jobs"].values()
            )
            if not found:
                raise ContractError("dry_run_required")
            self._policy(caller.owner_id)["dryRunReviewed"] = True
            self._audit("dry_run_reviewed", None, "recorded", caller.owner_id)
            return {"dryRunReviewed": True}

    def request_dry_run(self, caller, source_id, offer_id, variant_ids):
        self._require(caller, "user:configure")
        with self.store.transaction():
            approval = self._approval(caller.owner_id, source_id)
            if approval is None or not approval["enabled"] or approval["revoked"]:
                self._audit("request_dry_run", source_id, "blocked_consent", caller.owner_id)
                return {"ok": False, "code": "blocked_consent", "reason": "source_disabled"}
            policy = self._policy(caller.owner_id)
            if policy["quotaLimit"] is None:
                self._audit("request_dry_run", source_id, "blocked_consent", caller.owner_id)
                return {"ok": False, "code": "blocked_consent", "reason": "quota_not_configured"}
            job = self._new_job(caller, approval, policy, "DRY_RUN", offer_id, variant_ids)
            return {"ok": True, "jobId": job["jobId"], "mode": "DRY_RUN"}

    def request_live(self, caller, source_id, offer_id, variant_ids):
        self._require(caller, "user:configure")
        if not self.allow_live_jobs:
            return {"ok": False, "code": "live_dispatch_disabled"}
        with self.store.transaction():
            policy = self._policy(caller.owner_id)
            if policy["schedulerMode"] == "routine":
                self._audit("request_live", source_id, "scheduler_mode_excludes_app", caller.owner_id)
                return {"ok": False, "code": "scheduler_mode_excludes_app"}
            approval = self._approval(caller.owner_id, source_id)
            if approval is None or not approval["enabled"] or approval["revoked"]:
                return {"ok": False, "code": "blocked_consent", "reason": "source_disabled"}
            if not policy["dryRunReviewed"]:
                return {"ok": False, "code": "blocked_consent", "reason": "dry_run_required"}
            if not policy["cadence"]:
                return {"ok": False, "code": "blocked_consent", "reason": "cadence_required"}
            if policy["schedulerMode"] != "app":
                return {"ok": False, "code": "blocked_consent", "reason": "scheduler_required"}
            if policy["quotaLimit"] is None:
                return {"ok": False, "code": "blocked_consent", "reason": "quota_not_configured"}
            job = self._new_job(caller, approval, policy, "LIVE", offer_id, variant_ids)
            return {"ok": True, "jobId": job["jobId"], "mode": "LIVE"}

    def claim(self, caller, job_id=None):
        self._require(caller, "jobs:claim")
        with self.store.transaction():
            job = self._select_job(caller.owner_id, job_id)
            if job is None:
                return {"ok": False, "code": "no_job"}
            if job["ownerId"] != caller.owner_id:
                raise ContractError("wrong_owner")
            if job["status"] == "running":
                if self._lease_active(job):
                    return {"ok": False, "code": "already_leased", "jobId": job["jobId"]}
                return {"ok": False, "code": "lease_expired", "jobId": job["jobId"]}
            if job["status"] in TERMINAL:
                return {"ok": False, "code": job["status"], "jobId": job["jobId"], "reason": job.get("reason")}
            if job["status"] != "queued":
                return {"ok": False, "code": job["status"], "jobId": job["jobId"]}
            denial = self._gate(caller, job)
            if denial:
                if denial["code"] == "blocked_quota":
                    job["status"] = "blocked_quota"
                    job["reason"] = denial["reason"]
                elif denial["reason"] in {"paused", "quota_not_configured"}:
                    pass
                else:
                    job["status"] = "blocked_consent"
                    job["reason"] = denial["reason"]
                self._audit("claim_blocked", job["jobId"], denial["code"], job["ownerId"])
                return {
                    "ok": False,
                    "allowed": False,
                    "code": denial["code"],
                    "reason": denial["reason"],
                    "jobId": job["jobId"],
                }
            now = self.clock.now()
            job["attemptCount"] += 1
            job["fence"] += 1
            attempt_id = f"attempt-{job['jobId']}-{job['attemptCount']}"
            job["attemptId"] = attempt_id
            job["leaseToken"] = f"lease-{job['jobId']}-{job['fence']}"
            job["idempotencyKey"] = f"report-{job['jobId']}-{attempt_id}"
            job["status"] = "running"
            job["claimedAt"] = iso(now)
            job["leaseExpires"] = iso(now + timedelta(seconds=self.lease_ttl_seconds))
            job["retryEligible"] = False
            reservation_id = f"quota-{job['jobId']}-{job['attemptCount']}"
            self.store.data["reservations"][reservation_id] = {
                "id": reservation_id,
                "ownerId": caller.owner_id,
                "sourceId": job["sourceId"],
                "jobId": job["jobId"],
                "attempt": job["attemptCount"],
                "consumed": True,
                "windowStart": iso(now),
            }
            self._audit("claim_allowed", job["jobId"], "allowed", job["ownerId"])
            return self._claim_view(job)

    def permit_request(self, caller, claim):
        try:
            self._require(caller, "jobs:claim")
        except ContractError:
            return False
        with self.store.transaction():
            job = self.store.data["jobs"].get(claim.get("jobId"))
            allowed = self._permit_ok(caller, job, claim)
            if not allowed:
                self._audit("permit_denied", claim.get("jobId"), "denied", caller.owner_id)
            return allowed

    def report(self, caller, payload):
        reject_forbidden(payload)
        if not isinstance(payload, dict):
            raise ContractError("malformed_schema")
        payload = copy.deepcopy(payload)
        observations = payload.get("observations") or []
        if observations:
            self._require(caller, "observations:append")
        self._require(caller, "jobs:report")
        with self.store.transaction():
            job = self.store.data["jobs"].get(payload.get("jobId"))
            if job is None:
                raise ContractError("no_job")
            if job["ownerId"] != caller.owner_id:
                raise ContractError("wrong_owner")
            key = payload.get("idempotencyKey")
            body_hash = canonical_hash(payload)
            prior = self.store.data["report_keys"].get(key)
            if prior:
                if prior["hash"] == body_hash:
                    return copy.deepcopy(prior["result"])
                raise ContractError("conflicting_payload")
            self._check_lease(job, payload)
            result = self._apply_report(job, payload)
            self.store.data["report_keys"][key] = {"hash": body_hash, "result": copy.deepcopy(result)}
            self._audit("report", job["jobId"], result["status"], job["ownerId"])
            return result

    def execute(self, caller, job_id=None):
        claimed = self.claim(caller, job_id)
        if not claimed.get("allowed"):
            return claimed

        def permit():
            return self.permit_request(caller, claimed)

        body = self.worker.collect(claimed, permit)
        return self.report(caller, body)

    def wake(self, caller, body):
        if not isinstance(body, dict) or set(body) != {"jobId"}:
            raise ContractError("wake_shape")
        return self.claim(caller, body["jobId"])

    def dispatch(self, caller, outbox_id=None):
        self._require(caller, "system:recover")
        if not self.allow_live_jobs:
            return {"ok": False, "code": "live_dispatch_disabled"}
        with self.store.transaction():
            if outbox_id is None:
                rows = list(self.store.data["outbox"].values())
            else:
                row = self.store.data["outbox"].get(outbox_id)
                if row is None:
                    raise ContractError("no_outbox")
                rows = [row]
            results = []
            for row in rows:
                if row["status"] != "pending":
                    results.append({"outboxId": row["id"], "status": row["status"], "sent": False})
                    continue
                policy = self._policy(row["ownerId"])
                if not policy["notificationsEnabled"]:
                    results.append({"outboxId": row["id"], "status": row["status"], "sent": False, "code": "notifications_disabled"})
                    continue
                if not self._dispatch_allowed(row):
                    row["status"] = "cancelled"
                    self._audit("dispatch_cancelled", row["id"], "cancelled", row["ownerId"])
                    results.append({"outboxId": row["id"], "status": "cancelled", "sent": False})
                    continue
                outcome = self.delivery.send(row["id"], row["idempotencyKey"])
                result = outcome.get("result")
                if result == "sent":
                    row["status"] = "sent"
                    row["receipt"] = outcome.get("receipt")
                elif result == "unknown":
                    row["status"] = "unknown"
                    row["receipt"] = None
                else:
                    row["status"] = "failed"
                    row["receipt"] = None
                self._audit("dispatch", row["id"], row["status"], row["ownerId"])
                results.append({"outboxId": row["id"], "status": row["status"], "sent": row["status"] == "sent"})
            return {"ok": True, "results": results}

    def reconcile(self, caller, outbox_id, receipt):
        self._require(caller, "system:recover")
        with self.store.transaction():
            row = self.store.data["outbox"].get(outbox_id)
            if row is None:
                raise ContractError("no_outbox")
            if row["status"] == "unknown" and receipt:
                row["status"] = "sent"
                row["receipt"] = receipt
            self._audit("reconcile", outbox_id, row["status"], row["ownerId"])
            public = copy.deepcopy(row)
            public.pop("ownerId", None)
            return public

    def recover_expired(self, caller):
        self._require(caller, "system:recover")
        with self.store.transaction():
            recovered = []
            now = self.clock.now()
            for job in self.store.data["jobs"].values():
                if job["status"] != "running":
                    continue
                expires = parse_time(job.get("leaseExpires"))
                if expires is None or expires > now:
                    continue
                job["fence"] += 1
                job["leaseToken"] = None
                policy = self._policy(job["ownerId"])
                max_attempts = policy["maxAttempts"] or 1
                if job["attemptCount"] < max_attempts:
                    job["status"] = "queued"
                    job["retryEligible"] = True
                    job["idempotencyKey"] = None
                    outcome = "requeued"
                else:
                    job["status"] = "failed"
                    job["errorCode"] = "lease_abandoned"
                    job["retryEligible"] = False
                    job["observedAt"] = None
                    job["completedAt"] = iso(now)
                    job["receivedAt"] = iso(now)
                    outcome = "failed"
                recovered.append({"jobId": job["jobId"], "outcome": outcome})
                self._audit("recover_expired", job["jobId"], outcome, job["ownerId"])
            return {"ok": True, "recovered": recovered}

    def audit(self, caller):
        self._require(caller, "user:configure")
        with self.store.transaction():
            jobs = []
            for job in self.store.data["jobs"].values():
                if job["ownerId"] != caller.owner_id:
                    continue
                jobs.append(self._public_job(job))
            freshness = []
            prefix = caller.owner_id + "|"
            for key, good in self.store.data["last_good"].items():
                if not str(key).startswith(prefix):
                    continue
                freshness.append(self._freshness_row(caller.owner_id, good))
            outbox = []
            for row in self.store.data["outbox"].values():
                if row["ownerId"] != caller.owner_id:
                    continue
                public = copy.deepcopy(row)
                public.pop("ownerId", None)
                outbox.append(public)
            suppressions = []
            for row in self.store.data["suppressions"]:
                if row["ownerId"] != caller.owner_id:
                    continue
                public = copy.deepcopy(row)
                public.pop("ownerId", None)
                suppressions.append(public)
            hypotheticals = []
            for row in self.store.data["hypotheticals"]:
                if row["ownerId"] != caller.owner_id:
                    continue
                public = copy.deepcopy(row)
                public.pop("ownerId", None)
                hypotheticals.append(public)
            rules = []
            for rule in self.store.data["rules"].values():
                if rule["ownerId"] != caller.owner_id:
                    continue
                public = copy.deepcopy(rule)
                public.pop("ownerId", None)
                rules.append(public)
            return {
                "policy": self._public_policy(caller.owner_id),
                "jobs": jobs,
                "freshness": freshness,
                "outbox": outbox,
                "suppressions": suppressions,
                "hypotheticals": hypotheticals,
                "rules": rules,
                "audit": [
                    {key: value for key, value in row.items() if key != "ownerId"}
                    for row in self.store.data["audit"]
                    if row.get("ownerId") == caller.owner_id
                ],
            }

    def _apply_report(self, job, payload):
        unknown = set(payload) - REPORT_FIELDS
        if unknown:
            raise ContractError("malformed_schema")
        status = payload.get("status")
        if status not in JOB_STATUSES:
            raise ContractError("malformed_schema")
        if payload.get("mode") not in {None, job["mode"]}:
            raise ContractError("malformed_schema")
        if payload.get("attemptId") != job["attemptId"]:
            raise ContractError("malformed_schema")
        attempted = parse_time(payload.get("attemptedAt"))
        started = parse_time(payload.get("startedAt")) or attempted
        completed = parse_time(payload.get("completedAt"))
        if attempted is None or completed is None or started is None:
            raise ContractError("malformed_schema")
        if not (attempted <= started <= completed):
            raise ContractError("malformed_schema")
        received = self.clock.now()
        observations = payload.get("observations") or []
        failures = payload.get("failures") or []
        if not isinstance(observations, list) or not isinstance(failures, list):
            raise ContractError("malformed_schema")
        approval = self._approval(job["ownerId"], job["sourceId"])
        consent_open = approval is not None and approval["enabled"] and not approval["revoked"]
        if observations and not consent_open:
            raise ContractError("blocked_consent")
        job["attemptedAt"] = iso(attempted)
        job["startedAt"] = iso(started)
        job["completedAt"] = iso(completed)
        job["receivedAt"] = iso(received)
        job["clockSkewSeconds"] = int((received - completed).total_seconds())
        if status in {"failed", "timed_out", "cancelled"}:
            if observations or payload.get("observedAt") is not None:
                raise ContractError("malformed_schema")
            if not payload.get("errorCode") or not isinstance(payload["errorCode"], str):
                raise ContractError("malformed_schema")
            if payload["errorCode"] in NO_STOCK_INFERENCE:
                raise ContractError("malformed_schema")
            for failure in failures:
                self._validate_failure(failure)
            job["status"] = status
            job["observedAt"] = None
            job["errorCode"] = payload["errorCode"]
            job["retryEligible"] = False
            job["failures"] = [
                {"variantId": failure["variantId"], "errorCode": failure["errorCode"], "observedAt": None}
                for failure in failures
            ]
            job["leaseToken"] = None
            return self._report_result(job, 0)
        records = [self._validate_observation(job, approval, item) for item in observations]
        clean_failures = [self._validate_failure(failure) for failure in failures]
        if status == "succeeded":
            if not records or clean_failures:
                raise ContractError("malformed_schema")
        elif status == "partial":
            if not records or not clean_failures:
                raise ContractError("malformed_schema")
        else:
            raise ContractError("malformed_schema")
        latest = max(record["observedAt"] for record in records)
        if "observedAt" in payload and payload["observedAt"] is not None:
            if iso(parse_time(payload["observedAt"])) != latest:
                raise ContractError("malformed_schema")
        alerts = 0
        for record in records:
            alerts += self._commit_observation(job, record, received)
        job["status"] = status
        job["observedAt"] = latest
        job["errorCode"] = payload.get("errorCode")
        job["retryEligible"] = False
        job["failures"] = clean_failures
        job["leaseToken"] = None
        return self._report_result(job, alerts)

    def _commit_observation(self, job, record, received):
        identity = {
            "sourceId": record["sourceId"],
            "offerId": record["offerId"],
            "variantId": record["variantId"],
            "observedAt": record["observedAt"],
            "stock": record["stock"],
            "listedPrice": record["listedPrice"],
            "currency": record["currency"],
        }
        event_id = canonical_hash(identity)
        body_hash = canonical_hash(record)
        existing = self.store.data["events"].get(event_id)
        if existing:
            if existing["hash"] != body_hash:
                raise ContractError("conflicting_payload")
            return 0
        record["eventId"] = event_id
        record["receivedAt"] = iso(received)
        self.store.data["events"][event_id] = {"hash": body_hash, "record": copy.deepcopy(record)}
        alerts = self._evaluate_alert(job, record, event_id)
        if job["mode"] == "LIVE":
            self.store.data["observations"][event_id] = copy.deepcopy(record)
            good_key = self._good_key(job["ownerId"], record["sourceId"], record["offerId"], record["variantId"])
            previous = self.store.data["last_good"].get(good_key)
            if previous is None or previous["observedAt"] <= record["observedAt"]:
                self.store.data["last_good"][good_key] = copy.deepcopy(record)
        else:
            self.store.data["hypotheticals"].append({
                "kind": "observation",
                "ownerId": job["ownerId"],
                "delivered": False,
                "record": copy.deepcopy(record),
            })
        return alerts

    def _evaluate_alert(self, job, record, event_id):
        created = 0
        for rule in self.store.data["rules"].values():
            if rule["ownerId"] != job["ownerId"]:
                continue
            if rule["offerId"] != record["offerId"] or rule["variantId"] != record["variantId"]:
                continue
            if rule["threshold"] is None or not rule["enabled"] or not rule["destination"]:
                continue
            reason = self._crossing_reason(job, rule, record)
            if reason:
                self._suppress(job, rule, record, event_id, reason)
                continue
            previous = self._last_good(job, record)
            if job["mode"] != "LIVE":
                self.store.data["hypotheticals"].append({
                    "kind": "alert",
                    "ownerId": job["ownerId"],
                    "ruleId": rule["ruleId"],
                    "ruleVersion": rule["version"],
                    "eventId": event_id,
                    "variantId": record["variantId"],
                    "offerId": record["offerId"],
                    "delivered": False,
                    "listedPrice": record["listedPrice"],
                    "baselineListedPrice": previous["listedPrice"],
                    "threshold": rule["threshold"],
                    "currency": record["currency"],
                })
                continue
            noise_key = f"{job['ownerId']}|{rule['ruleId']}|{record['variantId']}|{record['offerId']}"
            if self._noise_active(noise_key, rule):
                self._suppress(job, rule, record, event_id, "noise_window")
                continue
            dedup_key = "|".join([
                job["ownerId"],
                rule["ruleId"],
                str(rule["version"]),
                record["variantId"],
                record["offerId"],
                event_id,
            ])
            if any(row["dedupKey"] == dedup_key for row in self.store.data["outbox"].values()):
                self._suppress(job, rule, record, event_id, "duplicate")
                continue
            now = iso(self.clock.now())
            self.store.data["noise"][noise_key] = {"key": noise_key, "at": now}
            outbox_id = f"outbox-{len(self.store.data['outbox']) + 1}"
            self.store.data["outbox"][outbox_id] = {
                "id": outbox_id,
                "ownerId": job["ownerId"],
                "ruleId": rule["ruleId"],
                "ruleVersion": rule["version"],
                "eventId": event_id,
                "sourceId": job["sourceId"],
                "variantId": record["variantId"],
                "offerId": record["offerId"],
                "destination": rule["destination"],
                "dedupKey": dedup_key,
                "idempotencyKey": dedup_key,
                "status": "pending",
                "receipt": None,
                "createdAt": now,
                "listedPrice": record["listedPrice"],
                "baselineListedPrice": previous["listedPrice"],
                "threshold": rule["threshold"],
                "currency": record["currency"],
                "purchase": False,
            }
            created += 1
        return created

    def _crossing_reason(self, job, rule, record):
        if record["listedPrice"] is None:
            return "unknown_price"
        if record["currency"] != rule["currency"]:
            return "currency_mismatch"
        if not self._evidence_state(job["ownerId"], record["observedAt"]) == "fresh":
            return "unknown_freshness" if self._policy(job["ownerId"])["freshnessTtlSeconds"] is None else "stale_evidence"
        previous = self._last_good(job, record)
        if previous is None or previous.get("listedPrice") is None:
            return "no_baseline"
        if previous.get("currency") != rule["currency"]:
            return "no_compatible_baseline"
        threshold = Decimal(rule["threshold"])
        before = Decimal(previous["listedPrice"])
        current = Decimal(record["listedPrice"])
        if before > threshold and current <= threshold:
            return None
        return "not_a_new_crossing"

    def _evidence_state(self, owner_id, observed_at):
        policy = self._policy(owner_id)
        ttl = policy["freshnessTtlSeconds"]
        observed = parse_time(observed_at)
        if ttl is None or observed is None:
            return "unknown"
        age = (self.clock.now() - observed).total_seconds()
        if age < 0 or age > ttl:
            return "stale"
        return "fresh"

    def _suppress(self, job, rule, record, event_id, reason):
        self.store.data["suppressions"].append({
            "ownerId": job["ownerId"],
            "ruleId": rule["ruleId"],
            "ruleVersion": rule["version"],
            "eventId": event_id,
            "variantId": record["variantId"],
            "offerId": record["offerId"],
            "reason": reason,
            "at": iso(self.clock.now()),
            "delivered": False,
        })

    def _noise_active(self, noise_key, rule):
        window = rule.get("noiseWindowSeconds")
        row = self.store.data["noise"].get(noise_key)
        if not window or row is None:
            return False
        started = parse_time(row["at"])
        if started is None:
            return False
        return (self.clock.now() - started).total_seconds() < window

    def _validate_observation(self, job, approval, obs):
        if not isinstance(obs, dict) or set(obs) - OBSERVATION_FIELDS:
            raise ContractError("malformed_schema")
        for field in ("variantId", "offerId", "stock", "observedAt"):
            if field not in obs:
                raise ContractError("malformed_schema")
        if obs["variantId"] not in job["variantIds"] or obs["offerId"] != job["offerId"]:
            raise ContractError("variant_not_allowed")
        if obs.get("sourceRegistryId") not in {None, job["sourceId"]}:
            raise ContractError("source_not_allowed")
        if obs["stock"] not in STOCK:
            raise ContractError("malformed_schema")
        observed = parse_time(obs["observedAt"])
        if observed is None:
            raise ContractError("malformed_schema")
        price = parse_money(obs.get("listedPrice"))
        currency = obs.get("currency")
        if price is not None and not currency:
            raise ContractError("malformed_schema")
        if currency is not None and not isinstance(currency, str):
            raise ContractError("malformed_schema")
        compare_at = parse_money(obs["compareAt"]) if "compareAt" in obs else None
        promo = obs.get("promoClaim")
        if isinstance(promo, float) or isinstance(promo, bool):
            raise ContractError("malformed_schema")
        source_url = obs.get("sourceUrl")
        if source_url is None:
            source_url = approval["sourceUrl"] if approval else None
        elif source_url != approval["sourceUrl"]:
            raise ContractError("source_not_allowed")
        source_updated = obs.get("sourceUpdatedAt")
        if source_updated is not None:
            source_updated = iso(parse_time(source_updated))
        return {
            "sourceId": job["sourceId"],
            "sourceUrl": source_url,
            "offerId": obs["offerId"],
            "variantId": obs["variantId"],
            "observedAt": iso(observed),
            "sourceUpdatedAt": source_updated,
            "currency": currency,
            "listedPrice": price,
            "promoClaim": promo,
            "compareAt": compare_at,
            "stock": obs["stock"],
            "evidenceType": obs.get("evidenceType"),
            "uncertainty": obs.get("uncertainty"),
            "sizeStock": obs.get("sizeStock"),
            "conditions": obs.get("conditions"),
            "provenance": obs.get("provenance"),
            "jobId": job["jobId"],
            "attemptId": job["attemptId"],
            "mode": job["mode"],
        }

    def _validate_failure(self, failure):
        if not isinstance(failure, dict) or set(failure) - FAILURE_FIELDS:
            raise ContractError("malformed_schema")
        if not isinstance(failure.get("variantId"), str) or not isinstance(failure.get("errorCode"), str):
            raise ContractError("malformed_schema")
        if failure.get("observedAt") is not None:
            raise ContractError("malformed_schema")
        if failure["errorCode"] in NO_STOCK_INFERENCE:
            raise ContractError("malformed_schema")
        return {"variantId": failure["variantId"], "errorCode": failure["errorCode"], "observedAt": None}

    def _check_lease(self, job, payload):
        token_ok = job.get("leaseToken") == payload.get("leaseToken") and job.get("fence") == payload.get("fence")
        if token_ok and not self._lease_active(job):
            raise ContractError("lease_expired")
        if not token_ok:
            raise ContractError("late_report")
        if payload.get("idempotencyKey") != job.get("idempotencyKey"):
            raise ContractError("malformed_schema")

    def _gate(self, caller, job):
        approval = self._approval(job["ownerId"], job["sourceId"])
        policy = self._policy(job["ownerId"])
        if approval is None or not approval["enabled"] or approval["revoked"]:
            return {"code": "blocked_consent", "reason": "source_disabled"}
        if policy["paused"]:
            return {"code": "blocked_consent", "reason": "paused"}
        if approval["consentVersion"] != job["consentVersion"]:
            return {"code": "blocked_consent", "reason": "consent_version"}
        if policy["policyVersion"] != job["policyVersion"]:
            return {"code": "blocked_consent", "reason": "policy_version"}
        if job["mode"] == "LIVE":
            if not self.allow_live_jobs:
                return {"code": "blocked_consent", "reason": "live_dispatch_disabled"}
            if not policy["dryRunReviewed"] or not policy["cadence"] or policy["schedulerMode"] != "app":
                return {"code": "blocked_consent", "reason": "live_not_configured"}
        if policy["quotaLimit"] is None:
            return {"code": "blocked_consent", "reason": "quota_not_configured"}
        if self._consumed(job["ownerId"], job["sourceId"]) >= policy["quotaLimit"]:
            return {"code": "blocked_quota", "reason": "quota_exhausted"}
        return None

    def _permit_ok(self, caller, job, claim):
        if caller.revoked or job is None or job["ownerId"] != caller.owner_id:
            return False
        if job.get("leaseToken") != claim.get("leaseToken") or job.get("fence") != claim.get("fence"):
            return False
        if not self._lease_active(job):
            return False
        approval = self._approval(job["ownerId"], job["sourceId"])
        if approval is None or not approval["enabled"] or approval["revoked"]:
            return False
        if approval["consentVersion"] != job["consentVersion"]:
            return False
        policy = self._policy(job["ownerId"])
        if policy["paused"] or policy["policyVersion"] != job["policyVersion"]:
            return False
        return True

    def _lease_active(self, job):
        if job.get("status") != "running" or not job.get("leaseToken") or not job.get("leaseExpires"):
            return False
        expires = parse_time(job["leaseExpires"])
        return expires is not None and expires > self.clock.now()

    def _consumed(self, owner_id, source_id):
        policy = self._policy(owner_id)
        window = policy["quotaWindowSeconds"]
        now = self.clock.now()
        count = 0
        for reservation in self.store.data["reservations"].values():
            if reservation["ownerId"] != owner_id or reservation["sourceId"] != source_id or not reservation["consumed"]:
                continue
            if window is not None:
                started = parse_time(reservation["windowStart"])
                if started is None or (now - started).total_seconds() > window:
                    continue
            count += 1
        return count

    def _new_job(self, caller, approval, policy, mode, offer_id, variant_ids):
        if not isinstance(offer_id, str) or not offer_id:
            raise ContractError("malformed_schema")
        if not isinstance(variant_ids, list) or not variant_ids or not all(isinstance(item, str) and item for item in variant_ids):
            raise ContractError("malformed_schema")
        now = iso(self.clock.now())
        job_id = f"job-{len(self.store.data['jobs']) + 1}"
        job = {
            "jobId": job_id,
            "ownerId": caller.owner_id,
            "sourceId": approval["sourceId"],
            "offerId": offer_id,
            "variantIds": list(variant_ids),
            "mode": mode,
            "status": "queued",
            "reason": None,
            "errorCode": None,
            "consentVersion": approval["consentVersion"],
            "policyVersion": policy["policyVersion"],
            "dueAt": now,
            "attemptCount": 0,
            "attemptId": None,
            "idempotencyKey": None,
            "leaseToken": None,
            "fence": 0,
            "leaseExpires": None,
            "requestedAt": now,
            "attemptedAt": None,
            "startedAt": None,
            "completedAt": None,
            "receivedAt": None,
            "observedAt": None,
            "claimedAt": None,
            "retryEligible": False,
            "failures": [],
            "clockSkewSeconds": None,
        }
        self.store.data["jobs"][job_id] = job
        return job

    def _select_job(self, owner_id, job_id):
        if job_id is not None:
            return self.store.data["jobs"].get(job_id)
        queued = [
            job for job in self.store.data["jobs"].values()
            if job["ownerId"] == owner_id and job["status"] == "queued"
        ]
        if not queued:
            return None
        queued.sort(key=lambda job: (job["dueAt"], job["jobId"]))
        return queued[0]

    def _claim_view(self, job):
        approval = self._approval(job["ownerId"], job["sourceId"])
        return {
            "ok": True,
            "allowed": True,
            "jobId": job["jobId"],
            "attemptId": job["attemptId"],
            "leaseToken": job["leaseToken"],
            "fence": job["fence"],
            "idempotencyKey": job["idempotencyKey"],
            "mode": job["mode"],
            "sourceId": job["sourceId"],
            "sourceUrl": approval["sourceUrl"] if approval else None,
            "offerId": job["offerId"],
            "variantIds": list(job["variantIds"]),
            "claimedAt": job["claimedAt"],
            "leaseExpires": job["leaseExpires"],
            "dueAt": job["dueAt"],
        }

    def _report_result(self, job, alerts):
        return {
            "ok": True,
            "jobId": job["jobId"],
            "status": job["status"],
            "observedAt": job["observedAt"],
            "receivedAt": job["receivedAt"],
            "attemptedAt": job["attemptedAt"],
            "startedAt": job["startedAt"],
            "completedAt": job["completedAt"],
            "alerts": alerts,
            "retryEligible": job["retryEligible"],
        }

    def _public_job(self, job):
        hidden = {"ownerId", "leaseToken"}
        public = {key: copy.deepcopy(value) for key, value in job.items() if key not in hidden}
        public["freshness"] = "unknown"
        if job.get("observedAt"):
            public["freshness"] = self._evidence_state(job["ownerId"], job["observedAt"])
            public["observedAtPacific"] = format_pacific(parse_time(job["observedAt"]))
        return public

    def _freshness_row(self, owner_id, good):
        observed = parse_time(good.get("observedAt")) if good else None
        label = self._evidence_state(owner_id, good.get("observedAt")) if good else "unknown"
        return {
            "label": label,
            "observedAt": good.get("observedAt") if good else None,
            "observedAtPacific": format_pacific(observed) if observed else None,
            "receivedAt": good.get("receivedAt") if good else None,
            "listedPrice": good.get("listedPrice") if good else None,
            "compareAt": good.get("compareAt") if good else None,
            "stock": good.get("stock") if good else None,
            "currency": good.get("currency") if good else None,
            "variantId": good.get("variantId") if good else None,
            "offerId": good.get("offerId") if good else None,
            "sourceId": good.get("sourceId") if good else None,
        }

    def _public_policy(self, owner_id):
        policy = self._policy(owner_id)
        approved = any(
            row["ownerId"] == owner_id and row["enabled"] and not row["revoked"]
            for row in self.store.data["approvals"].values()
        )
        return {
            "sourceApproved": approved,
            "dryRunReviewed": policy["dryRunReviewed"],
            "cadence": policy["cadence"],
            "threshold": None,
            "schedulerMode": policy["schedulerMode"],
            "notificationsEnabled": policy["notificationsEnabled"],
        }

    def _dispatch_allowed(self, row):
        rule = self._rule(row["ownerId"], row["ruleId"])
        if rule is None or not rule["enabled"] or not rule["destination"]:
            return False
        if rule["destination"] != row["destination"]:
            return False
        approval = self._approval(row["ownerId"], row["sourceId"])
        if approval is None or approval["revoked"] or not approval["enabled"]:
            return False
        if self._policy(row["ownerId"])["paused"]:
            return False
        return True

    def _invalidate_queued(self, owner_id, source_id, reason):
        for job in self.store.data["jobs"].values():
            if job["ownerId"] != owner_id or job["status"] != "queued":
                continue
            if source_id is not None and job["sourceId"] != source_id:
                continue
            job["status"] = "blocked_consent"
            job["reason"] = reason
            self._audit("invalidate", job["jobId"], reason, job["ownerId"])

    def _last_good(self, job, record):
        key = self._good_key(job["ownerId"], record["sourceId"], record["offerId"], record["variantId"])
        return self.store.data["last_good"].get(key)

    def _ensure_user(self, owner_id):
        return self.store.data["user_state"].setdefault(owner_id, _blank_user_state())

    def _policy(self, owner_id):
        self._ensure_user(owner_id)
        return self.store.data["policies"].setdefault(owner_id, _blank_policy())

    def _approval(self, owner_id, source_id):
        return self.store.data["approvals"].get(self._approval_key(owner_id, source_id))

    def _rule(self, owner_id, rule_id):
        return self.store.data["rules"].get(self._rule_key(owner_id, rule_id))

    def _approval_key(self, owner_id, source_id):
        return f"{owner_id}|{source_id}"

    def _rule_key(self, owner_id, rule_id):
        return f"{owner_id}|{rule_id}"

    def _good_key(self, owner_id, source_id, offer_id, variant_id):
        return f"{owner_id}|{source_id}|{offer_id}|{variant_id}"

    def _require(self, caller, scope):
        if not isinstance(caller, Caller) or caller.revoked:
            raise ContractError("revoked_auth")
        if scope not in caller.scopes:
            raise ContractError("forbidden_scope")

    def _audit(self, action, subject, result, owner_id=None):
        self.store.data["audit"].append({
            "action": action,
            "subject": subject,
            "result": result,
            "at": iso(self.clock.now()),
            "ownerId": owner_id,
        })

    def _check_optional_int(self, spec, name):
        if name not in spec or spec[name] is None:
            return
        value = spec[name]
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ContractError("malformed_schema")

    def _same_money(self, left, right):
        if left is None or right is None:
            return left is right
        return Decimal(left) == Decimal(right)


def production_service(clock=None):
    """Configured-off service. The live adapter and delivery port both refuse."""
    clock = clock or Clock(datetime.now(timezone.utc))
    return ObservationService(
        Store(),
        clock,
        LiveMuseAdapter(),
        DisabledDelivery(),
        allow_live_jobs=False,
        lease_ttl_seconds=ENGINEERING_LEASE_TTL_SECONDS,
    )

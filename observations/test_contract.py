"""PR6 acceptance tests.

FAKE ADAPTER ONLY. Prices, quotas, cadences, TTLs, and noise windows in this
file are synthetic engineering fixtures. They are not market facts and not
approvals. The live Muse adapter is not called here.

The live-disabled class is the production entry point. It must refuse dispatch.
"""

from __future__ import annotations

import copy
import json
import threading
import unittest
from datetime import datetime, timezone

from observations import LIVE_DISPATCH_ENABLED
from observations.adapters import Clock, DisabledDelivery, FakeDelivery, FakeWorker, LiveMuseAdapter
from observations.model import ContractError, IntegrationDisabled, format_pacific
from observations.service import ENGINEERING_LEASE_TTL_SECONDS, ObservationService, production_service
from observations.store import Store

OWNER = "owner-a"
OTHER = "owner-b"
SOURCE = "fixture-source"
OFFER = "fixture-offer"
VARIANT = "fixture-variant"
URL = "https://fixture.example/item"
# Synthetic fixture instants. 22:00:02Z is 2:00 PM Pacific on this date.
OBSERVED = "2026-11-08T22:00:02Z"
ATTEMPTED = "2026-11-08T22:00:00Z"
STARTED = "2026-11-08T22:00:01Z"
COMPLETED = "2026-11-08T22:00:03Z"
RECEIVED = "2026-11-08T22:00:04Z"
CADENCE = "synthetic-daily-not-approved"
NOISE = 86400
TTL = 3600
QUOTA = 8


def clock_at_received():
    return Clock(datetime(2026, 11, 8, 22, 0, 4, tzinfo=timezone.utc))


def boot(allow_live_jobs=True):
    service = ObservationService(
        Store(),
        clock_at_received(),
        FakeWorker(),
        FakeDelivery(),
        allow_live_jobs=allow_live_jobs,
        lease_ttl_seconds=ENGINEERING_LEASE_TTL_SECONDS,
    )
    user = caller_user()
    worker = caller_worker()
    system = caller_system()
    return service, user, worker, system


def caller_user(owner=OWNER, revoked=False):
    from observations.model import Caller
    return Caller(owner, frozenset({"user:configure"}), revoked)


def caller_worker(owner=OWNER, revoked=False):
    from observations.model import Caller
    return Caller(owner, frozenset({"jobs:claim", "jobs:report", "observations:append"}), revoked)


def caller_system():
    from observations.model import Caller
    return Caller("system", frozenset({"system:recover"}))


def approve(service, user, enabled=True, url=URL):
    return service.register_source(user, {
        "source_id": SOURCE,
        "source_url": url,
        "fields": ["listedPrice", "stock"],
        "consent_version": "consent-v1",
        "enabled": enabled,
        "image_rights": "cleared",
    })


def configure(service, user, **overrides):
    spec = {
        "quota_limit": QUOTA,
        "freshness_ttl_seconds": TTL,
        "max_attempts": 2,
        "notifications_enabled": False,
    }
    spec.update(overrides)
    return service.set_policy(user, spec)


def observation(price="80.00", currency="USD", stock="unknown", promo=None, compare=None, variant=VARIANT, observed=OBSERVED):
    body = {
        "sourceRegistryId": SOURCE,
        "offerId": OFFER,
        "variantId": variant,
        "observedAt": observed,
        "sourceUpdatedAt": None,
        "currency": currency,
        "listedPrice": price,
        "promoClaim": promo,
        "stock": stock,
        "evidenceType": "synthetic_fixture",
    }
    if compare is not None:
        body["compareAt"] = compare
    return body


def envelope(claim, status, observations=None, failures=None, error=None, observed=None):
    return {
        "jobId": claim["jobId"],
        "attemptId": claim["attemptId"],
        "idempotencyKey": claim["idempotencyKey"],
        "leaseToken": claim["leaseToken"],
        "fence": claim["fence"],
        "mode": claim["mode"],
        "status": status,
        "attemptedAt": ATTEMPTED,
        "startedAt": STARTED,
        "completedAt": COMPLETED,
        "observedAt": observed,
        "errorCode": error,
        "observations": observations or [],
        "failures": failures or [],
    }


def succeed(claim, price="80.00", currency="USD", stock="unknown", promo=None, compare=None, observed=OBSERVED):
    body = envelope(
        claim,
        "succeeded",
        [observation(price, currency, stock, promo, compare, observed=observed)],
        observed=observed,
    )
    body.pop("errorCode")
    return body


def fail(claim, error):
    return envelope(claim, "failed", error=error, observed=None)


def quote(service, user, mode="DRY_RUN"):
    if mode == "DRY_RUN":
        return service.request_dry_run(user, SOURCE, OFFER, [VARIANT])
    return service.request_live(user, SOURCE, OFFER, [VARIANT])


def run_job(service, user, worker, mode="DRY_RUN", price="80.00", currency="USD", stock="unknown", promo=None, compare=None, observed=OBSERVED):
    created = quote(service, user, mode)
    if not created.get("ok"):
        return created, None
    claimed = service.claim(worker, created["jobId"])
    result = service.report(worker, succeed(claimed, price, currency, stock, promo, compare, observed))
    return result, claimed


def arm_live(service, user, worker, notifications=False, quota=QUOTA, max_attempts=2):
    """Fixture source plus one reviewed dry run. The dry run does not publish last-good facts."""
    approval = approve(service, user)
    configure(
        service,
        user,
        quota_limit=quota,
        max_attempts=max_attempts,
        notifications_enabled=notifications,
        cadence=CADENCE,
        scheduler_mode="app",
    )
    result, _claimed = run_job(service, user, worker, "DRY_RUN", "80.00", stock="unknown")
    if result.get("status") != "succeeded":
        raise AssertionError(result)
    service.mark_dry_run_reviewed(user)
    return approval


class StoppingWorker:
    def __init__(self, service, user):
        self.service = service
        self.user = user
        self.source_requests = 0

    def collect(self, claim, permit):
        if not permit():
            return FakeWorker.stopped(claim)
        self.source_requests += 1
        self.service.revoke_source(self.user, SOURCE)
        if permit():
            self.source_requests += 1
        return FakeWorker.stopped(claim)


class TestFakeAdapterContract(unittest.TestCase):
    """FAKE ADAPTER ONLY. Live Muse is not integrated in this class."""

    def test_module_default_is_disabled(self):
        self.assertFalse(LIVE_DISPATCH_ENABLED)
        self.assertEqual(ENGINEERING_LEASE_TTL_SECONDS, 60)

    def test_unconfigured_policy_matches_fixture(self):
        service, user, _worker, _system = boot()
        policy = service.audit(user)["policy"]
        self.assertEqual(policy, {
            "sourceApproved": False,
            "dryRunReviewed": False,
            "cadence": None,
            "threshold": None,
            "schedulerMode": None,
            "notificationsEnabled": False,
        })
        self.assertEqual(service.audit(user)["freshness"], [])

    def test_over_quota_blocks_before_source_call(self):
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user, quota_limit=0)
        created = quote(service, user)
        self.assertTrue(created["ok"])
        result = service.execute(worker, created["jobId"])
        self.assertEqual(result["code"], "blocked_quota")
        self.assertEqual(service.worker.source_requests, 0)
        self.assertEqual(service.store.data["reservations"], {})
        self.assertEqual(service.store.data["jobs"][created["jobId"]]["status"], "blocked_quota")

    def test_second_job_cannot_oversubscribe_quota(self):
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user, quota_limit=1)
        first = quote(service, user)["jobId"]
        service.worker.reports[first] = {
            "status": "succeeded",
            "attemptedAt": ATTEMPTED,
            "startedAt": STARTED,
            "completedAt": COMPLETED,
            "observedAt": OBSERVED,
            "observations": [observation()],
            "failures": [],
        }
        done = service.execute(worker, first)
        self.assertEqual(done["status"], "succeeded")
        second = quote(service, user)["jobId"]
        blocked = service.execute(worker, second)
        self.assertEqual(blocked["code"], "blocked_quota")
        self.assertEqual(service.worker.source_requests, 1)
        self.assertEqual(len(service.store.data["reservations"]), 1)

    def test_concurrent_claims_reserve_once(self):
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user)
        job_id = quote(service, user)["jobId"]
        barrier = threading.Barrier(2)
        results = []
        errors = []

        def once():
            barrier.wait()
            try:
                results.append(service.claim(worker, job_id))
            except Exception as exc:
                errors.append(exc)

        threads = [threading.Thread(target=once) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(5)
            self.assertFalse(thread.is_alive())
        self.assertEqual(errors, [])
        allowed = [row for row in results if row.get("allowed")]
        self.assertEqual(len(allowed), 1)
        self.assertEqual(len(service.store.data["reservations"]), 1)
        self.assertNotIn("ownerId", allowed[0])
        self.assertEqual(allowed[0]["sourceUrl"], URL)

    def test_duplicate_wake_and_wake_shape(self):
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user)
        job_id = quote(service, user)["jobId"]
        with self.assertRaises(ContractError) as caught:
            service.wake(worker, {"jobId": job_id, "sourceUrl": "https://evil.example/item"})
        self.assertEqual(caught.exception.code, "wake_shape")
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "queued")
        self.assertEqual(service.store.data["reservations"], {})
        first = service.wake(worker, {"jobId": job_id})
        second = service.wake(worker, {"jobId": job_id})
        self.assertTrue(first["allowed"])
        self.assertEqual(second["code"], "already_leased")
        self.assertEqual(len(service.store.data["reservations"]), 1)
        self.assertEqual(service.claim_eligible_job(worker, job_id)["code"], "already_leased")

    def test_same_report_retry_and_conflicting_payload(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        rule(service, user)
        _baseline, _claim = run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        created = quote(service, user, "LIVE")
        claimed = service.claim(worker, created["jobId"])
        payload = succeed(claimed, "30.00", stock="in_stock")
        first = service.report(worker, payload)
        second = service.report(worker, payload)
        self.assertEqual(first, second)
        self.assertEqual(len(service.store.data["outbox"]), 1)
        conflict = copy.deepcopy(payload)
        conflict["observations"][0]["listedPrice"] = "31.00"
        before = service.store.snapshot()
        with self.assertRaises(ContractError) as caught:
            service.report(worker, conflict)
        self.assertEqual(caught.exception.code, "conflicting_payload")
        self.assertEqual(service.store.snapshot(), before)

    def test_concurrent_reports_create_one_outbox(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        rule(service, user)
        created = quote(service, user, "LIVE")
        claimed = service.claim(worker, created["jobId"])
        payload = succeed(claimed, "30.00", stock="in_stock")
        barrier = threading.Barrier(2)
        results = []
        errors = []

        def once():
            barrier.wait()
            try:
                results.append(service.report(worker, payload))
            except Exception as exc:
                errors.append(exc)

        threads = [threading.Thread(target=once) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(5)
            self.assertFalse(thread.is_alive())
        self.assertEqual(errors, [])
        self.assertEqual(len(results), 2)
        self.assertEqual(results[0], results[1])
        self.assertEqual(len(service.store.data["outbox"]), 1)
        prices = [row["listedPrice"] for row in service.store.data["observations"].values()]
        self.assertEqual(prices.count("30.00"), 1)

    def test_wrong_owner_revoked_auth_and_malformed_schema_do_not_mutate(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        created = quote(service, user, "LIVE")
        job_id = created["jobId"]
        outsider = caller_worker(OTHER)
        before = service.store.snapshot()
        with self.assertRaises(ContractError) as caught:
            service.claim(outsider, job_id)
        self.assertEqual(caught.exception.code, "wrong_owner")
        self.assertEqual(service.store.snapshot(), before)
        revoked = caller_worker(revoked=True)
        with self.assertRaises(ContractError) as caught:
            service.claim(revoked, job_id)
        self.assertEqual(caught.exception.code, "revoked_auth")
        self.assertEqual(service.store.snapshot(), before)
        claimed = service.claim(worker, job_id)
        bad = succeed(claimed, "30.00")
        bad["observations"][0]["stock"] = "maybe"
        before = service.store.snapshot()
        with self.assertRaises(ContractError) as caught:
            service.report(worker, bad)
        self.assertEqual(caught.exception.code, "malformed_schema")
        self.assertEqual(service.store.snapshot(), before)
        priced = succeed(claimed, "30.00")
        priced["observations"][0]["listedPrice"] = 30.5
        with self.assertRaises(ContractError) as caught:
            service.report(worker, priced)
        self.assertEqual(caught.exception.code, "malformed_schema")
        self.assertEqual(service.store.snapshot(), before)
        owned = succeed(claimed, "30.00")
        owned["ownerId"] = OWNER
        with self.assertRaises(ContractError) as caught:
            service.report(worker, owned)
        self.assertEqual(caught.exception.code, "forbidden_field")
        self.assertEqual(service.store.snapshot(), before)
        alternate = succeed(claimed, "30.00")
        alternate["observations"][0]["sourceUrl"] = "https://other.example/item"
        with self.assertRaises(ContractError) as caught:
            service.report(worker, alternate)
        self.assertEqual(caught.exception.code, "source_not_allowed")
        self.assertEqual(service.store.snapshot(), before)
        self.assertEqual(service.store.data["observations"], {})
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "running")

    def test_worker_cannot_change_policy_or_user_state(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        service.store.data["user_state"][OWNER]["saved"].append("cottonon-blue-top")
        service.store.data["user_state"][OWNER]["feedback"]["cottonon-blue-top"] = {"fit": "right"}
        before_state = copy.deepcopy(service.store.data["user_state"])
        before_policy = copy.deepcopy(service.store.data["policies"])
        with self.assertRaises(ContractError) as caught:
            service.set_policy(worker, {"cadence": "hourly"})
        self.assertEqual(caught.exception.code, "forbidden_scope")
        self.assertEqual(service.store.data["policies"], before_policy)
        _result, _claimed = run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        smuggled = {"closet": ["cottonon-blue-top"], "jobId": "job-x"}
        with self.assertRaises(ContractError) as caught:
            service.report(worker, smuggled)
        self.assertEqual(caught.exception.code, "forbidden_field")
        self.assertEqual(service.store.data["user_state"], before_state)
        self.assertEqual(service._approval(OWNER, SOURCE)["imageRights"], "unknown")

    def test_disabled_source_and_revocation_stop_work(self):
        service, user, worker, _system = boot()
        approve(service, user, enabled=False)
        configure(service, user)
        blocked = quote(service, user)
        self.assertEqual(blocked["code"], "blocked_consent")
        self.assertEqual(service.store.data["jobs"], {})
        self.assertEqual(service.worker.source_requests, 0)
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user)
        service.worker = StoppingWorker(service, user)
        created = quote(service, user)
        result = service.execute(worker, created["jobId"])
        self.assertEqual(result["status"], "cancelled")
        self.assertEqual(result["observedAt"], None)
        self.assertEqual(service.worker.source_requests, 1)
        self.assertEqual(service.store.data["jobs"][created["jobId"]]["errorCode"], "consent_withdrawn")
        self.assertEqual(service.store.data["outbox"], {})
        self.assertEqual(service.store.data["last_good"], {})

    def test_running_worker_cannot_append_after_revoke(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        created = quote(service, user, "LIVE")
        claimed = service.claim(worker, created["jobId"])
        before = copy.deepcopy(service.store.data["last_good"])
        service.revoke_source(user, SOURCE)
        self.assertFalse(service.permit_request(worker, claimed))
        with self.assertRaises(ContractError) as caught:
            service.report(worker, succeed(claimed, "30.00", stock="in_stock"))
        self.assertEqual(caught.exception.code, "blocked_consent")
        self.assertEqual(service.store.data["last_good"], before)
        stopped = service.report(worker, fail(claimed, "consent_withdrawn"))
        self.assertEqual(stopped["status"], "failed")
        self.assertIsNone(stopped["observedAt"])
        self.assertEqual(service.store.data["last_good"], before)

    def test_expired_lease_late_report_and_bounded_recovery(self):
        service, user, worker, system = boot()
        approve(service, user)
        configure(service, user, quota_limit=1, max_attempts=2, freshness_ttl_seconds=TTL)
        job_id = quote(service, user)["jobId"]
        claimed = service.claim(worker, job_id)
        service.clock.advance(61)
        before_good = copy.deepcopy(service.store.data["last_good"])
        with self.assertRaises(ContractError) as caught:
            service.report(worker, fail(claimed, "timeout"))
        self.assertEqual(caught.exception.code, "lease_expired")
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "running")
        self.assertEqual(service.store.data["last_good"], before_good)
        with self.assertRaises(ContractError) as caught:
            service.recover_expired(worker)
        self.assertEqual(caught.exception.code, "forbidden_scope")
        self.assertEqual(service.store.data["jobs"][job_id]["fence"], 1)
        recovered = service.recover_expired(system)
        self.assertEqual(recovered["recovered"][0]["outcome"], "requeued")
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "queued")
        with self.assertRaises(ContractError) as caught:
            service.report(worker, fail(claimed, "timeout"))
        self.assertEqual(caught.exception.code, "late_report")
        again = service.claim(worker, job_id)
        self.assertEqual(again["code"], "blocked_quota")
        self.assertEqual(len(service.store.data["reservations"]), 1)
        self.assertEqual(service.worker.source_requests, 0)

    def test_abandoned_lease_does_not_loop(self):
        service, user, worker, system = boot()
        approve(service, user)
        configure(service, user, max_attempts=1)
        job_id = quote(service, user)["jobId"]
        service.claim(worker, job_id)
        service.clock.advance(61)
        service.recover_expired(system)
        job = service.store.data["jobs"][job_id]
        self.assertEqual(job["status"], "failed")
        self.assertEqual(job["errorCode"], "lease_abandoned")
        self.assertFalse(job["retryEligible"])
        self.assertIsNone(job["observedAt"])
        again = service.recover_expired(system)
        self.assertEqual(again["recovered"], [])
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "failed")

    def test_success_and_failure_timestamps_and_pacific_label(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        result, claimed = run_job(service, user, worker, "LIVE", "50.00", stock="in_stock")
        self.assertEqual(result["attemptedAt"], ATTEMPTED)
        self.assertEqual(result["startedAt"], STARTED)
        self.assertEqual(result["completedAt"], COMPLETED)
        self.assertEqual(result["observedAt"], OBSERVED)
        self.assertEqual(result["receivedAt"], RECEIVED)
        self.assertNotEqual(result["receivedAt"], result["observedAt"])
        self.assertNotEqual(result["attemptedAt"], result["completedAt"])
        view = service.audit(user)
        row = next(item for item in view["freshness"] if item["listedPrice"] == "50.00")
        self.assertEqual(row["label"], "fresh")
        self.assertEqual(row["observedAtPacific"], "Nov 8, 2026, 2:00 PM Pacific")
        self.assertEqual(format_pacific(datetime(2026, 11, 8, 22, 0, 2, tzinfo=timezone.utc)), row["observedAtPacific"])
        self.assertNotEqual(row["receivedAt"], row["observedAt"])
        blob = json.dumps(view)
        self.assertNotIn(claimed["leaseToken"], blob)
        self.assertNotIn("ownerId", blob)

    def test_stale_stock_and_failed_refresh_keep_last_good(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "50.00", stock="in_stock")
        original = copy.deepcopy(next(iter(service.store.data["last_good"].values())))
        service.clock.advance(3601)
        stale = service.audit(user)["freshness"][0]
        self.assertEqual(stale["label"], "stale")
        self.assertEqual(stale["listedPrice"], "50.00")
        self.assertEqual(stale["stock"], "in_stock")
        self.assertEqual(stale["observedAt"], original["observedAt"])
        created = quote(service, user, "LIVE")
        claimed = service.claim(worker, created["jobId"])
        failed = service.report(worker, fail(claimed, "timeout"))
        self.assertEqual(failed["status"], "failed")
        self.assertIsNone(failed["observedAt"])
        self.assertNotEqual(failed["receivedAt"], None)
        self.assertNotEqual(failed["receivedAt"], original["observedAt"])
        kept = next(iter(service.store.data["last_good"].values()))
        self.assertEqual(kept["listedPrice"], original["listedPrice"])
        self.assertEqual(kept["stock"], original["stock"])
        self.assertEqual(kept["observedAt"], original["observedAt"])
        self.assertEqual(service.audit(user)["freshness"][0]["label"], "stale")
        self.assertEqual(len(service.store.data["observations"]), 1)

    def test_partial_fetch_keeps_only_verified_observations(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        created = quote(service, user, "LIVE")
        claimed = service.claim(worker, created["jobId"])
        payload = envelope(
            claimed,
            "partial",
            [observation("50.00", stock="in_stock")],
            [{"variantId": "fixture-variant-missing", "errorCode": "unavailable", "observedAt": None}],
            error="partial_source",
            observed=OBSERVED,
        )
        result = service.report(worker, payload)
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["observedAt"], OBSERVED)
        self.assertEqual(len(service.store.data["observations"]), 1)
        stored = next(iter(service.store.data["observations"].values()))
        self.assertEqual(stored["variantId"], VARIANT)
        self.assertNotEqual(stored["stock"], "out_of_stock")
        self.assertEqual(service.store.data["jobs"][created["jobId"]]["failures"][0]["observedAt"], None)
        created_again = quote(service, user, "LIVE")
        claimed_again = service.claim(worker, created_again["jobId"])
        invented = envelope(claimed_again, "failed", error="out_of_stock", observed=None)
        before = service.store.snapshot()
        with self.assertRaises(ContractError) as caught:
            service.report_job(worker, invented)
        self.assertEqual(caught.exception.code, "malformed_schema")
        self.assertEqual(service.store.snapshot(), before)

    def test_total_failure_does_not_invent_observed_time_or_stock(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "50.00", stock="in_stock")
        before = copy.deepcopy(service.store.data["last_good"])
        created = quote(service, user, "LIVE")
        claimed = service.claim(worker, created["jobId"])
        result = service.report(worker, fail(claimed, "timeout"))
        self.assertIsNone(result["observedAt"])
        self.assertNotEqual(result["attemptedAt"], result["receivedAt"])
        self.assertEqual(service.store.data["last_good"], before)
        self.assertTrue(all(row["stock"] != "out_of_stock" for row in service.store.data["observations"].values()))

    def test_source_block_rate_limit_and_auth_failure_do_not_retry(self):
        for error in ("source_blocked", "rate_limited", "auth_failed"):
            service, user, worker, _system = boot()
            approve(service, user)
            configure(service, user)
            job_id = quote(service, user)["jobId"]
            service.worker.reports[job_id] = {
                "status": "failed",
                "attemptedAt": ATTEMPTED,
                "startedAt": STARTED,
                "completedAt": COMPLETED,
                "observedAt": None,
                "errorCode": error,
                "observations": [],
                "failures": [],
            }
            result = service.execute(worker, job_id)
            self.assertEqual(result["status"], "failed")
            self.assertIsNone(result["observedAt"])
            self.assertFalse(result["retryEligible"])
            self.assertEqual(service.worker.source_requests, 1)
            again = service.execute(worker, job_id)
            self.assertEqual(again["code"], "failed")
            self.assertEqual(service.worker.source_requests, 1)
            self.assertEqual(service.store.data["jobs"][job_id]["status"], "failed")

    def test_dry_run_crossing_sends_nothing(self):
        service, user, worker, system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        rule(service, user)
        before = copy.deepcopy(service.store.data["last_good"])
        result, _claimed = run_job(service, user, worker, "DRY_RUN", "30.00", stock="in_stock")
        self.assertEqual(result["status"], "succeeded")
        alerts = [row for row in service.store.data["hypotheticals"] if row["kind"] == "alert"]
        self.assertEqual(len(alerts), 1)
        self.assertFalse(alerts[0]["delivered"])
        self.assertEqual(alerts[0]["baselineListedPrice"], "80.00")
        self.assertEqual(service.store.data["outbox"], {})
        self.assertEqual(service.store.data["noise"], {})
        self.assertEqual(service.store.data["last_good"], before)
        dispatched = service.dispatch(system)
        self.assertEqual(service.delivery.calls, [])
        self.assertEqual(dispatched["results"], [])

    def test_null_threshold_disables_delivery(self):
        service, user, worker, system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        stored = rule(service, user, threshold=None, enabled=True)
        self.assertFalse(stored["enabled"])
        self.assertIsNone(stored["threshold"])
        run_job(service, user, worker, "LIVE", "30.00", stock="in_stock")
        self.assertEqual(service.store.data["outbox"], {})
        self.assertEqual([row for row in service.store.data["hypotheticals"] if row["kind"] == "alert"], [])
        service.dispatch(system)
        self.assertEqual(service.delivery.calls, [])

    def test_currency_promo_and_compare_at_do_not_alert(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "80.00", stock="in_stock", compare="10.00")
        rule(service, user, threshold="40.00", currency="USD")
        run_job(service, user, worker, "LIVE", "70.00", stock="in_stock", compare="20.00")
        self.assertIn("not_a_new_crossing", reasons(service))
        run_job(service, user, worker, "LIVE", "30.00", currency="EUR", stock="in_stock", observed="2026-11-08T22:00:03Z")
        self.assertIn("currency_mismatch", reasons(service))
        run_job(service, user, worker, "LIVE", None, currency=None, stock="unknown", promo="synthetic 20 percent", observed="2026-11-08T22:00:04Z")
        self.assertIn("unknown_price", reasons(service))
        promo_rows = [row for row in service.store.data["observations"].values() if row["promoClaim"]]
        self.assertTrue(promo_rows)
        self.assertIsNone(promo_rows[-1]["listedPrice"])
        self.assertEqual(service.store.data["outbox"], {})
        self.assertEqual(service.delivery.calls, [])

    def test_noise_window_survives_rule_version_change(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker, quota=8)
        run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
        rule(service, user, noise=NOISE)
        run_job(service, user, worker, "LIVE", "30.00", stock="in_stock", observed="2026-11-08T22:00:02Z")
        self.assertEqual(len(service.store.data["outbox"]), 1)
        run_job(service, user, worker, "LIVE", "70.00", stock="in_stock", observed="2026-11-08T22:00:03Z")
        self.assertIn("not_a_new_crossing", reasons(service))
        revised = rule(service, user, noise=NOISE + 1)
        self.assertEqual(revised["version"], 2)
        run_job(service, user, worker, "LIVE", "20.00", stock="in_stock", observed="2026-11-08T22:00:04Z")
        self.assertIn("noise_window", reasons(service))
        self.assertEqual(len(service.store.data["outbox"]), 1)
        self.assertEqual(next(iter(service.store.data["outbox"].values()))["ruleVersion"], 1)
        self.assertEqual(list(service.store.data["noise"]), [f"{OWNER}|rule-1|{VARIANT}|{OFFER}"])
        service.dispatch(caller_system())
        self.assertEqual(service.delivery.calls, [])

    def test_outbox_unknown_receipt_is_reconciled_not_resent(self):
        service, user, worker, system = boot()
        outbox_id = pending_outbox(service, user, worker)
        service.delivery.next_result = "unknown"
        first = service.dispatch(system, outbox_id)
        self.assertEqual(first["results"][0]["status"], "unknown")
        self.assertEqual(len(service.delivery.calls), 1)
        second = service.dispatch(system, outbox_id)
        self.assertEqual(second["results"][0]["status"], "unknown")
        self.assertEqual(len(service.delivery.calls), 1)
        held = service.reconcile(system, outbox_id, None)
        self.assertEqual(held["status"], "unknown")
        self.assertEqual(len(service.delivery.calls), 1)
        settled = service.reconcile(system, outbox_id, "provider-receipt-1")
        self.assertEqual(settled["status"], "sent")
        self.assertEqual(settled["receipt"], "provider-receipt-1")
        self.assertEqual(len(service.delivery.calls), 1)
        self.assertFalse(settled["purchase"])

    def test_pause_and_destination_removal_cancel_before_send(self):
        service, user, worker, system = boot()
        outbox_id = pending_outbox(service, user, worker)
        service.pause(user, True)
        paused = service.dispatch(system, outbox_id)
        self.assertEqual(paused["results"][0]["status"], "cancelled")
        self.assertEqual(service.delivery.calls, [])
        service, user, worker, system = boot()
        outbox_id = pending_outbox(service, user, worker)
        service.set_alert_rule(user, {
            "rule_id": "rule-1",
            "offer_id": OFFER,
            "variant_id": VARIANT,
            "currency": "USD",
            "threshold": "40.00",
            "destination": None,
            "enabled": False,
            "noise_window_seconds": NOISE,
        })
        removed = service.dispatch(system, outbox_id)
        self.assertEqual(removed["results"][0]["status"], "cancelled")
        self.assertEqual(service.delivery.calls, [])

    def test_pause_blocks_claim_without_reserving_quota(self):
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user)
        job_id = quote(service, user)["jobId"]
        service.pause(user, True)
        blocked = service.execute(worker, job_id)
        self.assertEqual(blocked["code"], "blocked_consent")
        self.assertEqual(blocked["reason"], "paused")
        self.assertEqual(service.store.data["reservations"], {})
        self.assertEqual(service.worker.source_requests, 0)
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "queued")
        service.pause(user, False)
        claimed = service.claim(worker, job_id)
        self.assertTrue(claimed["allowed"])

    def test_unsafe_source_urls_are_rejected(self):
        service, user, _worker, _system = boot()
        for url in (
            "https://user:pass@fixture.example/item",
            "http://fixture.example/item",
            "https://127.0.0.1/item",
            "https://10.1.1.1/item",
            "https://[::1]/item",
        ):
            with self.assertRaises(ContractError) as caught:
                approve(service, user, url=url)
            self.assertEqual(caught.exception.code, "source_url")
        self.assertEqual(service.store.data["approvals"], {})

    def test_scheduler_modes_are_exclusive_and_not_started(self):
        service, user, worker, _system = boot()
        with self.assertRaises(ContractError) as caught:
            service.set_policy(user, {"schedulerModes": ["app", "routine"], "quota_limit": 1})
        self.assertEqual(caught.exception.code, "scheduler_mode")
        approve(service, user)
        configure(service, user, scheduler_mode="routine", cadence=CADENCE)
        run_job(service, user, worker, "DRY_RUN", "80.00")
        service.mark_dry_run_reviewed(user)
        live = service.request_live(user, SOURCE, OFFER, [VARIANT])
        self.assertEqual(live["code"], "scheduler_mode_excludes_app")
        self.assertFalse(any(job["mode"] == "LIVE" for job in service.store.data["jobs"].values()))
        self.assertNotIn("schedules", service.store.data)
        self.assertNotIn("routines", service.store.data)

    def test_live_request_requires_cadence_after_a_dry_run(self):
        service, user, worker, _system = boot()
        approve(service, user)
        configure(service, user, scheduler_mode="app")
        run_job(service, user, worker, "DRY_RUN", "80.00")
        service.mark_dry_run_reviewed(user)
        live = service.request_live(user, SOURCE, OFFER, [VARIANT])
        self.assertEqual(live["reason"], "cadence_required")
        self.assertFalse(any(job["mode"] == "LIVE" for job in service.store.data["jobs"].values()))

    def test_snapshot_round_trip_keeps_last_good_facts(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "50.00", stock="in_stock")
        raw = json.dumps(service.store.snapshot())
        service.store.data["last_good"].clear()
        service.store.restore(json.loads(raw))
        kept = next(iter(service.store.data["last_good"].values()))
        self.assertEqual(kept["listedPrice"], "50.00")
        self.assertEqual(kept["stock"], "in_stock")
        self.assertNotIn("secret", raw.lower())
        self.assertNotIn("webhook", raw.lower())

    def test_audit_hides_another_owners_facts(self):
        service, user, worker, _system = boot()
        arm_live(service, user, worker)
        run_job(service, user, worker, "LIVE", "50.00", stock="in_stock")
        other = caller_user(OTHER)
        view = service.audit(other)
        self.assertEqual(view["freshness"], [])
        self.assertEqual(view["jobs"], [])
        self.assertEqual(view["outbox"], [])


def rule(service, user, threshold="40.00", currency="USD", destination="in-app", enabled=True, noise=NOISE):
    return service.set_alert_rule(user, {
        "rule_id": "rule-1",
        "offer_id": OFFER,
        "variant_id": VARIANT,
        "currency": currency,
        "threshold": threshold,
        "destination": destination,
        "enabled": enabled,
        "noise_window_seconds": noise,
    })


def reasons(service):
    return [row["reason"] for row in service.store.data["suppressions"]]


def pending_outbox(service, user, worker):
    arm_live(service, user, worker, notifications=True)
    run_job(service, user, worker, "LIVE", "80.00", stock="in_stock")
    rule(service, user)
    crossing, _claimed = run_job(service, user, worker, "LIVE", "30.00", stock="in_stock", observed="2026-11-08T22:00:03Z")
    if crossing.get("alerts") != 1:
        raise AssertionError(crossing)
    return next(iter(service.store.data["outbox"]))


class TestLiveDispatchDisabled(unittest.TestCase):
    """LIVE INTEGRATION: not run. production_service must refuse real dispatch."""

    def test_production_service_refuses_live_work(self):
        service = production_service(clock_at_received())
        user = caller_user()
        worker = caller_worker()
        system = caller_system()
        self.assertFalse(LIVE_DISPATCH_ENABLED)
        self.assertFalse(service.allow_live_jobs)
        self.assertIsInstance(service.worker, LiveMuseAdapter)
        self.assertIsInstance(service.delivery, DisabledDelivery)
        refused = service.request_live(user, SOURCE, OFFER, [VARIANT])
        self.assertEqual(refused, {"ok": False, "code": "live_dispatch_disabled"})
        self.assertEqual(service.store.data["jobs"], {})
        self.assertEqual(service.worker.source_requests, 0)
        with self.assertRaises(IntegrationDisabled) as caught:
            service.worker.collect({}, lambda: True)
        self.assertEqual(caught.exception.code, "live_dispatch_disabled")
        dispatched = service.dispatch(system)
        self.assertEqual(dispatched["code"], "live_dispatch_disabled")
        self.assertEqual(service.delivery.calls, [])
        with self.assertRaises(IntegrationDisabled):
            service.delivery.send("outbox-x", "key")
        approve(service, user)
        configure(service, user, quota_limit=1)
        created = service.request_dry_run(user, SOURCE, OFFER, [VARIANT])
        self.assertTrue(created["ok"])
        with self.assertRaises(IntegrationDisabled):
            service.execute(worker, created["jobId"])
        self.assertEqual(service.worker.source_requests, 0)
        self.assertEqual(service.store.data["observations"], {})
        self.assertEqual(service.delivery.calls, [])


if __name__ == "__main__":
    unittest.main()

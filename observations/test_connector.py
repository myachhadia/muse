"""HTTP checks for the local MCP connector.

FAKE ADAPTER for the job round trip. The production wiring test uses
production_service and must not call the live Muse adapter. No public bind,
tunnel, or webhook is started.
"""

from __future__ import annotations

import json
import threading
import unittest
from datetime import datetime, timezone
from http.client import HTTPConnection

from observations import LIVE_DISPATCH_ENABLED
from observations.adapters import Clock, DisabledDelivery, FakeDelivery, FakeWorker, LiveMuseAdapter
from observations.connector import MAX_BODY_BYTES, TOOL_NAMES, Connector
from observations.model import Caller, ContractError
from observations.service import ObservationService, production_service
from observations.store import Store

TOKEN = "synthetic-connector-token"
OWNER = "owner-a"
URL = "https://fixture.example/item"


def service_with_job():
    clock = Clock(datetime(2026, 11, 8, 22, 0, 4, tzinfo=timezone.utc))
    service = ObservationService(Store(), clock, FakeWorker(), FakeDelivery(), allow_live_jobs=False)
    user = Caller(OWNER, frozenset({"user:configure"}))
    service.register_source(user, {
        "source_id": "fixture-source",
        "source_url": URL,
        "fields": ["listedPrice", "stock"],
        "consent_version": "consent-v1",
        "enabled": True,
    })
    service.set_policy(user, {"quota_limit": 2, "freshness_ttl_seconds": 3600, "max_attempts": 1})
    created = service.request_dry_run(user, "fixture-source", "fixture-offer", ["fixture-variant"])
    service.store.data["user_state"][OWNER]["saved"].append("cottonon-blue-top")
    return service, created["jobId"]


class TestConnector(unittest.TestCase):
    def test_localhost_only_and_live_dispatch_stays_off(self):
        self.assertFalse(LIVE_DISPATCH_ENABLED)
        connector = Connector(TOKEN, OWNER, production_service())
        self.assertFalse(connector.service.allow_live_jobs)
        self.assertIsInstance(connector.service.worker, LiveMuseAdapter)
        self.assertIsInstance(connector.service.delivery, DisabledDelivery)
        with self.assertRaises(ContractError) as caught:
            connector.listen("0.0.0.0", 8765)
        self.assertEqual(caught.exception.code, "public_bind_disabled")

    def test_missing_and_wrong_bearer_hide_the_tools(self):
        connector = Connector(TOKEN, OWNER, production_service())
        for token in (None, "wrong-token"):
            status, body = post(connector, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, token=token)
            self.assertEqual(status, 401)
            self.assertNotIn(b"claim_eligible_job", body)
            self.assertNotIn(TOKEN.encode(), body)

    def test_initialize_lists_only_the_two_worker_tools(self):
        connector = Connector(TOKEN, OWNER, production_service())
        status, body = post(connector, {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}},
        })
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["result"]["protocolVersion"], "2025-03-26")
        status, body = post(connector, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        names = [tool["name"] for tool in json.loads(body)["result"]["tools"]]
        self.assertEqual(status, 200)
        self.assertEqual(tuple(names), TOOL_NAMES)

    def test_production_claim_does_not_call_live_muse(self):
        connector = Connector(TOKEN, OWNER, production_service())
        status, body = call(connector, "claim_eligible_job", {})
        result = tool_json(status, body)
        self.assertEqual(result["code"], "no_job")
        self.assertEqual(connector.service.worker.source_requests, 0)
        self.assertEqual(connector.service.store.data["jobs"], {})
        status, body = call(connector, "request_live", {"sourceId": "fixture-source"})
        self.assertTrue(tool_json(status, body, error=True)["code"] == "tool_not_found" or json.loads(body)["result"]["isError"])
        self.assertEqual(connector.service.worker.source_requests, 0)

    def test_owner_id_is_rejected_and_user_state_survives_a_report(self):
        service, job_id = service_with_job()
        before = json.dumps(service.store.data["user_state"])
        connector = Connector(TOKEN, OWNER, service)
        status, body = call(connector, "claim_eligible_job", {"jobId": job_id, "ownerId": OWNER})
        self.assertEqual(tool_json(status, body, error=True)["code"], "forbidden_field")
        self.assertEqual(service.store.data["jobs"][job_id]["status"], "queued")
        claimed = tool_json(*call(connector, "claim_eligible_job", {"jobId": job_id}))
        self.assertTrue(claimed["allowed"])
        self.assertNotIn("ownerId", claimed)
        self.assertEqual(claimed["sourceUrl"], URL)
        report = {
            "jobId": claimed["jobId"],
            "attemptId": claimed["attemptId"],
            "idempotencyKey": claimed["idempotencyKey"],
            "leaseToken": claimed["leaseToken"],
            "fence": claimed["fence"],
            "mode": "DRY_RUN",
            "status": "failed",
            "attemptedAt": "2026-11-08T22:00:00Z",
            "startedAt": "2026-11-08T22:00:01Z",
            "completedAt": "2026-11-08T22:00:03Z",
            "observedAt": None,
            "errorCode": "source_blocked",
            "observations": [],
            "failures": [],
            "closet": ["cottonon-blue-top"],
        }
        status, body = call(connector, "report_job", report)
        self.assertEqual(tool_json(status, body, error=True)["code"], "forbidden_field")
        self.assertEqual(json.dumps(service.store.data["user_state"]), before)
        report.pop("closet")
        done = tool_json(*call(connector, "report_job", report))
        self.assertEqual(done["status"], "failed")
        self.assertIsNone(done["observedAt"])
        self.assertEqual(service.worker.source_requests, 0)
        self.assertEqual(json.dumps(service.store.data["user_state"]), before)

    def test_browser_origin_get_and_oversized_body_are_refused(self):
        connector = Connector("", OWNER, production_service())
        status, _body = post(connector, {"jsonrpc": "2.0", "id": 1, "method": "ping"}, token=TOKEN)
        self.assertEqual(status, 401)
        connector = Connector(TOKEN, OWNER, production_service())
        status, _body = post(connector, {"jsonrpc": "2.0", "id": 1, "method": "ping"}, origin="https://evil.example")
        self.assertEqual(status, 403)
        status, body = post(connector, {"jsonrpc": "2.0", "method": "notifications/initialized"})
        self.assertEqual(status, 202)
        self.assertEqual(body, b"")
        server = connector.listen("127.0.0.1", 0)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        port = server.server_address[1]
        try:
            connection = HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                connection.request("GET", "/mcp", headers={"Authorization": f"Bearer {TOKEN}"})
                response = connection.getresponse()
                self.assertEqual(response.status, 405)
                response.read()
            finally:
                connection.close()
            connection = HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                payload = b'{"jsonrpc":"2.0","id":1,"method":"ping"}'
                connection.request("POST", "/mcp", body=payload, headers={
                    "Authorization": f"Bearer {TOKEN}",
                    "Content-Type": "application/json",
                    "Accept": "application/json, text/event-stream",
                    "Content-Length": str(MAX_BODY_BYTES + 1),
                })
                response = connection.getresponse()
                self.assertEqual(response.status, 413)
                response.read()
            finally:
                connection.close()
        finally:
            server.shutdown()
            server.server_close()


def call(connector, name, arguments):
    return post(connector, {
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments},
    })


def tool_json(status, body, error=False):
    assert status == 200
    result = json.loads(body)["result"]
    assert result["isError"] is error
    return json.loads(result["content"][0]["text"])


def post(connector, payload, token=TOKEN, origin=None):
    server = connector.listen("127.0.0.1", 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port = server.server_address[1]
    try:
        body = json.dumps(payload).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Content-Length": str(len(body)),
        }
        if token is not None:
            headers["Authorization"] = f"Bearer {token}"
        if origin:
            headers["Origin"] = origin
        connection = HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            connection.request("POST", "/mcp", body=body, headers=headers)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    unittest.main()

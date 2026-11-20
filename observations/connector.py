"""Local MCP endpoint with two worker tools.

The process speaks HTTP on 127.0.0.1 and requires a bearer token from the
environment. Live Muse dispatch stays off. A public HTTPS address is a later
step, so this file does not open a tunnel, store a token, or create a routine.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from observations.model import Caller, ContractError, reject_forbidden
from observations.service import production_service

PROTOCOL_VERSIONS = ("2025-03-26", "2025-06-18")
MAX_BODY_BYTES = 262144
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
WORKER_SCOPES = frozenset({"jobs:claim", "jobs:report", "observations:append"})
TOOL_NAMES = ("claim_eligible_job", "report_job")

INSTRUCTIONS = (
    "Call claim_eligible_job, then read only the sourceUrl in an allowed claim, "
    "then call report_job. Leave listed price and stock null or unknown when the "
    "page does not show them. A failed fetch has observedAt null and no observations. "
    "Do not send ownerId, a secret, or a purchase. A claim that is not allowed "
    "means you read nothing."
)


def _tool(name, description, properties, required):
    return {
        "name": name,
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": properties,
            "required": required,
            "additionalProperties": False,
        },
    }


TOOLS = [
    _tool(
        "claim_eligible_job",
        "Claim one approved job for the server-bound owner. The response may include a source URL only after the server allows the claim.",
        {"jobId": {"type": "string", "description": "Server job id. Omit to take the oldest queued job."}},
        [],
    ),
    _tool(
        "report_job",
        "Report the outcome of the claimed job. Use the lease, fence, and idempotency key from the claim. Do not invent price or stock.",
        {
            "jobId": {"type": "string"},
            "attemptId": {"type": "string"},
            "idempotencyKey": {"type": "string"},
            "leaseToken": {"type": "string"},
            "fence": {"type": "integer"},
            "mode": {"type": "string", "enum": ["DRY_RUN", "LIVE"]},
            "status": {"type": "string", "enum": ["succeeded", "partial", "failed", "timed_out", "cancelled"]},
            "attemptedAt": {"type": "string"},
            "startedAt": {"type": "string"},
            "completedAt": {"type": "string"},
            "observedAt": {"type": ["string", "null"]},
            "errorCode": {"type": "string"},
            "observations": {"type": "array"},
            "failures": {"type": "array"},
            "uncertainty": {},
        },
        ["jobId", "attemptId", "idempotencyKey", "leaseToken", "fence", "mode", "status", "attemptedAt", "startedAt", "completedAt", "observations"],
    ),
]


class Connector:
    """Bearer-protected, stateless MCP handler. The owner is fixed at startup."""

    def __init__(self, token: str, owner_id: str, service=None):
        self.token = token or ""
        self.owner_id = owner_id or ""
        self.service = service if service is not None else production_service()

    def worker(self):
        if not self.owner_id:
            raise ContractError("connector_not_configured")
        return Caller(self.owner_id, WORKER_SCOPES)

    def listen(self, host="127.0.0.1", port=8765):
        if host not in LOCAL_HOSTS:
            raise ContractError("public_bind_disabled")
        connector = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_GET(self):
                self.send_response(405)
                self.send_header("Allow", "POST")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def do_DELETE(self):
                self.send_response(405)
                self.send_header("Allow", "POST")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def do_POST(self):
                connector._post(self)

            def log_message(self, fmt, *args):
                return

        return ThreadingHTTPServer((host, port), Handler)

    def _authorized(self, header):
        if not self.token or not header:
            return False
        scheme, _, presented = header.partition(" ")
        if scheme.lower() != "bearer" or not presented.strip():
            return False
        presented = presented.strip()
        return hmac.compare_digest(
            hashlib.sha256(presented.encode("utf-8")).digest(),
            hashlib.sha256(self.token.encode("utf-8")).digest(),
        )

    def _post(self, request):
        if request.path != "/mcp":
            self._empty(request, 404)
            return
        origin = request.headers.get("Origin")
        if origin and not _local_origin(origin):
            self._empty(request, 403)
            return
        if not self._authorized(request.headers.get("Authorization")):
            self._bytes(request, 401, b'{"error":"unauthorized"}')
            return
        length = request.headers.get("Content-Length")
        if length is None or not length.isdigit():
            self._empty(request, 411)
            return
        size = int(length)
        if size > MAX_BODY_BYTES:
            self._empty(request, 413)
            return
        raw = request.rfile.read(size)
        try:
            message = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(request, 400, _error(None, -32700, "parse_error"))
            return
        if not isinstance(message, dict):
            self._json(request, 400, _error(None, -32600, "invalid_request"))
            return
        version = request.headers.get("MCP-Protocol-Version")
        if version and version not in PROTOCOL_VERSIONS and message.get("method") != "initialize":
            self._empty(request, 400)
            return
        accept = request.headers.get("Accept")
        if accept and "application/json" not in accept and "text/event-stream" not in accept:
            self._empty(request, 406)
            return
        if "id" not in message:
            self._empty(request, 202)
            return
        self._json(request, 200, self._reply(message))

    def _reply(self, message):
        method = message.get("method")
        request_id = message.get("id")
        if not isinstance(method, str):
            return _error(request_id, -32600, "invalid_request")
        if method == "initialize":
            params = message.get("params") if isinstance(message.get("params"), dict) else {}
            requested = params.get("protocolVersion")
            chosen = requested if requested in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0]
            return _result(request_id, {
                "protocolVersion": chosen,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "muse-observations", "version": "0.1.0"},
                "instructions": INSTRUCTIONS,
            })
        if method == "ping":
            return _result(request_id, {})
        if method == "tools/list":
            return _result(request_id, {"tools": TOOLS})
        if method == "tools/call":
            return _result(request_id, self._call(message.get("params")))
        return _error(request_id, -32601, "method_not_found")

    def _call(self, params):
        if not isinstance(params, dict):
            return _tool_error("malformed_schema")
        name = params.get("name")
        arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        if name not in TOOL_NAMES:
            return _tool_error("tool_not_found")
        try:
            reject_forbidden(arguments)
            if name == "claim_eligible_job":
                if set(arguments) - {"jobId"}:
                    raise ContractError("malformed_schema")
                job_id = arguments.get("jobId")
                if job_id is not None and not isinstance(job_id, str):
                    raise ContractError("malformed_schema")
                outcome = self.service.claim_eligible_job(self.worker(), job_id)
            else:
                outcome = self.service.report_job(self.worker(), arguments)
        except ContractError as err:
            return _tool_error(err.code)
        return {"content": [{"type": "text", "text": json.dumps(outcome, sort_keys=True)}], "isError": False}

    def _json(self, request, status, payload):
        body = json.dumps(payload).encode("utf-8")
        request.send_response(status)
        request.send_header("Content-Type", "application/json")
        request.send_header("Content-Length", str(len(body)))
        request.end_headers()
        request.wfile.write(body)

    def _bytes(self, request, status, body):
        request.send_response(status)
        request.send_header("Content-Type", "application/json")
        request.send_header("Content-Length", str(len(body)))
        request.end_headers()
        request.wfile.write(body)

    def _empty(self, request, status):
        request.send_response(status)
        request.send_header("Content-Length", "0")
        request.end_headers()


def run():
    import os
    import sys

    token = os.environ.get("MUSE_CONNECTOR_TOKEN", "")
    owner_id = os.environ.get("MUSE_OWNER_ID", "")
    if not token or not owner_id:
        print("Set MUSE_CONNECTOR_TOKEN and MUSE_OWNER_ID in the environment. Do not put them in the repo.", file=sys.stderr)
        return 2
    port = int(os.environ.get("MUSE_CONNECTOR_PORT", "8765"))
    server = Connector(token, owner_id).listen("127.0.0.1", port)
    print(f"Listening on http://127.0.0.1:{port}/mcp")
    print("Live dispatch is disabled. Grok cannot reach this address until you publish HTTPS yourself.")
    try:
        server.serve_forever()
    finally:
        server.server_close()
    return 0


def _local_origin(origin):
    if not isinstance(origin, str):
        return False
    prefix = origin.split(":", 1)[0]
    if prefix not in {"http", "https"}:
        return False
    host = origin.split("://", 1)[-1].split("/", 1)[0].split(":", 1)[0]
    return host in LOCAL_HOSTS


def _result(request_id, result):
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


def _error(request_id, code, message):
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def _tool_error(code):
    return {"content": [{"type": "text", "text": json.dumps({"code": code})}], "isError": True}


if __name__ == "__main__":
    raise SystemExit(run())

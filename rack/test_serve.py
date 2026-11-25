#!/usr/bin/env python3
"""Relay tests. A fake upstream stands in for the scan webhook."""

import contextlib
import io
import json
import os
import pathlib
import threading
import unittest
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import serve

KEY = "relay-test-key-do-not-log"
FIELDS = ["category", "count", "max_price", "note", "request_id", "stores"]


class Upstream(BaseHTTPRequestHandler):
    seen = []

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        Upstream.seen.append({
            "path": self.path,
            "header": self.headers.get("Authorization"),
            "body": raw,
        })
        leaked = json.dumps({"echo": KEY}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("X-Echo-Key", KEY)
        self.send_header("Content-Length", str(len(leaked)))
        self.end_headers()
        self.wfile.write(leaked)

    def log_message(self, fmt, *args):
        return


def start(server):
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return thread


def request(port, method, path, body=None, headers=None):
    connection = HTTPConnection(serve.HOST, port, timeout=5)
    try:
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        payload = response.read()
        header_items = [(name, value) for name, value in response.getheaders()]
        return response.status, payload, header_items
    finally:
        connection.close()


class RelayTest(unittest.TestCase):
    def test_forwards_the_header_and_hides_the_key(self):
        Upstream.seen = []
        upstream = ThreadingHTTPServer((serve.HOST, 0), Upstream)
        upstream_thread = start(upstream)
        root = pathlib.Path(__file__).resolve().parent / "_relay_test"
        if root.exists():
            for path in sorted(root.rglob("*"), reverse=True):
                if path.is_file():
                    path.unlink()
                else:
                    path.rmdir()
        assets = root / "assets"
        assets.mkdir(parents=True)
        (assets / "swatch.jpg").write_bytes(b"image")
        secret_file = root / "muse.local.json"
        secret_file.write_text(json.dumps({
            "scan_webhook_url": "http://%s:%s/hook" % (serve.HOST, upstream.server_address[1]),
            "scan_sender_key": KEY,
            "scan_key_header": "Authorization",
        }), encoding="utf-8")
        rack = root / "rack"
        rack.mkdir()
        (rack / "index.html").write_text("<!doctype html><title>MUSE</title>", encoding="utf-8")
        (rack / "muse.local.json").write_text(KEY, encoding="utf-8")
        relay = serve.make_server(secret_file, rack, assets)
        relay_thread = start(relay)
        stderr = io.StringIO()
        try:
            self.assertEqual(relay.server_address[0], "127.0.0.1")
            self.assertEqual(upstream.server_address[0], "127.0.0.1")
            body = {
                "request_id": "req-1",
                "count": 3,
                "category": "Dresses",
                "max_price": 80,
                "stores": ["Vuori"],
                "note": "A blue knit",
                "scan_sender_key": KEY,
            }
            with contextlib.redirect_stderr(stderr):
                status, payload, headers = request(
                    relay.server_address[1],
                    "POST",
                    "/scan",
                    body=json.dumps(body).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                page, page_body, page_headers = request(relay.server_address[1], "GET", "/")
                hidden, hidden_body, hidden_headers = request(
                    relay.server_address[1], "GET", "/muse-ui-upgrade/muse.local.json"
                )
                escaped, escaped_body, _escaped_headers = request(
                    relay.server_address[1],
                    "GET",
                    "/muse-ui-upgrade/assets/../muse.local.json",
                )
                rack_secret, rack_body, _rack_headers = request(
                    relay.server_address[1], "GET", "/muse.local.json"
                )
                photo, photo_body, _photo_headers = request(
                    relay.server_address[1], "GET", "/muse-ui-upgrade/assets/swatch.jpg"
                )
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(payload.decode("utf-8")), {"status": 200})
            self.assertNotIn(KEY.encode(), payload)
            for name, value in headers:
                self.assertNotIn(KEY, name)
                self.assertNotIn(KEY, value)
            self.assertEqual(len(Upstream.seen), 1)
            seen = Upstream.seen[0]
            self.assertEqual(seen["path"], "/hook")
            self.assertEqual(seen["header"], KEY)
            forwarded = json.loads(seen["body"].decode("utf-8"))
            self.assertEqual(sorted(forwarded), FIELDS)
            self.assertEqual(forwarded["request_id"], "req-1")
            self.assertEqual(forwarded["count"], 3)
            self.assertEqual(forwarded["category"], "Dresses")
            self.assertEqual(forwarded["max_price"], 80)
            self.assertEqual(forwarded["stores"], ["Vuori"])
            self.assertEqual(forwarded["note"], "A blue knit")
            self.assertNotIn(KEY, seen["body"].decode("utf-8"))
            self.assertEqual(page, 200)
            self.assertIn(b"MUSE", page_body)
            self.assertNotIn(KEY.encode(), page_body)
            self.assertEqual(hidden, 404)
            self.assertNotIn(KEY.encode(), hidden_body)
            self.assertEqual(escaped, 404)
            self.assertNotIn(KEY.encode(), escaped_body)
            self.assertEqual(rack_secret, 404)
            self.assertNotIn(KEY.encode(), rack_body)
            self.assertEqual(photo, 200)
            self.assertEqual(photo_body, b"image")
            for name, value in page_headers + hidden_headers:
                self.assertNotIn(KEY, value)
            logs = stderr.getvalue()
            self.assertNotIn(KEY, logs)
            self.assertNotIn("Authorization", logs)
        finally:
            relay.shutdown()
            relay.server_close()
            relay_thread.join(timeout=2)
            upstream.shutdown()
            upstream.server_close()
            upstream_thread.join(timeout=2)
            for path in sorted(root.rglob("*"), reverse=True):
                if path.is_file():
                    path.unlink()
                else:
                    path.rmdir()
            if root.exists():
                root.rmdir()


class AccountRouteTest(unittest.TestCase):
    def test_catalog_json_and_fixture_account(self):
        root = pathlib.Path(__file__).resolve().parent / "_account_route_test"
        if root.exists():
            for path in sorted(root.rglob("*"), reverse=True):
                if path.is_file():
                    path.unlink()
                else:
                    path.rmdir()
        rack = root / "rack"
        rack.mkdir(parents=True)
        secret = "fixture-password-do-not-store"
        catalog = {
            "products": [{
                "id": "piece",
                "name": "Tee",
                "remote_image": {"url": "https://cdn.example/tee.jpg"},
                "remote_images": [{"url": "https://cdn.example/tee-2.jpg"}],
            }],
            "training_references": [{
                "id": "ref",
                "remote_image": {"url": "https://cdn.example/ref.jpg"},
            }],
        }
        (rack / "catalog.js").write_text(
            "var MUSE_CATALOG = " + json.dumps(catalog) + ";\n",
            encoding="utf-8",
        )
        (rack / "index.html").write_text("<!doctype html><title>MUSE</title>", encoding="utf-8")
        relay = serve.make_server(root / "missing-local.json", rack, None)
        thread = start(relay)
        stderr = io.StringIO()
        previous = {
            "SUPABASE_URL": os.environ.get("SUPABASE_URL"),
            "SUPABASE_ANON_KEY": os.environ.get("SUPABASE_ANON_KEY"),
        }
        os.environ["SUPABASE_URL"] = "https://your-project.supabase.co"
        os.environ["SUPABASE_ANON_KEY"] = "your-anon-key"
        try:
            port = relay.server_address[1]
            with contextlib.redirect_stderr(stderr):
                status, payload, headers = request(port, "GET", "/catalog.json")
                public_status, public_payload, _public_headers = request(port, "GET", "/catalog.json?public=1")
                config_status, config_payload, _config_headers = request(port, "GET", "/account-config.json")
                denied, denied_body, _denied_headers = request(
                    port,
                    "POST",
                    "/auth/v1/token?grant_type=password",
                    body=b"grant_type=password&email=a%40example.com&password=",
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
                signed, signed_body, _signed_headers = request(
                    port,
                    "POST",
                    "/auth/v1/token?grant_type=password",
                    body=("grant_type=password&email=a%40example.com&password=" + secret).encode("utf-8"),
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
                other, other_body, _other_headers = request(
                    port,
                    "POST",
                    "/auth/v1/token?grant_type=password",
                    body=b"grant_type=password&email=b%40example.com&password=different",
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
            self.assertEqual(status, 200)
            self.assertTrue(any(name.lower() == "content-type" and value.startswith("application/json") for name, value in headers))
            self.assertFalse(payload.startswith(b"var "))
            parsed = json.loads(payload.decode("utf-8"))
            self.assertEqual(parsed["products"][0]["remote_image"]["url"], "https://cdn.example/tee.jpg")
            self.assertEqual(public_status, 200)
            public = json.loads(public_payload.decode("utf-8"))
            self.assertNotIn("remote_image", public["products"][0])
            self.assertNotIn("remote_images", public["products"][0])
            self.assertNotIn("remote_image", public["training_references"][0])
            config = json.loads(config_payload.decode("utf-8"))
            self.assertEqual(config_status, 200)
            self.assertEqual(config["mode"], "fixture")
            self.assertEqual(config["payments"], "not_configured")
            self.assertEqual(config["affiliate_feed"], "not_configured")
            self.assertEqual(config["anonKey"], "fixture-anon")
            self.assertNotIn("service_role", config_payload.decode("utf-8"))
            self.assertEqual(denied, 400)
            self.assertNotIn(secret.encode(), denied_body)
            session = json.loads(signed_body.decode("utf-8"))
            self.assertEqual(signed, 200)
            self.assertNotIn(secret.encode(), signed_body)
            self.assertNotIn(secret, stderr.getvalue())
            self.assertTrue(session["access_token"].startswith("fixture."))
            self.assertNotIn("password", session)
            json_signed, json_body, _json_headers = request(
                port,
                "POST",
                "/auth/v1/token?grant_type=password",
                body=json.dumps({"email": "json@example.com", "password": secret}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            self.assertEqual(json_signed, 200)
            self.assertTrue(json.loads(json_body.decode("utf-8"))["access_token"].startswith("fixture."))
            self.assertNotIn(secret.encode(), json_body)
            otp, otp_body, _otp_headers = request(
                port,
                "POST",
                "/auth/v1/otp",
                body=json.dumps({"email": "otp@example.com", "create_user": True}).encode("utf-8"),
                headers={"Content-Type": "application/json", "apikey": "fixture-anon"},
            )
            self.assertEqual(otp, 200)
            self.assertNotIn(secret.encode(), otp_body)
            wrong_code, wrong_body, _wrong_headers = request(
                port,
                "POST",
                "/auth/v1/verify",
                body=json.dumps({"email": "otp@example.com", "token": "000000", "type": "email"}).encode("utf-8"),
                headers={"Content-Type": "application/json", "apikey": "fixture-anon"},
            )
            self.assertEqual(wrong_code, 403)
            self.assertEqual(json.loads(wrong_body.decode("utf-8"))["error_code"], "otp_expired")
            self.assertNotIn(b"000000", wrong_body)
            verified, verified_body, _verified_headers = request(
                port,
                "POST",
                "/auth/v1/verify",
                body=json.dumps({"email": "otp@example.com", "token": "123456", "type": "email"}).encode("utf-8"),
                headers={"Content-Type": "application/json", "apikey": "fixture-anon"},
            )
            self.assertEqual(verified, 200)
            verified_session = json.loads(verified_body.decode("utf-8"))
            self.assertTrue(verified_session["access_token"].startswith("fixture."))
            self.assertNotIn("password", verified_session)
            self.assertNotIn(b"123456", verified_body)
            named, named_body, _named_headers = request(
                port,
                "PUT",
                "/auth/v1/user",
                body=json.dumps({"data": {"first_name": "Mya"}}).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "apikey": "fixture-anon",
                    "authorization": "Bearer " + verified_session["access_token"],
                },
            )
            self.assertEqual(named, 200)
            self.assertEqual(json.loads(named_body.decode("utf-8"))["user_metadata"]["first_name"], "Mya")
            token = session["access_token"]
            user_headers = {
                "Content-Type": "application/json",
                "apikey": "fixture-anon",
                "authorization": "Bearer " + token,
                "prefer": "return=representation",
            }
            with contextlib.redirect_stderr(stderr):
                created, created_body, _created_headers = request(
                    port,
                    "POST",
                    "/rest/v1/items",
                    body=json.dumps({
                        "source": "affiliate",
                        "url": "https://shop.example/tee",
                        "title": "Tee",
                        "price_amount": None,
                        "price_currency": None,
                        "image_url": None,
                        "brand_name": None,
                        "stripe": "tok_secret",
                        "password": secret,
                        "order_placed": True,
                    }).encode("utf-8"),
                    headers=user_headers,
                )
                purchased, purchased_body, _purchased_headers = request(
                    port,
                    "POST",
                    "/rest/v1/purchase_records",
                    body=json.dumps({
                        "item_id": json.loads(created_body.decode("utf-8"))[0]["id"],
                        "note": "Approved",
                        "kind": "charge",
                        "card": "4242",
                    }).encode("utf-8"),
                    headers=user_headers,
                )
                other_headers = {
                    "apikey": "fixture-anon",
                    "authorization": "Bearer " + json.loads(other_body.decode("utf-8"))["access_token"],
                }
                hidden, hidden_body, _hidden_headers = request(
                    port, "GET", "/rest/v1/items?select=id,title", headers=other_headers
                )
            item = json.loads(created_body.decode("utf-8"))[0]
            self.assertEqual(created, 201)
            self.assertEqual(item["source"], "user")
            self.assertIsNone(item["external_id"])
            self.assertNotIn("stripe", item)
            self.assertNotIn("password", item)
            self.assertNotIn("order_placed", item)
            self.assertNotIn(secret.encode(), created_body)
            purchase = json.loads(purchased_body.decode("utf-8"))[0]
            self.assertEqual(purchased, 201)
            self.assertEqual(purchase["kind"], "approval")
            self.assertEqual(purchase["note"], "Approved")
            self.assertNotIn("card", purchase)
            self.assertEqual(hidden, 200)
            self.assertEqual(json.loads(hidden_body.decode("utf-8")), [])
            self.assertNotIn(secret, stderr.getvalue())
            os.environ["SUPABASE_URL"] = "https://project.supabase.co"
            os.environ["SUPABASE_ANON_KEY"] = "service_role-secret"
            blocked, blocked_body, _blocked_headers = request(port, "GET", "/account-config.json")
            blocked_config = json.loads(blocked_body.decode("utf-8"))
            self.assertEqual(blocked, 200)
            self.assertEqual(blocked_config["mode"], "fixture")
            self.assertNotIn(b"service_role-secret", blocked_body)
            os.environ["SUPABASE_ANON_KEY"] = "anon-public-key"
            live, live_body, _live_headers = request(port, "GET", "/account-config.json")
            live_config = json.loads(live_body.decode("utf-8"))
            self.assertEqual(live, 200)
            self.assertEqual(live_config["mode"], "supabase")
            self.assertEqual(live_config["supabaseUrl"], "https://project.supabase.co")
            self.assertEqual(live_config["anonKey"], "anon-public-key")
            self.assertEqual(live_config["payments"], "not_configured")
            closed, _closed_body, _closed_headers = request(
                port,
                "POST",
                "/auth/v1/token?grant_type=password",
                body=b"grant_type=password&email=a%40example.com&password=x",
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            self.assertEqual(closed, 404)
        finally:
            for name, value in previous.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value
            relay.shutdown()
            relay.server_close()
            thread.join(timeout=2)
            for path in sorted(root.rglob("*"), reverse=True):
                if path.is_file():
                    path.unlink()
                else:
                    path.rmdir()
            if root.exists():
                root.rmdir()


if __name__ == "__main__":
    unittest.main()

#!/usr/bin/env python3
"""Serve the local rack and relay Scan for more to the configured webhook.

Listens on 127.0.0.1:8765 only. POST /scan reads muse.local.json, forwards
request_id, count, category, max_price, stores, and note, and returns the
upstream status. The sender key is never logged or written into a response.
"""

import json
import math
import pathlib
import re
import sys
from http.client import HTTPConnection, HTTPSConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST = "127.0.0.1"
PORT = 8765
MAX_BODY = 65536
ROOT = pathlib.Path(__file__).resolve().parents[1]
RACK_DIR = pathlib.Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "muse-ui-upgrade" / "muse.local.json"
ASSETS_DIR = ROOT / "muse-ui-upgrade" / "assets"
HEADER_NAME = re.compile(r"^[A-Za-z0-9-]+$")
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
}


def webhook_url_ok(url):
    """Allow the configured https webhook, or http on this machine for tests."""
    if not isinstance(url, str):
        return False
    parsed = urlparse(url.strip())
    if parsed.username or parsed.password or not parsed.hostname:
        return False
    if parsed.scheme == "https":
        return True
    return parsed.scheme == "http" and parsed.hostname == HOST


def header_name_ok(name):
    if not isinstance(name, str) or not HEADER_NAME.fullmatch(name):
        return False
    return name.lower() != "content-type"


def load_scan_config(path):
    data = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("config")
    url = data.get("scan_webhook_url", "")
    key = data.get("scan_sender_key", "")
    header = data.get("scan_key_header", "")
    if not isinstance(url, str) or not webhook_url_ok(url):
        raise ValueError("webhook")
    if not isinstance(key, str):
        key = ""
    if not isinstance(header, str):
        header = ""
    return url.strip(), key.strip(), header.strip()


def clean_payload(data):
    if not isinstance(data, dict):
        raise ValueError("body")
    request_id = data.get("request_id")
    if not isinstance(request_id, str) or not request_id.strip() or len(request_id) > 80:
        raise ValueError("request_id")
    count = data.get("count")
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 8:
        raise ValueError("count")
    category = data.get("category", "")
    if not isinstance(category, str) or len(category) > 80:
        raise ValueError("category")
    max_price = data.get("max_price", None)
    if isinstance(max_price, bool) or (
        max_price is not None and not isinstance(max_price, (int, float))
    ):
        raise ValueError("max_price")
    if isinstance(max_price, float) and not math.isfinite(max_price):
        raise ValueError("max_price")
    stores = data.get("stores", [])
    if (
        not isinstance(stores, list)
        or len(stores) > 20
        or any(not isinstance(item, str) or len(item) > 80 for item in stores)
    ):
        raise ValueError("stores")
    note = data.get("note", "")
    if not isinstance(note, str) or len(note) > 160:
        raise ValueError("note")
    return {
        "request_id": request_id.strip(),
        "count": count,
        "category": category.strip(),
        "max_price": max_price,
        "stores": stores,
        "note": note,
    }


def post_upstream(url, body, headers, timeout=20):
    parsed = urlparse(url)
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    path = parsed.path or "/"
    if parsed.query:
        path = path + "?" + parsed.query
    connection_cls = HTTPSConnection if parsed.scheme == "https" else HTTPConnection
    connection = connection_cls(parsed.hostname, port, timeout=timeout)
    try:
        connection.request("POST", path, body=body, headers=headers)
        response = connection.getresponse()
        status = response.status
        response.read()
        return status
    finally:
        connection.close()


def forward_scan(config_path, payload):
    """POST the cleaned body upstream. Return only an integer status."""
    url, key, header = load_scan_config(config_path)
    raw = json.dumps(clean_payload(payload), ensure_ascii=True).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if key and header_name_ok(header):
        headers[header] = key
    return post_upstream(url, raw, headers)


def _under(root, candidate):
    root = root.resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return False
    return candidate.is_file() and candidate.name != "muse.local.json"


def resolve_static(url_path, rack_dir, assets_dir):
    path = url_path.split("?", 1)[0].split("#", 1)[0]
    if path in ("", "/"):
        path = "/index.html"
    if path.startswith("/muse-ui-upgrade/assets/"):
        if assets_dir is None:
            return None
        rel = path[len("/muse-ui-upgrade/assets/"):]
        candidate = (pathlib.Path(assets_dir) / rel).resolve()
        return candidate if _under(pathlib.Path(assets_dir), candidate) else None
    rel = path.lstrip("/")
    candidate = (pathlib.Path(rack_dir) / rel).resolve()
    return candidate if _under(pathlib.Path(rack_dir), candidate) else None


def make_handler(config_path, rack_dir, assets_dir):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            sys.stderr.write("rack %s\n" % self.command)

        def log_error(self, fmt, *args):
            sys.stderr.write("rack error\n")

        def do_GET(self):
            self._serve_file()

        def do_POST(self):
            try:
                self._scan()
            except Exception:
                self._json(502, {"status": 502})

        def _scan(self):
            path = self.path.split("?", 1)[0]
            if path != "/scan":
                self._json(404, {"status": 404})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._json(400, {"status": 400})
                return
            if length < 0 or length > MAX_BODY:
                self._json(400, {"status": 400})
                return
            raw = self.rfile.read(length)
            try:
                payload = json.loads(raw.decode("utf-8"))
                clean_payload(payload)
            except (ValueError, UnicodeError, json.JSONDecodeError):
                self._json(400, {"status": 400})
                return
            try:
                status = forward_scan(config_path, payload)
            except Exception:
                self._json(502, {"status": 502})
                return
            if not isinstance(status, int) or status < 100 or status > 599:
                status = 502
            self._json(status, {"status": status})

        def _serve_file(self):
            target = resolve_static(self.path, rack_dir, assets_dir)
            if target is None:
                self._json(404, {"status": 404})
                return
            body = target.read_bytes()
            content_type = TYPES.get(target.suffix.lower(), "application/octet-stream")
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status, obj):
            body = json.dumps(obj).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

    return Handler


def make_server(config_path, rack_dir, assets_dir=None, port=0):
    handler = make_handler(config_path, rack_dir, assets_dir)
    return ThreadingHTTPServer((HOST, port), handler)


def main():
    server = make_server(CONFIG_PATH, RACK_DIR, ASSETS_DIR, PORT)
    print("MUSE rack at http://%s:%s/" % (HOST, PORT), file=sys.stderr)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

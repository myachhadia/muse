#!/usr/bin/env python3
"""Write the public rack publish directory.

The directory contains the storefront scripts, a secret-free local-config
stub, account-config.json from SUPABASE_URL and SUPABASE_ANON_KEY, and
_headers. It does not contain catalog.js, serve.py, or local photos.
A value that contains service_role is refused and nothing is written.
"""

import argparse
import base64
import json
import os
import pathlib
import shutil
import sys
import urllib.parse

import serve

RACK_DIR = pathlib.Path(__file__).resolve().parent
OUT_DIR = RACK_DIR / "publish"
HEADERS_TEMPLATE = RACK_DIR / "_headers"
PUBLISHED = (
    "index.html",
    "app.css",
    "muse-facelift.css",
    "app.js",
    "account-client.js",
    "taxonomy.js",
    "local-config.js",
    "account-config.json",
    "_headers",
    "fonts",
)
FONT_SUFFIXES = {".woff2", ".txt"}
COPIED = ("app.css", "muse-facelift.css", "app.js", "account-client.js", "taxonomy.js")
PRIVACY = (
    "Muse stores only what your own bot sends it: your brands and styles, "
    "a short taste summary, items, saves, dismissals and reasons, closet, and purchase notes. "
    "They're tied to your account and nobody else can see them. Muse doesn't keep photos "
    "(only links to retailer images), never sees your password, and has no shared catalog. "
    "Your AI chats stay in your own agent."
)
HOSTED_LOCAL = 'var MUSE_LOCAL = {"present":false,"scan_url":false,"sync":false,"hosted":true};\n'
ORIGIN_TOKEN = "__SUPABASE_ORIGIN__"


class HostedBuildError(Exception):
    pass


def contains_service_role(value):
    """True when the raw text or a JWT payload names service_role."""
    if not isinstance(value, str) or not value:
        return False
    if "service_role" in value.lower():
        return True
    parts = value.split(".")
    if len(parts) < 2:
        return False
    payload = parts[1]
    pad = "=" * (-len(payload) % 4)
    try:
        decoded = base64.urlsafe_b64decode(payload + pad).decode("utf-8", "replace")
    except (ValueError, UnicodeError):
        return False
    return "service_role" in decoded.lower()


def hosted_index(html):
    sync = html.find('<p id="feedback-sync"')
    if sync >= 0:
        sync_end = html.find("</p>", sync)
        if sync_end < 0:
            raise HostedBuildError("sync controls")
        html = html[:sync] + html[sync_end + len("</p>") :]
    if "Local rack" in html or "fuzzy vest" in html or "sync-feedback" in html or "export-feedback" in html:
        raise HostedBuildError("hosted footer")
    if "<script" in html.lower():
        for attrs in _script_attrs(html):
            if "src=" not in attrs.lower():
                raise HostedBuildError("inline script")
    return html


def _script_attrs(html):
    attrs = []
    lower = html.lower()
    cursor = 0
    while True:
        start = lower.find("<script", cursor)
        if start < 0:
            break
        end = html.find(">", start)
        if end < 0:
            break
        attrs.append(html[start:end])
        cursor = end + 1
    return attrs


def supabase_origin(config):
    url = config.get("supabaseUrl") if isinstance(config, dict) else ""
    if not isinstance(url, str) or not url:
        return ""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        return ""
    if parsed.username or parsed.password:
        return ""
    return "%s://%s" % (parsed.scheme, parsed.netloc)


def hosted_headers(origin):
    template = HEADERS_TEMPLATE.read_text(encoding="utf-8")
    if ORIGIN_TOKEN not in template:
        raise HostedBuildError("headers")
    replacement = origin if origin else ""
    text = template.replace(ORIGIN_TOKEN, replacement)
    text = text.replace("connect-src 'self' ;", "connect-src 'self';")
    text = text.replace("connect-src 'self'  ", "connect-src 'self' ")
    if ORIGIN_TOKEN in text or "service_role" in text.lower():
        raise HostedBuildError("headers")
    return text


def account_config_for_publish():
    url = os.environ.get("SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_ANON_KEY", "")
    if contains_service_role(url) or contains_service_role(key):
        raise HostedBuildError("refusing service_role")
    config = serve.account_config()
    raw = json.dumps(config)
    if contains_service_role(raw):
        raise HostedBuildError("refusing service_role")
    return config


def copy_fonts(out):
    """Copy rack/fonts into the publish set. Only woff2 and license text."""
    src = RACK_DIR / "fonts"
    if not src.is_dir():
        raise HostedBuildError("fonts")
    dest = out / "fonts"
    dest.mkdir()
    copied = []
    for path in sorted(src.iterdir()):
        if not path.is_file() or path.suffix.lower() not in FONT_SUFFIXES:
            raise HostedBuildError("fonts")
        shutil.copyfile(path, dest / path.name)
        copied.append(path.name)
    if not any(name.endswith(".woff2") for name in copied):
        raise HostedBuildError("fonts")
    if not any(name.startswith("OFL-") and name.endswith(".txt") for name in copied):
        raise HostedBuildError("fonts")


def build_publish(out_dir):
    """Write the publish set. Raise before creating files when the key is refused."""
    config = account_config_for_publish()
    origin = supabase_origin(config)
    index = hosted_index((RACK_DIR / "index.html").read_text(encoding="utf-8"))
    headers = hosted_headers(origin)
    out = pathlib.Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    for child in out.iterdir():
        if child.is_dir():
            shutil.rmtree(child)
        else:
            child.unlink()
    for name in COPIED:
        shutil.copyfile(RACK_DIR / name, out / name)
    copy_fonts(out)
    (out / "index.html").write_text(index, encoding="utf-8")
    (out / "local-config.js").write_text(HOSTED_LOCAL, encoding="utf-8")
    (out / "account-config.json").write_text(json.dumps(config) + "\n", encoding="utf-8")
    (out / "_headers").write_text(headers, encoding="utf-8")
    extra = sorted(path.name for path in out.iterdir())
    if extra != sorted(PUBLISHED):
        raise HostedBuildError("publish set")
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description="Write the public Muse rack publish directory.")
    parser.add_argument("--out", default=str(OUT_DIR), help="Directory to write. Defaults to rack/publish.")
    args = parser.parse_args(argv)
    try:
        out = build_publish(args.out)
    except HostedBuildError as exc:
        print("hosted rack:", exc, file=sys.stderr)
        return 1
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())

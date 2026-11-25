#!/usr/bin/env python3
"""The public publish set leaves out the catalog, photos, and service-role keys."""

import base64
import json
import os
import pathlib
import tempfile
import unittest

import build_hosted

ROOT = pathlib.Path(__file__).resolve().parents[1]
RACK = pathlib.Path(__file__).resolve().parent
PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg"}
PUBLISHED = {
    "index.html",
    "app.css",
    "muse-facelift.css",
    "app.js",
    "account-client.js",
    "taxonomy.js",
    "write-errors.js",
    "local-config.js",
    "account-config.json",
    "_headers",
    "fonts",
    "limits.json",
    "chatgpt.svg",
    "claude.svg",
    "grok.svg",
    "gemini.svg",
    "copilot.png",
}


class HostedPublishTest(unittest.TestCase):
    def setUp(self):
        self.previous = {
            "SUPABASE_URL": os.environ.get("SUPABASE_URL"),
            "SUPABASE_ANON_KEY": os.environ.get("SUPABASE_ANON_KEY"),
        }

    def tearDown(self):
        for name, value in self.previous.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value

    def test_publish_dir_excludes_catalog_and_photos(self):
        self.assertTrue((RACK / "catalog.js").is_file())
        self.assertTrue((ROOT / "muse-ui-upgrade" / "assets").is_dir())
        os.environ["SUPABASE_URL"] = "https://abc-project.supabase.co"
        os.environ["SUPABASE_ANON_KEY"] = "anon-public-key"
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(build_hosted.build_publish(tmp))
            names = {path.name for path in out.iterdir()}
            self.assertEqual(names, PUBLISHED)
            sentences = (out / "write-errors.js").read_text(encoding="utf-8")
            self.assertIn("That pick had no photo, so Muse skipped it.", sentences)
            self.assertIn("This week's shared pick budget is used up.", sentences)
            self.assertEqual([path.name for path in out.iterdir() if path.is_dir()], ["fonts"])
            font_names = sorted(path.name for path in (out / "fonts").iterdir())
            self.assertIn("OFL-Inter.txt", font_names)
            self.assertIn("OFL-SourceSerif4.txt", font_names)
            self.assertIn("OFL-GeistMono.txt", font_names)
            self.assertIn("inter-latin-700-normal.woff2", font_names)
            self.assertIn("source-serif-4-latin-700-normal.woff2", font_names)
            self.assertIn("source-serif-4-latin-500-italic.woff2", font_names)
            self.assertIn("geist-mono-latin-400-normal.woff2", font_names)
            self.assertTrue(all(name.endswith(".woff2") or name.startswith("OFL-") for name in font_names))
            for license_name in ("OFL-Inter.txt", "OFL-SourceSerif4.txt", "OFL-GeistMono.txt"):
                self.assertIn("SIL Open Font License", (out / "fonts" / license_name).read_text(encoding="utf-8"))
            files = [path for path in out.rglob("*") if path.is_file()]
            marks = {"chatgpt.svg", "claude.svg", "grok.svg", "gemini.svg", "copilot.png"}
            self.assertTrue(marks <= {path.name for path in files})
            self.assertFalse(any(path.suffix.lower() in PHOTO_SUFFIXES and path.name not in marks for path in files))
            text_files = [path for path in files if path.suffix.lower() != ".woff2" and path.name not in marks]
            joined = "\n".join(path.read_text(encoding="utf-8") for path in text_files)
            self.assertNotIn("service_role", joined.lower())
            self.assertNotIn("catalog.js", names)
            self.assertNotIn("serve.py", names)
            index = (out / "index.html").read_text(encoding="utf-8")
            build_hosted.require_published(index, out)
            self.assertNotIn("Local rack", index)
            self.assertNotIn("fuzzy vest", index)
            self.assertNotIn("Connect your bot", index)
            self.assertNotIn(build_hosted.PRIVACY, index)
            self.assertNotIn("sync-feedback", index)
            self.assertNotIn("export-feedback", index)
            self.assertNotIn("Scan for more", index)
            for attrs in build_hosted._script_attrs(index):
                self.assertIn("src=", attrs.lower())
            local = (out / "local-config.js").read_text(encoding="utf-8")
            self.assertEqual(
                local,
                'var MUSE_LOCAL = {"present":false,"scan_url":false,"sync":false,"hosted":true};\n',
            )
            self.assertNotIn("scan_sender_key", local)
            config = json.loads((out / "account-config.json").read_text(encoding="utf-8"))
            self.assertEqual(config["mode"], "supabase")
            self.assertEqual(config["supabaseUrl"], "https://abc-project.supabase.co")
            self.assertEqual(config["anonKey"], "anon-public-key")
            self.assertEqual(config["payments"], "not_configured")
            self.assertEqual(config["affiliate_feed"], "not_configured")
            headers = (out / "_headers").read_text(encoding="utf-8")
            self.assertIn("default-src 'self'", headers)
            self.assertIn("connect-src 'self' https://abc-project.supabase.co", headers)
            self.assertIn("https://muse-mcp.mya-chhadia.workers.dev", headers)
            self.assertNotIn("api2.cursor.sh", headers)
            self.assertIn("img-src https: data:", headers)
            self.assertIn("script-src 'self'", headers)
            self.assertIn("style-src 'self' 'unsafe-inline'", headers)
            self.assertIn("font-src 'self'", headers)
            self.assertNotIn("fonts.googleapis.com", headers)
            self.assertNotIn("fonts.gstatic.com", headers)
            css = (out / "muse-facelift.css").read_text(encoding="utf-8")
            self.assertNotIn("@import", css)
            self.assertNotIn("fonts.googleapis.com", css)
            self.assertIn("font-display: swap", css)
            self.assertIn('font-family: "Source Serif 4"', css)
            self.assertIn('font-family: "Inter"', css)
            self.assertIn('font-family: "Geist Mono"', css)
            self.assertIn("base-uri 'none'", headers)
            self.assertIn("frame-ancestors 'none'", headers)
            self.assertIn("Referrer-Policy: no-referrer", headers)
            self.assertIn("X-Content-Type-Options: nosniff", headers)
            self.assertNotIn("__SUPABASE_ORIGIN__", headers)
            script = (out / "app.js").read_text(encoding="utf-8")
            self.assertIn("https://muse-mcp.mya-chhadia.workers.dev/mcp", script)
            self.assertIn("Help", script)
            self.assertIn("Set up my agent", script)
            self.assertIn("Your bot's setup is yours. This prompt is only a suggestion. Edit it however you like.", script)
            self.assertNotIn('id="account-copy"', (out / "index.html").read_text(encoding="utf-8"))
            self.assertIn("add_recommendations", script)
            self.assertIn("mark_feedback_learned", script)
            self.assertIn(build_hosted.PRIVACY, script)
            self.assertNotIn("fuzzy vest", script)
            self.assertNotIn("Cobalt slip dress", joined)
            self.assertNotIn("preview-dress", joined)
            self.assertNotIn("photo-1515372039744", joined)
            self.assertNotIn("Narrow leather belt", joined)
            self.assertNotIn("Ivory knit", joined)
            self.assertFalse((out / "preview-fixtures.js").exists())

    def test_missing_index_file_fails_the_build_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp)
            (out / "app.js").write_text("ok", encoding="utf-8")
            html = '<link rel="stylesheet" href="app.css"><script src="app.js"></script><a href="#outlet"></a>'
            with self.assertRaises(build_hosted.HostedBuildError) as caught:
                build_hosted.require_published(html, out)
            self.assertIn("app.css", str(caught.exception))
            self.assertNotIn("app.js", str(caught.exception))

    def test_account_config_rejects_service_role(self):
        os.environ["SUPABASE_URL"] = "https://abc-project.supabase.co"
        os.environ["SUPABASE_ANON_KEY"] = "service_role-secret"
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "publish"
            with self.assertRaises(build_hosted.HostedBuildError):
                build_hosted.build_publish(out)
            self.assertFalse(out.exists())
        payload = base64.urlsafe_b64encode(json.dumps({"role": "service_role"}).encode("utf-8")).decode("ascii").rstrip("=")
        os.environ["SUPABASE_ANON_KEY"] = "eyJhbGciOiJIUzI1NiJ9." + payload + ".sig"
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "publish"
            with self.assertRaises(build_hosted.HostedBuildError):
                build_hosted.build_publish(out)
            self.assertFalse((out / "account-config.json").exists())

    def test_wrangler_is_assets_only_without_an_account_id(self):
        text = (RACK / "wrangler.jsonc").read_text(encoding="utf-8")
        self.assertIn('"name": "muse-app"', text)
        self.assertIn('"./publish"', text)
        self.assertNotIn("account_id", text)
        self.assertNotIn('"main"', text)
        self.assertNotIn("service_role", text)
        gitignore = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("rack/publish/", gitignore)


if __name__ == "__main__":
    unittest.main()

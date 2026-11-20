#!/usr/bin/env python3
"""Nightly picks merge. Build reads NIGHTLY_PICKS.json and never writes it."""
import contextlib
import hashlib
import importlib.util
import io
import json
import pathlib
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
BUILD_PATH = pathlib.Path(__file__).resolve().parent / "build.py"


def load_build():
    spec = importlib.util.spec_from_file_location("rack_build", BUILD_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class NightlyPicksBuild(unittest.TestCase):
    def setUp(self):
        self.build = load_build()
        self.tmp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.tmp.name)
        image_dir = self.root / "muse-ui-upgrade" / "assets"
        image_dir.mkdir(parents=True)
        self.image_path = image_dir / "ref.jpg"
        self.image_bytes = b"reference-photo"
        self.image_path.write_bytes(self.image_bytes)
        self.digest = hashlib.sha256(self.image_bytes).hexdigest()
        self.examples = self.root / "examples.json"
        self.examples.write_text(json.dumps(self.catalog_doc()), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def catalog_doc(self):
        return {
            "schema_version": "1.0",
            "products": [
                {
                    "id": "ref-piece",
                    "name": "Reference",
                    "price": None,
                    "image": {"path": "assets/ref.jpg", "sha256": self.digest, "alt": "Reference"},
                }
            ],
        }

    def write_picks(self, picks, name="NIGHTLY_PICKS.json"):
        path = self.root / name
        if isinstance(picks, str):
            path.write_text(picks, encoding="utf-8")
        else:
            path.write_text(json.dumps(picks), encoding="utf-8")
        return path

    def pick(self, pid="brand-name-black", **extra):
        row = {
            "id": pid,
            "name": "Sample",
            "relationship": "muse_proposal",
            "proposed_on": "2026-11-08",
            "image": None,
            "product_url": "https://example.com/" + pid,
            "price": 48,
            "currency": "USD",
            "size_availability": "unknown",
        }
        row.update(extra)
        return row

    def test_null_image_builds_and_appends(self):
        path = self.write_picks({"schema_version": "1.0", "picks": [self.pick()]})
        before = path.read_bytes()
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual([row["id"] for row in catalog["training_references"]], ["ref-piece"])
        self.assertEqual([row["id"] for row in catalog["products"]], ["brand-name-black"])
        self.assertIsNone(catalog["products"][0]["image"])
        self.assertEqual(warnings, [])

    def test_malformed_file_keeps_the_reference_catalog(self):
        path = self.write_picks("{", name="broken.json")
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        self.assertEqual([row["id"] for row in catalog["training_references"]], ["ref-piece"])
        self.assertEqual(catalog["products"], [])
        self.assertTrue(any("invalid" in warning for warning in warnings))

    def test_missing_file_warns_and_keeps_references(self):
        missing = self.root / "missing.json"
        catalog, warnings = self.build.build_catalog(self.examples, missing, self.root)
        self.assertEqual([row["id"] for row in catalog["training_references"]], ["ref-piece"])
        self.assertEqual(catalog["products"], [])
        self.assertTrue(any("missing" in warning for warning in warnings))
        self.assertFalse(missing.exists())

    def test_duplicate_ids_are_rejected(self):
        picks = {
            "picks": [
                self.pick("ref-piece"),
                self.pick("brand-name-black"),
                self.pick("brand-name-black"),
            ]
        }
        path = self.write_picks(picks)
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        self.assertEqual([row["id"] for row in catalog["training_references"]], ["ref-piece"])
        self.assertEqual([row["id"] for row in catalog["products"]], ["brand-name-black"])
        dupes = [warning for warning in warnings if "duplicate id" in warning]
        self.assertEqual(len(dupes), 2)
        self.assertIn("ref-piece", dupes[0])
        self.assertIn("brand-name-black", dupes[1])

    def test_reference_hash_mismatch_still_stops_the_build(self):
        doc = self.catalog_doc()
        doc["products"][0]["image"]["sha256"] = "0" * 64
        self.examples.write_text(json.dumps(doc), encoding="utf-8")
        path = self.write_picks({"picks": []})
        with self.assertRaises(SystemExit):
            self.build.build_catalog(self.examples, path, self.root)

    def remote(self, url="https://cdn.example/a.jpg", match="exact"):
        return {
            "url": url,
            "alt": "Sample — Black",
            "source_page": "https://shop.example/products/brand-name-black",
            "kind": "retailer_hotlink",
            "variant_match": match,
            "rights": "retailer-hosted; private local viewing only; not copied or republished",
        }

    def test_https_remote_image_passes_through_unchanged(self):
        remote = self.remote()
        path = self.write_picks({"picks": [self.pick(remote_image=remote)]})
        before = path.read_bytes()
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        row = catalog["products"][0]
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(warnings, [])
        self.assertIsNone(row["image"])
        self.assertEqual(row["remote_image"], remote)
        self.assertNotIn("data:image", json.dumps(row))
        self.assertFalse((self.root / "muse-ui-upgrade" / "assets" / "nightly").exists())

    def test_http_remote_image_is_dropped_with_a_warning(self):
        path = self.write_picks({"picks": [self.pick(remote_image=self.remote("http://cdn.example/a.jpg"))]})
        before = path.read_bytes()
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        row = catalog["products"][0]
        self.assertEqual(path.read_bytes(), before)
        self.assertIsNone(row["image"])
        self.assertNotIn("remote_image", row)
        self.assertNotIn("http://", json.dumps(row))
        self.assertTrue(any("not https" in warning and "brand-name-black" in warning for warning in warnings))

    def test_null_remote_image_stays_on_the_pick(self):
        path = self.write_picks({"picks": [self.pick(remote_image=None)]})
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        row = catalog["products"][0]
        self.assertIsNone(row["image"])
        self.assertIsNone(row["remote_image"])
        self.assertEqual(warnings, [])

    def test_remote_images_survive_the_build_intact(self):
        shots = [
            self.remote("https://cdn.example/a.jpg"),
            self.remote("https://cdn.example/b.jpg", match="unverified"),
        ]
        path = self.write_picks({"picks": [self.pick(remote_image=shots[0], remote_images=shots)]})
        before = path.read_bytes()
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        row = catalog["products"][0]
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(warnings, [])
        self.assertIsNone(row["image"])
        self.assertEqual(row["remote_image"], shots[0])
        self.assertEqual(row["remote_images"], shots)
        self.assertEqual([item["url"] for item in row["remote_images"]], ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"])
        self.assertNotIn("data:image", json.dumps(row))
        self.assertFalse((self.root / "muse-ui-upgrade" / "assets" / "nightly").exists())
        exported = self.build.catalog_for_rack(catalog, public_hosted=True)
        self.assertEqual(catalog["products"][0]["remote_images"], shots)
        self.assertNotIn("remote_images", exported["products"][0])
        self.assertNotIn("remote_image", exported["products"][0])
        self.assertNotIn("cdn.example", json.dumps(exported))

    def test_public_export_omits_remote_image(self):
        remote = self.remote(match="unverified")
        path = self.write_picks({"picks": [self.pick(remote_image=remote)]})
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        self.assertEqual(warnings, [])
        catalog["training_references"][0]["remote_image"] = remote
        catalog["training_references"][0]["remote_images"] = [remote]
        exported = self.build.catalog_for_rack(catalog, public_hosted=True)
        self.assertEqual(catalog["products"][0]["remote_image"], remote)
        self.assertEqual(catalog["training_references"][0]["remote_images"], [remote])
        self.assertNotIn("remote_image", exported["products"][0])
        self.assertNotIn("remote_image", exported["training_references"][0])
        self.assertNotIn("remote_images", exported["training_references"][0])
        self.assertNotIn("cdn.example", json.dumps(exported))
        self.assertNotIn("data:image", json.dumps(exported))
        self.assertIs(self.build.catalog_for_rack(catalog, public_hosted=False), catalog)

    def test_empty_examples_still_appends_picks(self):
        doc = self.catalog_doc()
        doc["products"] = []
        self.examples.write_text(json.dumps(doc), encoding="utf-8")
        path = self.write_picks({"schema_version": "1.0", "picks": [self.pick()]})
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        self.assertEqual(warnings, [])
        self.assertEqual(catalog["training_references"], [])
        self.assertEqual([row["id"] for row in catalog["products"]], ["brand-name-black"])

    def test_design_pack_does_not_carry_remote_images(self):
        pack = ROOT / "docs" / "muse-design-pack.html"
        text = pack.read_text(encoding="utf-8")
        self.assertNotIn("remote_image", text)
        self.assertNotIn("retailer_hotlink", text)

    def test_purchase_feedback_appends_without_rewriting_dismissals(self):
        dismiss = {
            "event_id": "06eea9b3-cfa6-425f-99da-b4617140c4bb",
            "product_id": "halo-tee",
            "action": "dismiss",
            "reasons": ["fabric", "style"],
            "note": "boxy",
            "at": "2026-11-08T23:46:53-08:00",
            "product_snapshot": {
                "name": "On The List Faux Fur Cropped Vest",
                "brand": "Beyond Yoga",
                "category": "Layers",
                "color": "Evening Taupe",
                "price": 117.6,
                "source": "muse_proposal",
            },
        }
        later = {
            "event_id": "a5cfc83c-58d7-4085-8cef-4b25bb5a2b06",
            "product_id": "setactive-sport-funnel-zip-onyx",
            "action": "dismiss",
            "reasons": ["brand"],
            "note": "not sure what this brand is",
            "at": "2026-11-09T07:21:08-08:00",
            "product_snapshot": {
                "name": "Midweight Sweats Staple SET Sport Funnel Zip - Onyx",
                "brand": "Set Active",
                "category": "Athleisure",
                "color": "Onyx",
                "price": 108,
                "source": "muse_proposal",
            },
        }
        document = {
            "schema_version": "1.0",
            "updated_at": "2026-11-09T07:36:12-08:00",
            "events": [dismiss, later],
        }
        frozen = json.dumps(document["events"])
        bought = {
            "type": "purchase",
            "event_id": "buy-1",
            "product_id": "real-halo-tee",
            "brand": "Vuori",
            "title": "Halo Baby Tee",
            "color": "Oasis Blue Heather",
            "price": 51,
            "size": "XS",
            "reasons": ["Love the color", "Great fit / flattering"],
            "note": "With the grey pants.",
            "timestamp": "2026-11-10T12:00:00-08:00",
        }
        self.build.apply_purchase_event(document, bought)
        skipped = {
            "type": "purchase",
            "event_id": "buy-2",
            "product_id": "real-sander-trouser",
            "brand": "Everlane",
            "title": "The Sander Trouser",
            "color": "Black",
            "price": 168,
            "size": "",
            "reasons": [],
            "note": "",
            "timestamp": "2026-11-10T12:04:00-08:00",
        }
        self.build.apply_purchase_event(document, skipped)
        self.assertIs(document["events"][0], dismiss)
        self.assertIs(document["events"][1], later)
        self.assertEqual(json.dumps(document["events"][:2]), frozen)
        self.assertEqual(document["events"][2]["type"], "purchase")
        self.assertEqual(document["events"][2]["reasons"], ["Love the color", "Great fit / flattering"])
        self.assertEqual(document["events"][2]["note"], "With the grey pants.")
        self.assertEqual(document["events"][3]["type"], "purchase")
        self.assertEqual(document["events"][3]["reasons"], [])
        self.assertEqual(document["events"][3]["note"], "")
        original = document["events"][2]
        edited = dict(original)
        edited["reasons"] = ["Trusted brand"]
        edited["edited_at"] = "2026-11-10T15:00:00-08:00"
        self.build.apply_purchase_event(document, edited)
        self.assertEqual(len(document["events"]), 4)
        self.assertIs(document["events"][0], dismiss)
        self.assertIs(document["events"][1], later)
        self.assertIs(document["events"][2], original)
        self.assertEqual(original["reasons"], ["Love the color", "Great fit / flattering"])
        self.assertNotIn("edited_at", original)
        self.assertEqual(original["type"], "purchase")
        fresh = dict(bought)
        fresh["event_id"] = "buy-3"
        fresh["reasons"] = ["Trusted brand"]
        fresh["timestamp"] = "2026-11-10T15:00:00-08:00"
        self.build.apply_purchase_event(document, fresh)
        self.assertEqual(len(document["events"]), 5)
        self.assertEqual(document["events"][2]["reasons"], ["Love the color", "Great fit / flattering"])
        self.assertEqual(document["events"][4]["type"], "purchase")
        self.assertEqual(document["events"][4]["reasons"], ["Trusted brand"])
        parsed = json.loads(json.dumps(document))
        self.assertEqual(parsed["events"][0], dismiss)
        self.assertEqual(parsed["events"][1], later)
        self.assertEqual([row["type"] for row in parsed["events"][2:]], ["purchase", "purchase", "purchase"])
        path = self.write_picks({"schema_version": "1.0", "picks": [self.pick()]})
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        self.assertEqual(warnings, [])
        self.assertEqual([row["id"] for row in catalog["products"]], ["brand-name-black"])

    def test_closet_remove_hides_without_deleting_the_purchase(self):
        dismiss = {
            "event_id": "keep-dismiss",
            "product_id": "halo-tee",
            "action": "dismiss",
            "reasons": ["fabric"],
            "note": "boxy",
            "at": "2026-11-08T23:46:53-08:00",
            "product_snapshot": {
                "name": "Vest",
                "brand": "Beyond Yoga",
                "category": "Layers",
                "color": "Taupe",
                "price": 117.6,
                "source": "muse_proposal",
            },
        }
        document = {"schema_version": "1.0", "updated_at": "2026-11-09T07:36:12-08:00", "events": [dismiss]}
        frozen = json.dumps(dismiss)
        bought = {
            "type": "purchase",
            "event_id": "buy-1",
            "product_id": "real-halo-tee",
            "brand": "Vuori",
            "title": "Halo Baby Tee",
            "color": "Oasis Blue Heather",
            "price": 51,
            "size": "XS",
            "reasons": ["Love the color"],
            "note": "With the grey pants.",
            "timestamp": "2026-11-10T12:00:00-08:00",
        }
        self.build.apply_purchase_event(document, bought)
        self.assertEqual(self.build.closet_product_ids(document["events"]), ["real-halo-tee"])
        self.assertEqual(self.build.purchased_product_ids(document["events"]), ["real-halo-tee"])
        purchase = document["events"][1]
        document["events"].append({
            "type": "closet_remove",
            "event_id": "remove-1",
            "product_id": "real-halo-tee",
            "timestamp": "2026-11-10T18:00:00-08:00",
        })
        self.assertIs(document["events"][0], dismiss)
        self.assertEqual(json.dumps(document["events"][0]), frozen)
        self.assertIs(document["events"][1], purchase)
        self.assertEqual(purchase["type"], "purchase")
        self.assertEqual(purchase["reasons"], ["Love the color"])
        self.assertEqual(self.build.closet_product_ids(document["events"]), [])
        self.assertEqual(self.build.purchased_product_ids(document["events"]), ["real-halo-tee"])
        document["events"].append({
            "type": "not_purchased",
            "event_id": "skip-buy",
            "product_id": "real-halo-tee",
            "timestamp": "2026-11-10T18:05:00-08:00",
        })
        self.assertIs(document["events"][1], purchase)
        self.assertEqual(self.build.closet_product_ids(document["events"]), [])
        self.assertEqual(self.build.purchased_product_ids(document["events"]), ["real-halo-tee"])
        document["events"].append({
            "type": "purchase_undo",
            "event_id": "undo-1",
            "product_id": "real-halo-tee",
            "timestamp": "2026-11-10T18:10:00-08:00",
        })
        self.assertIs(document["events"][1], purchase)
        self.assertEqual(purchase["reasons"], ["Love the color"])
        self.assertEqual(self.build.closet_product_ids(document["events"]), [])
        self.assertEqual(self.build.purchased_product_ids(document["events"]), [])
        self.assertEqual(len(document["events"]), 5)
        again = dict(bought)
        again["event_id"] = "buy-2"
        again["timestamp"] = "2026-11-11T12:00:00-08:00"
        self.build.apply_purchase_event(document, again)
        self.assertEqual(
            [(row.get("type"), row.get("action"), row.get("event_id")) for row in document["events"]],
            [
                (None, "dismiss", "keep-dismiss"),
                ("purchase", None, "buy-1"),
                ("closet_remove", None, "remove-1"),
                ("not_purchased", None, "skip-buy"),
                ("purchase_undo", None, "undo-1"),
                ("purchase", None, "buy-2"),
            ],
        )
        self.assertEqual(self.build.closet_product_ids(document["events"]), ["real-halo-tee"])
        self.assertEqual(self.build.purchased_product_ids(document["events"]), ["real-halo-tee"])
        self.assertEqual(
            self.build.closet_product_ids([
                {"type": "purchase", "product_id": "a"},
                {"type": "purchase", "product_id": "b"},
                {"type": "purchase", "product_id": "a"},
                {"action": "dismiss", "product_id": "c"},
                {"type": "closet_remove", "product_id": "a"},
                {"type": "purchase", "product_id": "a"},
            ]),
            ["b", "a"],
        )
        self.assertEqual(
            self.build.closet_product_ids([
                {"type": "purchase", "product_id": "a"},
                {"type": "not_purchased", "product_id": "a"},
                {"type": "purchase_undo", "product_id": "a"},
                {"type": "purchase", "product_id": "b"},
            ]),
            ["b"],
        )
        self.assertEqual(
            self.build.purchased_product_ids([
                {"type": "purchase", "product_id": "a"},
                {"type": "closet_remove", "product_id": "a"},
                {"type": "not_purchased", "product_id": "b"},
                {"type": "purchase", "product_id": "b"},
                {"type": "purchase_undo", "product_id": "b"},
            ]),
            ["a"],
        )

    def _taxonomy(self):
        return self.build.load_taxonomy()

    def _mapped_real(self):
        picks = self.build.PICKS_PATH.read_bytes()
        examples = self.build.EXAMPLES_PATH.read_bytes()
        catalog, warnings = self.build.build_catalog(
            self.build.EXAMPLES_PATH, self.build.PICKS_PATH, self.build.ROOT
        )
        self.assertEqual(self.build.PICKS_PATH.read_bytes(), picks)
        self.assertEqual(self.build.EXAMPLES_PATH.read_bytes(), examples)
        return catalog, warnings

    def test_catalog_products_use_taxonomy_pairs(self):
        catalog, warnings = self._mapped_real()
        taxonomy = self._taxonomy()
        unmapped = [warning for warning in warnings if warning.startswith("taxonomy unmapped")]
        self.assertEqual(unmapped, [])
        self.assertGreater(len(catalog["products"]), 0)
        for product in catalog["products"]:
            self.assertTrue(
                self.build.valid_taxonomy_pair(taxonomy, product.get("category"), product.get("subcategory")),
                product.get("id"),
            )
            self.assertNotEqual(product.get("subcategory"), "Other", product.get("id"))
        for product in catalog["training_references"]:
            if not product.get("category"):
                continue
            self.assertTrue(
                self.build.valid_taxonomy_pair(taxonomy, product.get("category"), product.get("subcategory")),
                product.get("id"),
            )
        written = json.loads((ROOT / "rack" / "catalog.js").read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";"))
        self.assertEqual(
            [(row["id"], row.get("category"), row.get("subcategory")) for row in written["products"]],
            [(row["id"], row.get("category"), row.get("subcategory")) for row in catalog["products"]],
        )

    def test_legacy_mapping_covers_old_categories(self):
        taxonomy = self._taxonomy()
        cases = [
            ("Knits", "Mock Neck Cardigan", "Sweaters & Knits", "Cardigans"),
            ("Knits", "Wool Turtleneck", "Sweaters & Knits", "Turtlenecks & Mock Necks"),
            ("Knits", "Quarter Zip Sweater", "Sweaters & Knits", "Quarter & Half Zips"),
            ("Knits", "Merino V-Neck", "Sweaters & Knits", "V-Necks"),
            ("Knits", "Cable Crew Sweater", "Sweaters & Knits", "Crewnecks"),
            ("Denim", "Wide Leg Jeans", "Jeans", "Wide Leg"),
            ("Denim", "Flare Jeans", "Jeans", "Flare & Bootcut"),
            ("Denim", "Baby Bootcut Jeans", "Jeans", "Flare & Bootcut"),
            ("Denim", "Straight Jeans", "Jeans", "Straight"),
            ("Denim", "Skinny Jeans", "Jeans", "Skinny"),
            ("Athleisure", "Airlift Legging", "Activewear", "Leggings"),
            ("Activewear", "Airlift Legging", "Activewear", "Leggings"),
            ("Layers", "Luxe Bomber", "Outerwear", "Bombers & Leather"),
            ("Layers", "Alpine Vest", "Outerwear", "Vests"),
            ("Athleisure layers", "Half Zip Hoodie", "Activewear", "Hoodies & Zips"),
            ("Outerwear", "Wool Trench Coat", "Outerwear", "Coats & Trenches"),
            ("Bottoms", "Sailor Pant", "Pants", "Trousers"),
            ("Tops", "Long Sleeve Henley", "Tops", "Long Sleeve"),
            ("Tops", "Halo Baby Tee", "Tops", "Short Sleeve"),
            ("Dresses", "Alfalfa Mini Dress", "Dresses", "Mini"),
            ("Dresses", "Mockneck Sweater Dress", "Dresses", "Sweater Dresses"),
        ]
        seen = set()
        for old, name, category, subcategory in cases:
            seen.add(old)
            category_out, subcategory_out, tags, warned = self.build.map_taxonomy(
                {"id": "legacy-" + old.lower().replace(" ", "-"), "name": name, "category": old},
                taxonomy,
            )
            self.assertEqual((category_out, subcategory_out), (category, subcategory), name)
            self.assertFalse(warned, name)
            self.assertTrue(self.build.valid_taxonomy_pair(taxonomy, category_out, subcategory_out))
            self.assertIsInstance(tags, list)
        self.assertEqual(
            seen,
            {"Tops", "Bottoms", "Layers", "Athleisure", "Outerwear", "Knits", "Denim", "Activewear", "Athleisure layers", "Dresses"},
        )
        going_category, going_sub, going_tags, going_warned = self.build.map_taxonomy(
            {"id": "night-mini", "name": "Going Out Mini Dress", "category": "Dresses"},
            taxonomy,
        )
        self.assertEqual((going_category, going_sub, going_tags, going_warned), ("Dresses", "Mini", ["Going Out"], False))
        path = self.write_picks({
            "schema_version": "1.0",
            "picks": [self.pick(pid="mystery-piece", name="Mystery Piece", category="Nope")],
        })
        catalog, warnings = self.build.build_catalog(self.examples, path, self.root)
        mystery = catalog["products"][0]
        self.assertEqual(mystery["category"], "Tops")
        self.assertEqual(mystery["subcategory"], "Other")
        self.assertTrue(self.build.valid_taxonomy_pair(taxonomy, mystery["category"], mystery["subcategory"]))
        self.assertTrue(any("mystery-piece" in warning and "Other" in warning for warning in warnings))

    def test_category_then_subcategory_filter(self):
        catalog, _warnings = self._mapped_real()
        products = catalog["products"]

        def narrow(category, subcategory=None):
            rows = [row for row in products if row.get("category") == category]
            if not subcategory:
                return rows
            tag = "Going Out"
            return [
                row for row in rows
                if row.get("subcategory") == subcategory or (subcategory == tag and tag in (row.get("tags") or []))
            ]

        tops = narrow("Tops")
        long_sleeve = narrow("Tops", "Long Sleeve")
        long_ids = {row["id"] for row in long_sleeve}
        self.assertIn("real-cottonon-blue-top", long_ids)
        self.assertNotIn("real-halo-tee", long_ids)
        self.assertLess(len(long_sleeve), len(tops))
        self.assertTrue(all(row["subcategory"] == "Long Sleeve" for row in long_sleeve))
        outer = {row["id"] for row in narrow("Outerwear")}
        self.assertIn("real-cottonon-bomber", outer)
        self.assertIn("real-alpine-vest", outer)
        self.assertNotIn("real-cottonon-blue-top", outer)
        vests = {row["id"] for row in narrow("Outerwear", "Vests")}
        self.assertIn("real-alpine-vest", vests)
        self.assertNotIn("real-cottonon-bomber", vests)
        self.assertIn("reformation-blair-high-rise-baby-bootcut-jeans-melville", {row["id"] for row in narrow("Jeans", "Flare & Bootcut")})
        tagged = {
            "id": "tagged-mini",
            "category": "Dresses",
            "subcategory": "Mini",
            "tags": ["Going Out"],
        }
        going = [
            row for row in [tagged]
            if row["category"] == "Dresses" and (row["subcategory"] == "Going Out" or "Going Out" in row["tags"])
        ]
        self.assertEqual([row["id"] for row in going], ["tagged-mini"])

    def test_script_never_writes_the_picks_file(self):
        source = BUILD_PATH.read_text(encoding="utf-8")
        self.assertEqual(source.count("write_text"), 2)
        self.assertNotIn("urlopen", source)
        self.assertNotIn("write_bytes", source)
        self.assertNotIn("PICKS_PATH.write", source)
        self.assertNotIn("EXAMPLES_PATH.write", source)
        self.assertIn("NIGHTLY_PICKS.json", source)
        self.assertIn("never writes", source)
        self.assertIn("local-config.js", source)

    def test_local_scan_config_stays_out_of_logs(self):
        secret = "scan-key-should-not-leak"
        missing = self.root / "missing-muse.local.json"
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            empty = self.build.read_local_config(missing)
            self.assertFalse(missing.exists())
            self.assertEqual(empty, {
                "present": False,
                "scan_webhook_url": "",
                "scan_sender_key": "",
                "scan_key_header": "",
            })
            empty_js = self.root / "empty-local-config.js"
            self.build.write_local_config(empty, empty_js)
            bad = self.root / "bad.json"
            bad.write_text("{", encoding="utf-8")
            bad_cfg = self.build.read_local_config(bad)
            self.assertTrue(bad_cfg["present"])
            self.assertEqual(bad_cfg["scan_sender_key"], "")
            self.assertEqual(bad_cfg["scan_webhook_url"], "")
            listed = self.root / "listed.json"
            listed.write_text("[]", encoding="utf-8")
            listed_cfg = self.build.read_local_config(listed)
            self.assertTrue(listed_cfg["present"])
            self.assertEqual(listed_cfg["scan_sender_key"], "")
            src = self.root / "muse.local.json"
            src.write_text(json.dumps({
                "scan_webhook_url": "https://scan.example.test/hook",
                "scan_sender_key": secret + "</script>",
                "scan_key_header": "X-Scan-Key",
                "ignored": 12,
            }), encoding="utf-8")
            cfg = self.build.read_local_config(src)
            self.assertTrue(cfg["present"])
            self.assertEqual(cfg["scan_webhook_url"], "https://scan.example.test/hook")
            self.assertEqual(cfg["scan_key_header"], "X-Scan-Key")
            self.assertEqual(cfg["scan_sender_key"], secret + "</script>")
            self.assertNotIn("ignored", cfg)
            out = self.root / "local-config.js"
            self.build.write_local_config(cfg, out)
            unsafe = dict(cfg)
            unsafe["scan_webhook_url"] = "https://user:secret@scan.example.test/hook"
            unsafe_js = self.root / "unsafe-local-config.js"
            self.build.write_local_config(unsafe, unsafe_js)
        logs = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn(secret, logs)
        text = out.read_text(encoding="utf-8")
        self.assertEqual(text, 'var MUSE_LOCAL = {"present": true, "scan_url": true};\n')
        self.assertNotIn(secret, text)
        self.assertNotIn("scan_sender_key", text)
        self.assertNotIn("scan_webhook_url", text)
        self.assertNotIn("scan.example.test", text)
        self.assertNotIn("<", text)
        unsafe_text = unsafe_js.read_text(encoding="utf-8")
        self.assertEqual(unsafe_text, 'var MUSE_LOCAL = {"present": true, "scan_url": false};\n')
        self.assertNotIn("user:secret", unsafe_text)
        empty_text = empty_js.read_text(encoding="utf-8")
        self.assertEqual(
            empty_text,
            'var MUSE_LOCAL = {"present": false, "scan_url": false};\n',
        )
        example = json.loads((ROOT / "muse-ui-upgrade" / "muse.local.example.json").read_text(encoding="utf-8"))
        self.assertEqual(example, {
            "scan_webhook_url": "",
            "scan_sender_key": "",
            "scan_key_header": "",
        })
        gitignore = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("muse-ui-upgrade/muse.local.json", gitignore)
        self.assertIn("rack/local-config.js", gitignore)
        self.assertNotIn("muse.local.example.json", gitignore)


if __name__ == "__main__":
    unittest.main()

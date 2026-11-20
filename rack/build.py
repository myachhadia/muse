#!/usr/bin/env python3
"""Refresh rack/catalog.js from the local product file and nightly picks.

Reads muse-ui-upgrade/REAL_PRODUCT_EXAMPLES.json and, when present,
muse-ui-upgrade/NIGHTLY_PICKS.json. Reference products stay on
training_references for style training. catalog.products is the rack
display list, which is the nightly picks. This script never writes the
picks file. It also writes rack/local-config.js from
muse-ui-upgrade/muse.local.json when that file exists, and an empty
config when it does not. That browser file only records whether the
local file is present and whether a scan URL exists. It does not include
the webhook URL or the sender key, and it does not print those values. It does not
download, hash, or store retailer photos. A
remote_image with an https url is copied through for the private local
rack. remote_images, when present, is copied through in the same order.
catalog_for_rack with public_hosted=True drops remote_image and
remote_images from products and training_references so a public or hosted
export does not inline or publish those urls.
"""
import hashlib
import json
import pathlib
import sys
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXAMPLES_PATH = ROOT / "muse-ui-upgrade" / "REAL_PRODUCT_EXAMPLES.json"
PICKS_PATH = ROOT / "muse-ui-upgrade" / "NIGHTLY_PICKS.json"
OUT_PATH = pathlib.Path(__file__).resolve().parent / "catalog.js"
LOCAL_CONFIG_PATH = ROOT / "muse-ui-upgrade" / "muse.local.json"
LOCAL_JS_PATH = pathlib.Path(__file__).resolve().parent / "local-config.js"
TAXONOMY_PATH = pathlib.Path(__file__).resolve().parent / "taxonomy.js"


def verify_reference_image(product, root):
    image = product["image"]
    path = root / "muse-ui-upgrade" / image["path"]
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != image["sha256"]:
        raise SystemExit(f"hash mismatch {product['id']}: {digest}")


def load_picks(path):
    if not path.is_file():
        return [], [f"nightly picks missing: {path}"]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as err:
        return [], [f"nightly picks invalid: {err}"]
    if not isinstance(data, dict) or not isinstance(data.get("picks"), list):
        return [], ["nightly picks invalid: expected an object with a picks array"]
    return data["picks"], []


def check_pick_image(pick, root):
    image = pick.get("image", None)
    if image is None:
        return None
    pid = pick.get("id")
    if not isinstance(image, dict) or not image.get("path") or not image.get("sha256"):
        return f"nightly pick rejected, image is not verifiable: {pid}"
    path = root / "muse-ui-upgrade" / image["path"]
    try:
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError as err:
        return f"nightly pick rejected, image unreadable: {pid}: {err}"
    if digest != image["sha256"]:
        return f"nightly pick rejected, hash mismatch: {pid}"
    return None


def remote_url_is_https(url):
    if not isinstance(url, str):
        return False
    parsed = urlparse(url)
    return parsed.scheme == "https" and bool(parsed.hostname)


def apply_remote_image(pick):
    """Keep a valid remote_image object as Muse wrote it.

    A missing or null remote_image stays as it is. Any other value whose url
    is not https is removed from the catalog copy. The picks file is untouched.
    """
    if "remote_image" not in pick or pick.get("remote_image") is None:
        return pick, None
    remote = pick.get("remote_image")
    if isinstance(remote, dict) and remote_url_is_https(remote.get("url")):
        return pick, None
    copied = dict(pick)
    copied.pop("remote_image", None)
    return copied, f"nightly remote_image dropped, url is not https: {pick.get('id')}"


def apply_remote_images(pick):
    """Keep an https remote_images list as Muse wrote it.

    Entries stay in order and are not rewritten. A url that is not https is
    removed from the catalog copy. A missing or empty list stays as it is so
    the rack can fall back to remote_image. The picks file is untouched.
    """
    if "remote_images" not in pick or pick.get("remote_images") is None:
        return pick, None
    rows = pick.get("remote_images")
    if rows == []:
        return pick, None
    if not isinstance(rows, list):
        copied = dict(pick)
        copied.pop("remote_images", None)
        return copied, f"nightly remote_images dropped, not a list: {pick.get('id')}"
    kept = []
    dropped = False
    for row in rows:
        if isinstance(row, dict) and remote_url_is_https(row.get("url")):
            kept.append(row)
        else:
            dropped = True
    if not dropped:
        return pick, None
    copied = dict(pick)
    if kept:
        copied["remote_images"] = kept
    else:
        copied.pop("remote_images", None)
    return copied, f"nightly remote_images dropped a url that is not https: {pick.get('id')}"


def _strip_hotlinks(rows):
    if not isinstance(rows, list):
        return
    for product in rows:
        if isinstance(product, dict):
            product.pop("remote_image", None)
            product.pop("remote_images", None)


def catalog_for_rack(catalog, public_hosted=False):
    """Local rack catalog, or a public/hosted copy with retailer hotlinks removed."""
    if not public_hosted:
        return catalog
    exported = json.loads(json.dumps(catalog))
    if isinstance(exported, dict):
        _strip_hotlinks(exported.get("products"))
        _strip_hotlinks(exported.get("training_references"))
    return exported


def merge_picks(products, picks, root, reserved_ids=None):
    warnings = []
    seen = set()
    for pid in reserved_ids or []:
        if isinstance(pid, str):
            seen.add(pid)
    for product in products:
        if isinstance(product, dict) and isinstance(product.get("id"), str):
            seen.add(product["id"])
    merged = list(products)
    for pick in picks:
        if not isinstance(pick, dict):
            warnings.append("nightly pick skipped: not an object")
            continue
        pid = pick.get("id")
        if not isinstance(pid, str) or not pid.strip():
            warnings.append("nightly pick skipped: missing id")
            continue
        if pid in seen:
            warnings.append(f"nightly pick rejected, duplicate id: {pid}")
            continue
        url = pick.get("product_url")
        if not isinstance(url, str) or not url.strip():
            warnings.append(f"nightly pick rejected, missing product_url: {pid}")
            continue
        image_warning = check_pick_image(pick, root)
        if image_warning:
            warnings.append(image_warning)
            continue
        pick, remote_warning = apply_remote_image(pick)
        if remote_warning:
            warnings.append(remote_warning)
        pick, images_warning = apply_remote_images(pick)
        if images_warning:
            warnings.append(images_warning)
        seen.add(pid)
        merged.append(pick)
    return merged, warnings


def load_taxonomy(path=None):
    text = pathlib.Path(path or TAXONOMY_PATH).read_text(encoding="utf-8")
    raw = text.split("=", 1)[1].strip()
    if raw.endswith(";"):
        raw = raw[:-1]
    data = json.loads(raw)
    if not isinstance(data, dict) or not isinstance(data.get("categories"), list):
        raise SystemExit("taxonomy is invalid")
    return data


def valid_taxonomy_pair(taxonomy, category, subcategory):
    fallback = taxonomy.get("fallbackSubcategory") or "Other"
    for entry in taxonomy.get("categories") or []:
        if entry.get("name") != category:
            continue
        names = [sub.get("name") for sub in entry.get("subcategories") or [] if isinstance(sub, dict)]
        if subcategory in names:
            return True
        if subcategory == fallback:
            return True
        if not names and subcategory == category:
            return True
    return False


def _blob(product):
    parts = [product.get("name") or "", product.get("subtype") or "", product.get("id") or ""]
    return " ".join(str(part) for part in parts).lower()


def _has(text, *phrases):
    return any(phrase in text for phrase in phrases)


def _dresses_sub(text):
    if _has(text, "sweater", "turtleneck", "mockneck", "mock neck", "mock-neck"):
        return "Sweater Dresses"
    if "mini" in text:
        return "Mini"
    if "maxi" in text:
        return "Maxi"
    if "midi" in text:
        return "Midi"
    if "going out" in text:
        return "Going Out"
    return "Other"


def _jeans_sub(text):
    if "wide" in text:
        return "Wide Leg"
    if _has(text, "flare", "bootcut", "boot cut"):
        return "Flare & Bootcut"
    if "skinny" in text:
        return "Skinny"
    if "baggy" in text:
        return "Baggy"
    if _has(text, "straight", "stovepipe"):
        return "Straight"
    return "Other"


def _pants_sub(text):
    if "legging" in text:
        return "Leggings"
    if _has(text, "jogger", "sweatpant", "lounge", "track pant"):
        return "Joggers & Lounge"
    if _has(text, "wide", "wideleg"):
        return "Wide Leg"
    if _has(text, "trouser", "pant"):
        return "Trousers"
    return "Other"


def _skirts_sub(text):
    if "skort" in text:
        return "Skorts"
    if "short" in text and "skirt" not in text:
        return "Shorts"
    if "mini" in text:
        return "Mini Skirts"
    if _has(text, "midi", "maxi"):
        return "Midi & Maxi Skirts"
    if "skirt" in text:
        return "Mini Skirts"
    return "Other"


def _outerwear_sub(text):
    if "blazer" in text:
        return "Blazers"
    if _has(text, "trench", "coat", "long down"):
        return "Coats & Trenches"
    if _has(text, "bomber", "leather"):
        return "Bombers & Leather"
    if "vest" in text:
        return "Vests"
    if _has(text, "jacket", "puffer"):
        return "Jackets"
    return "Other"


def _active_sub(text):
    if "legging" in text:
        return "Leggings"
    if "hoodie" in text:
        return "Hoodies & Zips"
    if "jacket" in text:
        return "Jackets"
    if "zip" in text:
        return "Hoodies & Zips"
    return "Tops & Bras"


def _knits_sub(text):
    if "cardigan" in text:
        return "Cardigans"
    if _has(text, "quarter", "1/4", "half zip", "half-zip", "zip"):
        return "Quarter & Half Zips"
    if _has(text, "turtleneck", "mock"):
        return "Turtlenecks & Mock Necks"
    if _has(text, "v-neck", "v neck"):
        return "V-Necks"
    if "crew" in text:
        return "Crewnecks"
    return "Knit Tops"


def _tops_sub(text):
    if "bodysuit" in text:
        return "Bodysuits"
    if _has(text, "tank", "cami", "halter"):
        return "Tanks & Camis"
    if _has(text, "long sleeve", "long-sleeve", "longsleeve", "3/4", "three-quarter", "henley"):
        return "Long Sleeve"
    if _has(text, "short sleeve", "short-sleeve", "t-shirt", "t shirt", "tee"):
        return "Short Sleeve"
    if _has(text, "blouse", "shirt", "button-down", "button down"):
        return "Blouses & Shirts"
    if "going out" in text:
        return "Going Out"
    if "knit" in text:
        return None
    return "Other"


def map_taxonomy(product, taxonomy=None):
    """Return category, subcategory, tags, and whether the pair fell back to Other."""
    taxonomy = taxonomy or load_taxonomy()
    fallback = taxonomy.get("fallbackSubcategory") or "Other"
    text = _blob(product)
    old = product.get("category")
    old = old.strip() if isinstance(old, str) else ""
    category = ""
    subcategory = ""

    if _has(text, "matching set", "co-ord", "two-piece", "two piece"):
        category, subcategory = "Sets & Matching", "Sets & Matching"
    elif "dress" in text or old == "Dresses":
        category, subcategory = "Dresses", _dresses_sub(text)
    elif "skort" in text or ("skirt" in text and "shirt" not in text):
        category, subcategory = "Skirts & Shorts", _skirts_sub(text)
    elif ("jean" in text or old == "Denim") and not _has(text, "jacket", "bomber"):
        category, subcategory = "Jeans", _jeans_sub(text)
    elif old == "Knits":
        category, subcategory = "Sweaters & Knits", _knits_sub(text)
    elif "cardigan" in text:
        category, subcategory = "Sweaters & Knits", "Cardigans"
    elif "vest" in text and "sweater" not in text:
        category, subcategory = "Outerwear", "Vests"
    elif old in ("Layers", "Outerwear", "Athleisure layers"):
        if "hoodie" in text or (old == "Athleisure layers" and _has(text, "zip", "pullover")):
            category, subcategory = "Activewear", "Hoodies & Zips"
        else:
            category, subcategory = "Outerwear", _outerwear_sub(text)
    elif old in ("Athleisure", "Activewear"):
        if "legging" not in text and _has(text, "sweatpant", "jogger", "track pant", "trouser", "pant"):
            category, subcategory = "Pants", _pants_sub(text)
        else:
            category, subcategory = "Activewear", _active_sub(text)
    elif old == "Bottoms" or _has(text, "trouser", "pant", "legging"):
        category, subcategory = "Pants", _pants_sub(text)
    elif old == "Tops":
        guessed = _tops_sub(text)
        if guessed is None:
            category, subcategory = "Sweaters & Knits", "Knit Tops"
        else:
            category, subcategory = "Tops", guessed
    elif old:
        category, subcategory = "Tops", fallback
    else:
        return product.get("category"), product.get("subcategory"), product.get("tags") if isinstance(product.get("tags"), list) else [], False

    if not valid_taxonomy_pair(taxonomy, category, subcategory):
        category, subcategory = "Tops", fallback
    tags = ["Going Out"] if subcategory == "Going Out" or "going out" in text else []
    warned = subcategory == fallback
    return category, subcategory, tags, warned


def apply_taxonomy(products, taxonomy=None):
    """Map legacy category labels onto the shared taxonomy. Source files stay untouched."""
    taxonomy = taxonomy or load_taxonomy()
    warnings = []
    for product in products or []:
        if not isinstance(product, dict):
            continue
        old = product.get("category")
        if not isinstance(old, str) or not old.strip():
            continue
        category, subcategory, tags, warned = map_taxonomy(product, taxonomy)
        product["category"] = category
        product["subcategory"] = subcategory
        product["tags"] = tags
        if warned:
            warnings.append(f"taxonomy unmapped: {product.get('id')} → {category} / {subcategory}")
    return warnings


def build_catalog(examples_path, picks_path, root):
    catalog = json.loads(pathlib.Path(examples_path).read_text(encoding="utf-8"))
    if not isinstance(catalog, dict) or not isinstance(catalog.get("products"), list):
        raise SystemExit("product catalog is invalid")
    training = catalog["products"]
    for product in training:
        verify_reference_image(product, root)
    picks, warnings = load_picks(pathlib.Path(picks_path))
    reserved = [
        product["id"]
        for product in training
        if isinstance(product, dict) and isinstance(product.get("id"), str)
    ]
    displayed, pick_warnings = merge_picks([], picks, root, reserved_ids=reserved)
    warnings.extend(pick_warnings)
    catalog["training_references"] = training
    catalog["products"] = displayed
    warnings.extend(apply_taxonomy(displayed))
    warnings.extend(apply_taxonomy(training))
    return catalog, warnings


def apply_purchase_event(document, event):
    """Append a purchase event. An event_id already in the file is left as it is.

    Earlier events stay in place and are not rewritten.
    """
    if not isinstance(document, dict) or not isinstance(document.get("events"), list):
        raise ValueError("feedback document")
    if not isinstance(event, dict) or event.get("type") != "purchase":
        raise ValueError("purchase event")
    reasons = event.get("reasons", [])
    if reasons is None:
        reasons = []
    if not isinstance(reasons, list) or any(not isinstance(item, str) for item in reasons):
        raise ValueError("reasons")
    price = event.get("price", None)
    if isinstance(price, bool) or (price is not None and not isinstance(price, (int, float))):
        raise ValueError("price")
    purchase = {
        "type": "purchase",
        "product_id": event.get("product_id") or "",
        "brand": event.get("brand") or "",
        "title": event.get("title") or "",
        "color": event.get("color") or "",
        "price": price,
        "size": event.get("size") or "",
        "reasons": list(reasons),
        "note": event.get("note") or "",
        "timestamp": event.get("timestamp") or "",
    }
    if event.get("event_id"):
        purchase["event_id"] = event["event_id"]
    if event.get("edited_at"):
        purchase["edited_at"] = event["edited_at"]
    events = document["events"]
    event_id = purchase.get("event_id")
    if event_id:
        for existing in events:
            if isinstance(existing, dict) and existing.get("event_id") == event_id:
                return document
    events.append(purchase)
    return document


def _product_id(event):
    if not isinstance(event, dict):
        return ""
    product_id = event.get("product_id")
    return product_id if isinstance(product_id, str) else ""


def _event_kind(event):
    return event.get("type") or event.get("action")


def closet_product_ids(events):
    """Active closet ids from purchase, purchase_undo, and closet_remove events.

    A purchase puts the product in the closet. A later purchase_undo or
    closet_remove hides it. Earlier events stay in the list and are not deleted.
    A not_purchased event does not change the closet.
    """
    active = {}
    for event in events or []:
        product_id = _product_id(event)
        if not product_id:
            continue
        kind = _event_kind(event)
        if kind == "purchase":
            active[product_id] = True
        elif kind in ("purchase_undo", "closet_remove"):
            active.pop(product_id, None)
    return list(active)


def purchased_product_ids(events):
    """Ids whose latest purchase has not been undone.

    closet_remove hides the closet row and leaves the purchase in place.
    purchase_undo clears it. not_purchased is not a purchase and not an undo.
    """
    purchased = {}
    for event in events or []:
        product_id = _product_id(event)
        if not product_id:
            continue
        kind = _event_kind(event)
        if kind == "purchase":
            purchased[product_id] = True
        elif kind == "purchase_undo":
            purchased.pop(product_id, None)
    return list(purchased)


def write_catalog(catalog, out_path):
    pathlib.Path(out_path).write_text(
        "var MUSE_CATALOG = " + json.dumps(catalog, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )


def read_local_config(path):
    """Copy scan settings. A missing file stays empty and is not created."""
    empty = {
        "present": False,
        "scan_webhook_url": "",
        "scan_sender_key": "",
        "scan_key_header": "",
    }
    if not pathlib.Path(path).is_file():
        return empty
    try:
        data = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        empty["present"] = True
        return empty
    if not isinstance(data, dict):
        empty["present"] = True
        return empty

    def text(key):
        value = data.get(key, "")
        return value.strip() if isinstance(value, str) else ""

    return {
        "present": True,
        "scan_webhook_url": text("scan_webhook_url"),
        "scan_sender_key": text("scan_sender_key"),
        "scan_key_header": text("scan_key_header"),
    }


def scan_url_ok(url):
    """True when the browser should offer Scan for more.

    The webhook address itself stays out of the browser file.
    """
    if not isinstance(url, str):
        return False
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    if parsed.username or parsed.password:
        return False
    return True


def browser_local_config(config):
    """Fields the rack page is allowed to see."""
    if not isinstance(config, dict):
        config = {}
    url = config.get("scan_webhook_url", "")
    return {
        "present": config.get("present") is True,
        "scan_url": scan_url_ok(url if isinstance(url, str) else ""),
    }


def write_local_config(config, out_path):
    public = browser_local_config(config)
    payload = json.dumps(public, ensure_ascii=True)
    payload = payload.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    pathlib.Path(out_path).write_text("var MUSE_LOCAL = " + payload + ";\n", encoding="utf-8")


def main():
    picks_before = PICKS_PATH.read_bytes() if PICKS_PATH.is_file() else None
    examples_before = EXAMPLES_PATH.read_bytes() if EXAMPLES_PATH.is_file() else None
    catalog, warnings = build_catalog(EXAMPLES_PATH, PICKS_PATH, ROOT)
    write_catalog(catalog_for_rack(catalog, public_hosted=False), OUT_PATH)
    write_local_config(read_local_config(LOCAL_CONFIG_PATH), LOCAL_JS_PATH)
    if picks_before is not None and PICKS_PATH.read_bytes() != picks_before:
        raise SystemExit("build must not write NIGHTLY_PICKS.json")
    if examples_before is not None and EXAMPLES_PATH.read_bytes() != examples_before:
        raise SystemExit("build must not write REAL_PRODUCT_EXAMPLES.json")
    for warning in warnings:
        print("warning:", warning, file=sys.stderr)
    print(OUT_PATH, len(catalog["products"]), "products")


if __name__ == "__main__":
    main()

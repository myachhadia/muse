"""In-memory stand-in for Supabase Auth and the user-state tables.

The local rack uses this only when SUPABASE_URL and SUPABASE_ANON_KEY are
unset or still the placeholders. It accepts a non-empty password and then
discards it. Nothing here stores a password, places an order, or takes payment.
"""

import json
import threading
import uuid
from datetime import datetime, timezone
from urllib.parse import parse_qs

TABLES = (
    "profiles",
    "brands",
    "styles",
    "items",
    "saves",
    "dismissals",
    "purchase_records",
    "closet_items",
    "feedback_events",
)
FEEDBACK_ACTIONS = {"save", "unsave", "dismiss", "purchase", "closet_add", "like", "rating"}
DROPPED = {
    "card",
    "cvv",
    "pan",
    "password",
    "payment_method",
    "stripe",
    "order_placed",
    "payment_captured",
    "service_role",
    "user_id",
}


def _token_fields(raw):
    """Password grant fields. GoTrue wants JSON; the older form body still works here."""
    try:
        text = raw.decode("utf-8")
    except UnicodeError as exc:
        raise ValueError("body") from exc
    if text.lstrip().startswith("{"):
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ValueError("body") from exc
        if not isinstance(data, dict):
            raise ValueError("body")
        email = data.get("email") if isinstance(data.get("email"), str) else ""
        password = data.get("password")
        if not isinstance(password, str):
            password = "" if password is None else str(password)
        return email.strip().lower(), password
    form = parse_qs(text)
    email = (form.get("email") or [""])[0].strip().lower()
    password = (form.get("password") or [""])[0]
    return email, password


class FixtureBackend:
    def __init__(self):
        self._lock = threading.Lock()
        self._email_user = {}
        self._tokens = {}
        self._rows = {name: [] for name in TABLES}

    def handle(self, method, target, headers, raw):
        path, _, query = target.partition("?")
        headers = {str(key).lower(): value for key, value in (headers or {}).items()}
        if path == "/auth/v1/token":
            return self._token(method, query, raw)
        if path.startswith("/rest/v1/"):
            return self._rest(method, path[len("/rest/v1/"):], query, headers, raw)
        return 404, {"message": "not_found"}

    def _token(self, method, query, raw):
        if method != "POST":
            return 405, {"message": "method"}
        grant = (parse_qs(query).get("grant_type") or [""])[0]
        if grant != "password":
            return 400, {"message": "unsupported_grant"}
        try:
            email, password = _token_fields(raw)
        except ValueError:
            return 400, {"message": "body"}
        if "@" not in email or not password:
            return 400, {"message": "invalid_grant"}
        with self._lock:
            user_id = self._email_user.get(email)
            if not user_id:
                user_id = str(uuid.uuid4())
                self._email_user[email] = user_id
            token = "fixture." + user_id
            self._tokens[token] = user_id
        return 200, {
            "access_token": token,
            "refresh_token": "fixture-refresh." + user_id,
            "expires_in": 3600,
            "token_type": "bearer",
            "user": {"id": user_id, "email": email},
        }

    def _user(self, headers):
        apikey = headers.get("apikey", "")
        if not apikey or "service_role" in apikey:
            return None
        auth = headers.get("authorization", "")
        if not auth.lower().startswith("bearer "):
            return None
        token = auth.split(" ", 1)[1].strip()
        return self._tokens.get(token)

    def _rest(self, method, spec, query, headers, raw):
        user = self._user(headers)
        if not user:
            return 401, {"message": "not_authenticated", "code": "42501"}
        table = spec.split("?", 1)[0]
        if table not in self._rows:
            return 404, {"message": "not_found"}
        body = None
        if raw:
            try:
                body = json.loads(raw.decode("utf-8"))
            except (UnicodeError, json.JSONDecodeError):
                return 400, {"message": "body"}
            if not isinstance(body, dict):
                return 400, {"message": "body"}
        filters, order = _query(query)
        represent = "return=representation" in headers.get("prefer", "")
        with self._lock:
            matched = [
                row for row in self._rows[table]
                if row["user_id"] == user and _match(row, filters)
            ]
            if method == "GET":
                return 200, [_public(row) for row in _order(matched, order)]
            if method == "POST":
                if table == "feedback_events" and (body or {}).get("action") not in FEEDBACK_ACTIONS:
                    return 400, {"message": "action"}
                if _conflict(self._rows[table], user, table, body or {}):
                    return 409, {"message": "duplicate", "code": "23505"}
                owned = _owned(self._rows, user, table, body or {})
                if owned is not True:
                    return 404, {"message": owned, "code": "P0001"}
                row = _new_row(table, user, body or {})
                self._rows[table].append(row)
                return (201, [_public(row)]) if represent else (201, [])
            if method == "PATCH":
                for row in matched:
                    _apply_patch(table, row, body or {})
                return 200, [_public(row) for row in matched]
            if method == "DELETE":
                removed = list(matched)
                self._rows[table] = [row for row in self._rows[table] if row not in removed]
                return 200, [_public(row) for row in removed]
        return 405, {"message": "method"}


def _query(query):
    filters = []
    order = None
    for key, values in parse_qs(query, keep_blank_values=True).items():
        if key in ("select",):
            continue
        if key == "order":
            order = values[0]
            continue
        raw = values[0]
        if raw.startswith("eq."):
            filters.append((key, "eq", raw[3:]))
        elif raw.startswith("gt."):
            filters.append((key, "gt", raw[3:]))
    return filters, order


def _match(row, filters):
    for key, op, value in filters:
        if op == "gt":
            if not _after(row.get(key), value):
                return False
        elif str(row.get(key)) != value:
            return False
    return True


def _after(left, right):
    left_time = _parse_time(left)
    right_time = _parse_time(right)
    if left_time is None or right_time is None:
        return str(left) > str(right)
    return left_time > right_time


def _parse_time(value):
    if not isinstance(value, str) or "T" not in value:
        return None
    text = value.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def _order(rows, order):
    if not order:
        return rows
    field, _, direction = order.partition(".")
    return sorted(rows, key=lambda row: str(row.get(field) or ""), reverse=direction == "desc")


def _clean(body):
    return {key: value for key, value in body.items() if key not in DROPPED}


def _conflict(rows, user, table, body):
    if table == "items":
        return any(row["user_id"] == user and row["url"] == body.get("url") for row in rows)
    if table in ("saves", "dismissals"):
        return any(row["user_id"] == user and row["item_id"] == body.get("item_id") for row in rows)
    return False


def _owned(tables, user, table, body):
    item_id = body.get("item_id")
    if table in ("saves", "dismissals", "purchase_records", "feedback_events") or (table == "closet_items" and item_id):
        if not item_id:
            return "item_not_found"
        if not any(row["id"] == item_id and row["user_id"] == user for row in tables["items"]):
            return "item_not_found"
    purchase_id = body.get("purchase_record_id")
    if table == "closet_items" and purchase_id:
        if not any(row["id"] == purchase_id and row["user_id"] == user for row in tables["purchase_records"]):
            return "purchase_not_found"
    return True


def _stamp():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _new_row(table, user, body):
    body = _clean(body)
    now = _stamp()
    row = {"id": str(uuid.uuid4()), "user_id": user, "created_at": now}
    if table == "items":
        bot = _bot_fields(body)
        row.update({
            "source": "bot" if bot else "user",
            "external_id": None,
            "url": body.get("url"),
            "title": body.get("title"),
            "price_amount": body.get("price_amount"),
            "price_currency": body.get("price_currency"),
            "image_url": body.get("image_url"),
            "brand_name": body.get("brand_name"),
            "category": body.get("category") if bot else None,
            "why_picked": body.get("why_picked") if bot else None,
            "recommendation_source": body.get("recommendation_source") if bot else None,
            "expires_at": body.get("expires_at") if bot else None,
        })
    elif table == "saves":
        row["item_id"] = body.get("item_id")
    elif table == "dismissals":
        row["item_id"] = body.get("item_id")
        row["reason"] = body.get("reason")
    elif table == "purchase_records":
        row["item_id"] = body.get("item_id")
        row["note"] = body.get("note") or ""
        row["kind"] = "approval"
        row["recorded_at"] = now
    elif table == "closet_items":
        row["item_id"] = body.get("item_id")
        row["purchase_record_id"] = body.get("purchase_record_id")
        row["title"] = body.get("title")
        row["url"] = body.get("url")
        row["note"] = body.get("note") or ""
    elif table == "feedback_events":
        row["item_id"] = body.get("item_id")
        row["action"] = body.get("action")
        row["reason"] = body.get("reason") or ""
        row["note"] = body.get("note") or ""
        chips = body.get("reason_chips") or []
        row["reason_chips"] = chips if isinstance(chips, list) else []
    return row


def _bot_fields(body):
    return (
        body.get("source") == "bot"
        and isinstance(body.get("category"), str)
        and body.get("category").strip()
        and isinstance(body.get("why_picked"), str)
        and body.get("why_picked").strip()
        and isinstance(body.get("recommendation_source"), str)
        and body.get("recommendation_source").strip()
    )


def _apply_patch(table, row, body):
    body = _clean(body)
    if table == "items":
        for key in (
            "title",
            "image_url",
            "brand_name",
            "price_amount",
            "price_currency",
            "category",
            "why_picked",
            "recommendation_source",
            "expires_at",
        ):
            if key in body:
                row[key] = body[key]
        if body.get("source") == "bot" and _bot_fields({**row, "source": "bot"}):
            row["source"] = "bot"
    elif table == "dismissals" and "reason" in body:
        row["reason"] = body["reason"]


def _public(row):
    return {key: value for key, value in row.items() if key != "user_id"}

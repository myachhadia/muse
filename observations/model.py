"""Shared types for the PR6 job contract. No network and no secrets."""

from __future__ import annotations

import hashlib
import ipaddress
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

PACIFIC = ZoneInfo("America/Los_Angeles")
STOCK = {"in_stock", "out_of_stock", "preorder", "backorder", "unknown"}
JOB_STATUSES = {"succeeded", "partial", "failed", "timed_out", "cancelled"}
FORBIDDEN_KEYS = {
    "ownerid",
    "feedback",
    "saved",
    "queued",
    "dismissed",
    "purchases",
    "closet",
    "purchaseapproval",
    "purchaseapprovals",
    "secret",
    "token",
    "senderkey",
    "webhooksecret",
    "password",
    "authorization",
}


class ContractError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class IntegrationDisabled(ContractError):
    def __init__(self):
        super().__init__("live_dispatch_disabled")


@dataclass(frozen=True)
class Caller:
    """Identity comes from the server session, never from a worker payload."""

    owner_id: str
    scopes: frozenset
    revoked: bool = False


def parse_time(value):
    if value is None:
        return None
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ContractError("malformed_schema")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as err:
        raise ContractError("malformed_schema") from err
    if parsed.tzinfo is None:
        raise ContractError("malformed_schema")
    return parsed.astimezone(timezone.utc)


def iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def format_pacific(value: datetime) -> str:
    """English Pacific label. Month names do not follow the machine locale."""
    local = value.astimezone(PACIFIC)
    hour = str(local.hour % 12 or 12)
    minute = local.strftime("%M")
    ampm = "AM" if local.hour < 12 else "PM"
    month = _MONTHS[local.month - 1]
    return f"{month} {local.day}, {local.year}, {hour}:{minute} {ampm} Pacific"


def parse_money(value):
    if value is None:
        return None
    if isinstance(value, float) or isinstance(value, bool):
        raise ContractError("malformed_schema")
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError) as err:
        raise ContractError("malformed_schema") from err
    return format(amount, "f")


def key_name(name: str) -> str:
    return "".join(ch for ch in str(name).lower() if ch.isalnum())


def reject_forbidden(value):
    if isinstance(value, dict):
        for key, item in value.items():
            if key_name(key) in FORBIDDEN_KEYS:
                raise ContractError("forbidden_field")
            reject_forbidden(item)
    elif isinstance(value, list):
        for item in value:
            reject_forbidden(item)


def is_public_https(url: str) -> bool:
    """Registry gate only. Live fetches still need DNS and redirect checks."""
    if not isinstance(url, str) or not url:
        return False
    parsed = urlparse(url)
    if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
        return False
    host = (parsed.hostname or "").lower().strip("[]")
    if not host or host == "localhost" or host.endswith(".local") or host.endswith(".localhost"):
        return False
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and not address.is_global:
        return False
    return True


def canonical_hash(payload: dict) -> str:
    body = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(body.encode("utf-8")).hexdigest()

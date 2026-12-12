"""Server-side Meta Conversions API (CAPI) forwarder & Shopify HMAC verification.

Builds spec-compliant Meta CAPI payloads:
- SHA-256 normalized user_data (em, ph, fn, ln, ct, st, zp, country)
- Browser deduplication via shared event_id + fbp / fbc click parameters
- Supports test_event_code for Meta Events Manager validation
- Only transmits to graph.facebook.com when META_CAPI_TOKEN and META_PIXEL_ID are configured.
  In demo mode (or dry-run), payloads are persisted in DuckDB table `capi_outbox` for inspection.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx

from app.config import settings
from app.db import Database, db as default_db


def sha256_normalized(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip().lower()
    if not cleaned:
        return None
    return hashlib.sha256(cleaned.encode("utf-8")).hexdigest()


def hash_email(email: str | None) -> str | None:
    return sha256_normalized(email)


def hash_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = re.sub(r"[^0-9]", "", phone)
    if not digits:
        return None
    return hashlib.sha256(digits.encode("utf-8")).hexdigest()


def verify_shopify_hmac(raw_body: bytes, hmac_header: str | None, secret: str | None) -> bool:
    """Verify Shopify X-Shopify-Hmac-Sha256 webhook signature."""
    if not secret or not hmac_header:
        return False
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).digest()
    computed = base64.b64encode(digest).decode("utf-8")
    return hmac.compare_digest(computed, hmac_header.strip())


def build_capi_payload(
    *,
    event_name: str,
    event_id: str,
    event_time: int | None = None,
    event_source_url: str | None = None,
    email: str | None = None,
    email_hash: str | None = None,
    phone: str | None = None,
    phone_hash: str | None = None,
    first_name: str | None = None,
    last_name: str | None = None,
    city: str | None = None,
    state: str | None = None,
    zip_code: str | None = None,
    country: str | None = None,
    fbp: str | None = None,
    fbc: str | None = None,
    client_ip_address: str | None = None,
    client_user_agent: str | None = None,
    value: float | None = None,
    currency: str = "USD",
    order_id: str | None = None,
    content_ids: list[str] | None = None,
    num_items: int | None = None,
    test_event_code: str | None = None,
) -> dict[str, Any]:
    """Construct a Meta Graph API Conversions API request payload."""
    user_data: dict[str, Any] = {}

    em = email_hash or hash_email(email)
    ph = phone_hash or hash_phone(phone)
    if em:
        user_data["em"] = [em]
    if ph:
        user_data["ph"] = [ph]
    if first_name:
        user_data["fn"] = [sha256_normalized(first_name)]
    if last_name:
        user_data["ln"] = [sha256_normalized(last_name)]
    if city:
        user_data["ct"] = [sha256_normalized(re.sub(r"\s+", "", city))]
    if state:
        user_data["st"] = [sha256_normalized(state)]
    if zip_code:
        user_data["zp"] = [sha256_normalized(zip_code)]
    if country:
        user_data["country"] = [sha256_normalized(country)]
    if fbp:
        user_data["fbp"] = fbp
    if fbc:
        user_data["fbc"] = fbc
    if client_ip_address:
        user_data["client_ip_address"] = client_ip_address
    if client_user_agent:
        user_data["client_user_agent"] = client_user_agent

    custom_data: dict[str, Any] = {"currency": currency.upper()}
    if value is not None:
        custom_data["value"] = round(float(value), 2)
    if order_id:
        custom_data["order_id"] = str(order_id)
    if content_ids:
        custom_data["content_ids"] = content_ids
        custom_data["content_type"] = "product"
    if num_items is not None:
        custom_data["num_items"] = int(num_items)

    event_obj: dict[str, Any] = {
        "event_name": event_name,
        "event_time": int(event_time or time.time()),
        "event_id": event_id,
        "action_source": "website",
        "user_data": user_data,
        "custom_data": custom_data,
    }
    if event_source_url:
        event_obj["event_source_url"] = event_source_url

    payload: dict[str, Any] = {"data": [event_obj]}
    effective_test_code = test_event_code or settings.meta_capi_test_event_code
    if effective_test_code:
        payload["test_event_code"] = effective_test_code

    return payload


def forward_capi_event(
    *,
    payload: dict[str, Any],
    order_id: str | None = None,
    database: Database | None = None,
    force_demo: bool = False,
) -> dict[str, Any]:
    """Forward payload to Meta CAPI when configured, else log to capi_outbox."""
    target_db = database or default_db
    event = payload["data"][0]
    event_id = event["event_id"]
    event_name = event["event_name"]
    test_event_code = payload.get("test_event_code")
    outbox_id = f"capi_{uuid.uuid4().hex[:12]}"

    pixel_id = settings.meta_pixel_id or "demo_pixel_984210394"
    status = "queued_demo"
    http_status: int | None = 200
    response_body: dict[str, Any] = {
        "demo": True,
        "message": "Logged locally to capi_outbox (set META_PIXEL_ID & META_CAPI_TOKEN to transmit live).",
        "events_received": 1,
        "dedup_event_id": event_id,
    }

    if settings.meta_capi_configured and not force_demo:
        url = f"https://graph.facebook.com/{settings.meta_api_version}/{settings.meta_pixel_id}/events"
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(
                    url,
                    params={"access_token": settings.meta_capi_token},
                    json=payload,
                )
            http_status = resp.status_code
            try:
                response_body = resp.json()
            except Exception:
                response_body = {"raw_text": resp.text[:500]}
            status = "sent" if 200 <= resp.status_code < 300 else "failed"
        except Exception as exc:
            status = "failed"
            http_status = 0
            response_body = {"error": str(exc)}

    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    target_db.execute(
        """
        INSERT INTO capi_outbox (
            id, event_id, event_name, order_id, pixel_id, test_event_code,
            status, http_status, payload_json, response_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            outbox_id,
            event_id,
            event_name,
            order_id,
            pixel_id,
            test_event_code,
            status,
            http_status,
            json.dumps(payload),
            json.dumps(response_body),
            now_dt,
        ],
    )

    return {
        "id": outbox_id,
        "event_id": event_id,
        "event_name": event_name,
        "order_id": order_id,
        "pixel_id": pixel_id,
        "test_event_code": test_event_code,
        "status": status,
        "http_status": http_status,
        "payload": payload,
        "response": response_body,
        "created_at": now_dt.isoformat(),
    }

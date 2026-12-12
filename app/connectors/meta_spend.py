"""Meta Marketing API daily campaign ad spend connector (dlt-compatible).

Queries graph.facebook.com/{version}/act_{id}/insights at campaign granularity
for spend, impressions, clicks, purchase actions, and purchase action_values.
Only executes when META_ACCESS_TOKEN and META_AD_ACCOUNT_ID are configured.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterator

import dlt
import httpx

from app.config import settings

PURCHASE_ACTION_TYPES = {
    "purchase",
    "omni_purchase",
    "offsite_conversion.fb_pixel_purchase",
}


def _extract_action_metric(actions: list[dict[str, Any]] | None) -> float:
    if not actions:
        return 0.0
    for preferred in ("omni_purchase", "offsite_conversion.fb_pixel_purchase", "purchase"):
        for item in actions:
            if item.get("action_type") == preferred:
                try:
                    return float(item.get("value", 0.0))
                except (TypeError, ValueError):
                    return 0.0
    return 0.0


@dlt.resource(
    name="meta_ad_spend_daily",
    write_disposition="merge",
    primary_key=["spend_date", "channel", "campaign_id"],
)
def meta_spend_resource(
    start_date: date | None = None,
    end_date: date | None = None,
) -> Iterator[dict[str, Any]]:
    """Yield daily Meta campaign spend & platform-reported conversion rows."""
    if not settings.meta_ads_configured:
        raise RuntimeError(
            "Meta Ads connector requires META_ACCESS_TOKEN and META_AD_ACCOUNT_ID in environment."
        )

    since = start_date or (datetime.now(timezone.utc).date() - timedelta(days=90))
    until = end_date or datetime.now(timezone.utc).date()

    acct = settings.meta_ad_account_id
    if not acct.startswith("act_"):
        acct = f"act_{acct}"

    url: str | None = f"https://graph.facebook.com/{settings.meta_api_version}/{acct}/insights"
    params: dict[str, Any] | None = {
        "access_token": settings.meta_access_token,
        "level": "campaign",
        "time_increment": 1,
        "time_range": json.dumps({"since": since.isoformat(), "until": until.isoformat()}),
        "fields": "date_start,campaign_id,campaign_name,spend,impressions,clicks,actions,action_values",
        "limit": 250,
    }

    with httpx.Client(timeout=30.0) as client:
        while url:
            resp = client.get(url, params=params)
            resp.raise_for_status()
            payload = resp.json()
            for row in payload.get("data", []):
                yield {
                    "spend_date": date.fromisoformat(row["date_start"]),
                    "channel": "meta",
                    "campaign_id": str(row.get("campaign_id") or "unknown"),
                    "campaign_name": row.get("campaign_name") or "Meta Campaign",
                    "spend": round(float(row.get("spend") or 0.0), 2),
                    "impressions": int(row.get("impressions") or 0),
                    "clicks": int(row.get("clicks") or 0),
                    "platform_conversions": round(_extract_action_metric(row.get("actions")), 2),
                    "platform_revenue": round(_extract_action_metric(row.get("action_values")), 2),
                }
            url = (payload.get("paging") or {}).get("next")
            params = None  # next URL already contains query params

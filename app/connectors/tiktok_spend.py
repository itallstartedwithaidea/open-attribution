"""TikTok Marketing API daily campaign ad spend connector (dlt-compatible).

Queries business-api.tiktok.com/open_api/v1.3/report/integrated/get/ for daily
campaign spend, impressions, clicks, and complete_payment conversions & value.
Only executes when TIKTOK_ACCESS_TOKEN and TIKTOK_ADVERTISER_ID are configured.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterator

import dlt
import httpx

from app.config import settings

TIKTOK_REPORT_URL = "https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/"


@dlt.resource(
    name="tiktok_ad_spend_daily",
    write_disposition="merge",
    primary_key=["spend_date", "channel", "campaign_id"],
)
def tiktok_spend_resource(
    start_date: date | None = None,
    end_date: date | None = None,
) -> Iterator[dict[str, Any]]:
    """Yield daily TikTok campaign spend & platform-reported conversion rows."""
    if not settings.tiktok_ads_configured:
        raise RuntimeError(
            "TikTok Ads connector requires TIKTOK_ACCESS_TOKEN and TIKTOK_ADVERTISER_ID in environment."
        )

    since = start_date or (datetime.now(timezone.utc).date() - timedelta(days=90))
    until = end_date or datetime.now(timezone.utc).date()
    headers = {"Access-Token": settings.tiktok_access_token}

    page = 1
    with httpx.Client(timeout=30.0) as client:
        while True:
            params = {
                "advertiser_id": settings.tiktok_advertiser_id,
                "report_type": "BASIC",
                "data_level": "AUCTION_CAMPAIGN",
                "dimensions": json.dumps(["campaign_id", "stat_time_day"]),
                "metrics": json.dumps(
                    [
                        "campaign_name",
                        "spend",
                        "impressions",
                        "clicks",
                        "complete_payment",
                        "total_complete_payment_rate",
                        "value_per_complete_payment",
                    ]
                ),
                "start_date": since.isoformat(),
                "end_date": until.isoformat(),
                "page": page,
                "page_size": 200,
            }
            resp = client.get(TIKTOK_REPORT_URL, headers=headers, params=params)
            resp.raise_for_status()
            payload = resp.json()
            if payload.get("code") != 0:
                raise RuntimeError(f"TikTok API error: {payload.get('message')}")

            data = payload.get("data") or {}
            rows = data.get("list") or []
            for item in rows:
                dims = item.get("dimensions") or {}
                met = item.get("metrics") or {}
                stat_day = str(dims.get("stat_time_day", ""))[:10]
                conv = float(met.get("complete_payment") or 0.0)
                val_per_conv = float(met.get("value_per_complete_payment") or 0.0)
                yield {
                    "spend_date": date.fromisoformat(stat_day),
                    "channel": "tiktok",
                    "campaign_id": str(dims.get("campaign_id") or "unknown"),
                    "campaign_name": met.get("campaign_name") or f"TikTok Campaign {dims.get('campaign_id', '')}",
                    "spend": round(float(met.get("spend") or 0.0), 2),
                    "impressions": int(met.get("impressions") or 0),
                    "clicks": int(met.get("clicks") or 0),
                    "platform_conversions": round(conv, 2),
                    "platform_revenue": round(conv * val_per_conv, 2),
                }

            page_info = data.get("page_info") or {}
            total_page = int(page_info.get("total_page") or 1)
            if page >= total_page or not rows:
                break
            page += 1

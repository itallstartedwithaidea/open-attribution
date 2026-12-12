"""Google Ads REST API daily campaign spend connector (dlt-compatible).

Exchanges OAuth2 refresh token for an access token and executes a GAQL query
against googleads.googleapis.com/v18/customers/{customer_id}/googleAds:searchStream.
Only executes when Google Ads credentials are configured.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterator

import dlt
import httpx

from app.config import settings

GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_ADS_API_VERSION = "v18"


def _fetch_oauth_access_token(client: httpx.Client) -> str:
    resp = client.post(
        GOOGLE_OAUTH_TOKEN_URL,
        data={
            "client_id": settings.google_ads_client_id,
            "client_secret": settings.google_ads_client_secret,
            "refresh_token": settings.google_ads_refresh_token,
            "grant_type": "refresh_token",
        },
    )
    resp.raise_for_status()
    return str(resp.json()["access_token"])


@dlt.resource(
    name="google_ad_spend_daily",
    write_disposition="merge",
    primary_key=["spend_date", "channel", "campaign_id"],
)
def google_ads_spend_resource(
    start_date: date | None = None,
    end_date: date | None = None,
) -> Iterator[dict[str, Any]]:
    """Yield daily Google Ads campaign spend & platform conversion rows."""
    if not settings.google_ads_configured:
        raise RuntimeError(
            "Google Ads connector requires GOOGLE_ADS_DEVELOPER_TOKEN, CLIENT_ID, CLIENT_SECRET, REFRESH_TOKEN, and CUSTOMER_ID."
        )

    since = start_date or (datetime.now(timezone.utc).date() - timedelta(days=90))
    until = end_date or datetime.now(timezone.utc).date()
    customer_id = settings.google_ads_customer_id.replace("-", "").strip()

    gaql = f"""
        SELECT
            segments.date,
            campaign.id,
            campaign.name,
            metrics.cost_micros,
            metrics.impressions,
            metrics.clicks,
            metrics.conversions,
            metrics.conversions_value
        FROM campaign
        WHERE segments.date BETWEEN '{since.isoformat()}' AND '{until.isoformat()}'
          AND metrics.cost_micros > 0
    """

    with httpx.Client(timeout=30.0) as client:
        access_token = _fetch_oauth_access_token(client)
        headers = {
            "Authorization": f"Bearer {access_token}",
            "developer-token": settings.google_ads_developer_token,
            "Content-Type": "application/json",
        }
        if settings.google_ads_login_customer_id:
            headers["login-customer-id"] = settings.google_ads_login_customer_id.replace("-", "").strip()

        url = f"https://googleads.googleapis.com/{GOOGLE_ADS_API_VERSION}/customers/{customer_id}/googleAds:searchStream"
        resp = client.post(url, headers=headers, json={"query": gaql})
        resp.raise_for_status()
        chunks = resp.json()

        for chunk in chunks if isinstance(chunks, list) else [chunks]:
            for row in chunk.get("results", []):
                seg = row.get("segments") or {}
                cmp = row.get("campaign") or {}
                met = row.get("metrics") or {}
                cost_micros = float(met.get("costMicros") or 0.0)
                yield {
                    "spend_date": date.fromisoformat(seg["date"]),
                    "channel": "google",
                    "campaign_id": str(cmp.get("id") or "unknown"),
                    "campaign_name": cmp.get("name") or "Google Ads Campaign",
                    "spend": round(cost_micros / 1_000_000.0, 2),
                    "impressions": int(met.get("impressions") or 0),
                    "clicks": int(met.get("clicks") or 0),
                    "platform_conversions": round(float(met.get("conversions") or 0.0), 2),
                    "platform_revenue": round(float(met.get("conversionsValue") or 0.0), 2),
                }

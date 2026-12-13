"""FastAPI backend for Open Attribution — Profit, MER, Cohort LTV, Attribution & Meta CAPI."""

from __future__ import annotations

import csv
import io
import json
import math
import uuid
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import httpx
from fastapi import FastAPI, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator, model_validator

from app.capi import build_capi_payload, forward_capi_event, hash_email, sha256_normalized, verify_shopify_hmac
from app.config import WEB_DIST_DIR, settings
from app.connectors.sync_manager import run_live_sync
from app.db import db
from app.pixel import SHOPIFY_CART_ATTRIBUTES_SNIPPET, SHOPIFY_CUSTOMER_EVENTS_SNIPPET, render_pixel_js
from app.seed import seed_demo_data
from app.sql_runner import run_sql_models


def ensure_initialized() -> None:
    """Initialize DuckDB schema and auto-seed deterministic demo data on first start."""
    db.init_schema()
    row = db.query_one("SELECT COUNT(*) AS cnt FROM raw_orders")
    has_orders = bool(row and row["cnt"] > 0)
    if not has_orders and not settings.any_live_configured:
        seed_demo_data(database=db)
    else:
        # Ensure analytical views/tables exist
        try:
            db.query_one("SELECT 1 FROM daily_pnl LIMIT 1")
        except Exception:
            run_sql_models(database=db)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_initialized()
    yield
    db.close()


app = FastAPI(
    title="Open Attribution — Profit, MER & Attribution",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _current_mode() -> Literal["demo", "live"]:
    meta_mode = db.get_meta("data_mode", "")
    if meta_mode == "live":
        return "live"
    if settings.any_live_configured and meta_mode != "demo":
        return "live"
    return "demo"


def _resolve_date_range(start_date: date | None, end_date: date | None, default_days: int = 30) -> tuple[date, date]:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=400, detail="start_date cannot be after end_date")

    bounds = db.query_one("SELECT MIN(date) AS min_dt, MAX(date) AS max_dt FROM daily_pnl")
    max_dt: date = (bounds["max_dt"] if bounds and bounds["max_dt"] else datetime.now(timezone.utc).date())
    min_dt: date = (bounds["min_dt"] if bounds and bounds["min_dt"] else max_dt - timedelta(days=default_days - 1))

    resolved_end = end_date or max_dt
    resolved_start = start_date or max(min_dt, resolved_end - timedelta(days=default_days - 1))
    if resolved_start > resolved_end:
        resolved_start = resolved_end
    return resolved_start, resolved_end


def _csv_response(
    rows: list[dict[str, Any]],
    filename: str,
    default_headers: list[str] | None = None,
) -> StreamingResponse:
    buf = io.StringIO()
    fieldnames = list(rows[0].keys()) if rows else (default_headers or [])
    if fieldnames:
        writer = csv.DictWriter(buf, fieldnames=fieldnames)
        writer.writeheader()
        for r in rows:
            writer.writerow({k: (v.isoformat() if isinstance(v, (date, datetime)) else v) for k, v in r.items()})
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _pct_delta(current: float, previous: float) -> float | None:
    if previous == 0:
        return None
    return round(((current - previous) / abs(previous)) * 100.0, 1)


def _aggregate_period_kpis(start_dt: date, end_dt: date) -> dict[str, Any]:
    row = db.query_one(
        """
        SELECT
            COALESCE(SUM(orders), 0) AS orders,
            COALESCE(SUM(new_orders), 0) AS new_orders,
            COALESCE(SUM(returning_orders), 0) AS returning_orders,
            COALESCE(SUM(units_sold), 0) AS units_sold,
            COALESCE(SUM(gross_revenue), 0.0) AS gross_revenue,
            COALESCE(SUM(discounts), 0.0) AS discounts,
            COALESCE(SUM(refunds), 0.0) AS refunds,
            COALESCE(SUM(net_revenue), 0.0) AS net_revenue,
            COALESCE(SUM(new_revenue), 0.0) AS new_revenue,
            COALESCE(SUM(returning_revenue), 0.0) AS returning_revenue,
            COALESCE(SUM(cogs), 0.0) AS cogs,
            COALESCE(SUM(shipping_cost), 0.0) AS shipping_cost,
            COALESCE(SUM(payment_fees), 0.0) AS payment_fees,
            COALESCE(SUM(ad_spend_meta), 0.0) AS ad_spend_meta,
            COALESCE(SUM(ad_spend_google), 0.0) AS ad_spend_google,
            COALESCE(SUM(ad_spend_tiktok), 0.0) AS ad_spend_tiktok,
            COALESCE(SUM(total_ad_spend), 0.0) AS total_ad_spend,
            COALESCE(SUM(fixed_costs), 0.0) AS fixed_costs,
            COALESCE(SUM(contribution_margin), 0.0) AS contribution_margin,
            COALESCE(SUM(net_profit), 0.0) AS net_profit
        FROM daily_pnl
        WHERE date BETWEEN ? AND ?
        """,
        [start_dt, end_dt],
    ) or {}

    orders = int(row.get("orders") or 0)
    new_orders = int(row.get("new_orders") or 0)
    ret_orders = int(row.get("returning_orders") or 0)
    net_rev = float(row.get("net_revenue") or 0.0)
    new_rev = float(row.get("new_revenue") or 0.0)
    ret_rev = float(row.get("returning_revenue") or 0.0)
    spend = float(row.get("total_ad_spend") or 0.0)
    cm = float(row.get("contribution_margin") or 0.0)
    profit = float(row.get("net_profit") or 0.0)

    mer = round(net_rev / spend, 2) if spend > 0 else 0.0
    amer = round(new_rev / spend, 2) if spend > 0 else 0.0
    cac = round(spend / new_orders, 2) if new_orders > 0 else 0.0
    aov = round(net_rev / orders, 2) if orders > 0 else 0.0
    cm_pct = round((cm / net_rev) * 100.0, 1) if net_rev > 0 else 0.0
    net_margin_pct = round((profit / net_rev) * 100.0, 1) if net_rev > 0 else 0.0
    new_rev_pct = round((new_rev / net_rev) * 100.0, 1) if net_rev > 0 else 0.0
    new_ord_pct = round((new_orders / orders) * 100.0, 1) if orders > 0 else 0.0

    return {
        "orders": orders,
        "new_orders": new_orders,
        "returning_orders": ret_orders,
        "units_sold": int(row.get("units_sold") or 0),
        "gross_revenue": round(float(row.get("gross_revenue") or 0.0), 2),
        "discounts": round(float(row.get("discounts") or 0.0), 2),
        "refunds": round(float(row.get("refunds") or 0.0), 2),
        "net_revenue": round(net_rev, 2),
        "new_revenue": round(new_rev, 2),
        "returning_revenue": round(ret_rev, 2),
        "cogs": round(float(row.get("cogs") or 0.0), 2),
        "shipping_cost": round(float(row.get("shipping_cost") or 0.0), 2),
        "payment_fees": round(float(row.get("payment_fees") or 0.0), 2),
        "ad_spend_meta": round(float(row.get("ad_spend_meta") or 0.0), 2),
        "ad_spend_google": round(float(row.get("ad_spend_google") or 0.0), 2),
        "ad_spend_tiktok": round(float(row.get("ad_spend_tiktok") or 0.0), 2),
        "total_ad_spend": round(spend, 2),
        "fixed_costs": round(float(row.get("fixed_costs") or 0.0), 2),
        "contribution_margin": round(cm, 2),
        "net_profit": round(profit, 2),
        "mer": mer,
        "blended_roas": mer,
        "amer": amer,
        "nc_roas": amer,
        "cac": cac,
        "ncpa": cac,
        "aov": aov,
        "cm_pct": cm_pct,
        "net_margin_pct": net_margin_pct,
        "new_revenue_pct": new_rev_pct,
        "returning_revenue_pct": round(100.0 - new_rev_pct, 1) if net_rev > 0 else 0.0,
        "new_order_pct": new_ord_pct,
    }


def _query_pnl(start_dt: date, end_dt: date, granularity: str) -> list[dict[str, Any]]:
    if granularity == "week":
        bucket_expr = "CAST(DATE_TRUNC('week', date) AS DATE)"
    elif granularity == "month":
        bucket_expr = "CAST(DATE_TRUNC('month', date) AS DATE)"
    else:
        bucket_expr = "date"

    rows = db.query_all(
        f"""
        SELECT
            {bucket_expr} AS period,
            SUM(orders) AS orders,
            SUM(new_orders) AS new_orders,
            SUM(returning_orders) AS returning_orders,
            ROUND(SUM(gross_revenue), 2) AS gross_revenue,
            ROUND(SUM(discounts), 2) AS discounts,
            ROUND(SUM(refunds), 2) AS refunds,
            ROUND(SUM(net_revenue), 2) AS net_revenue,
            ROUND(SUM(new_revenue), 2) AS new_revenue,
            ROUND(SUM(returning_revenue), 2) AS returning_revenue,
            ROUND(SUM(cogs), 2) AS cogs,
            ROUND(SUM(shipping_cost), 2) AS shipping_cost,
            ROUND(SUM(payment_fees), 2) AS payment_fees,
            ROUND(SUM(ad_spend_meta), 2) AS ad_spend_meta,
            ROUND(SUM(ad_spend_google), 2) AS ad_spend_google,
            ROUND(SUM(ad_spend_tiktok), 2) AS ad_spend_tiktok,
            ROUND(SUM(total_ad_spend), 2) AS total_ad_spend,
            ROUND(SUM(fixed_costs), 2) AS fixed_costs,
            ROUND(SUM(contribution_margin), 2) AS contribution_margin,
            ROUND(SUM(net_profit), 2) AS net_profit
        FROM daily_pnl
        WHERE date BETWEEN ? AND ?
        GROUP BY {bucket_expr}
        ORDER BY period DESC
        """,
        [start_dt, end_dt],
    )

    out: list[dict[str, Any]] = []
    for r in rows:
        net_rev = float(r["net_revenue"] or 0.0)
        new_rev = float(r["new_revenue"] or 0.0)
        spend = float(r["total_ad_spend"] or 0.0)
        orders = int(r["orders"] or 0)
        new_orders = int(r["new_orders"] or 0)
        cm = float(r["contribution_margin"] or 0.0)
        profit = float(r["net_profit"] or 0.0)
        p_val = r["period"]
        period_str = p_val.strftime("%Y-%m") if granularity == "month" else p_val.isoformat()

        out.append(
            {
                "period": period_str,
                "orders": orders,
                "new_orders": new_orders,
                "returning_orders": int(r["returning_orders"] or 0),
                "gross_revenue": float(r["gross_revenue"] or 0.0),
                "discounts": float(r["discounts"] or 0.0),
                "refunds": float(r["refunds"] or 0.0),
                "net_revenue": net_rev,
                "new_revenue": new_rev,
                "returning_revenue": float(r["returning_revenue"] or 0.0),
                "cogs": float(r["cogs"] or 0.0),
                "shipping_cost": float(r["shipping_cost"] or 0.0),
                "payment_fees": float(r["payment_fees"] or 0.0),
                "ad_spend_meta": float(r["ad_spend_meta"] or 0.0),
                "ad_spend_google": float(r["ad_spend_google"] or 0.0),
                "ad_spend_tiktok": float(r["ad_spend_tiktok"] or 0.0),
                "total_ad_spend": spend,
                "fixed_costs": float(r["fixed_costs"] or 0.0),
                "contribution_margin": cm,
                "net_profit": profit,
                "cm_pct": round((cm / net_rev) * 100.0, 1) if net_rev > 0 else 0.0,
                "net_margin_pct": round((profit / net_rev) * 100.0, 1) if net_rev > 0 else 0.0,
                "mer": round(net_rev / spend, 2) if spend > 0 else 0.0,
                "blended_roas": round(net_rev / spend, 2) if spend > 0 else 0.0,
                "amer": round(new_rev / spend, 2) if spend > 0 else 0.0,
                "cac": round(spend / new_orders, 2) if new_orders > 0 else 0.0,
                "aov": round(net_rev / orders, 2) if orders > 0 else 0.0,
            }
        )
    return out


def _query_attribution(
    start_dt: date,
    end_dt: date,
    model: str,
    level: str,
) -> list[dict[str, Any]]:
    if model not in ("last_click", "first_click", "linear", "last_non_direct"):
        raise HTTPException(status_code=400, detail=f"Unsupported attribution model: {model}")

    if level == "campaign":
        rows = db.query_all(
            """
            WITH attr AS (
                SELECT
                    channel,
                    campaign_name,
                    SUM(attributed_orders) AS attributed_orders,
                    SUM(attributed_revenue) AS attributed_revenue,
                    SUM(attributed_new_orders) AS attributed_new_orders,
                    SUM(attributed_new_revenue) AS attributed_new_revenue
                FROM attribution_campaign_daily
                WHERE model = ? AND date BETWEEN ? AND ?
                GROUP BY channel, campaign_name
            ),
            sp AS (
                SELECT
                    channel,
                    campaign_name,
                    SUM(spend) AS spend,
                    SUM(impressions) AS impressions,
                    SUM(clicks) AS clicks,
                    SUM(platform_conversions) AS platform_conversions,
                    SUM(platform_revenue) AS platform_revenue
                FROM raw_ad_spend_daily
                WHERE spend_date BETWEEN ? AND ?
                GROUP BY channel, campaign_name
            )
            SELECT
                COALESCE(sp.channel, attr.channel) AS channel,
                COALESCE(sp.campaign_name, attr.campaign_name) AS name,
                ROUND(COALESCE(sp.spend, 0.0), 2) AS spend,
                COALESCE(sp.impressions, 0) AS impressions,
                COALESCE(sp.clicks, 0) AS clicks,
                ROUND(COALESCE(attr.attributed_orders, 0.0), 1) AS attributed_orders,
                ROUND(COALESCE(attr.attributed_revenue, 0.0), 2) AS attributed_revenue,
                ROUND(COALESCE(attr.attributed_new_orders, 0.0), 1) AS attributed_new_orders,
                ROUND(COALESCE(attr.attributed_new_revenue, 0.0), 2) AS attributed_new_revenue,
                ROUND(COALESCE(sp.platform_conversions, 0.0), 1) AS platform_conversions,
                ROUND(COALESCE(sp.platform_revenue, 0.0), 2) AS platform_revenue
            FROM attr
            FULL OUTER JOIN sp
                ON sp.channel = attr.channel AND sp.campaign_name = attr.campaign_name
            ORDER BY COALESCE(sp.spend, 0.0) DESC, COALESCE(attr.attributed_revenue, 0.0) DESC
            """,
            [model, start_dt, end_dt, start_dt, end_dt],
        )
    else:
        rows = db.query_all(
            """
            WITH attr AS (
                SELECT
                    channel,
                    SUM(attributed_orders) AS attributed_orders,
                    SUM(attributed_revenue) AS attributed_revenue,
                    SUM(attributed_new_orders) AS attributed_new_orders,
                    SUM(attributed_new_revenue) AS attributed_new_revenue
                FROM attribution_channel_daily
                WHERE model = ? AND date BETWEEN ? AND ?
                GROUP BY channel
            ),
            sp AS (
                SELECT
                    channel,
                    SUM(spend) AS spend,
                    SUM(impressions) AS impressions,
                    SUM(clicks) AS clicks,
                    SUM(platform_conversions) AS platform_conversions,
                    SUM(platform_revenue) AS platform_revenue
                FROM raw_ad_spend_daily
                WHERE spend_date BETWEEN ? AND ?
                GROUP BY channel
            )
            SELECT
                COALESCE(sp.channel, attr.channel) AS channel,
                COALESCE(sp.channel, attr.channel) AS name,
                ROUND(COALESCE(sp.spend, 0.0), 2) AS spend,
                COALESCE(sp.impressions, 0) AS impressions,
                COALESCE(sp.clicks, 0) AS clicks,
                ROUND(COALESCE(attr.attributed_orders, 0.0), 1) AS attributed_orders,
                ROUND(COALESCE(attr.attributed_revenue, 0.0), 2) AS attributed_revenue,
                ROUND(COALESCE(attr.attributed_new_orders, 0.0), 1) AS attributed_new_orders,
                ROUND(COALESCE(attr.attributed_new_revenue, 0.0), 2) AS attributed_new_revenue,
                ROUND(COALESCE(sp.platform_conversions, 0.0), 1) AS platform_conversions,
                ROUND(COALESCE(sp.platform_revenue, 0.0), 2) AS platform_revenue
            FROM attr
            FULL OUTER JOIN sp ON sp.channel = attr.channel
            ORDER BY COALESCE(sp.spend, 0.0) DESC, COALESCE(attr.attributed_revenue, 0.0) DESC
            """,
            [model, start_dt, end_dt, start_dt, end_dt],
        )

    out: list[dict[str, Any]] = []
    for r in rows:
        spend = float(r["spend"] or 0.0)
        attr_rev = float(r["attributed_revenue"] or 0.0)
        attr_ord = float(r["attributed_orders"] or 0.0)
        attr_new_rev = float(r["attributed_new_revenue"] or 0.0)
        attr_new_ord = float(r["attributed_new_orders"] or 0.0)
        plat_rev = float(r["platform_revenue"] or 0.0)
        plat_conv = float(r["platform_conversions"] or 0.0)

        attr_roas = round(attr_rev / spend, 2) if spend > 0 else None
        nc_roas = round(attr_new_rev / spend, 2) if spend > 0 else None
        plat_roas = round(plat_rev / spend, 2) if spend > 0 and plat_rev > 0 else None
        attr_cpa = round(spend / attr_ord, 2) if spend > 0 and attr_ord > 0 else None
        attr_ncpa = round(spend / attr_new_ord, 2) if spend > 0 and attr_new_ord > 0 else None
        variance_pct = (
            round(((plat_rev - attr_rev) / attr_rev) * 100.0, 1)
            if plat_rev > 0 and attr_rev > 0
            else None
        )

        out.append(
            {
                "channel": r["channel"],
                "name": r["name"],
                "spend": spend,
                "impressions": int(r["impressions"] or 0),
                "clicks": int(r["clicks"] or 0),
                "attributed_orders": attr_ord,
                "attributed_revenue": attr_rev,
                "attributed_new_orders": attr_new_ord,
                "attributed_new_revenue": attr_new_rev,
                "attributed_roas": attr_roas,
                "attributed_nc_roas": nc_roas,
                "attributed_cpa": attr_cpa,
                "attributed_ncpa": attr_ncpa,
                "platform_conversions": plat_conv,
                "platform_revenue": plat_rev,
                "platform_roas": plat_roas,
                "platform_variance_pct": variance_pct,
            }
        )
    return out


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------


class PixelCollectPayload(BaseModel):
    event_id: str | None = None
    event_name: str = Field(..., min_length=1, description="page_view | product_view | add_to_cart | checkout | purchase")
    event_time: str | None = None
    anonymous_id: str | None = None
    session_id: str | None = None
    customer_id: str | None = None
    order_id: str | None = None
    page_url: str | None = None
    referrer: str | None = None
    utm_source: str | None = None
    utm_medium: str | None = None
    utm_campaign: str | None = None
    utm_content: str | None = None
    fbclid: str | None = None
    ttclid: str | None = None
    gclid: str | None = None
    fbp: str | None = None
    fbc: str | None = None
    revenue: float = Field(default=0.0, ge=0, allow_inf_nan=False)
    currency: str = "USD"
    content_ids: list[str] = Field(default_factory=list)
    email: str | None = None
    phone: str | None = None
    consent_granted: bool = True
    test_event_code: str | None = None

    @field_validator("event_name")
    @classmethod
    def _non_empty_event_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("event_name must not be empty")
        return cleaned


class SkuCogsPayload(BaseModel):
    sku: str = Field(..., min_length=1)
    product_title: str = Field(..., min_length=1)
    unit_cogs: float = Field(ge=0, allow_inf_nan=False)
    retail_price: float = Field(default=0.0, ge=0, allow_inf_nan=False)

    @field_validator("sku", "product_title")
    @classmethod
    def _strip_required(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field must not be empty or whitespace")
        return cleaned


class SkuCogsUpdatePayload(BaseModel):
    product_title: str | None = None
    unit_cogs: float = Field(ge=0, allow_inf_nan=False)
    retail_price: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @field_validator("product_title")
    @classmethod
    def _strip_optional_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("product_title must not be empty")
        return cleaned


class FixedCostPayload(BaseModel):
    name: str = Field(..., min_length=1)
    category: str = Field(default="Operating", min_length=1)
    monthly_amount: float = Field(ge=0, allow_inf_nan=False)
    start_date: date | None = None
    end_date: date | None = None
    active: bool = True

    @field_validator("name", "category")
    @classmethod
    def _strip_fc_fields(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field must not be empty or whitespace")
        return cleaned

    @model_validator(mode="after")
    def _check_dates(self) -> "FixedCostPayload":
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("end_date cannot be before start_date")
        return self


class CostSettingsPayload(BaseModel):
    default_cogs_pct: float = Field(ge=0, le=100, allow_inf_nan=False)
    payment_fee_pct: float = Field(ge=0, le=20, allow_inf_nan=False)
    payment_fee_fixed: float = Field(ge=0, le=10, allow_inf_nan=False)
    default_shipping_cost: float = Field(ge=0, le=200, allow_inf_nan=False)


class TestCapiEventPayload(BaseModel):
    event_name: str = Field(default="Purchase", min_length=1)
    email: str = "founder@aurellejewelry.example"
    phone: str = "+14155550199"
    value: float = Field(default=198.00, ge=0, allow_inf_nan=False)
    currency: str = "USD"
    order_id: str | None = None
    content_ids: list[str] = Field(default_factory=lambda: ["AUR-NECK-01", "AUR-EAR-01"])
    fbp: str = "fb.1.1733900000.987654321"
    fbc: str | None = "fb.1.1733900000.IwAR_demo_click_id"
    test_event_code: str | None = "TEST_DEMO_8102"

    @field_validator("event_name")
    @classmethod
    def _strip_capi_event_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("event_name must not be empty")
        return cleaned


class SettingsUpdatePayload(BaseModel):
    values: dict[str, str]


# ---------------------------------------------------------------------------
# Health & Pixel JS
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health() -> dict[str, Any]:
    counts = db.query_one(
        """
        SELECT
            (SELECT COUNT(*) FROM raw_orders) AS orders,
            (SELECT COUNT(*) FROM raw_ad_spend_daily) AS ad_spend_rows,
            (SELECT COUNT(*) FROM pixel_events) AS pixel_events,
            (SELECT COUNT(*) FROM capi_outbox) AS capi_outbox
        """
    ) or {}
    bounds = db.query_one("SELECT MIN(date) AS min_date, MAX(date) AS max_date FROM daily_pnl") or {}
    return {
        "status": "ok",
        "mode": _current_mode(),
        "brand_name": db.get_meta("brand_name", "Open Attribution"),
        "database": "duckdb",
        "counts": {k: int(v or 0) for k, v in counts.items()},
        "date_bounds": {
            "min_date": bounds["min_date"].isoformat() if bounds.get("min_date") else None,
            "max_date": bounds["max_date"].isoformat() if bounds.get("max_date") else None,
        },
        "last_model_run": db.get_meta("last_model_run", ""),
        "last_sync_at": db.get_meta("last_sync_at", ""),
    }


@app.get("/pixel.js")
def serve_pixel_js(request: Request) -> PlainTextResponse:
    base_url = str(request.base_url).rstrip("/")
    return PlainTextResponse(
        content=render_pixel_js(base_url),
        media_type="application/javascript",
        headers={"Cache-Control": "public, max-age=300"},
    )


# ---------------------------------------------------------------------------
# Summary Dashboard
# ---------------------------------------------------------------------------


@app.get("/api/summary")
def get_summary(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
) -> dict[str, Any]:
    s_dt, e_dt = _resolve_date_range(start_date, end_date, default_days=30)
    span_days = (e_dt - s_dt).days + 1
    prev_end = s_dt - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span_days - 1)

    current = _aggregate_period_kpis(s_dt, e_dt)
    previous = _aggregate_period_kpis(prev_start, prev_end)

    deltas = {
        key: _pct_delta(float(current[key]), float(previous[key]))
        for key in (
            "net_revenue",
            "net_profit",
            "contribution_margin",
            "total_ad_spend",
            "mer",
            "amer",
            "cac",
            "aov",
            "orders",
            "new_orders",
        )
    }

    trend_rows = db.query_all(
        """
        SELECT
            date,
            net_revenue,
            new_revenue,
            returning_revenue,
            total_ad_spend,
            ad_spend_meta,
            ad_spend_google,
            ad_spend_tiktok,
            contribution_margin,
            net_profit,
            mer,
            amer,
            cac,
            aov,
            orders
        FROM mer_ncac_daily
        WHERE date BETWEEN ? AND ?
        ORDER BY date ASC
        """,
        [s_dt, e_dt],
    )
    trend = [
        {**r, "date": r["date"].isoformat() if isinstance(r["date"], date) else r["date"]}
        for r in trend_rows
    ]

    channels = _query_attribution(s_dt, e_dt, model="last_click", level="channel")
    bounds = db.query_one("SELECT MIN(date) AS min_date, MAX(date) AS max_date FROM daily_pnl") or {}

    return {
        "mode": _current_mode(),
        "date_range": {"start_date": s_dt.isoformat(), "end_date": e_dt.isoformat(), "days": span_days},
        "available_bounds": {
            "min_date": bounds["min_date"].isoformat() if bounds.get("min_date") else None,
            "max_date": bounds["max_date"].isoformat() if bounds.get("max_date") else None,
        },
        "kpis": current,
        "previous_kpis": previous,
        "deltas": deltas,
        "daily_trend": trend,
        "channels": channels,
    }


# ---------------------------------------------------------------------------
# Creative-level profit (real ad creatives x daily spend)
# ---------------------------------------------------------------------------

_CREATIVE_PACK_PATH = Path(__file__).resolve().parent / "data" / "demo_pack" / "creatives.json"


def _creative_pack() -> dict[str, dict[str, Any]]:
    if not _CREATIVE_PACK_PATH.exists():
        return {}
    return {c["id"]: c for c in json.loads(_CREATIVE_PACK_PATH.read_text(encoding="utf-8"))}


@app.get("/api/creatives")
def get_creatives(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
) -> dict[str, Any]:
    s_dt, e_dt = _resolve_date_range(start_date, end_date, default_days=30)
    pnl = db.query_one(
        """
        SELECT COALESCE(SUM(net_revenue), 0) AS rev, COALESCE(SUM(cogs), 0) AS cogs,
               COALESCE(SUM(shipping_cost), 0) AS ship, COALESCE(SUM(payment_fees), 0) AS fees
        FROM daily_pnl WHERE date BETWEEN ? AND ?
        """,
        [s_dt, e_dt],
    ) or {}
    rev = float(pnl.get("rev") or 0.0)
    margin = ((rev - float(pnl.get("cogs") or 0) - float(pnl.get("ship") or 0) - float(pnl.get("fees") or 0)) / rev) if rev > 0 else 0.0
    rows = db.query_all(
        """
        SELECT creative_id, channel, SUM(spend) AS spend, SUM(impressions) AS impressions, SUM(clicks) AS clicks,
               SUM(purchases) AS purchases, SUM(revenue) AS revenue, MIN(spend_date) AS first_day
        FROM raw_creative_daily WHERE spend_date BETWEEN ? AND ?
        GROUP BY creative_id, channel
        """,
        [s_dt, e_dt],
    )
    pack = _creative_pack()
    items: list[dict[str, Any]] = []
    for r in rows:
        meta = pack.get(r["creative_id"], {})
        spend = float(r["spend"] or 0.0)
        revenue = float(r["revenue"] or 0.0)
        purchases = float(r["purchases"] or 0.0)
        profit = revenue * margin - spend
        roas = revenue / spend if spend > 0 else 0.0
        be = 1.0 / margin if margin > 0 else 0.0
        items.append(
            {
                "creative_id": r["creative_id"],
                "channel": r["channel"],
                "thumbnail": "/" + meta["thumbnail"] if meta.get("thumbnail") else None,
                "headline": meta.get("headline", r["creative_id"]),
                "hook": meta.get("hook_spoken", ""),
                "format": meta.get("format", ""),
                "media_type": meta.get("media_type", ""),
                "duration_s": meta.get("duration_s"),
                "tags": meta.get("tags", []),
                "hook_rate_3s": (meta.get("metrics") or {}).get("hook_rate_3s"),
                "hold_rate_15s": (meta.get("metrics") or {}).get("hold_rate_15s"),
                "days_running": (meta.get("metrics") or {}).get("days_running"),
                "spend": round(spend, 2),
                "impressions": int(r["impressions"] or 0),
                "clicks": int(r["clicks"] or 0),
                "ctr": round(100.0 * float(r["clicks"] or 0) / max(1, int(r["impressions"] or 0)), 2),
                "purchases": round(purchases, 1),
                "revenue": round(revenue, 2),
                "roas": round(roas, 2),
                "cpa": round(spend / purchases, 2) if purchases > 0 else None,
                "profit": round(profit, 2),
                "verdict": "scale" if roas >= be * 1.25 else ("hold" if roas >= be else "cut"),
            }
        )
    items.sort(key=lambda x: -x["profit"])
    daily = db.query_all(
        """
        SELECT spend_date AS date, SUM(spend) AS spend, SUM(revenue) AS revenue
        FROM raw_creative_daily WHERE spend_date BETWEEN ? AND ? GROUP BY spend_date ORDER BY spend_date
        """,
        [s_dt, e_dt],
    )
    daily = [
        {"date": d["date"].isoformat() if isinstance(d["date"], date) else d["date"], "spend": round(float(d["spend"]), 2), "revenue": round(float(d["revenue"]), 2), "profit": round(float(d["revenue"]) * margin - float(d["spend"]), 2)}
        for d in daily
    ]
    tot_spend = sum(i["spend"] for i in items)
    tot_rev = sum(i["revenue"] for i in items)
    return {
        "date_range": {"start_date": s_dt.isoformat(), "end_date": e_dt.isoformat()},
        "variable_margin": round(margin, 4),
        "breakeven_roas": round(1.0 / margin, 2) if margin > 0 else None,
        "totals": {
            "creatives": len(items),
            "spend": round(tot_spend, 2),
            "revenue": round(tot_rev, 2),
            "roas": round(tot_rev / tot_spend, 2) if tot_spend > 0 else 0.0,
            "profit": round(sum(i["profit"] for i in items), 2),
            "purchases": round(sum(i["purchases"] for i in items), 1),
        },
        "items": items,
        "daily": daily,
    }


# ---------------------------------------------------------------------------
# Profit & Loss (P&L)
# ---------------------------------------------------------------------------


@app.get("/api/pnl")
def get_pnl(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    granularity: Literal["day", "week", "month"] = Query(default="day"),
) -> dict[str, Any]:
    s_dt, e_dt = _resolve_date_range(start_date, end_date, default_days=30)
    rows = _query_pnl(s_dt, e_dt, granularity)
    totals = _aggregate_period_kpis(s_dt, e_dt)
    return {
        "mode": _current_mode(),
        "date_range": {"start_date": s_dt.isoformat(), "end_date": e_dt.isoformat()},
        "granularity": granularity,
        "totals": totals,
        "rows": rows,
    }


@app.get("/api/pnl/export")
def export_pnl_csv(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    granularity: Literal["day", "week", "month"] = Query(default="day"),
) -> StreamingResponse:
    s_dt, e_dt = _resolve_date_range(start_date, end_date, default_days=30)
    rows = _query_pnl(s_dt, e_dt, granularity)
    return _csv_response(
        rows,
        f"pnl_{granularity}_{s_dt}_{e_dt}.csv",
        default_headers=[
            "period", "orders", "new_orders", "returning_orders", "gross_revenue",
            "discounts", "refunds", "net_revenue", "new_revenue", "returning_revenue",
            "cogs", "shipping_cost", "payment_fees", "ad_spend_meta", "ad_spend_google",
            "ad_spend_tiktok", "total_ad_spend", "fixed_costs", "contribution_margin",
            "net_profit", "cm_pct", "net_margin_pct", "mer", "blended_roas", "amer", "cac", "aov",
        ],
    )


# ---------------------------------------------------------------------------
# Attribution
# ---------------------------------------------------------------------------


@app.get("/api/attribution")
def get_attribution(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    model: Literal["last_click", "first_click", "linear", "last_non_direct"] = Query(default="last_click"),
    level: Literal["channel", "campaign"] = Query(default="channel"),
) -> dict[str, Any]:
    s_dt, e_dt = _resolve_date_range(start_date, end_date, default_days=30)
    rows = _query_attribution(s_dt, e_dt, model, level)

    # Also compute a model comparison snapshot for paid channels so user can see shifts immediately
    comparison: dict[str, list[dict[str, Any]]] = {}
    for m in ("last_click", "first_click", "linear", "last_non_direct"):
        m_rows = _query_attribution(s_dt, e_dt, m, "channel")
        comparison[m] = [
            {
                "channel": r["channel"],
                "attributed_revenue": r["attributed_revenue"],
                "attributed_roas": r["attributed_roas"],
                "platform_roas": r["platform_roas"],
            }
            for r in m_rows
        ]

    total_spend = round(sum(r["spend"] for r in rows), 2)
    total_attr_rev = round(sum(r["attributed_revenue"] for r in rows), 2)
    total_plat_rev = round(sum(r["platform_revenue"] for r in rows), 2)

    return {
        "mode": _current_mode(),
        "date_range": {"start_date": s_dt.isoformat(), "end_date": e_dt.isoformat()},
        "model": model,
        "level": level,
        "totals": {
            "spend": total_spend,
            "attributed_revenue": total_attr_rev,
            "attributed_orders": round(sum(r["attributed_orders"] for r in rows), 1),
            "platform_revenue": total_plat_rev,
            "platform_conversions": round(sum(r["platform_conversions"] for r in rows), 1),
            "blended_attributed_roas": round(total_attr_rev / total_spend, 2) if total_spend > 0 else 0.0,
            "blended_platform_roas": round(total_plat_rev / total_spend, 2) if total_spend > 0 else 0.0,
        },
        "rows": rows,
        "model_comparison": comparison,
    }


@app.get("/api/attribution/export")
def export_attribution_csv(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    model: Literal["last_click", "first_click", "linear", "last_non_direct"] = Query(default="last_click"),
    level: Literal["channel", "campaign"] = Query(default="channel"),
) -> StreamingResponse:
    s_dt, e_dt = _resolve_date_range(start_date, end_date, default_days=30)
    rows = _query_attribution(s_dt, e_dt, model, level)
    return _csv_response(
        rows,
        f"attribution_{model}_{level}_{s_dt}_{e_dt}.csv",
        default_headers=[
            "channel", "name", "spend", "impressions", "clicks", "attributed_orders",
            "attributed_revenue", "attributed_new_orders", "attributed_new_revenue",
            "attributed_roas", "attributed_nc_roas", "attributed_cpa", "attributed_ncpa",
            "platform_conversions", "platform_revenue", "platform_roas", "platform_variance_pct",
        ],
    )


# ---------------------------------------------------------------------------
# Cohorts & LTV
# ---------------------------------------------------------------------------


@app.get("/api/cohorts")
def get_cohorts() -> dict[str, Any]:
    rows = db.query_all("SELECT * FROM cohort_ltv ORDER BY cohort_month ASC")
    # Weighted summary metrics across cohorts
    total_customers = sum(int(r["cohort_size"] or 0) for r in rows)
    avg_cac = (
        round(sum(float(r["cohort_cac"] or 0.0) * int(r["cohort_size"] or 0) for r in rows) / total_customers, 2)
        if total_customers > 0
        else 0.0
    )
    avg_ltv_30 = (
        round(sum(float(r["ltv_30d"] or 0.0) * int(r["cohort_size"] or 0) for r in rows) / total_customers, 2)
        if total_customers > 0
        else 0.0
    )
    matured_90 = [r for r in rows if r.get("ltv_90d") is not None]
    m90_cust = sum(int(r["cohort_size"] or 0) for r in matured_90)
    avg_ltv_90 = (
        round(sum(float(r["ltv_90d"]) * int(r["cohort_size"]) for r in matured_90) / m90_cust, 2)
        if m90_cust > 0
        else None
    )
    matured_180 = [r for r in rows if r.get("ltv_180d") is not None]
    m180_cust = sum(int(r["cohort_size"] or 0) for r in matured_180)
    avg_ltv_180 = (
        round(sum(float(r["ltv_180d"]) * int(r["cohort_size"]) for r in matured_180) / m180_cust, 2)
        if m180_cust > 0
        else None
    )

    avg_ltv_total = (
        round(sum(float(r["ltv_total"] or 0.0) * int(r["cohort_size"] or 0) for r in rows) / total_customers, 2)
        if total_customers > 0
        else 0.0
    )

    return {
        "mode": _current_mode(),
        "summary": {
            "total_acquired_customers": total_customers,
            "weighted_cac": avg_cac,
            "weighted_ltv_30d": avg_ltv_30,
            "weighted_ltv_90d": avg_ltv_90,
            "weighted_ltv_180d": avg_ltv_180,
            "weighted_ltv_total": avg_ltv_total,
            "ltv_cac_ratio": round(avg_ltv_total / avg_cac, 2) if avg_cac > 0 else 0.0,
        },
        "rows": rows,
    }


@app.get("/api/cohorts/export")
def export_cohorts_csv() -> StreamingResponse:
    rows = db.query_all("SELECT * FROM cohort_ltv ORDER BY cohort_month ASC")
    return _csv_response(
        rows,
        "cohort_ltv.csv",
        default_headers=[
            "cohort_month", "cohort_size", "cohort_age_days", "cohort_cac", "repeat_rate_pct",
            "ltv_d0", "ltv_30d", "ltv_60d", "ltv_90d", "ltv_180d", "ltv_total",
            "gross_profit_ltv", "cumulative_revenue", "ltv_cac_30d", "ltv_cac_ratio",
        ],
    )


# ---------------------------------------------------------------------------
# COGS, Fixed Costs & Global Cost Settings
# ---------------------------------------------------------------------------


@app.get("/api/cogs")
def get_cogs() -> dict[str, Any]:
    skus = db.query_all(
        """
        SELECT
            sc.sku,
            sc.product_title,
            sc.unit_cogs,
            sc.retail_price,
            ROUND(
                CASE WHEN sc.retail_price > 0
                     THEN ((sc.retail_price - sc.unit_cogs) / sc.retail_price) * 100.0
                     ELSE 0.0
                END, 1
            ) AS gross_margin_pct,
            COALESCE(sales.units_sold, 0) AS units_sold,
            ROUND(COALESCE(sales.line_revenue, 0.0), 2) AS total_revenue
        FROM sku_cogs sc
        LEFT JOIN (
            SELECT sku, SUM(quantity) AS units_sold, SUM(line_revenue) AS line_revenue
            FROM raw_order_items
            GROUP BY sku
        ) sales ON sales.sku = sc.sku
        ORDER BY COALESCE(sales.line_revenue, 0.0) DESC, sc.sku ASC
        """
    )
    fixed = db.query_all("SELECT * FROM fixed_costs ORDER BY active DESC, monthly_amount DESC")
    fixed_out = [
        {
            **r,
            "start_date": r["start_date"].isoformat() if isinstance(r["start_date"], date) else r["start_date"],
            "end_date": r["end_date"].isoformat() if isinstance(r["end_date"], date) else r["end_date"],
        }
        for r in fixed
    ]
    cfg_rows = db.query_all("SELECT key, value, description FROM cost_settings ORDER BY key")
    cfg_map = {r["key"]: float(r["value"]) for r in cfg_rows}

    return {
        "mode": _current_mode(),
        "skus": skus,
        "fixed_costs": fixed_out,
        "cost_settings": cfg_map,
        "cost_settings_meta": cfg_rows,
    }


@app.post("/api/cogs/skus")
def upsert_sku_cogs(payload: SkuCogsPayload) -> dict[str, Any]:
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    db.execute(
        """
        INSERT INTO sku_cogs (sku, product_title, unit_cogs, retail_price, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (sku) DO UPDATE SET
            product_title = excluded.product_title,
            unit_cogs = excluded.unit_cogs,
            retail_price = excluded.retail_price,
            updated_at = excluded.updated_at
        """,
        [payload.sku, payload.product_title, payload.unit_cogs, payload.retail_price, now_dt],
    )
    run_sql_models(database=db)
    return {"status": "ok", "sku": payload.sku}


@app.put("/api/cogs/skus/{sku}")
def update_sku_cogs(sku: str, payload: SkuCogsUpdatePayload) -> dict[str, Any]:
    existing = db.query_one("SELECT * FROM sku_cogs WHERE sku = ?", [sku])
    if not existing:
        raise HTTPException(status_code=404, detail=f"SKU {sku} not found")
    title = payload.product_title if payload.product_title is not None else existing["product_title"]
    retail = payload.retail_price if payload.retail_price is not None else float(existing["retail_price"])
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    db.execute(
        """
        UPDATE sku_cogs
        SET product_title = ?, unit_cogs = ?, retail_price = ?, updated_at = ?
        WHERE sku = ?
        """,
        [title, payload.unit_cogs, retail, now_dt, sku],
    )
    run_sql_models(database=db)
    return {"status": "ok", "sku": sku, "unit_cogs": payload.unit_cogs}


@app.delete("/api/cogs/skus/{sku}")
def delete_sku_cogs(sku: str) -> dict[str, Any]:
    existing = db.query_one("SELECT sku FROM sku_cogs WHERE sku = ?", [sku])
    if not existing:
        raise HTTPException(status_code=404, detail=f"SKU {sku} not found")
    db.execute("DELETE FROM sku_cogs WHERE sku = ?", [sku])
    run_sql_models(database=db)
    return {"status": "ok", "deleted": sku}


@app.post("/api/cogs/skus/bulk-csv")
async def upload_sku_cogs_csv(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await file.read()
    if not raw_bytes or not raw_bytes.strip():
        raise HTTPException(status_code=400, detail="Uploaded CSV file is empty.")
    raw = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    fieldnames = [f.strip().lower() for f in (reader.fieldnames or []) if f]
    if "sku" not in fieldnames:
        raise HTTPException(
            status_code=400,
            detail="CSV header must include a 'sku' column (expected: sku, product_title, unit_cogs, retail_price).",
        )

    parsed_rows: list[tuple[str, str, float, float]] = []
    for row_num, raw_row in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw_row.items()}
        sku = row.get("sku", "")
        if not sku:
            continue
        title = row.get("product_title") or row.get("title") or sku
        cogs_str = row.get("unit_cogs") or row.get("cogs") or "0"
        retail_str = row.get("retail_price") or row.get("price") or "0"
        try:
            unit_cogs = float(cogs_str)
            retail = float(retail_str)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Row {row_num} (SKU {sku}): invalid numeric value ({exc}).",
            )
        if not math.isfinite(unit_cogs) or not math.isfinite(retail) or unit_cogs < 0 or retail < 0:
            raise HTTPException(
                status_code=400,
                detail=f"Row {row_num} (SKU {sku}): unit_cogs and retail_price must be non-negative finite numbers.",
            )
        parsed_rows.append((sku, title, unit_cogs, retail))

    if not parsed_rows:
        raise HTTPException(status_code=400, detail="No valid SKU rows found in uploaded CSV.")

    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    for sku, title, unit_cogs, retail in parsed_rows:
        db.execute(
            """
            INSERT INTO sku_cogs (sku, product_title, unit_cogs, retail_price, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (sku) DO UPDATE SET
                product_title = excluded.product_title,
                unit_cogs = excluded.unit_cogs,
                retail_price = excluded.retail_price,
                updated_at = excluded.updated_at
            """,
            [sku, title, unit_cogs, retail, now_dt],
        )
    run_sql_models(database=db)
    return {"status": "ok", "imported": len(parsed_rows)}


@app.get("/api/cogs/export")
def export_cogs_csv() -> StreamingResponse:
    rows = db.query_all("SELECT sku, product_title, unit_cogs, retail_price FROM sku_cogs ORDER BY sku")
    return _csv_response(
        rows,
        "sku_cogs.csv",
        default_headers=["sku", "product_title", "unit_cogs", "retail_price"],
    )


@app.post("/api/cogs/fixed-costs")
def create_fixed_cost(payload: FixedCostPayload) -> dict[str, Any]:
    fc_id = f"fc_{uuid.uuid4().hex[:8]}"
    start = payload.start_date or (datetime.now(timezone.utc).date() - timedelta(days=200))
    db.execute(
        """
        INSERT INTO fixed_costs (id, name, category, monthly_amount, start_date, end_date, active)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        [fc_id, payload.name.strip(), payload.category.strip(), payload.monthly_amount, start, payload.end_date, payload.active],
    )
    run_sql_models(database=db)
    return {"status": "ok", "id": fc_id}


@app.put("/api/cogs/fixed-costs/{fc_id}")
def update_fixed_cost(fc_id: str, payload: FixedCostPayload) -> dict[str, Any]:
    existing = db.query_one("SELECT * FROM fixed_costs WHERE id = ?", [fc_id])
    if not existing:
        raise HTTPException(status_code=404, detail="Fixed cost not found")
    start = payload.start_date or existing["start_date"]
    db.execute(
        """
        UPDATE fixed_costs
        SET name = ?, category = ?, monthly_amount = ?, start_date = ?, end_date = ?, active = ?
        WHERE id = ?
        """,
        [payload.name.strip(), payload.category.strip(), payload.monthly_amount, start, payload.end_date, payload.active, fc_id],
    )
    run_sql_models(database=db)
    return {"status": "ok", "id": fc_id}


@app.delete("/api/cogs/fixed-costs/{fc_id}")
def delete_fixed_cost(fc_id: str) -> dict[str, Any]:
    existing = db.query_one("SELECT id FROM fixed_costs WHERE id = ?", [fc_id])
    if not existing:
        raise HTTPException(status_code=404, detail="Fixed cost not found")
    db.execute("DELETE FROM fixed_costs WHERE id = ?", [fc_id])
    run_sql_models(database=db)
    return {"status": "ok", "deleted": fc_id}


@app.put("/api/cogs/settings")
def update_cost_settings(payload: CostSettingsPayload) -> dict[str, Any]:
    updates = {
        "default_cogs_pct": payload.default_cogs_pct,
        "payment_fee_pct": payload.payment_fee_pct,
        "payment_fee_fixed": payload.payment_fee_fixed,
        "default_shipping_cost": payload.default_shipping_cost,
    }
    for key, val in updates.items():
        db.execute(
            """
            INSERT INTO cost_settings (key, value) VALUES (?, ?)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value
            """,
            [key, val],
        )
    run_sql_models(database=db)
    return {"status": "ok", "cost_settings": updates}


# ---------------------------------------------------------------------------
# First-Party Pixel Collector, Meta CAPI Outbox & Shopify Webhooks
# ---------------------------------------------------------------------------


@app.post("/api/collect")
def collect_pixel_event(payload: PixelCollectPayload, request: Request) -> dict[str, Any]:
    if not payload.consent_granted:
        return {"status": "ignored", "reason": "consent_not_granted"}

    event_id = payload.event_id or f"evt_{uuid.uuid4().hex[:12]}"
    anon_id = payload.anonymous_id or f"ftw_{uuid.uuid4().hex[:10]}"
    sess_id = payload.session_id or f"sess_{anon_id}_{datetime.now(timezone.utc).strftime('%Y%m%d%H')}"
    if payload.event_time:
        try:
            event_dt = datetime.fromisoformat(payload.event_time.replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError:
            event_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    else:
        event_dt = datetime.now(timezone.utc).replace(tzinfo=None)

    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent", "")

    db.execute(
        """
        INSERT INTO pixel_events (
            event_id, event_name, event_time, anonymous_id, session_id, customer_id, order_id,
            page_url, referrer, utm_source, utm_medium, utm_campaign, utm_content,
            fbclid, ttclid, gclid, fbp, fbc, revenue, currency, content_ids,
            user_agent, ip_hash, consent_granted
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (event_id) DO NOTHING
        """,
        [
            event_id,
            payload.event_name,
            event_dt,
            anon_id,
            sess_id,
            payload.customer_id,
            payload.order_id,
            payload.page_url,
            payload.referrer,
            payload.utm_source,
            payload.utm_medium,
            payload.utm_campaign,
            payload.utm_content,
            payload.fbclid,
            payload.ttclid,
            payload.gclid,
            payload.fbp,
            payload.fbc,
            payload.revenue,
            payload.currency,
            json.dumps(payload.content_ids),
            user_agent,
            sha256_normalized(client_ip),
            payload.consent_granted,
        ],
    )

    # Optional external Jitsu forwarding when configured
    jitsu_forwarded = False
    if settings.jitsu_configured:
        try:
            headers = {"Content-Type": "application/json"}
            if settings.jitsu_write_key:
                headers["X-Write-Key"] = settings.jitsu_write_key
            with httpx.Client(timeout=3.0) as client:
                client.post(settings.jitsu_ingest_url, headers=headers, json=payload.model_dump())
            jitsu_forwarded = True
        except Exception:
            jitsu_forwarded = False

    # Forward high-intent conversion events to Meta CAPI module (deduped via event_id)
    capi_result = None
    capi_name_map = {
        "purchase": "Purchase",
        "checkout": "InitiateCheckout",
        "add_to_cart": "AddToCart",
    }
    if payload.event_name.lower() in capi_name_map:
        capi_payload = build_capi_payload(
            event_name=capi_name_map[payload.event_name.lower()],
            event_id=event_id,
            event_time=int(event_dt.replace(tzinfo=timezone.utc).timestamp()),
            event_source_url=payload.page_url,
            email=payload.email,
            phone=payload.phone,
            fbp=payload.fbp,
            fbc=payload.fbc,
            client_ip_address=client_ip,
            client_user_agent=user_agent,
            value=payload.revenue,
            currency=payload.currency,
            order_id=payload.order_id,
            content_ids=payload.content_ids,
            num_items=len(payload.content_ids) or 1,
            test_event_code=payload.test_event_code,
        )
        capi_result = forward_capi_event(payload=capi_payload, order_id=payload.order_id, database=db)

    return {
        "status": "ok",
        "event_id": event_id,
        "anonymous_id": anon_id,
        "session_id": sess_id,
        "jitsu_forwarded": jitsu_forwarded,
        "capi": {"status": capi_result["status"], "id": capi_result["id"]} if capi_result else None,
    }


@app.get("/api/capi/outbox")
def get_capi_outbox(
    request: Request,
    limit: int = Query(default=100, ge=1, le=500),
    status: str | None = Query(default=None),
) -> dict[str, Any]:
    if status:
        rows = db.query_all(
            "SELECT * FROM capi_outbox WHERE status = ? ORDER BY created_at DESC LIMIT ?",
            [status, limit],
        )
    else:
        rows = db.query_all(
            "SELECT * FROM capi_outbox ORDER BY created_at DESC LIMIT ?",
            [limit],
        )

    parsed_rows = []
    for r in rows:
        try:
            payload_obj = json.loads(r["payload_json"])
        except Exception:
            payload_obj = {}
        try:
            resp_obj = json.loads(r["response_json"]) if r.get("response_json") else {}
        except Exception:
            resp_obj = {}
        ev = (payload_obj.get("data") or [{}])[0]
        parsed_rows.append(
            {
                "id": r["id"],
                "event_id": r["event_id"],
                "event_name": r["event_name"],
                "order_id": r["order_id"],
                "pixel_id": r["pixel_id"],
                "test_event_code": r["test_event_code"],
                "status": r["status"],
                "http_status": r["http_status"],
                "value": (ev.get("custom_data") or {}).get("value"),
                "currency": (ev.get("custom_data") or {}).get("currency", "USD"),
                "has_email_hash": bool((ev.get("user_data") or {}).get("em")),
                "has_fbp": bool((ev.get("user_data") or {}).get("fbp")),
                "has_fbc": bool((ev.get("user_data") or {}).get("fbc")),
                "payload": payload_obj,
                "response": resp_obj,
                "created_at": r["created_at"].isoformat() if isinstance(r["created_at"], datetime) else r["created_at"],
            }
        )

    pixel_stats = db.query_all(
        """
        SELECT event_name, COUNT(*) AS count
        FROM pixel_events
        GROUP BY event_name
        ORDER BY count DESC
        """
    )
    status_counts = db.query_all(
        "SELECT status, COUNT(*) AS count FROM capi_outbox GROUP BY status"
    )
    base_url = str(request.base_url).rstrip("/") if request else f"http://localhost:{settings.port}"

    return {
        "mode": _current_mode(),
        "capi_live_configured": settings.meta_capi_configured,
        "pixel_id": settings.meta_pixel_id or "demo_pixel_984210394",
        "test_event_code": settings.meta_capi_test_event_code or "TEST_DEMO_8102",
        "status_counts": {r["status"]: int(r["count"]) for r in status_counts},
        "pixel_event_counts": {r["event_name"]: int(r["count"]) for r in pixel_stats},
        "rows": parsed_rows,
        "snippets": {
            "pixel_tag": f'<script src="{base_url}/pixel.js" defer></script>',
            "shopify_customer_events": SHOPIFY_CUSTOMER_EVENTS_SNIPPET.replace("https://YOUR_HOST", base_url),
            "shopify_cart_attributes": SHOPIFY_CART_ATTRIBUTES_SNIPPET.replace("https://YOUR_HOST", base_url),
            "webhook_url": f"{base_url}/api/webhooks/shopify/orders-create",
        },
    }


@app.post("/api/capi/test-event")
def send_test_capi_event(payload: TestCapiEventPayload) -> dict[str, Any]:
    event_id = f"evt_test_{uuid.uuid4().hex[:10]}"
    order_id = payload.order_id or f"#TEST-{uuid.uuid4().hex[:6].upper()}"
    capi_payload = build_capi_payload(
        event_name=payload.event_name,
        event_id=event_id,
        event_source_url="https://aurellejewelry.example/checkout/thank_you",
        email=payload.email,
        phone=payload.phone,
        fbp=payload.fbp,
        fbc=payload.fbc,
        value=payload.value,
        currency=payload.currency,
        order_id=order_id,
        content_ids=payload.content_ids,
        num_items=len(payload.content_ids) or 1,
        test_event_code=payload.test_event_code,
    )
    res = forward_capi_event(payload=capi_payload, order_id=order_id, database=db)
    return {"status": "ok", "event": res}


@app.get("/api/capi/export")
def export_capi_csv() -> StreamingResponse:
    rows = db.query_all(
        """
        SELECT id, event_id, event_name, order_id, pixel_id, test_event_code, status, http_status, created_at
        FROM capi_outbox
        ORDER BY created_at DESC
        """
    )
    return _csv_response(
        rows,
        "capi_outbox.csv",
        default_headers=[
            "id", "event_id", "event_name", "order_id", "pixel_id",
            "test_event_code", "status", "http_status", "created_at",
        ],
    )


def _safe_float(value: Any, field: str, default: float = 0.0) -> float:
    if value is None or value == "":
        return default
    try:
        num = float(value)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"Invalid numeric value for '{field}'")
    if not math.isfinite(num):
        raise HTTPException(status_code=400, detail=f"Non-finite numeric value for '{field}'")
    return num


def _safe_int(value: Any, field: str, default: int = 1) -> int:
    if value is None or value == "":
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"Invalid integer value for '{field}'")


async def _handle_shopify_order_webhook(
    request: Request,
    x_shopify_hmac_sha256: str | None = Header(default=None),
) -> dict[str, Any]:
    raw_body = await request.body()

    if settings.shopify_webhook_secret:
        if not verify_shopify_hmac(raw_body, x_shopify_hmac_sha256, settings.shopify_webhook_secret):
            raise HTTPException(status_code=401, detail="Invalid Shopify HMAC signature")

    try:
        order = json.loads(raw_body.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid JSON payload: {exc}")

    if not isinstance(order, dict):
        raise HTTPException(status_code=400, detail="Webhook payload must be a JSON object")

    raw_id = str(order.get("admin_graphql_api_id") or order.get("id") or uuid.uuid4().hex[:10])
    order_number = str(order.get("name") or f"#{order.get('order_number', raw_id)}")
    created_str = str(order.get("created_at") or datetime.now(timezone.utc).isoformat())
    try:
        created_dt = datetime.fromisoformat(created_str.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        created_dt = datetime.now(timezone.utc).replace(tzinfo=None)

    customer = order.get("customer") if isinstance(order.get("customer"), dict) else {}
    email = order.get("email") or customer.get("email")
    phone = order.get("phone") or customer.get("phone")
    email_hash = hash_email(str(email) if email is not None else None)
    cust_id = str(customer.get("id") or f"guest_{raw_id}")

    raw_note_attrs = order.get("note_attributes") or []
    note_attrs = {
        str(a["name"]): str(a.get("value") or "")
        for a in raw_note_attrs
        if isinstance(a, dict) and a.get("name")
    } if isinstance(raw_note_attrs, list) else {}
    event_id = note_attrs.get("event_id") or f"shopify_order_{raw_id}"
    fbp = note_attrs.get("_fbp") or note_attrs.get("fbp")
    fbc = note_attrs.get("_fbc") or note_attrs.get("fbc")
    anon_id = note_attrs.get("_ftw_aid") or note_attrs.get("anonymous_id")

    subtotal = _safe_float(order.get("subtotal_price"), "subtotal_price", 0.0)
    discounts = _safe_float(order.get("total_discounts"), "total_discounts", 0.0)
    gross_rev = round(subtotal + discounts, 2)
    net_rev = round(subtotal, 2)
    total_price = _safe_float(order.get("total_price"), "total_price", net_rev)
    tax = _safe_float(order.get("total_tax"), "total_tax", 0.0)
    currency = str(order.get("currency") or "USD")
    raw_line_items = order.get("line_items") or []
    if not isinstance(raw_line_items, list):
        raise HTTPException(status_code=400, detail="line_items must be a list")
    line_items = [li for li in raw_line_items if isinstance(li, dict)]
    content_ids = [str(li.get("sku") or li.get("product_id")) for li in line_items if li.get("sku") or li.get("product_id")]
    num_items = sum(max(1, _safe_int(li.get("quantity"), "line_items.quantity", 1)) for li in line_items) or 1

    gateways = order.get("payment_gateway_names")
    payment_gateway = str(gateways[0]) if isinstance(gateways, list) and gateways else "shopify_payments"

    db.execute(
        """
        INSERT INTO raw_orders (
            order_id, order_number, created_at, order_date, customer_id, customer_email_hash,
            is_new_customer, currency, gross_revenue, discounts, refunds, shipping_collected,
            shipping_cost, tax, net_revenue, total_price, item_count, payment_gateway,
            landing_site, utm_source, utm_medium, utm_campaign,
            fbclid, ttclid, gclid, fbp, fbc, anonymous_id, event_id
        ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.0, 0.0, 0.0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        )
        ON CONFLICT (order_id) DO UPDATE SET
            net_revenue = excluded.net_revenue,
            total_price = excluded.total_price
        """,
        [
            raw_id,
            order_number,
            created_dt,
            created_dt.date(),
            cust_id,
            email_hash,
            _safe_int(customer.get("orders_count"), "customer.orders_count", 1) <= 1,
            currency,
            gross_rev,
            discounts,
            tax,
            net_rev,
            total_price,
            num_items,
            payment_gateway,
            str(order.get("landing_site") or ""),
            note_attrs.get("utm_source", ""),
            note_attrs.get("utm_medium", ""),
            note_attrs.get("utm_campaign", ""),
            note_attrs.get("fbclid"),
            note_attrs.get("ttclid"),
            note_attrs.get("gclid"),
            fbp,
            fbc,
            anon_id,
            event_id,
        ],
    )

    for idx, li in enumerate(line_items):
        li_id = str(li.get("id") or f"{raw_id}_li_{idx}")
        qty = max(1, _safe_int(li.get("quantity"), "line_items.quantity", 1))
        price = _safe_float(li.get("price"), "line_items.price", 0.0)
        li_disc = _safe_float(li.get("total_discount"), "line_items.total_discount", 0.0)
        db.execute(
            """
            INSERT INTO raw_order_items (
                id, order_id, order_date, sku, product_title, variant_title,
                quantity, unit_price, line_discount, line_revenue
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO NOTHING
            """,
            [
                li_id,
                raw_id,
                created_dt.date(),
                str(li.get("sku") or f"SKU-{idx}"),
                str(li.get("title") or "Product"),
                str(li.get("variant_title") or "Default"),
                qty,
                price,
                li_disc,
                round(price * qty - li_disc, 2),
            ],
        )

    billing = order.get("billing_address") if isinstance(order.get("billing_address"), dict) else {}
    client_details = order.get("client_details") if isinstance(order.get("client_details"), dict) else {}
    capi_payload = build_capi_payload(
        event_name="Purchase",
        event_id=event_id,
        event_time=int(created_dt.replace(tzinfo=timezone.utc).timestamp()),
        event_source_url=order.get("order_status_url"),
        email=str(email) if email is not None else None,
        phone=str(phone) if phone is not None else None,
        first_name=billing.get("first_name") or customer.get("first_name"),
        last_name=billing.get("last_name") or customer.get("last_name"),
        city=billing.get("city"),
        state=billing.get("province_code"),
        zip_code=billing.get("zip"),
        country=billing.get("country_code"),
        fbp=fbp,
        fbc=fbc,
        client_ip_address=order.get("browser_ip"),
        client_user_agent=client_details.get("user_agent"),
        value=net_rev,
        currency=currency,
        order_id=order_number,
        content_ids=content_ids,
        num_items=num_items,
    )
    capi_res = forward_capi_event(payload=capi_payload, order_id=raw_id, database=db)

    return {
        "status": "ok",
        "order_id": raw_id,
        "order_number": order_number,
        "capi_status": capi_res["status"],
        "capi_event_id": capi_res["event_id"],
    }


@app.post("/api/webhooks/shopify/orders-create")
async def webhook_shopify_orders_create(
    request: Request,
    x_shopify_hmac_sha256: str | None = Header(default=None),
) -> dict[str, Any]:
    return await _handle_shopify_order_webhook(request, x_shopify_hmac_sha256)


@app.post("/api/webhooks/shopify/orders-paid")
async def webhook_shopify_orders_paid(
    request: Request,
    x_shopify_hmac_sha256: str | None = Header(default=None),
) -> dict[str, Any]:
    return await _handle_shopify_order_webhook(request, x_shopify_hmac_sha256)


# ---------------------------------------------------------------------------
# Settings, Demo Reset & Live Sync
# ---------------------------------------------------------------------------


@app.get("/api/settings")
def get_settings() -> dict[str, Any]:
    return {
        "mode": _current_mode(),
        "any_live_configured": settings.any_live_configured,
        "database_path": str(db.db_path),
        "database_url_configured": bool(settings.database_url),
        "port": settings.port,
        "integrations": settings.integration_status(),
    }


@app.put("/api/settings")
def update_settings(payload: SettingsUpdatePayload) -> dict[str, Any]:
    saved = settings.save_env_updates(payload.values)
    return {
        "status": "ok",
        "saved_keys": saved,
        "any_live_configured": settings.any_live_configured,
        "integrations": settings.integration_status(),
    }


@app.post("/api/demo/reset")
def reset_demo() -> dict[str, Any]:
    summary = seed_demo_data(database=db)
    return {"status": "ok", **summary}


@app.post("/api/sync")
def trigger_live_sync(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
) -> dict[str, Any]:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=400, detail="start_date cannot be after end_date")
    return run_live_sync(start_date=start_date, end_date=end_date, database=db)


# ---------------------------------------------------------------------------
# Frontend SPA Static Serving (./web/dist)
# ---------------------------------------------------------------------------

if (WEB_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIST_DIR / "assets")), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        return JSONResponse(status_code=404, content={"detail": "Not found"})
    if WEB_DIST_DIR.exists():
        candidate = (WEB_DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(WEB_DIST_DIR.resolve())):
            return FileResponse(str(candidate))
        index_html = WEB_DIST_DIR / "index.html"
        if index_html.exists():
            return FileResponse(str(index_html))
    return JSONResponse(
        status_code=200,
        content={
            "message": "Open Attribution API is running. Build frontend with `cd web && npm install && npm run build`.",
            "health": "/api/health",
        },
    )

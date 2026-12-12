"""Sync orchestrator for running configured dlt-style live connectors into DuckDB."""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any

from app.config import settings
from app.connectors.google_ads_spend import google_ads_spend_resource
from app.connectors.meta_spend import meta_spend_resource
from app.connectors.shopify_orders import shopify_orders_resource
from app.connectors.tiktok_spend import tiktok_spend_resource
from app.db import Database, db as default_db
from app.sql_runner import run_sql_models


def _upsert_spend_rows(database: Database, rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0
    with database.connection() as conn:
        for r in rows:
            conn.execute(
                """
                INSERT INTO raw_ad_spend_daily (
                    spend_date, channel, campaign_id, campaign_name,
                    spend, impressions, clicks, platform_conversions, platform_revenue
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (spend_date, channel, campaign_id) DO UPDATE SET
                    campaign_name = excluded.campaign_name,
                    spend = excluded.spend,
                    impressions = excluded.impressions,
                    clicks = excluded.clicks,
                    platform_conversions = excluded.platform_conversions,
                    platform_revenue = excluded.platform_revenue
                """,
                [
                    r["spend_date"],
                    r["channel"],
                    r["campaign_id"],
                    r["campaign_name"],
                    r["spend"],
                    r["impressions"],
                    r["clicks"],
                    r["platform_conversions"],
                    r["platform_revenue"],
                ],
            )
    return len(rows)


def _upsert_shopify_orders(database: Database, orders: list[dict[str, Any]]) -> tuple[int, int]:
    if not orders:
        return 0, 0
    item_count = 0
    with database.connection() as conn:
        for o in orders:
            conn.execute(
                """
                INSERT INTO raw_orders (
                    order_id, order_number, created_at, order_date, customer_id, customer_email_hash,
                    is_new_customer, currency, gross_revenue, discounts, refunds, shipping_collected,
                    shipping_cost, tax, net_revenue, total_price, item_count, payment_gateway,
                    landing_site, utm_source, utm_medium, utm_campaign, utm_content,
                    fbclid, ttclid, gclid, fbp, fbc, anonymous_id, event_id
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                )
                ON CONFLICT (order_id) DO UPDATE SET
                    discounts = excluded.discounts,
                    refunds = excluded.refunds,
                    net_revenue = excluded.net_revenue,
                    total_price = excluded.total_price
                """,
                [
                    o["order_id"],
                    o["order_number"],
                    o["created_at"],
                    o["order_date"],
                    o["customer_id"],
                    o["customer_email_hash"],
                    o["is_new_customer"],
                    o["currency"],
                    o["gross_revenue"],
                    o["discounts"],
                    o["refunds"],
                    o["shipping_collected"],
                    o["shipping_cost"],
                    o["tax"],
                    o["net_revenue"],
                    o["total_price"],
                    o["item_count"],
                    o["payment_gateway"],
                    o["landing_site"],
                    o["utm_source"],
                    o["utm_medium"],
                    o["utm_campaign"],
                    o["utm_content"],
                    o["fbclid"],
                    o["ttclid"],
                    o["gclid"],
                    o["fbp"],
                    o["fbc"],
                    o["anonymous_id"],
                    o["event_id"],
                ],
            )
            for li in o.get("line_items", []):
                conn.execute(
                    """
                    INSERT INTO raw_order_items (
                        id, order_id, order_date, sku, product_title, variant_title,
                        quantity, unit_price, line_discount, line_revenue
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (id) DO UPDATE SET
                        quantity = excluded.quantity,
                        line_discount = excluded.line_discount,
                        line_revenue = excluded.line_revenue
                    """,
                    [
                        li["id"],
                        li["order_id"],
                        li["order_date"],
                        li["sku"],
                        li["product_title"],
                        li["variant_title"],
                        li["quantity"],
                        li["unit_price"],
                        li["line_discount"],
                        li["line_revenue"],
                    ],
                )
                item_count += 1
    return len(orders), item_count


def run_live_sync(
    *,
    start_date: date | None = None,
    end_date: date | None = None,
    database: Database | None = None,
) -> dict[str, Any]:
    """Run all configured live connectors and rebuild SQL models."""
    target_db = database or default_db
    if not settings.any_live_configured:
        return {
            "status": "skipped",
            "message": "No live integration keys are configured. Add keys in Settings or .env to run a live sync.",
            "results": {},
        }

    results: dict[str, Any] = {}
    fetched_orders: list[dict[str, Any]] | None = None
    fetched_spend: list[dict[str, Any]] = []
    any_succeeded = False

    if settings.shopify_configured:
        try:
            fetched_orders = list(shopify_orders_resource(start_date=start_date, end_date=end_date))
            any_succeeded = True
        except Exception as exc:
            results["shopify"] = {"status": "error", "error": str(exc)}

    for name, configured, fn in [
        ("meta_ads", settings.meta_ads_configured, meta_spend_resource),
        ("google_ads", settings.google_ads_configured, google_ads_spend_resource),
        ("tiktok_ads", settings.tiktok_ads_configured, tiktok_spend_resource),
    ]:
        if configured:
            try:
                rows = list(fn(start_date=start_date, end_date=end_date))
                fetched_spend.extend(rows)
                results[name] = {"status": "ok", "rows": len(rows)}
                any_succeeded = True
            except Exception as exc:
                results[name] = {"status": "error", "error": str(exc)}

    if not any_succeeded:
        return {
            "status": "error",
            "mode": target_db.get_meta("data_mode", "demo"),
            "message": "All configured connectors failed. Existing warehouse data was preserved.",
            "results": results,
            "models_run": 0,
        }

    # Only clear demo rows once at least one live connector succeeded
    if target_db.get_meta("data_mode") == "demo":
        with target_db.connection() as conn:
            for tbl in ("raw_order_items", "raw_orders", "raw_ad_spend_daily", "pixel_events", "capi_outbox"):
                conn.execute(f"DELETE FROM {tbl}")

    if fetched_orders is not None:
        n_orders, n_items = _upsert_shopify_orders(target_db, fetched_orders)
        results["shopify"] = {"status": "ok", "orders": n_orders, "line_items": n_items}

    if fetched_spend:
        _upsert_spend_rows(target_db, fetched_spend)

    target_db.set_meta("data_mode", "live")
    target_db.set_meta("last_sync_at", datetime.now(timezone.utc).isoformat())
    model_results = run_sql_models(database=target_db)

    has_errors = any(r.get("status") == "error" for r in results.values())
    return {
        "status": "partial" if has_errors else "ok",
        "mode": "live",
        "results": results,
        "models_run": len(model_results),
    }
